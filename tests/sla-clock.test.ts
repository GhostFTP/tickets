import { expect, test } from "vitest";
import { addWorkingSeconds, workingSeconds, type Schedule } from "@/modules/sla/calendar";
import { advanceClock, describeClock, startClock } from "@/modules/sla/clock";

const H = 3600;
const mx: Schedule = {
  timeZone: "America/Mexico_City", days: [1, 2, 3, 4, 5], opens: 540, closes: 1080, holidays: [], warnSeconds: H,
};
// México no tiene horario de verano: siempre UTC-6. El 4 de enero de 2027 es lunes.
const at = (local: string) => new Date(`${local}:00-06:00`);
const add = (from: string, hours: number, schedule = mx) => addWorkingSeconds(schedule, at(from), hours * H);

test("dentro del mismo día, y al día siguiente si no alcanza", () => {
  expect(add("2027-01-04T10:00", 4)).toEqual(at("2027-01-04T14:00"));
  expect(add("2027-01-04T16:00", 4)).toEqual(at("2027-01-05T11:00"));
  expect(add("2027-01-04T09:00", 9)).toEqual(at("2027-01-04T18:00"));
});

test("fuera de horario, fin de semana y días festivos no cuentan", () => {
  expect(add("2027-01-04T06:00", 1)).toEqual(at("2027-01-04T10:00"));
  expect(add("2027-01-08T17:00", 2)).toEqual(at("2027-01-11T10:00"));
  expect(add("2027-01-09T12:00", 1)).toEqual(at("2027-01-11T10:00"));
  expect(add("2027-01-08T17:00", 2, { ...mx, holidays: ["2027-01-11"] })).toEqual(at("2027-01-12T10:00"));
  expect(workingSeconds(mx, at("2027-01-08T17:00"), at("2027-01-11T10:00"))).toBe(2 * H);
  expect(workingSeconds(mx, at("2027-01-09T00:00"), at("2027-01-10T23:00"))).toBe(0);
});

test("el día y la fecha son los locales, no los de UTC", () => {
  // Lunes 20:00 en México ya es martes en UTC.
  expect(add("2027-01-04T20:00", 1)).toEqual(at("2027-01-05T10:00"));
  const tokyo = { ...mx, timeZone: "Asia/Tokyo" };
  expect(addWorkingSeconds(tokyo, new Date("2027-01-04T01:00:00Z"), H)).toEqual(new Date("2027-01-04T02:00:00Z"));
  expect(addWorkingSeconds(tokyo, new Date("2027-01-08T10:00:00Z"), H)).toEqual(new Date("2027-01-11T01:00:00Z"));
});

test("24/7, incluso los días de 23 y 25 horas por horario de verano", () => {
  const ny = { ...mx, timeZone: "America/New_York", days: [1, 2, 3, 4, 5, 6, 7], opens: 0, closes: 1440 };
  for (const start of ["2027-03-13T12:00:00Z", "2027-11-06T12:00:00Z", "2027-01-01T00:00:00Z"]) {
    const from = new Date(start);
    expect(addWorkingSeconds(ny, from, 72 * H)).toEqual(new Date(from.getTime() + 72 * H * 1000));
  }
  // 9:00 sigue siendo 9:00 después del cambio de hora.
  const office = { ...mx, timeZone: "America/New_York" };
  expect(addWorkingSeconds(office, new Date("2027-03-12T22:00:00Z"), 2 * H)).toEqual(new Date("2027-03-15T14:00:00Z"));
});

test("sumar y medir son inversos", () => {
  for (const hours of [0.5, 3, 9, 20, 41.25]) {
    const from = at("2027-01-06T13:17");
    expect(workingSeconds(mx, from, addWorkingSeconds(mx, from, hours * H)!)).toBe(hours * H);
  }
});

test("un horario imposible no se queda buscando", () => {
  expect(addWorkingSeconds({ ...mx, days: [] }, at("2027-01-04T10:00"), H)).toBeNull();
});

const targets = { responseTarget: 2 * H, resolutionTarget: 8 * H };

