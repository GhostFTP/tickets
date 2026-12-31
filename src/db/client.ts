import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { parseEnv } from "@/lib/env";
import * as schema from "./schema";

function createDb() {
  const pool = new Pool({
    connectionString: parseEnv(process.env).DATABASE_URL,
    connectionTimeoutMillis: 5000,
  });
  // Sin este manejador, una conexión inactiva que se corta detiene el proceso.
  pool.on("error", (error) => console.error("Conexión inactiva perdida:", error.message));
  return drizzle({ client: pool, schema });
}

export type Db = ReturnType<typeof createDb>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// En desarrollo los módulos se recargan; guardarlo aquí evita abrir un pool por recarga.
const globalForDb = globalThis as unknown as { db?: Db };

export function getDb() {
  return (globalForDb.db ??= createDb());
}
