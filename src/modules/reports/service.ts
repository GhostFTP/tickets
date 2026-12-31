import { and, asc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { areaMembers, areas, slaSettings, tickets, ticketSla, users } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import type { Role } from "@/lib/permissions";
import { OPEN_STATUSES, type Status } from "@/modules/tickets/rules";
import { isOverdue } from "@/modules/tickets/service";
import { unitFor, type Period, type Unit } from "./period";

export type Figures = {
  /** Creados en el periodo. */
  created: number;
  /** Resueltos en el periodo y que no se reabrieron. */
  resolved: number;
  /** Abiertos en este momento, sin importar el periodo. */
  open: number;
  overdue: number;
  /** De los resueltos: cuántos tenían límite, y cuántos lo cumplieron. */
  withTarget: number;
  onTime: number;
  withResponseTarget: number;
  respondedOnTime: number;
  /** Mediana, en segundos: laborales si la empresa mide tiempos; si no, naturales. */
  medianSeconds: number | null;
};

export type Report = {
  measuresSla: boolean;
  total: Figures;
  byArea: (Figures & { id: string; name: string })[];
  /** `id` nulo: sin asignar. */
  byAgent: (Figures & { id: string | null; name: string | null })[];
  openByStatus: { status: Status; count: number }[];
  unit: Unit;
  trend: { start: string; created: number; resolved: number }[];
};

/**
 * Áreas de las que la persona ve reportes: las que tiene a su cargo y, si es administrador,
 * las no confidenciales. Atender un área no basta.
 */
async function loadReportAreas(tx: Tx, orgId: string, userId: string, role: Role) {
  const rows = await tx
    .select({
      id: areas.id,
      name: areas.name,
      isConfidential: areas.isConfidential,
      isManager: areaMembers.isManager,
    })
    .from(areas)
    .leftJoin(areaMembers, and(eq(areaMembers.areaId, areas.id), eq(areaMembers.userId, userId)))
    .where(eq(areas.organizationId, orgId))
    .orderBy(asc(areas.name));
  const allowed = (a: (typeof rows)[number]) =>
    a.isManager === true || (role === "admin" && !a.isConfidential);
  return {
    areas: rows.filter(allowed).map(({ id, name }) => ({ id, name })),
    /** Solo se le explican a un administrador, que esperaría verlas. */
    excluded: role === "admin" ? rows.filter((a) => !allowed(a)).map((a) => a.name) : [],
  };
}

export function listReportAreas(orgId: string, userId: string) {
  return withTenant(orgId, userId, (tx, role) => loadReportAreas(tx, orgId, userId, role));
}

/** `null` si la persona no tiene reportes, o no del área pedida. */
export function getReport(
  orgId: string,
  userId: string,
  { from, to, areaId }: Period & { areaId?: string },
): Promise<Report | null> {
  return withTenant(orgId, userId, async (tx, role) => {
    const visible = (await loadReportAreas(tx, orgId, userId, role)).areas;
    const selected = areaId ? visible.filter((a) => a.id === areaId) : visible;
    if (!selected.length) return null;

    const [{ enabled, timeZone }] = await tx
      .select({ enabled: slaSettings.enabled, timeZone: slaSettings.timeZone })
      .from(slaSettings)
      .where(eq(slaSettings.organizationId, orgId));

    const inScope = and(
      eq(tickets.organizationId, orgId),
      inArray(
        tickets.areaId,
        selected.map((a) => a.id),
      ),
    );
    const start = sql`(${from}::date::timestamp at time zone ${timeZone})`;
    const end = sql`((${to}::date + 1)::timestamp at time zone ${timeZone})`;
    const isCreated = sql`(${tickets.createdAt} >= ${start} and ${tickets.createdAt} < ${end})`;
    const isResolved = sql`(${tickets.resolvedAt} >= ${start} and ${tickets.resolvedAt} < ${end})`;
    const isOpen = inArray(tickets.status, OPEN_STATUSES);

    const count = (condition: SQL | undefined) =>
      sql<number>`(count(*) filter (where ${condition}))::int`;
    const hasTarget = and(isResolved, sql`${ticketSla.resolutionTarget} is not null`);
    const hasResponseTarget = and(isResolved, sql`${ticketSla.responseTarget} is not null`);
    const duration = enabled
      ? sql`${ticketSla.usedSeconds}`
      : sql`extract(epoch from ${tickets.resolvedAt} - ${tickets.createdAt})`;
    const figures = {
      created: count(isCreated),
      resolved: count(isResolved),
      open: count(isOpen),
      overdue: count(isOverdue),
      withTarget: count(hasTarget),
      onTime: count(and(hasTarget, sql`${ticketSla.usedSeconds} <= ${ticketSla.resolutionTarget}`)),
      withResponseTarget: count(hasResponseTarget),
      respondedOnTime: count(
        and(hasResponseTarget, sql`${ticketSla.responseUsed} <= ${ticketSla.responseTarget}`),
      ),
      medianSeconds: sql<
        number | null
      >`(percentile_cont(0.5) within group (order by ${duration}) filter (where ${isResolved}))::float8`,
    };
    // Con la medición desactivada no se enlaza ningún reloj, así que esas cifras quedan en cero.
    const ownClock = and(eq(ticketSla.ticketId, tickets.id), sql`${enabled}::boolean`);
    // Fuera del periodo solo cuentan los abiertos.
    const relevant = and(inScope, or(isCreated, isResolved, isOpen));

    const [total] = await tx
      .select(figures)
      .from(tickets)
      .leftJoin(ticketSla, ownClock)
      .where(relevant);
    const areaRows = await tx
      .select({ id: tickets.areaId, ...figures })
      .from(tickets)
      .leftJoin(ticketSla, ownClock)
      .where(relevant)
      .groupBy(tickets.areaId);
    const byAgent = await tx
      .select({ id: tickets.assigneeId, name: users.name, ...figures })
      .from(tickets)
      .leftJoin(ticketSla, ownClock)
      .leftJoin(users, eq(users.id, tickets.assigneeId))
      .where(and(inScope, or(isResolved, isOpen)))
      .groupBy(tickets.assigneeId, users.name)
      .orderBy(sql`${users.name} nulls last`);
    const statusRows = await tx
      .select({ status: tickets.status, count: sql<number>`count(*)::int` })
      .from(tickets)
      .where(and(inScope, isOpen))
      .groupBy(tickets.status);

    const unit = unitFor({ from, to });
    const { rows: trend } = await tx.execute<Report["trend"][number]>(sql`
      with changes as (
        select date_trunc(${unit}, ${tickets.createdAt} at time zone ${timeZone}) as start, 1 as created, 0 as resolved
        from ${tickets} where ${inScope} and ${isCreated}
        union all
        select date_trunc(${unit}, ${tickets.resolvedAt} at time zone ${timeZone}), 0, 1
        from ${tickets} where ${inScope} and ${isResolved}
      )
      select to_char(greatest(b.start, ${from}::date::timestamp), 'YYYY-MM-DD') as start,
        coalesce(sum(c.created), 0)::int as created, coalesce(sum(c.resolved), 0)::int as resolved
      from generate_series(date_trunc(${unit}, ${from}::date::timestamp), ${to}::date::timestamp,
        ('1 ' || ${unit})::interval) as b(start)
      left join changes c on c.start = b.start
      group by b.start order by b.start`);

    return {
      measuresSla: enabled,
      total,
      byArea: selected.flatMap((area) => {
        const row = areaRows.find((r) => r.id === area.id);
        return row ? [{ ...row, name: area.name }] : [];
      }),
      byAgent,
      openByStatus: OPEN_STATUSES.map((status) => ({
        status,
        count: statusRows.find((r) => r.status === status)?.count ?? 0,
      })),
      unit,
      trend,
    };
  });
}
