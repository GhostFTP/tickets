/** Drizzle envuelve el error de PostgreSQL en `cause`. */
export function isUniqueViolation(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined;
  return (cause as { code?: string } | undefined)?.code === "23505";
}
