import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    // Solo los nombres: los valores pueden contener contraseñas.
    const names = result.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(
      `Variables de entorno faltantes o inválidas: ${names}. Ejecuta "npm run db:setup".`,
    );
  }
  return result.data;
}
