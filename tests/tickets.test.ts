import { sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { withTenant } from "@/db/tenant";
import { getArea, listAreas, removeAreaMember, saveAreaMember, updateArea } from "@/modules/areas/service";
import { updateMember } from "@/modules/members/service";
import type { Status } from "@/modules/tickets/rules";
import {
  addComment, assignTicket, changePriority, changeStatus, createTicket, getTicket, listTicketOptions, listTickets,
} from "@/modules/tickets/service";
import { addMember, makeOrg } from "./helpers";

async function setup() {
  const org = await makeOrg();
  const [admin, manager, agent, other, asker] = [
    await addMember(org.id, "admin"), await addMember(org.id, "agent"), await addMember(org.id, "agent"),
    await addMember(org.id, "agent"), await addMember(org.id, "requester"),
  ];
  const areas = await listAreas(org.id, admin.id);
  const areaId = (name: string) => areas.find((a) => a.name === name)!.id;
  const [it, hr] = [areaId("IT Support"), areaId("Recursos Humanos")];
  await saveAreaMember(org.id, admin.id, it, manager.id, true);
  await saveAreaMember(org.id, admin.id, it, agent.id, false);
  const create = async (area: string, title = "No enciende") => {
    const { categories } = (await getArea(org.id, admin.id, area))!;
    return createTicket(org.id, asker.id, { categoryId: categories[0].id, title, description: "Detalle", priority: "normal" });
  };
  const status = async (n: number) => (await getTicket(org.id, asker.id, n))!.ticket.status as Status;
  return { org, admin, manager, agent, other, asker, it, hr, create, status };
}

test("recorrido completo con su historial", async () => {
  const { org, agent, asker, it, create, status } = await setup();
  const n = await create(it);
  expect(n).toBe(1);
  await assignTicket(org.id, agent.id, n, agent.id);
  expect(await status(n)).toBe("in_progress");
  await changePriority(org.id, agent.id, n, "high");
  await addComment(org.id, agent.id, n, { body: "¿Está conectada?", isInternal: false });
  await changeStatus(org.id, agent.id, n, "waiting");
  await addComment(org.id, asker.id, n, { body: "Sí", isInternal: false });
  expect(await status(n)).toBe("in_progress");
  await changeStatus(org.id, agent.id, n, "resolved");
  await changeStatus(org.id, asker.id, n, "in_progress");
  await changeStatus(org.id, agent.id, n, "resolved");
  await changeStatus(org.id, asker.id, n, "closed");
  await expect(addComment(org.id, asker.id, n, { body: "Más", isInternal: false })).rejects.toThrow(/cerrado/);

  const { ticket, events } = (await getTicket(org.id, asker.id, n))!;
  expect(ticket.resolvedAt).not.toBeNull();
  expect(ticket.closedAt).not.toBeNull();
  expect(events.map((e) => `${e.type}:${e.type === "assignee" ? "" : (e.toValue ?? "")}`)).toEqual([
    "created:", "assignee:", "status:in_progress", "priority:high", "status:waiting", "status:in_progress",
    "status:resolved", "status:in_progress", "status:resolved", "status:closed",
  ]);
  expect(events.every((e) => e.actor)).toBe(true);
});

test("cada quien ve solo los tickets que le corresponden", async () => {
  const { org, admin, manager, agent, other, asker, it, hr, create } = await setup();
  await saveAreaMember(org.id, admin.id, hr, other.id, true);
  const [itTicket, hrTicket] = [await create(it), await create(hr)];
  const stranger = await addMember(org.id, "requester");
  const sees = async (userId: string) => [
    (await getTicket(org.id, userId, itTicket)) !== null,
    (await getTicket(org.id, userId, hrTicket)) !== null,
  ];
  expect(await sees(asker.id)).toEqual([true, true]);
  expect(await sees(manager.id)).toEqual([true, false]);
  expect(await sees(agent.id)).toEqual([true, false]);
  expect(await sees(other.id)).toEqual([false, true]);
  expect(await sees(admin.id)).toEqual([true, false]);
  expect(await sees(stranger.id)).toEqual([false, false]);

  const numbers = async (userId: string, scope: "mine" | "staff") =>
    (await listTickets(org.id, userId, { scope })).tickets.map((t) => t.number);
  expect(await numbers(admin.id, "staff")).toEqual([itTicket]);
  expect(await numbers(other.id, "staff")).toEqual([hrTicket]);
  expect(await numbers(asker.id, "staff")).toEqual([]);
  expect(await numbers(asker.id, "mine")).toEqual([hrTicket, itTicket]);

  // Directo a la base: ni el ticket de RH, ni sus comentarios, ni su historial.
  await addComment(org.id, asker.id, hrTicket, { body: "Asunto delicado", isInternal: false });
  await withTenant(org.id, admin.id, async (tx) => {
    expect((await tx.execute(sql`select * from tickets where number = ${hrTicket}`)).rows).toEqual([]);
    expect((await tx.execute(sql`select * from comments`)).rows).toEqual([]);
    expect((await tx.execute(sql`select distinct ticket_id from ticket_events`)).rows).toHaveLength(1);
  });
  await expect(changeStatus(org.id, admin.id, hrTicket, "closed")).rejects.toThrow(/No se encontró/);
});

test("el solicitante no ve ni escribe notas internas", async () => {
  const { org, agent, asker, it, create } = await setup();
  const n = await create(it);
  await addComment(org.id, agent.id, n, { body: "Nota secreta", isInternal: true });
  expect((await getTicket(org.id, agent.id, n))!.comments).toHaveLength(1);
  expect((await getTicket(org.id, asker.id, n))!.comments).toEqual([]);
  await withTenant(org.id, asker.id, async (tx) => {
    expect((await tx.execute(sql`select * from comments`)).rows).toEqual([]);
  });
  await expect(addComment(org.id, asker.id, n, { body: "x", isInternal: true })).rejects.toThrow(/notas internas/);
});

test("asignación: el agente toma, el responsable asigna", async () => {
  const { org, manager, agent, other, asker, it, create } = await setup();
  const n = await create(it);
  await expect(assignTicket(org.id, asker.id, n, asker.id)).rejects.toThrow(/permiso/);
  await expect(assignTicket(org.id, agent.id, n, manager.id)).rejects.toThrow(/permiso/);
  await expect(assignTicket(org.id, manager.id, n, other.id)).rejects.toThrow(/no atiende/);
  await expect(changeStatus(org.id, manager.id, n, "in_progress")).rejects.toThrow(/tomar/);
  await assignTicket(org.id, manager.id, n, agent.id);
  expect((await getTicket(org.id, manager.id, n))!.ticket.status).toBe("new");
  await assignTicket(org.id, agent.id, n, null);
  // La base también rechaza a quien no integra el área.
  await expect(
    withTenant(org.id, manager.id, (tx) => tx.execute(sql`update tickets set assignee_id = ${other.id}`)),
  ).rejects.toMatchObject({ cause: { code: "23514" } });
});

test("el solicitante no cambia prioridad ni estados que no le tocan", async () => {
  const { org, agent, asker, it, create } = await setup();
  const n = await create(it);
  await expect(changePriority(org.id, asker.id, n, "urgent")).rejects.toThrow(/permiso/);
  await assignTicket(org.id, agent.id, n, agent.id);
  await expect(changeStatus(org.id, asker.id, n, "resolved")).rejects.toThrow(/no puedes/);
  await expect(changeStatus(org.id, agent.id, n, "closed")).rejects.toThrow(/no puedes/);
});

test("dos agentes que toman el mismo ticket a la vez: solo uno lo obtiene", async () => {
  const { org, admin, agent, other, it, create } = await setup();
  await saveAreaMember(org.id, admin.id, it, other.id, false);
  const n = await create(it);
  const results = await Promise.allSettled([
    assignTicket(org.id, agent.id, n, agent.id),
    assignTicket(org.id, other.id, n, other.id),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
});

test("los folios simultáneos no se repiten ni se saltan, y son por empresa", async () => {
  const one = await setup();
  const two = await setup();
  const numbers = await Promise.all(Array.from({ length: 20 }, () => one.create(one.it)));
  expect(numbers.sort((x, y) => x - y)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  expect(await two.create(two.it)).toBe(1);
});

test("quien sale del área deja libres sus tickets abiertos y no reaparece al reabrir", async () => {
  const { org, admin, agent, asker, it, create } = await setup();
  const [open, resolved] = [await create(it), await create(it)];
  for (const n of [open, resolved]) await assignTicket(org.id, agent.id, n, agent.id);
  await changeStatus(org.id, agent.id, resolved, "resolved");
  await updateMember(org.id, admin.id, agent.id, { status: "disabled" });
  expect((await getTicket(org.id, asker.id, open))!.assignee).toBeNull();
  expect((await getTicket(org.id, asker.id, resolved))!.assignee).not.toBeNull();
  await changeStatus(org.id, asker.id, resolved, "in_progress");
  expect((await getTicket(org.id, asker.id, resolved))!.ticket).toMatchObject({ status: "new", assigneeId: null });
});

test("salir de un área quita la vista de sus tickets", async () => {
  const { org, admin, agent, it, create } = await setup();
  const n = await create(it);
  await removeAreaMember(org.id, admin.id, it, agent.id);
  expect(await getTicket(org.id, agent.id, n)).toBeNull();
});

test("el historial no se puede alterar ni los tickets borrar", async () => {
  const { org, admin, it, create } = await setup();
  await create(it);
  for (const query of [
    sql`delete from ticket_events`, sql`update ticket_events set type = 'created'`, sql`delete from tickets`,
    sql`delete from comments`, sql`update comments set body = 'x'`, sql`update tickets set requester_id = ${admin.id}`,
  ]) {
    await expect(withTenant(org.id, admin.id, (tx) => tx.execute(query))).rejects.toMatchObject({ cause: { code: "42501" } });
  }
});

test("no se crean tickets en áreas inactivas ni de otra empresa", async () => {
  const one = await setup();
  const two = await setup();
  const foreign = (await listTicketOptions(two.org.id, two.asker.id))[0];
  const input = { title: "Hola", description: "x", priority: "normal" as const };
  await expect(createTicket(one.org.id, one.asker.id, { ...input, categoryId: foreign.categoryId })).rejects.toThrow(/disponible/);
  await updateArea(one.org.id, one.admin.id, one.it, { name: "IT", description: "", isConfidential: false, isActive: false });
  await expect(one.create(one.it)).rejects.toThrow(/disponible/);
  expect((await listTicketOptions(one.org.id, one.asker.id)).some((o) => o.areaId === one.it)).toBe(false);
});

test("filtros, búsqueda y páginas", async () => {
  const { org, agent, it, create } = await setup();
  for (const title of ["Impresora 100%", "Impresora vieja", "Correo"]) await create(it, title);
  await assignTicket(org.id, agent.id, 3, agent.id);
  const find = async (filter: object) =>
    (await listTickets(org.id, agent.id, { scope: "staff", ...filter })).tickets.map((t) => t.number);
  expect(await find({ search: "impresora" })).toEqual([1, 2]);
  expect(await find({ search: "100%" })).toEqual([1]);
  expect(await find({ search: "%" })).toEqual([1]);
  expect(await find({ search: "#2" })).toEqual([2]);
  expect(await find({ assignee: "me" })).toEqual([3]);
  expect(await find({ assignee: "none" })).toEqual([1, 2]);
  expect(await find({ status: "in_progress" })).toEqual([3]);
  await changePriority(org.id, agent.id, 2, "urgent");
  expect(await find({})).toEqual([2, 1, 3]);
  const first = await listTickets(org.id, agent.id, { scope: "staff", pageSize: 2 });
  expect(first.hasMore).toBe(true);
  expect(await find({ pageSize: 2, page: 2 })).toEqual([3]);
});
