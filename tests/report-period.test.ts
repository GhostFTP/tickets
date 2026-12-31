import { expect, test } from "vitest";
import { daysIn, lastDays, resolvePeriod, todayIn, unitFor } from "@/modules/reports/period";

const today = "2026-12-30";

test("periodo pedido: valores iniciales, orden, futuro y máximo", () => {
  expect(resolvePeriod({}, today)).toEqual({ from: "2026-12-01", to: today });
  expect(resolvePeriod({ from: "2026-12-10", to: "2026-12-05" }, today)).toEqual({ from: "2026-12-05", to: "2026-12-10" });
  expect(resolvePeriod({ from: "2026-12-10", to: "2030-01-01" }, today)).toEqual({ from: "2026-12-10", to: today });
  expect(resolvePeriod({ from: "2029-01-01", to: "2030-01-01" }, today)).toEqual({ from: today, to: today });
  expect(resolvePeriod({ to: "2026-03-01" }, today)).toEqual({ from: "2026-01-31", to: "2026-03-01" });
  expect(daysIn(resolvePeriod({ from: "2000-01-01" }, today))).toBe(366);
});

test("agrupa por día, semana o mes según la duración", () => {
  expect([7, 31, 90, 365].map((d) => unitFor(lastDays(d, today)))).toEqual(["day", "day", "week", "month"]);
});

test("hoy depende de la zona horaria", () => {
  const now = new Date("2026-12-31T03:00:00Z");
  expect(todayIn("America/Mexico_City", now)).toBe("2026-12-30");
  expect(todayIn("UTC", now)).toBe("2026-12-31");
});
