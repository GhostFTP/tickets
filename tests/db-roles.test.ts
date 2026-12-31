import { Client } from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";

if (!process.env.TEST_DATABASE_URL || !process.env.TEST_MIGRATION_DATABASE_URL) {
  throw new Error('Falta la base de pruebas. Ejecuta "npm run db:setup".');
}

// La separación entre empresas depende de que la app use un rol sin privilegios.
const app = new Client({ connectionString: process.env.TEST_DATABASE_URL });
const owner = new Client({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL });

beforeAll(async () => {
  await app.connect();
  await owner.connect();
});

afterAll(async () => {
  await owner.query("drop table if exists rls_probe");
  await Promise.allSettled([app.end(), owner.end()]);
});

test("la app no es superusuario ni puede saltarse RLS", async () => {
  const { rows } = await app.query(
    "select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb from pg_roles where rolname = current_user",
  );
  expect(rows).toEqual([
    { rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false },
  ]);
});

test("la app no puede crear tablas", async () => {
  await expect(app.query("create table no_permitida (id int)")).rejects.toMatchObject({
    code: "42501",
  });
});

test("RLS filtra las filas para la app", async () => {
  await owner.query("drop table if exists rls_probe");
  await owner.query("create table rls_probe (org int)");
  await owner.query("insert into rls_probe values (1), (2)");
  await owner.query("alter table rls_probe enable row level security");
  await owner.query("create policy solo_uno on rls_probe using (org = 1)");

  expect((await app.query("select org from rls_probe")).rows).toEqual([{ org: 1 }]);
  await expect(app.query("insert into rls_probe values (2)")).rejects.toMatchObject({
    code: "42501",
  });
});
