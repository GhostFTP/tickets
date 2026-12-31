import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { areas, holidays, slaPolicies, slaSettings, ticketSla } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { UserError } from "@/lib/errors";
import { assertCan } from "@/lib/permissions";
import { PRIORITIES, type Priority, type Status } from "@/modules/tickets/rules";
import type { Schedule } from "./calendar";
import { advanceClock, startClock, type Targets } from "./clock";

export type SlaSettings = {
  enabled: boolean;
  timeZone: string;
  alwaysOpen: boolean;
  workDays: number[];
  opensAt: number;
  closesAt: number;
  warnMinutes: number;
};
export type Times = Record<
  Priority,
  { responseMinutes: number | null; resolutionMinutes: number | null }
>;

async function loadSettings(tx: Tx, orgId: string) {
  const [settings] = await tx
    .select()
    .from(slaSettings)
    .where(eq(slaSettings.organizationId, orgId));
  return settings;
}

/** Límites vigentes para un área y prioridad: los del área, o los generales si no tiene. */
async function loadTargets(
  tx: Tx,
  orgId: string,
  areaId: string,
  priority: Priority,
): Promise<Targets> {
  const [policy] = await tx
    .select()
    .from(slaPolicies)
    .where(
      and(
        eq(slaPolicies.organizationId, orgId),
        eq(slaPolicies.priority, priority),
        or(eq(slaPolicies.areaId, areaId), isNull(slaPolicies.areaId)),
      ),
    )
    .orderBy(sql`${slaPolicies.areaId} nulls last`)
    .limit(1);
  const seconds = (minutes: number | null | undefined) => (minutes ? minutes * 60 : null);
  return {
    responseTarget: seconds(policy?.responseMinutes),
    resolutionTarget: seconds(policy?.resolutionMinutes),
  };
}

/** Inicia el reloj de un ticket nuevo, con una copia de la configuración actual. */
export async function startTicketSla(
  tx: Tx,
  ticket: {
    id: string;
    organizationId: string;
    areaId: string;
    priority: Priority;
    status: Status;
  },
) {
  const settings = await loadSettings(tx, ticket.organizationId);
  if (!settings.enabled) return;
  const dates = await tx
    .select({ date: holidays.date })
    .from(holidays)
    .where(
      and(
        eq(holidays.organizationId, ticket.organizationId),
        sql`${holidays.date} >= current_date - 1`,
      ),
    );
  const schedule: Schedule = {
    timeZone: settings.timeZone,
    days: settings.alwaysOpen ? [1, 2, 3, 4, 5, 6, 7] : settings.workDays,
    opens: settings.alwaysOpen ? 0 : settings.opensAt,
    closes: settings.alwaysOpen ? 1440 : settings.closesAt,
    holidays: dates.map((d) => d.date),
    warnSeconds: settings.warnMinutes * 60,
  };
  const targets = await loadTargets(tx, ticket.organizationId, ticket.areaId, ticket.priority);
  await tx.insert(ticketSla).values({
    ticketId: ticket.id,
    organizationId: ticket.organizationId,
    ...startClock(schedule, targets, ticket.status, new Date()),
  });
}

/**
 * Pone al día el reloj tras un cambio. `retarget` vuelve a buscar los límites, para cuando
 * cambia la prioridad o el área. Debe llamarse con el ticket bloqueado y todavía visible.
 */
export async function updateTicketSla(
  tx: Tx,
  ticket: { id: string; organizationId: string },
  change: {
    status: Status;
    responded?: boolean;
    retarget?: { areaId: string; priority: Priority };
  },
) {
  // FOR UPDATE espera al proceso de avisos, para no perder sus marcas.
  const [clock] = await tx
    .select()
    .from(ticketSla)
    .where(eq(ticketSla.ticketId, ticket.id))
    .for("update");
  if (!clock) return;
  const { status, responded, retarget } = change;
  const targets =
    retarget && (await loadTargets(tx, ticket.organizationId, retarget.areaId, retarget.priority));
  await tx
    .update(ticketSla)
    .set(advanceClock(clock, { status, responded, targets, now: new Date() }))
    .where(eq(ticketSla.ticketId, ticket.id));
}

export function getSlaSettings(orgId: string, userId: string): Promise<SlaSettings> {
  return withTenant(orgId, userId, (tx) => loadSettings(tx, orgId));
}

