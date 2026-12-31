import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const baseURL = "http://localhost:3123";

// Usa la compilación de producción contra la base de pruebas: ejecuta antes `npm run build`.
export default defineConfig({
  testDir: "./e2e",
  projects: [
    { name: "flujos", testMatch: "**/*.spec.mts", testIgnore: "**/login-limit.spec.mts" },
    // Al final: agota los intentos de inicio de sesión y bloquearía a las demás.
    { name: "limite", testMatch: "**/login-limit.spec.mts", dependencies: ["flujos"] },
  ],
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
      STORAGE_DIR: path.join(tmpdir(), "tickets-e2e-storage"),
    },
  },
});