test("la espera del solicitante no consume tiempo", () => {
  let clock = startClock(mx, targets, "new", at("2027-01-04T09:00"));
  expect(clock).toMatchObject({ responseDueAt: at("2027-01-04T11:00"), resolutionDueAt: at("2027-01-04T17:00"), warnAt: at("2027-01-04T16:00") });
  clock = advanceClock(clock, { status: "in_progress", now: at("2027-01-04T10:00"), responded: true });
  expect(clock).toMatchObject({ usedSeconds: H, responseUsed: H, responseDueAt: null, resolutionDueAt: at("2027-01-04T17:00") });
  clock = advanceClock(clock, { status: "waiting", now: at("2027-01-04T12:00") });
  expect(clock).toMatchObject({ usedSeconds: 3 * H, runningSince: null, resolutionDueAt: null });
  expect(describeClock(clock, "waiting", at("2027-01-05T12:00"), mx.timeZone)?.text).toBe("En pausa, quedan 5 h");
  clock = advanceClock(clock, { status: "in_progress", now: at("2027-01-06T09:00") });
  expect(clock.resolutionDueAt).toEqual(at("2027-01-06T14:00"));
  clock = advanceClock(clock, { status: "resolved", now: at("2027-01-06T13:00") });
  expect(describeClock(clock, "resolved", at("2027-01-07T13:00"), mx.timeZone)?.text).toBe("Resuelto a tiempo");
  // Reabierto: conserva lo usado y no cuenta el tiempo que estuvo resuelto.
  clock = advanceClock(clock, { status: "in_progress", now: at("2027-01-08T09:00") });
  expect(clock).toMatchObject({ usedSeconds: 7 * H, resolutionDueAt: at("2027-01-08T10:00") });
  clock = advanceClock(clock, { status: "resolved", now: at("2027-01-08T11:00") });
  expect(describeClock(clock, "closed", at("2027-01-09T13:00"), mx.timeZone)?.text).toBe("Resuelto fuera de tiempo");
});

test("esperar aprobación no consume tiempo", () => {
  let clock = startClock(mx, targets, "pending_approval", at("2027-01-04T09:00"));
  expect(clock).toMatchObject({ runningSince: null, resolutionDueAt: null });
  clock = advanceClock(clock, { status: "new", now: at("2027-01-06T09:00") });
  expect(clock).toMatchObject({ usedSeconds: 0, resolutionDueAt: at("2027-01-06T17:00") });
});

test("cambiar la prioridad recalcula con el tiempo ya usado y vuelve a avisar", () => {
  let clock = startClock(mx, targets, "in_progress", at("2027-01-04T09:00"));
  clock = { ...clock, warnedAt: at("2027-01-04T16:00") };
  clock = advanceClock(clock, { status: "in_progress", now: at("2027-01-04T11:00"), targets: { responseTarget: H, resolutionTarget: 4 * H } });
  expect(clock).toMatchObject({ resolutionDueAt: at("2027-01-04T13:00"), responseDueAt: at("2027-01-04T11:00"), warnedAt: null });
  // Un límite que ya se rebasó vence de inmediato.
  clock = advanceClock(clock, { status: "in_progress", now: at("2027-01-04T12:00"), targets: { responseTarget: null, resolutionTarget: H } });
  expect(describeClock(clock, "in_progress", at("2027-01-04T12:00"), mx.timeZone)?.tone).toBe("danger");
});

test("sin límites no hay vencimiento", () => {
  const clock = startClock(mx, { responseTarget: null, resolutionTarget: null }, "new", at("2027-01-04T09:00"));
  expect(describeClock(clock, "new", at("2027-02-04T09:00"), mx.timeZone)).toBeNull();
  expect(clock).toMatchObject({ responseDueAt: null, resolutionDueAt: null, warnAt: null });
});

test("un límite más corto que el aviso no avisa al crearse", () => {
  expect(startClock(mx, { responseTarget: null, resolutionTarget: H }, "new", at("2027-01-04T09:00")).warnAt).toBeNull();
});
