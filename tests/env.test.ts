import { expect, test } from "vitest";
import { parseEnv } from "@/lib/env";

test("acepta una conexión de PostgreSQL", () => {
  const DATABASE_URL = "postgresql://u:p@127.0.0.1:5432/db";
  expect(parseEnv({ DATABASE_URL })).toEqual({ DATABASE_URL });
});

test("nombra la variable que falta", () => {
  expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
});

test("no revela el valor inválido", () => {
  let message = "";
  try {
    parseEnv({ DATABASE_URL: "mysql://u:secreto@h/db" });
  } catch (error) {
    message = String(error);
  }
  expect(message).toContain("DATABASE_URL");
  expect(message).not.toContain("secreto");
});
