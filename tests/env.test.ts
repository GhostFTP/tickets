import { expect, test } from "vitest";
import { parseEnv } from "@/lib/env";

const valid = {
  DATABASE_URL: "postgresql://u:p@127.0.0.1:5432/db",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:3000",
};

test("acepta una configuración completa", () => {
  expect(parseEnv(valid)).toEqual(valid);
});

test("rechaza un secreto corto", () => {
  expect(() => parseEnv({ ...valid, BETTER_AUTH_SECRET: "corto" })).toThrow(/BETTER_AUTH_SECRET/);
});

test("nombra la variable que falta", () => {
  expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
});

test("no revela el valor inválido", () => {
  let message = "";
  try {
    parseEnv({ ...valid, DATABASE_URL: "mysql://u:secreto@h/db" });
  } catch (error) {
    message = String(error);
  }
  expect(message).toContain("DATABASE_URL");
  expect(message).not.toContain("secreto");
});
