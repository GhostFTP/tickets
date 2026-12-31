import { expect, test } from "vitest";
import { canAssign, nextStatuses, STATUSES } from "@/modules/tickets/rules";

test("un ticket cerrado o rechazado no cambia de estado", () => {
  for (const status of ["closed", "rejected"] as const) {
    expect([...nextStatuses(status, true), ...nextStatuses(status, false)]).toEqual([]);
  }
});

test("el solicitante solo cierra o reabre un ticket resuelto", () => {
  for (const status of STATUSES) {
    expect(nextStatuses(status, false)).toEqual(status === "resolved" ? ["in_progress", "closed"] : []);
  }
});

test.each([
  // miembro, asigna a otros, asignado a, nuevo, permitido
  [true, false, null, "yo", true],
  [true, false, "otro", "yo", false],
  [true, false, null, "otro", false],
  [true, false, "yo", null, true],
  [true, false, "otro", null, false],
  [false, false, null, "yo", false],
  [true, true, "otro", "yo", true],
  [false, true, "yo", null, true],
])("miembro=%s responsable=%s de %s a %s: %s", (isMember, canAssignOthers, assigneeId, next, allowed) => {
  expect(canAssign({ userId: "yo", assigneeId, isMember, canAssignOthers }, next)).toBe(allowed);
});
