import { defineConfig } from "drizzle-kit";

// Solo para `npm run db:generate`; las migraciones se aplican con `npm run db:migrate`.
export default defineConfig({ dialect: "postgresql", schema: "./src/db/schema/index.ts", out: "./drizzle" });
