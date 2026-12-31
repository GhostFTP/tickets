import { expect, test } from "vitest";
import { getArea, listAreas, saveAreaMember } from "@/modules/areas/service";
import { renderEmail } from "@/modules/notifications/email";
import {
  addHoliday, getAreaTimes, getSlaConfiguration, removeHoliday, saveSlaSettings, saveTimes, type Times,
} from "@/modules/sla/service";
import {
  addComment, assignTicket, changePriority, changeStatus, createTicket, decideApproval, getTicket, listTickets, moveTicket,
} from "@/modules/tickets/service";
import { queueSlaAlerts, sendPendingEmails } from "@/worker/jobs";
import { slaSettingsSchema, hoursSchema } from "@/lib/validation";
import { addMember, makeOrg, owner } from "./helpers";

const H = 3600;
const always = { enabled: true, timeZone: "UTC", alwaysOpen: true, workDays: [1], opensAt: 540, closesAt: 1080, warnMinutes: 60 };
const times = (response: number | null, resolution: number | null): Times => {
  const value = { responseMinutes: response, resolutionMinutes: resolution };
  return { low: value, normal: value, high: value, urgent: value };
};

async function setup() {
  const org = await makeOrg();
  const [admin, manager, agent, asker] = [
    await addMember(org.id, "admin"), await addMember(org.id, "agent"),
    await addMember(org.id, "agent"), await addMember(org.id, "requester"),
  ];
  // 24/7 para que el resultado no dependa de la hora en que corren las pruebas.
  await saveSlaSettings(org.id, admin.id, always);
  const areas = await listAreas(org.id, admin.id);
  const area = async (name: string) => (await getArea(org.id, admin.id, areas.find((a) => a.name === name)!.id))!;
  const [it, hr, purchases] = [await area("IT Support"), await area("Recursos Humanos"), await area("Compras")];
  for (const a of [it, hr, purchases]) await saveAreaMember(org.id, admin.id, a.area.id, manager.id, true);
  await saveAreaMember(org.id, admin.id, it.area.id, agent.id, false);
  const create = (categoryId = it.categories[0].id, title = "Falla") =>
    createTicket(org.id, asker.id, { categoryId, title, description: "x", priority: "normal" });
  const sla = async (n: number) => (await getTicket(org.id, asker.id, n))!.sla;
  /** Hace como si hubieran pasado horas. */
  const elapse = (hours: number) =>
    owner.query(
      `update ticket_sla set running_since = running_since - $2 * interval '1 hour', resolution_due_at = resolution_due_at - $2 * interval '1 hour',
       response_due_at = response_due_at - $2 * interval '1 hour', warn_at = warn_at - $2 * interval '1 hour' where organization_id = $1`,
      [org.id, hours],
    );
  /** Asuntos por destinatario, y vacía el buzón de estas personas. */
  const inbox = async () => {
    const people = { admin, manager, agent, asker };
    const { rows } = await owner.query("delete from email_outbox where recipient = any($1) returning recipient, subject, text_body", [Object.values(people).map((p) => p.email)]);
    const nameOf = (email: string) => Object.entries(people).find(([, p]) => p.email === email)![0];
    return rows.map((r) => ({ to: nameOf(r.recipient), subject: r.subject.replace(/^\[.*?\] /, ""), text: r.text_body as string }));
  };
  const summary = async () => (await inbox()).map((m) => `${m.to}: ${m.subject}`).sort();
  return { org, admin, manager, agent, asker, it, hr, purchases, create, sla, elapse, inbox, summary };
}

