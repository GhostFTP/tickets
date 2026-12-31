import { sql } from "drizzle-orm";
import { UserError } from "@/lib/errors";
import type { Role } from "@/lib/permissions";
import { getDb, type Tx } from "./client";

// `true` en set_config limita el valor a la transacción: la conexión vuelve limpia al pool.

/** Transacción a nombre de una persona, sin empresa: listar sus empresas, plataforma, invitaciones. */
export function withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return getDb().transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.user_id', ${userId}, true), set_config('app.org_id', '', true)`,
    );
    return fn(tx);
  });
}

/** Transacción dentro de una empresa. Falla si la persona no es miembro activo. */
export function withTenant<T>(
  orgId: string,
  userId: string,
  fn: (tx: Tx, role: Role) => Promise<T>,
): Promise<T> {
  return getDb().transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.user_id', ${userId}, true), set_config('app.org_id', ${orgId}, true)`,
    );
    const { rows } = await tx.execute<{ role: Role | null }>(sql`select current_org_role() as role`);
    const role = rows[0]?.role;
    if (!role) throw new UserError("No tienes acceso a esta empresa.");
    return fn(tx, role);
  });
}
