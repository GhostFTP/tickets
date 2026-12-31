// Crea dos empresas de ejemplo en la base de desarrollo. Repetirlo solo cambia la contraseña.
import { randomBytes } from "node:crypto";
import pg from "pg";
import { createDemoCompany } from "./lib/demo";

const COMPANIES = [
  { name: "Grupo Norte (ejemplo)", slug: "demo-norte", tickets: 180, seed: 7 },
  { name: "Clínica Sur (ejemplo)", slug: "demo-sur", tickets: 70, seed: 21 },
];

async function main() {
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error('Falta la conexión. Ejecuta "npm run db:setup".');
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
    throw new Error("Los datos de ejemplo solo se crean en una base local.");
  }
  const password = randomBytes(9).toString("base64url");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    for (const company of COMPANIES) {
      const { created, emails } = await createDemoCompany(client, { ...company, password });
      console.log(`\n${company.name}: ${created ? "creada" : "ya existía; se cambió la contraseña"}`);
      for (const email of emails) console.log(`  ${email}`);
    }
    console.log(`\nContraseña de todas estas cuentas: ${password}`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(`No se pudo completar: ${error.message}`);
  process.exitCode = 1;
});
