import { sql } from "drizzle-orm";
import { beforeAll, expect, test } from "vitest";
import { getDb } from "@/db/client";
import { withTenant, withUser } from "@/db/tenant";
import { addMember, makeOrg, makeUser, owner } from "./helpers";

let a: { id: string; slug: string };
let b: { id: string; slug: string };
let adminA: { id: string };
let adminB: { id: string };

beforeAll(async () => {
  [a, b] = [await makeOrg(), await makeOrg()];
  [adminA, adminB] = [await addMember(a.id, "admin"), await addMember(b.id, "admin")];
  for (const [org, admin] of [[a, adminA], [b, adminB]] as const) {
    await owner.query(
      "insert into invitations (organization_id, email, role, token_hash, invited_by, expires_at) values ($1, 'x@prueba.test', 'agent', $2, $3, now() + interval '1 day')",
      [org.id, org.id, admin.id],
    );
    await owner.query(
      "insert into area_members (organization_id, area_id, user_id) select organization_id, id, $2 from areas where organization_id = $1",
      [org.id, admin.id],
    );
    const { rows } = await owner.query(
      "insert into tickets (organization_id, area_id, category_id, title, description, requester_id) select organization_id, area_id, id, 'Prueba', 'Prueba', $2 from categories where organization_id = $1 and requires_approval limit 1 returning id",
      [org.id, admin.id],
    );
    await owner.query(
      "insert into comments (organization_id, ticket_id, author_id, body) values ($1, $2, $3, 'Prueba')",
      [org.id, rows[0].id, admin.id],
    );
    await owner.query(
      "insert into approvals (organization_id, ticket_id, decided_by, decision) values ($1, $2, $3, 'approved')",
      [org.id, rows[0].id, admin.id],
    );
    await owner.query("insert into holidays (organization_id, date) values ($1, '2027-01-01')", [org.id]);
    await owner.query("insert into ticket_sla (organization_id, ticket_id, schedule) values ($1, $2, '{}')", [org.id, rows[0].id]);
    await owner.query(
      "insert into attachments (organization_id, ticket_id, uploaded_by, file_name, content_type, size, storage_key) values ($1::uuid, $2, $3, 'a.txt', 'text/plain', 1, $1::uuid::text)",
      [org.id, rows[0].id, admin.id],
    );
  }
});

/** Incluye sola a cualquier tabla futura con organization_id. */
async function tenantTables(): Promise<string[]> {
  const { rows } = await owner.query(
    "select table_name from information_schema.columns where table_schema = 'public' and column_name = 'organization_id' order by 1",
  );
  return rows.map((r) => r.table_name);
}

const denied = { cause: { code: "42501" } };

test("todas las tablas que no son de acceso tienen RLS", async () => {
  const { rows } = await owner.query(
    `select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
     and not relrowsecurity and relname <> 'rls_probe' order by 1`,
  );
  expect(rows.map((r) => r.relname)).toEqual(["accounts", "rate_limits", "sessions", "users", "verifications"]);
});

test("sin persona ni empresa fijadas no se ve nada", async () => {
  for (const table of ["organizations", "platform_admins", ...(await tenantTables())]) {
    const { rows } = await getDb().execute(sql`select * from ${sql.identifier(table)}`);
    expect(rows, table).toEqual([]);
  }
});

test("una empresa no lee datos de otra, aunque la consulta no filtre", async () => {
  await withTenant(a.id, adminA.id, async (tx) => {
    const orgs = await tx.execute<{ id: string }>(sql`select id from organizations`);
    expect(orgs.rows.map((r) => r.id)).toEqual([a.id]);
    for (const table of await tenantTables()) {
      const { rows } = await tx.execute<{ organization_id: string }>(
        sql`select organization_id from ${sql.identifier(table)}`,
      );
      expect(rows.length, table).toBeGreaterThan(0);
      expect(rows.every((r) => r.organization_id === a.id), table).toBe(true);
    }
  });
});

test("una empresa no modifica datos de otra", async () => {
  await withTenant(a.id, adminA.id, async (tx) => {
    const m = await tx.execute(sql`update memberships set role = 'requester' where organization_id = ${b.id}`);
    const i = await tx.execute(sql`update invitations set revoked_at = now() where organization_id = ${b.id}`);
    const t = await tx.execute(sql`update tickets set status = 'closed' where organization_id = ${b.id}`);
    expect([m.rowCount, i.rowCount, t.rowCount]).toEqual([0, 0, 0]);
  });
});

test("una empresa no inserta invitaciones en otra", async () => {
  await expect(
    withTenant(a.id, adminA.id, (tx) =>
      tx.execute(sql`insert into invitations (organization_id, email, role, token_hash, invited_by, expires_at)
        values (${b.id}, 'y@prueba.test', 'admin', 'robo', ${adminA.id}, now())`),
    ),
  ).rejects.toMatchObject(denied);
});

test("fijar una empresa ajena no da acceso", async () => {
  await expect(withTenant(b.id, adminA.id, async () => "dentro")).rejects.toThrow(/acceso/);
});

test("la app no puede agregarse miembros ni nombrar super admins", async () => {
  for (const query of [
    sql`insert into memberships (organization_id, user_id, role) values (${b.id}, ${adminA.id}, 'admin')`,
    sql`insert into platform_admins (user_id) values (${adminA.id})`,
    sql`delete from organizations`,
  ]) {
    await expect(withUser(adminA.id, (tx) => tx.execute(query))).rejects.toMatchObject(denied);
  }
});

test("la app no puede leer los correos por enviar", async () => {
  await expect(withTenant(a.id, adminA.id, (tx) => tx.execute(sql`select * from email_outbox`))).rejects.toMatchObject(denied);
});

test("el super admin no ve a los miembros de las empresas", async () => {
  const root = await makeUser({ platformAdmin: true });
  await withUser(root.id, async (tx) => {
    expect((await tx.execute(sql`select * from memberships`)).rows).toEqual([]);
    expect((await tx.execute(sql`select * from invitations where role <> 'admin'`)).rows).toEqual([]);
  });
});

test("el contexto no pasa a la siguiente consulta de la misma conexión", async () => {
  await withTenant(a.id, adminA.id, async () => {});
  const results = await Promise.all(
    Array.from({ length: 20 }, () => getDb().execute(sql`select * from memberships`)),
  );
  expect(results.every((r) => r.rows.length === 0)).toBe(true);
});
