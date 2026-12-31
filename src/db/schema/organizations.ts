// Las políticas RLS y los permisos de estas tablas están en drizzle/0001_rls.sql.
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";

const date = (name: string) => timestamp(name, { withTimezone: true });

export const organizationStatus = pgEnum("organization_status", ["active", "suspended"]);
export const membershipRole = pgEnum("membership_role", ["requester", "agent", "admin"]);
export const membershipStatus = pgEnum("membership_status", ["active", "disabled"]);

// La app solo puede leerla: un super admin se crea con `npm run admin:create`.
export const platformAdmins = pgTable("platform_admins", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  createdAt: date("created_at").notNull().defaultNow(),
}).enableRLS();

export const organizations = pgTable(
  "organizations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    status: organizationStatus("status").notNull().default("active"),
    // Último folio usado. Solo lo cambia el trigger que numera los tickets.
    lastTicketNumber: integer("last_ticket_number").notNull().default(0),
    createdAt: date("created_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "organizations_slug_format",
      sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(${t.slug}) between 3 and 40`,
    ),
  ],
).enableRLS();

export const memberships = pgTable(
  "memberships",
  {
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    userId: uuid("user_id").notNull().references(() => users.id),
    role: membershipRole("role").notNull(),
    status: membershipStatus("status").notNull().default("active"),
    createdAt: date("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.userId] }),
    index("memberships_user_id_idx").on(t.userId),
  ],
).enableRLS();

export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    email: text("email").notNull(),
    role: membershipRole("role").notNull(),
    // Solo se guarda el hash: con una copia de la base no se puede reconstruir el enlace.
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: uuid("invited_by").notNull().references(() => users.id),
    expiresAt: date("expires_at").notNull(),
    acceptedAt: date("accepted_at"),
    revokedAt: date("revoked_at"),
    createdAt: date("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("invitations_one_pending")
      .on(t.organizationId, t.email)
      .where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null`),
    check("invitations_email_lowercase", sql`${t.email} = lower(${t.email})`),
  ],
).enableRLS();
