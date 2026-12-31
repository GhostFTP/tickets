// Las políticas RLS, los valores iniciales y las alertas están en drizzle/0009_sla_correos_rls.sql.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import type { Schedule } from "@/modules/sla/calendar";
import { areas } from "./areas";
import { organizations } from "./organizations";
import { ticketPriority, tickets } from "./tickets";

const instant = (name: string) => timestamp(name, { withTimezone: true });

export const slaSettings = pgTable(
  "sla_settings",
  {
    organizationId: uuid("organization_id").primaryKey().references(() => organizations.id),
    enabled: boolean("enabled").notNull().default(true),
    timeZone: text("time_zone").notNull().default("America/Mexico_City"),
    /** Atiende las 24 horas todos los días; ignora workDays, opensAt y closesAt. */
    alwaysOpen: boolean("always_open").notNull().default(false),
    /** 1 = lunes … 7 = domingo. */
    workDays: integer("work_days").array().notNull().default(sql`'{1,2,3,4,5}'`),
    /** Minutos desde la medianoche. */
    opensAt: integer("opens_at").notNull().default(540),
    closesAt: integer("closes_at").notNull().default(1080),
    /** Minutos laborales antes del vencimiento en que se avisa. 0 = sin aviso. */
    warnMinutes: integer("warn_minutes").notNull().default(60),
  },
  (t) => [
    check("sla_settings_hours", sql`${t.opensAt} >= 0 and ${t.closesAt} <= 1440 and ${t.opensAt} < ${t.closesAt}`),
    check("sla_settings_days", sql`cardinality(${t.workDays}) > 0 and ${t.workDays} <@ '{1,2,3,4,5,6,7}'::int[]`),
    check("sla_settings_warn", sql`${t.warnMinutes} >= 0`),
  ],
).enableRLS();

export const holidays = pgTable(
  "holidays",
  {
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    date: date("date", { mode: "string" }).notNull(),
    name: text("name").notNull().default(""),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.date] })],
).enableRLS();

// Sin área: tiempos generales. Con área: los reemplazan por completo para esa prioridad.
export const slaPolicies = pgTable(
  "sla_policies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    areaId: uuid("area_id"),
    priority: ticketPriority("priority").notNull(),
    /** Nulo: no se mide. */
    responseMinutes: integer("response_minutes"),
    resolutionMinutes: integer("resolution_minutes"),
  },
  (t) => [
    unique("sla_policies_unique").on(t.organizationId, t.areaId, t.priority).nullsNotDistinct(),
    foreignKey({
      name: "sla_policies_area_fk",
      columns: [t.areaId, t.organizationId],
      foreignColumns: [areas.id, areas.organizationId],
    }),
    check("sla_policies_positive", sql`${t.responseMinutes} > 0 and ${t.resolutionMinutes} > 0`),
  ],
).enableRLS();

// Reloj de cada ticket. Los límites y el horario son una copia: cambiar la configuración
// de la empresa no altera los tickets que ya existen.
export const ticketSla = pgTable(
  "ticket_sla",
  {
    ticketId: uuid("ticket_id").primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    schedule: jsonb("schedule").$type<Schedule>().notNull(),
    responseTarget: integer("response_target"),
    resolutionTarget: integer("resolution_target"),
    /** Segundos laborales acumulados hasta runningSince. */
    usedSeconds: integer("used_seconds").notNull().default(0),
    /** Nulo: en pausa o detenido. */
    runningSince: instant("running_since"),
    responseDueAt: instant("response_due_at"),
    resolutionDueAt: instant("resolution_due_at"),
    warnAt: instant("warn_at"),
    respondedAt: instant("responded_at"),
    responseUsed: integer("response_used"),
    responseAlertedAt: instant("response_alerted_at"),
    warnedAt: instant("warned_at"),
    breachAlertedAt: instant("breach_alerted_at"),
  },
  (t) => [
    foreignKey({
      name: "ticket_sla_ticket_fk",
      columns: [t.ticketId, t.organizationId],
      foreignColumns: [tickets.id, tickets.organizationId],
    }),
    index("ticket_sla_running_idx").on(t.resolutionDueAt).where(sql`${t.runningSince} is not null`),
  ],
).enableRLS();