test("valores iniciales y permisos de configuración", async () => {
  const org = await makeOrg();
  const [admin, agent] = [await addMember(org.id, "admin"), await addMember(org.id, "agent")];
  const config = await getSlaConfiguration(org.id, admin.id);
  expect(config.settings).toMatchObject({ enabled: true, timeZone: "America/Mexico_City", workDays: [1, 2, 3, 4, 5], opensAt: 540, closesAt: 1080 });
  expect(config.general).toEqual({
    urgent: { responseMinutes: 60, resolutionMinutes: 240 }, high: { responseMinutes: 120, resolutionMinutes: 480 },
    normal: { responseMinutes: 240, resolutionMinutes: 1440 }, low: { responseMinutes: 480, resolutionMinutes: 2400 },
  });
  for (const attempt of [
    () => getSlaConfiguration(org.id, agent.id), () => saveSlaSettings(org.id, agent.id, always),
    () => saveTimes(org.id, agent.id, null, times(1, 1)), () => addHoliday(org.id, agent.id, { date: "2027-05-01", name: "" }),
    () => removeHoliday(org.id, agent.id, "2027-05-01"),
  ]) await expect(attempt()).rejects.toThrow(/permiso/);
});

test("cada área puede tener sus tiempos y volver a los generales", async () => {
  const { org, admin, agent, it, purchases, create, sla } = await setup();
  await saveTimes(org.id, admin.id, null, times(null, 600));
  await saveTimes(org.id, admin.id, it.area.id, times(30, 120));
  expect(await sla(await create())).toMatchObject({ responseTarget: 1800, resolutionTarget: 2 * H });
  expect(await getAreaTimes(org.id, agent.id, it.area.id)).toMatchObject({ isOwn: true });
  expect(await getAreaTimes(org.id, agent.id, purchases.area.id)).toMatchObject({ isOwn: false, times: { low: { resolutionMinutes: 600 } } });
  await saveTimes(org.id, admin.id, it.area.id, null);
  expect(await sla(await create())).toMatchObject({ responseTarget: null, resolutionTarget: 10 * H });
  const other = await setup();
  await expect(saveTimes(org.id, admin.id, other.it.area.id, times(1, 1))).rejects.toThrow(/No se encontró/);
});

test("cambiar la configuración no altera los tickets que ya existen", async () => {
  const { org, admin, create, sla } = await setup();
  const n = await create();
  const before = await sla(n);
  await saveTimes(org.id, admin.id, null, times(1, 1));
  await saveSlaSettings(org.id, admin.id, { ...always, alwaysOpen: false });
  await addHoliday(org.id, admin.id, { date: "2030-01-01", name: "Año nuevo" });
  expect(await sla(n)).toEqual(before);
  const holidays = (await sla(await create()))!.schedule.holidays;
  expect(holidays).toEqual(["2030-01-01"]);
});

test("el reloj sigue al ticket: espera, prioridad, área y resolución", async () => {
  const { org, admin, agent, asker, purchases, create, sla, elapse } = await setup();
  await saveTimes(org.id, admin.id, purchases.area.id, times(null, 3000));
  const n = await create();
  await elapse(3);
  await assignTicket(org.id, agent.id, n, agent.id);
  await addComment(org.id, agent.id, n, { body: "nota", isInternal: true });
  expect((await sla(n))!.respondedAt).toBeNull();
  await addComment(org.id, agent.id, n, { body: "hola", isInternal: false });
  expect((await sla(n))!.responseUsed).toBeGreaterThanOrEqual(3 * H);
  await changeStatus(org.id, agent.id, n, "waiting");
  expect((await sla(n))!.runningSince).toBeNull();
  await addComment(org.id, asker.id, n, { body: "listo", isInternal: false });
  expect((await sla(n))!.runningSince).not.toBeNull();
  await changePriority(org.id, agent.id, n, "urgent");
  let current = (await sla(n))!;
  expect(current.resolutionTarget).toBe(4 * H);
  expect(Math.abs(current.resolutionDueAt!.getTime() - Date.now() - H * 1000)).toBeLessThan(10_000);

  // El agente deja de ver el ticket al moverlo, pero su reloj se ajusta igual.
  expect(await moveTicket(org.id, agent.id, n, purchases.categories[0].id)).toBe(false);
  current = (await sla(n))!;
  expect(current).toMatchObject({ resolutionTarget: 50 * H, runningSince: null });
  await decideApproval(org.id, (await getTicketManager(org.id)), n, { decision: "approved", reason: "" });
  expect((await sla(n))!.runningSince).not.toBeNull();
});

