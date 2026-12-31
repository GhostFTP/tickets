import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import type { Role } from "@/lib/permissions";

/** Conexión de dueño: prepara datos sin pasar por RLS. */
export const owner = new Pool({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL, max: 2 });

export async function makeUser(options: { platformAdmin?: boolean } = {}) {
  const email = `${randomUUID()}@prueba.test`;
  const { rows } = await owner.query("insert into users (name, email) values ('Prueba', $1) returning id", [email]);
  const id: string = rows[0].id;
  if (options.platformAdmin) await owner.query("insert into platform_admins (user_id) values ($1)", [id]);
  return { id, email };
}

export async function makeOrg() {
  const slug = `t-${randomUUID().slice(0, 18)}`;
  const { rows } = await owner.query("insert into organizations (name, slug) values ($1, $1) returning id", [slug]);
  return { id: rows[0].id as string, slug };
}

export async function addMember(orgId: string, role: Role) {
  const user = await makeUser();
  await owner.query("insert into memberships (organization_id, user_id, role) values ($1, $2, $3)", [orgId, user.id, role]);
  return user;
}

export const tokenOf = (link: string) => link.split("/").at(-1)!;