/** Tiempos de un área y si son propios o los generales. Los ve cualquier miembro. */
export function getAreaTimes(orgId: string, userId: string, areaId: string) {
  return withTenant(orgId, userId, async (tx) => {
    const { enabled } = await loadSettings(tx, orgId);
    const rows = await tx.select().from(slaPolicies).where(eq(slaPolicies.organizationId, orgId));
    const own = rows.filter((r) => r.areaId === areaId);
    return {
      enabled,
      isOwn: own.length > 0,
      times: toTimes(own.length ? own : rows.filter((r) => r.areaId === null)),
    };
  });
}

function toTimes(rows: (typeof slaPolicies.$inferSelect)[]): Times {
  return Object.fromEntries(
    PRIORITIES.map((priority) => {
      const row = rows.find((r) => r.priority === priority);
      return [
        priority,
        {
          responseMinutes: row?.responseMinutes ?? null,
          resolutionMinutes: row?.resolutionMinutes ?? null,
        },
      ];
    }),
  ) as Times;
}

export function getSlaConfiguration(orgId: string, userId: string) {
  return withTenant(orgId, userId, async (tx, role) => {
    assertCan(role, "settings:manage");
    const rows = await tx.select().from(slaPolicies).where(eq(slaPolicies.organizationId, orgId));
    const general = toTimes(rows.filter((r) => r.areaId === null));
    const allAreas = await tx
      .select({ id: areas.id, name: areas.name })
      .from(areas)
      .where(and(eq(areas.organizationId, orgId), eq(areas.isActive, true)))
      .orderBy(asc(areas.name));
    return {
      settings: await loadSettings(tx, orgId),
      general,
      areas: allAreas.map((area) => {
        const own = rows.filter((r) => r.areaId === area.id);
        return { ...area, isOwn: own.length > 0, times: own.length ? toTimes(own) : general };
      }),
      holidays: await tx
        .select({ date: holidays.date, name: holidays.name })
        .from(holidays)
        .where(eq(holidays.organizationId, orgId))
        .orderBy(asc(holidays.date)),
    };
  });
}

export async function saveSlaSettings(orgId: string, userId: string, settings: SlaSettings) {
  await withTenant(orgId, userId, async (tx, role) => {
    assertCan(role, "settings:manage");
    await tx.update(slaSettings).set(settings).where(eq(slaSettings.organizationId, orgId));
  });
}

/** Guarda los tiempos generales (sin área) o los de un área. `null` devuelve el área a los generales. */
export async function saveTimes(
  orgId: string,
  userId: string,
  areaId: string | null,
  times: Times | null,
) {
  await withTenant(orgId, userId, async (tx, role) => {
    assertCan(role, "settings:manage");
    if (areaId) {
      const [area] = await tx
        .select({ id: areas.id })
        .from(areas)
        .where(and(eq(areas.id, areaId), eq(areas.organizationId, orgId)));
      if (!area) throw new UserError("No se encontró el área.");
    }
    if (!times) {
      if (!areaId) throw new UserError("Los tiempos generales no se pueden quitar.");
      await tx
        .delete(slaPolicies)
        .where(and(eq(slaPolicies.organizationId, orgId), eq(slaPolicies.areaId, areaId)));
      return;
    }
    await tx
      .insert(slaPolicies)
      .values(
        PRIORITIES.map((priority) => ({
          organizationId: orgId,
          areaId,
          priority,
          ...times[priority],
        })),
      )
      .onConflictDoUpdate({
        target: [slaPolicies.organizationId, slaPolicies.areaId, slaPolicies.priority],
        set: {
          responseMinutes: sql`excluded.response_minutes`,
          resolutionMinutes: sql`excluded.resolution_minutes`,
        },
      });
  });
}

export async function addHoliday(
  orgId: string,
  userId: string,
  holiday: { date: string; name: string },
) {
  await withTenant(orgId, userId, async (tx, role) => {
    assertCan(role, "settings:manage");
    await tx
      .insert(holidays)
      .values({ ...holiday, organizationId: orgId })
      .onConflictDoUpdate({
        target: [holidays.organizationId, holidays.date],
        set: { name: holiday.name },
      });
  });
}

export async function removeHoliday(orgId: string, userId: string, date: string) {
  await withTenant(orgId, userId, async (tx, role) => {
    assertCan(role, "settings:manage");
    await tx
      .delete(holidays)
      .where(and(eq(holidays.organizationId, orgId), eq(holidays.date, date)));
  });
}
