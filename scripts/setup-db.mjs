// Crea los roles y las bases de datos locales, y guarda las conexiones en .env.local.
// Se puede repetir: no borra datos, solo renueva las contraseñas de los dos roles.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import pg from "pg";

const OWNER = "tickets_owner";
const APP = "tickets_app";
const DATABASES = { dev: "tickets_dev", test: "tickets_test" };

const host = process.env.PGHOST ?? "127.0.0.1";
const port = Number(process.env.PGPORT ?? 5432);
const user = process.env.PGUSER ?? "postgres";
const envFile = path.join(import.meta.dirname, "..", ".env.local");

function askHidden(question) {
  if (!process.stdin.isTTY) {
    throw new Error("Ejecuta este comando en una terminal normal para escribir la contraseña.");
  }
  process.stdout.write(question);
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const rl = createInterface({ input: process.stdin, output: silent, terminal: true });
  return new Promise((resolve, reject) => {
    rl.on("SIGINT", () => {
      rl.close();
      reject(new Error("Cancelado."));
    });
    rl.question("", (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

async function withClient(config, fn) {
  const client = new pg.Client({ host, port, connectionTimeoutMillis: 5000, ...config });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function ensureRole(client, name, password) {
  const { rowCount } = await client.query("select 1 from pg_roles where rolname = $1", [name]);
  // Las contraseñas son hexadecimales generadas aquí, por eso es seguro interpolarlas.
  await client.query(
    `${rowCount ? "alter" : "create"} role ${name} with login nosuperuser nocreatedb nocreaterole nobypassrls password '${password}'`,
  );
}

async function ensureDatabase(client, name) {
  const { rowCount } = await client.query("select 1 from pg_database where datname = $1", [name]);
  if (!rowCount) {
    await client.query(`create database ${name} owner ${OWNER} encoding 'UTF8' template template0`);
  }
  await client.query(`revoke all on database ${name} from public`);
  await client.query(`grant connect on database ${name} to ${APP}`);
}

function saveEnv(values) {
  const lines = existsSync(envFile) ? readFileSync(envFile, "utf8").split(/\r?\n/) : [];
  const kept = lines.filter((line) => !(line.split("=")[0].trim() in values));
  while (kept.at(-1) === "") kept.pop();
  const added = Object.entries(values).map(([key, value]) => `${key}=${value}`);
  writeFileSync(envFile, [...kept, ...added, ""].join("\n"));
}

async function main() {
  const password =
    process.env.PGPASSWORD ?? (await askHidden(`Contraseña de PostgreSQL para "${user}": `));
  const ownerPassword = randomBytes(24).toString("hex");
  const appPassword = randomBytes(24).toString("hex");

  await withClient({ user, password, database: "postgres" }, async (client) => {
    await ensureRole(client, OWNER, ownerPassword);
    await ensureRole(client, APP, appPassword);
    for (const name of Object.values(DATABASES)) await ensureDatabase(client, name);
  });

  const url = (role, pass, db) => `postgresql://${role}:${pass}@${host}:${port}/${db}`;
  saveEnv({
    DATABASE_URL: url(APP, appPassword, DATABASES.dev),
    MIGRATION_DATABASE_URL: url(OWNER, ownerPassword, DATABASES.dev),
    TEST_DATABASE_URL: url(APP, appPassword, DATABASES.test),
    TEST_MIGRATION_DATABASE_URL: url(OWNER, ownerPassword, DATABASES.test),
  });

  // Las tablas que cree el dueño en el futuro serán utilizables por la app.
  for (const database of Object.values(DATABASES)) {
    await withClient({ user: OWNER, password: ownerPassword, database }, async (client) => {
      await client.query(
        `alter default privileges in schema public grant select, insert, update, delete on tables to ${APP}`,
      );
      await client.query(
        `alter default privileges in schema public grant usage, select on sequences to ${APP}`,
      );
    });
  }

  console.log("Listo: bases tickets_dev y tickets_test creadas; conexiones guardadas en .env.local.");
}

main().catch((error) => {
  const hint = error.code === "28P01" ? "La contraseña de PostgreSQL no es correcta." : error.message;
  console.error(`No se pudo completar: ${hint || error.code}`);
  process.exitCode = 1;
});
