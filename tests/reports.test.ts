import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { createDemoCompany } from "../scripts/lib/demo";
import { getArea, listAreas, saveAreaMember } from "@/modules/areas/service";
import { lastDays, todayIn } from "@/modules/reports/period";
import { getReport, listReportAreas } from "@/modules/reports/service";
import { saveSlaSettings } from "@/modules/sla/service";
import { assignTicket, changeStatus, createTicket, listTickets } from "@/modules/tickets/service";
import { addMember, makeOrg, owner } from "./helpers";

const TZ = "America/Mexico_City";
const day = (date: Date) => todayIn(TZ, date);

async function demo(tickets = 120) {
  const slug = `demo-${randomUUID().slice(0, 12)}`;
  const client = await owner.connect();
  try {
    await createDemoCompany(client, { name: slug, slug, password: "clave-de-prueba", tickets, seed: 7 });
  } finally {
    client.release();
  }
  const org: string = (await owner.query("select id from organizations where slug = $1", [slug])).rows[0].id;
  const user = async (key: string): Promise<string> =>
    (await owner.query("select id from users where email = $1", [`${key}@${slug}.test`])).rows[0].id;
  return { org, user };
}

const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = (sorted.length - 1) / 2;
  return sorted.length ? (sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2 : null;
};

test("las cifras coinciden con los datos de ejemplo, recalculadas aparte", async () => {
  const { org, user } = await demo();
  const admin = await user("admin");
  const { rows } = await owner.query(
    `select t.*, a.name as area, a.is_confidential, s.used_seconds, s.resolution_target, s.response_used, s.response_target,
       s.resolution_due_at, s.response_due_at, s.running_since
     from tickets t join areas a on a.id = t.area_id join ticket_sla s on s.ticket_id = t.id where t.organization_id = $1`,
    [org],
  );
  // Comparar cifras no sirve si los datos de origen se contradicen.
  for (const r of rows) {
    const done = ["resolved", "closed"].includes(r.status);
    expect(r.resolved_at !== null, `#${r.number} ${r.status}`).toBe(done);
    expect(r.closed_at !== null).toBe(r.status === "closed");
    expect(r.assignee_id === null).toBe(["pending_approval", "new"].includes(r.status));
    expect(r.running_since !== null).toBe(["new", "in_progress"].includes(r.status));
  }
  expect(rows.some((r) => r.area === "Compras" && r.status === "closed")).toBe(true);
  const visible = rows.filter((r) => !r.is_confidential);
  expect(visible.length).toBeLessThan(rows.length);
  const today = day(new Date());

  for (const days of [7, 30, 90, 365]) {
    const period = lastDays(days, today);
    const inside = (date: Date | null) => date !== null && day(date) >= period.from && day(date) <= period.to;
    const expected = (list: typeof rows) => {
      const resolved = list.filter((r) => inside(r.resolved_at));
      const open = list.filter((r) => ["pending_approval", "new", "in_progress", "waiting"].includes(r.status));
      return {
        created: list.filter((r) => inside(r.created_at)).length,
        resolved: resolved.length,
        open: open.length,
        overdue: open.filter(
          (r) =>
            r.status !== "pending_approval" &&
            ((r.resolution_due_at && r.resolution_due_at <= new Date()) ||
              (r.response_due_at && r.response_due_at <= new Date()) ||
              (!r.running_since && r.used_seconds >= r.resolution_target)),
        ).length,
        withTarget: resolved.length,
        onTime: resolved.filter((r) => r.used_seconds <= r.resolution_target).length,
        withResponseTarget: resolved.length,
        respondedOnTime: resolved.filter((r) => r.response_used <= r.response_target).length,
        medianSeconds: median(resolved.map((r) => r.used_seconds)),
      };
    };
    const report = (await getReport(org, admin, period))!;
    expect(report.total).toEqual(expected(visible));
    for (const area of report.byArea) expect(area).toMatchObject(expected(visible.filter((r) => r.area_id === area.id)));
    for (const agent of report.byAgent) {
      const { created, ...rest } = expected(visible.filter((r) => r.assignee_id === agent.id));
      void created;
      expect(agent).toMatchObject(rest);
    }
    const sum = (list: { [key: string]: unknown }[], key: string) => list.reduce((n, r) => n + (r[key] as number), 0);
    expect(sum(report.byArea, "created")).toBe(report.total.created);
    expect(sum(report.byAgent, "resolved")).toBe(report.total.resolved);
    expect(sum(report.byAgent, "open")).toBe(report.total.open);
    expect(sum(report.openByStatus, "count")).toBe(report.total.open);
    expect(sum(report.trend, "created")).toBe(report.total.created);
    expect(sum(report.trend, "resolved")).toBe(report.total.resolved);
    expect(report.trend[0].start).toBe(period.from);
    if (days <= 30) expect(report.trend).toHaveLength(days);
  }
  // Los datos de ejemplo cubren los casos que se quieren mostrar.
  const { total } = (await getReport(org, admin, lastDays(90, today)))!;
  expect(total.onTime).toBeGreaterThan(0);
  expect(total.onTime).toBeLessThan(total.withTarget);
  expect(total.open).toBeGreaterThan(0);
});

