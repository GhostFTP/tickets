import { sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { withTenant } from "@/db/tenant";
import { getArea, listAreas, saveAreaMember } from "@/modules/areas/service";
import { addComment, assignTicket, createTicket, decideApproval, getTicket, moveTicket } from "@/modules/tickets/service";
import { addMember, makeOrg } from "./helpers";

async function setup() {
  const org = await makeOrg();
  const [admin, manager, agent, asker] = [
    await addMember(org.id, "admin"), await addMember(org.id, "agent"),
    await addMember(org.id, "agent"), await addMember(org.id, "requester"),
  ];
  const areas = await listAreas(org.id, admin.id);
  const area = async (name: string) => (await getArea(org.id, admin.id, areas.find((a) => a.name === name)!.id))!;
  const [purchases, it, hr] = [await area("Compras"), await area("IT Support"), await area("Recursos Humanos")];
  await saveAreaMember(org.id, admin.id, purchases.area.id, manager.id, true);
  await saveAreaMember(org.id, admin.id, purchases.area.id, agent.id, false);
  const create = (userId: string, categoryId = purchases.categories[0].id) =>
    createTicket(org.id, userId, { categoryId, title: "Laptop nueva", description: "x", priority: "normal" });
  const state = async (n: number, userId = asker.id) => (await getTicket(org.id, userId, n))!;
  return { org, admin, manager, agent, asker, purchases, it, hr, create, state };
}

const approve = { decision: "approved", reason: "" } as const;
const reject = { decision: "rejected", reason: "Sin presupuesto" } as const;

test("una compra espera aprobación y no se atiende antes", async () => {
  const { org, manager, agent, asker, create, state } = await setup();
  const n = await create(asker.id);
  expect((await state(n)).ticket.status).toBe("pending_approval");
  await expect(assignTicket(org.id, agent.id, n, agent.id)).rejects.toThrow(/espera aprobación/);
  await expect(decideApproval(org.id, asker.id, n, approve)).rejects.toThrow(/propia/);
  await expect(decideApproval(org.id, agent.id, n, approve)).rejects.toThrow(/responsable/);
  expect((await state(n, manager.id)).canApprove).toBe(true);
  await decideApproval(org.id, manager.id, n, approve);
  const after = await state(n);
  expect(after.ticket.status).toBe("new");
  expect(after.events.map((e) => [e.type, e.toValue])).toContainEqual(["approval", "approved"]);
  await expect(decideApproval(org.id, manager.id, n, reject)).rejects.toThrow(/ya no espera/);
  await assignTicket(org.id, agent.id, n, agent.id);
});

test("rechazar exige motivo y el solicitante lo ve", async () => {
  const { org, manager, asker, create, state } = await setup();
  const n = await create(asker.id);
  await expect(decideApproval(org.id, manager.id, n, { decision: "rejected", reason: "" })).rejects.toThrow(/motivo/);
  await decideApproval(org.id, manager.id, n, reject);
  expect(await state(n)).toMatchObject({ ticket: { status: "rejected" }, decision: { reason: "Sin presupuesto" }, canComment: false });
  await expect(addComment(org.id, asker.id, n, { body: "x", isInternal: false })).rejects.toThrow(/cerrado/);
});

test("nadie aprueba lo suyo; el administrador solo suple cuando no hay otro responsable", async () => {
  const { org, admin, manager, asker, create } = await setup();
  const normal = await create(asker.id);
  await expect(decideApproval(org.id, admin.id, normal, approve)).rejects.toThrow(/responsable/);
  const own = await create(manager.id);
  await expect(decideApproval(org.id, manager.id, own, approve)).rejects.toThrow(/propia/);
  await decideApproval(org.id, admin.id, own, approve);
});

test("dos responsables que deciden a la vez: cuenta una sola decisión", async () => {
  const { org, admin, manager, agent, asker, purchases, create } = await setup();
  await saveAreaMember(org.id, admin.id, purchases.area.id, agent.id, true);
  const n = await create(asker.id);
  const results = await Promise.allSettled([
    decideApproval(org.id, manager.id, n, approve), decideApproval(org.id, agent.id, n, reject),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
});

test("la base impide saltarse la aprobación", async () => {
  const { org, manager, agent, asker, purchases, create, state } = await setup();
  const n = await create(asker.id);
  const { ticket } = await state(n);
  const denied = { cause: { code: "42501" } };
  const as = (userId: string, query: ReturnType<typeof sql>) => withTenant(org.id, userId, (tx) => tx.execute(query));
  await expect(as(manager.id, sql`update tickets set status = 'new' where id = ${ticket.id}`)).rejects.toMatchObject(denied);
  for (const user of [asker, agent]) {
    await expect(as(user.id, sql`insert into approvals (organization_id, ticket_id, decided_by, decision) values (${org.id}, ${ticket.id}, ${user.id}, 'approved')`)).rejects.toMatchObject(denied);
  }
  // Suplantar a quien aprueba tampoco funciona.
  await expect(as(asker.id, sql`insert into approvals (organization_id, ticket_id, decided_by, decision) values (${org.id}, ${ticket.id}, ${manager.id}, 'approved')`)).rejects.toMatchObject(denied);
  // Un ticket creado como "new" en una categoría con aprobación queda pendiente de todos modos.
  await as(asker.id, sql`insert into tickets (organization_id, area_id, category_id, title, description, requester_id, status) values (${org.id}, ${purchases.area.id}, ${purchases.categories[0].id}, 'x', 'x', ${asker.id}, 'new')`);
  expect((await state(n + 1)).ticket.status).toBe("pending_approval");
});

test("mover de área lo deja sin asignar y quien no la atiende deja de verlo", async () => {
  const { org, admin, agent, asker, it, purchases, create, state } = await setup();
  const [itAgent] = [await addMember(org.id, "agent")];
  await saveAreaMember(org.id, admin.id, it.area.id, itAgent.id, false);
  const n = await create(asker.id, it.categories[0].id);
  await assignTicket(org.id, itAgent.id, n, itAgent.id);
  await expect(moveTicket(org.id, asker.id, n, purchases.categories[0].id)).rejects.toThrow(/permiso/);
  await expect(moveTicket(org.id, agent.id, n, purchases.categories[0].id)).rejects.toThrow(/No se encontró/);
  expect(await moveTicket(org.id, itAgent.id, n, it.categories[1].id)).toBe(true);
  expect((await state(n)).ticket).toMatchObject({ status: "in_progress", assigneeId: itAgent.id });

  expect(await moveTicket(org.id, itAgent.id, n, purchases.categories[0].id)).toBe(false);
  const after = await state(n);
  expect(after.ticket).toMatchObject({ status: "pending_approval", assigneeId: null });
  expect(after.events.map((e) => e.type)).toContain("category");
  // Un agente no puede evitar la aprobación cambiando la categoría mientras está pendiente.
  await expect(moveTicket(org.id, agent.id, n, it.categories[0].id)).rejects.toThrow(/permiso/);
  const direct = withTenant(org.id, agent.id, (tx) => tx.execute(sql`select move_ticket(${after.ticket.id}, ${it.categories[0].id})`));
  await expect(direct).rejects.toMatchObject({ cause: { code: "42501" } });
});

test("solo un responsable saca un ticket de un área confidencial", async () => {
  const { org, admin, agent, asker, it, hr, create } = await setup();
  const hrManager = await addMember(org.id, "agent");
  await saveAreaMember(org.id, admin.id, hr.area.id, hrManager.id, true);
  await saveAreaMember(org.id, hrManager.id, hr.area.id, agent.id, false);
  const n = await create(asker.id, hr.categories[0].id);
  await expect(moveTicket(org.id, agent.id, n, it.categories[0].id)).rejects.toThrow(/permiso/);
  await moveTicket(org.id, hrManager.id, n, it.categories[0].id);
  expect(await getTicket(org.id, admin.id, n)).not.toBeNull();
});
