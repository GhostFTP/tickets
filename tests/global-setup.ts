import { migrateDatabase } from "../scripts/lib/migrate.mjs";

export default function setup() {
  return migrateDatabase(process.env.TEST_MIGRATION_DATABASE_URL!);
}
