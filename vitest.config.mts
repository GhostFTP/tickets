import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

// Las variables ya definidas (por ejemplo, en CI) tienen prioridad sobre el archivo.
const envFile = path.join(import.meta.dirname, ".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);
if (!process.env.TEST_DATABASE_URL || !process.env.TEST_MIGRATION_DATABASE_URL) {
  throw new Error('Falta la base de pruebas. Ejecuta "npm run db:setup".');
}

export default defineConfig({
  resolve: { alias: { "@": path.join(import.meta.dirname, "src") } },
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: "./tests/global-setup.ts",
    // El código de la app usa siempre la base de pruebas, nunca la de desarrollo.
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      BETTER_AUTH_SECRET: "secreto-solo-para-pruebas-0123456789",
      BETTER_AUTH_URL: "http://localhost:3123",
      STORAGE_DIR: "test-results/storage-unit",
    },
  },
});