test("quién ve reportes y de qué áreas", async () => {
  const { org, user } = await demo(60);
  const period = lastDays(90, day(new Date()));
  const names = async (key: string) => (await listReportAreas(org, await user(key))).areas.map((a) => a.name);
  expect(await listReportAreas(org, await user("admin"))).toMatchObject({
    areas: [{ name: "Compras" }, { name: "IT Support" }, { name: "Mantenimiento" }],
    excluded: ["Recursos Humanos"],
  });
  expect(await names("ti")).toEqual(["IT Support"]);
  expect(await names("rh")).toEqual(["Recursos Humanos"]);
  expect(await listReportAreas(org, await user("agente1"))).toEqual({ areas: [], excluded: [] });
  expect(await getReport(org, await user("agente1"), period)).toBeNull();
  expect(await getReport(org, await user("solicitante1"), period)).toBeNull();

  const hr = (await listReportAreas(org, await user("rh"))).areas[0].id;
  expect(await getReport(org, await user("admin"), { ...period, areaId: hr })).toBeNull();
  expect(await getReport(org, await user("ti"), { ...period, areaId: hr })).toBeNull();
  expect((await getReport(org, await user("rh"), period))!.byArea.map((a) => a.name)).toEqual(["Recursos Humanos"]);

  // Atender RH sin ser responsable no le abre sus reportes a un administrador.
  await saveAreaMember(org, await user("rh"), hr, await user("admin"), false);
  expect(await names("admin")).not.toContain("Recursos Humanos");

  const other = await makeOrg();
  const outsider = await addMember(other.id, "admin");
  await expect(getReport(org, outsider.id, period)).rejects.toThrow(/No tienes acceso/);
  expect(await getReport(other.id, outsider.id, { ...period, areaId: hr })).toBeNull();
});

test("el responsable que además pide en otra área solo ve la suya", async () => {
  const { org, user } = await demo(0);
  const [manager, admin] = [await user("ti"), await user("admin")];
  const areas = await listAreas(org, admin);
  const maintenance = (await getArea(org, admin, areas.find((a) => a.name === "Mantenimiento")!.id))!;
  await createTicket(org, manager, { categoryId: maintenance.categories[0].id, title: "Foco", description: "x", priority: "low" });
  const today = lastDays(1, day(new Date()));
  expect((await getReport(org, manager, today))!.total).toMatchObject({ created: 0, open: 0 });
  expect((await getReport(org, admin, today))!.total).toMatchObject({ created: 1, open: 1 });
});

test("el día se corta en la zona horaria de la empresa", async () => {
  const { org, user } = await demo(0);
  const [admin, asker] = [await user("admin"), await user("solicitante1")];
  // 23:30 del 10 y 00:30 del 11 en México.
  for (const at of ["2026-03-11T05:30:00Z", "2026-03-11T06:30:00Z"]) {
    await owner.query(
      `insert into tickets (organization_id, area_id, category_id, title, description, requester_id, created_at)
       select $1, area_id, id, 'x', 'x', $2, $3 from categories where organization_id = $1 and name = 'Programas'`,
      [org, asker, at],
    );
  }
  const report = (await getReport(org, admin, { from: "2026-03-10", to: "2026-03-12" }))!;
  expect(report.trend).toEqual([
    { start: "2026-03-10", created: 1, resolved: 0 },
    { start: "2026-03-11", created: 1, resolved: 0 },
    { start: "2026-03-12", created: 0, resolved: 0 },
  ]);
  expect((await getReport(org, admin, { from: "2026-03-11", to: "2026-03-11" }))!.total.created).toBe(1);
});

test("reabrir resta de los resueltos, y sin SLA se usan horas naturales", async () => {
  const { org, user } = await demo(0);
  const [admin, agent, asker] = [await user("admin"), await user("agente1"), await user("solicitante1")];
  await saveSlaSettings(org, admin, {
    enabled: false, timeZone: TZ, alwaysOpen: false, workDays: [1], opensAt: 540, closesAt: 1080, warnMinutes: 0,
  });
  const { rows } = await owner.query("select id from categories where organization_id = $1 and name = 'Programas'", [org]);
  const n = await createTicket(org, asker, { categoryId: rows[0].id, title: "x", description: "x", priority: "low" });
  await assignTicket(org, agent, n, agent);
  await changeStatus(org, agent, n, "resolved");
  await owner.query("update tickets set created_at = resolved_at - interval '3 hours' where organization_id = $1", [org]);
  const period = lastDays(3, day(new Date()));
  const before = (await getReport(org, admin, period))!;
  expect(before).toMatchObject({ measuresSla: false, total: { resolved: 1, open: 0, overdue: 0, withTarget: 0 } });
  expect(before.total.medianSeconds).toBeCloseTo(3 * 3600, 0);
  await changeStatus(org, asker, n, "in_progress");
  expect((await getReport(org, admin, period))!.total).toMatchObject({ resolved: 0, open: 1, medianSeconds: null });
});

test("los fuera de tiempo de un área coinciden con el filtro de la lista", async () => {
  const { org, user } = await demo(100);
  const admin = await user("admin");
  const report = (await getReport(org, admin, lastDays(7, day(new Date()))))!;
  expect(report.total.overdue).toBeGreaterThan(0);
  for (const area of report.byArea) {
    const { tickets } = await listTickets(org, admin, { scope: "staff", status: "open", overdue: true, areaId: area.id, pageSize: 500 });
    expect(tickets).toHaveLength(area.overdue);
  }
});
