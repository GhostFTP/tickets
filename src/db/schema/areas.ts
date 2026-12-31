// Las políticas RLS, los permisos y las áreas iniciales están en drizzle/0003_areas_rls.sql.
import { sql } from "drizzle-orm";
import {
  boolean,
  foreignKey,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { memberships, organizations } from "./organizations";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const areas = pgTable(
  "areas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    isConfidential: boolean("is_confidential").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("areas_name_unique").on(t.organizationId, sql`lower(${t.name})`),
    // Destino de las llaves compuestas: impiden enlazar filas de empresas distintas.
    unique("areas_id_org_unique").on(t.id, t.organizationId),
  ],
).enableRLS();

export const areaMembers = pgTable(
  "area_members",
  {
    organizationId: uuid("organization_id").notNull(),
    areaId: uuid("area_id").notNull(),
    userId: uuid("user_id").notNull(),
    isManager: boolean("is_manager").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.areaId, t.userId] }),
    foreignKey({
      name: "area_members_area_fk",
      columns: [t.areaId, t.organizationId],
      foreignColumns: [areas.id, areas.organizationId],
    }),
    foreignKey({
      name: "area_members_membership_fk",
      columns: [t.organizationId, t.userId],
      foreignColumns: [memberships.organizationId, memberships.userId],
    }),
    index("area_members_org_user_idx").on(t.organizationId, t.userId),
  ],
).enableRLS();

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").notNull(),
    areaId: uuid("area_id").notNull(),
    name: text("name").notNull(),
    requiresApproval: boolean("requires_approval").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("categories_name_unique").on(t.areaId, sql`lower(${t.name})`),
    // Un ticket apuntará a (categoría, área, empresa) y las tres deberán coincidir.
    unique("categories_id_area_org_unique").on(t.id, t.areaId, t.organizationId),
    foreignKey({
      name: "categories_area_fk",
      columns: [t.areaId, t.organizationId],
      foreignColumns: [areas.id, areas.organizationId],
    }),
    index("categories_org_idx").on(t.organizationId),
  ],
).enableRLS();
