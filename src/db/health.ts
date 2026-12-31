import { sql } from "drizzle-orm";
import { getDb } from "./client";

export async function isDatabaseReady(): Promise<boolean> {
  try {
    await getDb().execute(sql`select 1`);
    return true;
  } catch (error) {
    console.error("La base de datos no está disponible:", error);
    return false;
  }
}
