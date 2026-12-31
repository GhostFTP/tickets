import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const baseURL = "http://localhost:3123";

// Usa la compilación de producción contra la base de pruebas: ejecuta antes `npm run build`.
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.mts",
  globalSetup: "./e2e/global-setup.mts",
  workers: 1,
  use: { baseURL, ...devices["Desktop Chrome"], trace: "retain-on-failure" },
  webServer: {
    command: "npx next start -p 3123",
    url: `${baseURL}/entrar`,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      BETTER_AUTH_SECRET: "secreto-solo-para-pruebas-0123456789",
      BETTER_AUTH_URL: baseURL,
    },
  },
});
