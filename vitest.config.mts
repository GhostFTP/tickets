import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

// Las variables ya definidas (por ejemplo, en CI) tienen prioridad sobre el archivo.
const envFile = path.join(import.meta.dirname, ".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig({
  resolve: { alias: { "@": path.join(import.meta.dirname, "src") } },
  test: { include: ["tests/**/*.test.ts"] },
});
