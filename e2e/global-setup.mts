import { createPlatformAdmin } from "../scripts/lib/admin.mjs";
import { migrateDatabase } from "../scripts/lib/migrate.mjs";

export const ROOT = { email: "root@prueba.test", name: "Super Admin", password: "clave-de-prueba" };

export default async function setup() {
  const url = process.env.TEST_MIGRATION_DATABASE_URL!;
  await migrateDatabase(url);
  await createPlatformAdmin(url, ROOT);
}
