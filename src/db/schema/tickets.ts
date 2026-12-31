// Las políticas RLS, los permisos, el folio y el historial están en drizzle/0005_tickets_rls.sql.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { categories } from "./areas";
import { memberships } from "./organizations";

const date = (name: string) => timestamp(name, { withTimezone: true });

// pending_approval y rejected se usarán con las aprobaciones (etapa 4).
export const ticketStatus = pgEnum("ticket_status", [
  "pending_approval",
  "new",
  "in_progress",
  "waiting",
  "resolved",
  "closed",
  "rejected",
]);
// El orden importa: ordenar por prioridad usa el del tipo.
export const ticketPriority = pgEnum("ticket_priority", ["low", "normal", "high", "urgent"]);

export const tickets = pgTable(
  "tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").notNull(),
    // Lo asigna un trigger; el valor inicial solo permite omitirlo al insertar.
    number: integer("number").notNull().default(0),
    areaId: uuid("area_id").notNull(),
    categoryId: uuid("category_id").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    priority: ticketPriority("priority").notNull().default("normal"),
    status: ticketStatus("status").notNull().default("new"),
    requesterId: uuid("requester_id").notNull(),
    assigneeId: uuid("assignee_id"),
    createdAt: date("created_at").notNull().defaultNow(),
    updatedAt: date("updated_at").notNull().defaultNow(),
    resolvedAt: date("resolved_at"),
    closedAt: date("closed_at"),
  },
  (t) => [
    unique("tickets_org_number_unique").on(t.organizationId, t.number),
    unique("tickets_id_org_unique").on(t.id, t.organizationId),
    foreignKey({
      name: "tickets_category_fk",
      columns: [t.categoryId, t.areaId, t.organizationId],
      foreignColumns: [categories.id, categories.areaId, categories.organizationId],
    }),
    foreignKey({
      name: "tickets_requester_fk",
      columns: [t.organizationId, t.requesterId],
      foreignColumns: [memberships.organizationId, memberships.userId],
    }),
    foreignKey({
      name: "tickets_assignee_fk",
      columns: [t.organizationId, t.assigneeId],
      foreignColumns: [memberships.organizationId, memberships.userId],
    }),
    index("tickets_area_status_idx").on(t.areaId, t.status),
    index("tickets_requester_idx").on(t.organizationId, t.requesterId),
    index("tickets_assignee_idx").on(t.organizationId, t.assigneeId),
  ],
).enableRLS();

export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").notNull(),
    ticketId: uuid("ticket_id").notNull(),
    authorId: uuid("author_id").notNull(),
    body: text("body").notNull(),
    isInternal: boolean("is_internal").notNull().default(false),
    createdAt: date("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "comments_ticket_fk",
      columns: [t.ticketId, t.organizationId],
      foreignColumns: [tickets.id, tickets.organizationId],
    }),
    foreignKey({
      name: "comments_author_fk",
      columns: [t.organizationId, t.authorId],
      foreignColumns: [memberships.organizationId, memberships.userId],
    }),
    index("comments_ticket_idx").on(t.ticketId, t.createdAt),
  ],
).enableRLS();

// Lo escribe un trigger. La app solo puede leerlo, así que el historial no se altera.
export const ticketEvents = pgTable(
  "ticket_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").notNull(),
    ticketId: uuid("ticket_id").notNull(),
    // Nulo cuando el cambio no lo hizo una persona.
    actorId: uuid("actor_id"),
    type: text("type", { enum: ["created", "status", "priority", "assignee"] }).notNull(),
    fromValue: text("from_value"),
    toValue: text("to_value"),
    createdAt: date("created_at").notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    foreignKey({
      name: "ticket_events_ticket_fk",
      columns: [t.ticketId, t.organizationId],
      foreignColumns: [tickets.id, tickets.organizationId],
    }),
    index("ticket_events_ticket_idx").on(t.ticketId, t.createdAt),
    check("ticket_events_type", sql`${t.type} in ('created', 'status', 'priority', 'assignee')`),
  ],
).enableRLS();
