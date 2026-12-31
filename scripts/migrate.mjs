// Aplica las migraciones pendientes a la base de desarrollo y a la de pruebas.
import { migrateDatabase } from "./lib/migrate.mjs";

for (const name of ["MIGRATION_DATABASE_URL", "TEST_MIGRATION_DATABASE_URL"]) {
  const url = process.env[name];
  if (!url) continue;
  await migrateDatabase(url);
  console.log(`Migraciones al día: ${new URL(url).pathname.slice(1)}`);
}
