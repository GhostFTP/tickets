import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDb } from "@/db/client";
import { accounts, rateLimits, sessions, users, verifications } from "@/db/schema";
import { parseEnv } from "./env";



function createAuth() {
  const env = parseEnv(process.env);
  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    telemetry: { enabled: false },
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification: verifications,
        rateLimit: rateLimits,
      },
    }),
    advanced: { database: { generateId: "uuid" } },
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    // No hay registro público: solo el servidor crea cuentas, tras validar una invitación.
    // Better Auth cierra la ruta HTTP, pero auth.api.signUpEmail sigue disponible.
    disabledPaths: ["/sign-up/email"],
    // En la base para que el límite sea común a todos los procesos. Activo en producción.
    rateLimit: { storage: "database" },
    plugins: [nextCookies()],
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

// Se crea al primer uso para que `next build` no necesite las variables de entorno.
export function getAuth() {
  return (auth ??= createAuth());
}
