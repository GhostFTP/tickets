import { hashPassword } from "better-auth/crypto";
import pg from "pg";

/**
 * Da acceso de super admin. Si la cuenta existe, cambia su contraseña y cierra sus sesiones.
 * Usa la conexión de migraciones porque la app no puede escribir en platform_admins.
 */
export async function createPlatformAdmin(connectionString, { email, name, password }) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const hash = await hashPassword(password);
    await client.query("begin");
    const { rows } = await client.query(
      `insert into users (email, name) values ($1, $2)
       on conflict (email) do update set updated_at = now() returning id`,
      [email.trim().toLowerCase(), name.trim()],
    );
    const id = rows[0].id;
    const updated = await client.query(
      "update accounts set password = $2, updated_at = now() where user_id = $1 and provider_id = 'credential'",
      [id, hash],
    );
    if (!updated.rowCount) {
      await client.query(
        "insert into accounts (user_id, account_id, provider_id, password) values ($1::uuid, $1::uuid::text, 'credential', $2)",
        [id, hash],
      );
    }
    await client.query("delete from sessions where user_id = $1", [id]);
    await client.query("insert into platform_admins (user_id) values ($1) on conflict do nothing", [id]);
    await client.query("commit");
  } finally {
    await client.end();
  }
}