const getTicketManager = async (orgId: string) =>
  (await owner.query("select user_id from area_members where organization_id = $1 and is_manager limit 1", [orgId])).rows[0].user_id;

test("con el SLA desactivado no se mide ni se avisa", async () => {
  const { org, admin, agent, create, sla, elapse, summary } = await setup();
  const measured = await create();
  await saveSlaSettings(org.id, admin.id, { ...always, enabled: false });
  const n = await create();
  await assignTicket(org.id, agent.id, n, agent.id);
  expect(await sla(n)).toBeNull();
  expect(await sla(measured)).toBeNull();
  await elapse(100);
  await summary();
  await queueSlaAlerts();
  expect(await summary()).toEqual([]);
  expect((await listTickets(org.id, agent.id, { scope: "staff", overdue: true })).tickets).toEqual([]);
});

test("avisos: por vencer, sin respuesta y vencido, una sola vez cada uno", async () => {
  const { org, agent, create, elapse, summary } = await setup();
  const n = await create();
  await assignTicket(org.id, agent.id, n, agent.id);
  await summary();
  await queueSlaAlerts();
  expect(await summary()).toEqual([]);
  await elapse(5);
  await queueSlaAlerts();
  expect(await summary()).toEqual(["agent: Sin primera respuesta: #1 Falla", "manager: Sin primera respuesta: #1 Falla"]);
  expect((await listTickets(org.id, agent.id, { scope: "staff", overdue: true })).tickets).toHaveLength(1);
  await addComment(org.id, agent.id, n, { body: "hola", isInternal: false });
  await summary();
  expect((await listTickets(org.id, agent.id, { scope: "staff", overdue: true })).tickets).toHaveLength(0);
  await elapse(18.5);
  await queueSlaAlerts();
  await queueSlaAlerts();
  expect(await summary()).toEqual(["agent: Por vencer: #1 Falla", "manager: Por vencer: #1 Falla"]);
  await elapse(1);
  await Promise.all([queueSlaAlerts(), queueSlaAlerts()]);
  expect(await summary()).toEqual(["agent: Vencido: #1 Falla", "manager: Vencido: #1 Falla"]);
});

test("quién recibe cada aviso, y nunca quien hizo el cambio", async () => {
  const { org, admin, manager, agent, asker, purchases, create, summary } = await setup();
  const n = await create();
  expect(await summary()).toEqual(["agent: Nuevo ticket: #1 Falla", "manager: Nuevo ticket: #1 Falla"]);
  await assignTicket(org.id, agent.id, n, agent.id);
  expect(await summary()).toEqual([]);
  await assignTicket(org.id, manager.id, n, manager.id);
  await assignTicket(org.id, manager.id, n, agent.id);
  expect(await summary()).toEqual(["agent: Asignado a ti: #1 Falla"]);
  await addComment(org.id, agent.id, n, { body: "hola", isInternal: false });
  await addComment(org.id, manager.id, n, { body: "interno", isInternal: true });
  await addComment(org.id, asker.id, n, { body: "gracias", isInternal: false });
  expect(await summary()).toEqual(["agent: Nota interna: #1 Falla", "agent: Nuevo comentario: #1 Falla", "asker: Nuevo comentario: #1 Falla"]);
  await changeStatus(org.id, agent.id, n, "waiting");
  await changeStatus(org.id, agent.id, n, "resolved");
  await changeStatus(org.id, asker.id, n, "in_progress");
  await changeStatus(org.id, agent.id, n, "resolved");
  await changeStatus(org.id, asker.id, n, "closed");
  expect(await summary()).toEqual([
    "agent: Cerrado: #1 Falla", "agent: Reabierto: #1 Falla", "asker: Esperamos tu respuesta: #1 Falla",
    "asker: Resuelto: #1 Falla", "asker: Resuelto: #1 Falla",
  ]);
  const buy = await create(purchases.categories[0].id, "Laptop");
  expect(await summary()).toEqual(["manager: Por aprobar: #2 Laptop"]);
  await decideApproval(org.id, manager.id, buy, { decision: "rejected", reason: "Sin presupuesto" });
  expect(await summary()).toEqual(["asker: Solicitud rechazada: #2 Laptop"]);
  void admin;
});

test("los correos de un área confidencial no revelan el asunto ni el contenido", async () => {
  const { org, manager, hr, create, inbox } = await setup();
  const n = await create(hr.categories[0].id, "Acoso en mi equipo");
  await addComment(org.id, manager.id, n, { body: "Contenido delicado", isInternal: false });
  const mails = await inbox();
  expect(mails.map((m) => m.to)).toEqual(["manager", "asker"]);
  expect(JSON.stringify(mails)).not.toMatch(/Acoso|delicado/);
  expect(mails[0].subject).toBe("Nuevo ticket: #1 de Recursos Humanos");
});

test("si el cambio falla no queda correo", async () => {
  const { org, agent, create, summary } = await setup();
  const n = await create();
  await summary();
  await expect(changeStatus(org.id, agent.id, n, "resolved")).rejects.toThrow();
  expect(await summary()).toEqual([]);
});

test("envío: reintenta tras un error y borra el contenido al terminar", async () => {
  const { manager, agent, create } = await setup();
  await create();
  const state = async (email: string) =>
    (await owner.query("select status, attempts, text_body, last_error, next_attempt_at > now() as later from email_outbox where recipient = $1", [email])).rows;
  const sent: string[] = [];
  const send = (broken: string | null) =>
    sendPendingEmails(async (mail) => {
      if (mail.to === broken) throw new Error("Buzón lleno");
      sent.push(mail.to);
    });
  await send(agent.email);
  expect(await state(manager.email)).toMatchObject([{ status: "sent", text_body: "" }]);
  expect(await state(agent.email)).toMatchObject([{ status: "pending", attempts: 1, last_error: "Buzón lleno", later: true }]);
  await send(null);
  expect(sent).not.toContain(agent.email);
  await owner.query("update email_outbox set next_attempt_at = now() where recipient = $1", [agent.email]);
  await Promise.all([send(null), send(null)]);
  expect(sent.filter((to) => to === agent.email)).toHaveLength(1);
});

test("el correo escapa lo que escriben las personas", () => {
  const { subject, htmlBody } = renderEmail({ subject: "Hola\r\nBcc: x@x.test", lines: ["<script>"], quote: "<img onerror=x>" });
  expect(subject).toBe("Hola Bcc: x@x.test");
  expect(htmlBody).not.toMatch(/<script|<img/);
});

test("validación de la configuración", () => {
  const base = { timeZone: "America/Mexico_City", workDays: ["1"], opensAt: "09:00", closesAt: "18:00", warnMinutes: "30" };
  expect(slaSettingsSchema.parse(base)).toMatchObject({ opensAt: 540, closesAt: 1080, enabled: false });
  expect(slaSettingsSchema.safeParse({ ...base, closesAt: "08:00" }).success).toBe(false);
  expect(slaSettingsSchema.safeParse({ ...base, workDays: [] }).success).toBe(false);
  expect(slaSettingsSchema.safeParse({ ...base, timeZone: "Marte/Base" }).success).toBe(false);
  expect(hoursSchema.parse("1,5")).toBe(90);
  expect(hoursSchema.parse(" ")).toBeNull();
  for (const bad of ["0", "-1", "abc", "1e9"]) expect(hoursSchema.safeParse(bad).success, bad).toBe(false);
});
