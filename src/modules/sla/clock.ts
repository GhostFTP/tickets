import { addWorkingSeconds, workingSeconds, type Schedule } from "./calendar";
import type { Status } from "@/modules/tickets/rules";

/** Estado del reloj de un ticket. Los tiempos están en segundos laborales. */
export type Clock = {
  schedule: Schedule;
  responseTarget: number | null;
  resolutionTarget: number | null;
  usedSeconds: number;
  runningSince: Date | null;
  responseDueAt: Date | null;
  resolutionDueAt: Date | null;
  warnAt: Date | null;
  respondedAt: Date | null;
  responseUsed: number | null;
  responseAlertedAt: Date | null;
  warnedAt: Date | null;
  breachAlertedAt: Date | null;
};

export type Targets = Pick<Clock, "responseTarget" | "resolutionTarget">;

/** Avanza solo mientras el equipo tiene el ticket: no al esperar al solicitante o una aprobación. */
const runsIn = (status: Status) => status === "new" || status === "in_progress";

export function startClock(schedule: Schedule, targets: Targets, status: Status, now: Date): Clock {
  return advanceClock(
    {
      schedule,
      ...targets,
      usedSeconds: 0,
      runningSince: null,
      responseDueAt: null,
      resolutionDueAt: null,
      warnAt: null,
      respondedAt: null,
      responseUsed: null,
      responseAlertedAt: null,
      warnedAt: null,
      breachAlertedAt: null,
    },
    { status, now },
  );
}

export function advanceClock(
  clock: Clock,
  change: { status: Status; now: Date; responded?: boolean; targets?: Targets },
): Clock {
  const { status, now, targets } = change;
  const next: Clock = { ...clock, ...targets };
  if (clock.runningSince)
    next.usedSeconds += workingSeconds(clock.schedule, clock.runningSince, now);

  // Resolver sin haber comentado también cuenta como responder.
  if ((change.responded || status === "resolved") && !clock.respondedAt) {
    next.respondedAt = now;
    next.responseUsed = next.usedSeconds;
  }
  if (targets) {
    // Con un límite nuevo se vuelve a avisar, salvo que ya esté vencido y avisado.
    if (left(next.responseTarget, next.usedSeconds) > 0) next.responseAlertedAt = null;
    if (left(next.resolutionTarget, next.usedSeconds) > 0) {
      next.warnedAt = null;
      next.breachAlertedAt = null;
    }
  }

  const runs = runsIn(status);
  const keepsRunning = runs && clock.runningSince !== null && !targets;
  next.runningSince = runs ? now : null;
  if (!keepsRunning) {
    next.resolutionDueAt = runs ? dueAt(next, next.resolutionTarget, now) : null;
    next.warnAt = runs ? warnAt(next, now) : null;
    next.responseDueAt = runs ? dueAt(next, next.responseTarget, now) : null;
  }
  if (next.respondedAt) next.responseDueAt = null;
  return next;
}

const left = (target: number | null, used: number) => (target === null ? Infinity : target - used);

function dueAt(clock: Clock, target: number | null, now: Date): Date | null {
  return target === null
    ? null
    : addWorkingSeconds(clock.schedule, now, target - clock.usedSeconds);
}

function warnAt(clock: Clock, now: Date): Date | null {
  const { warnSeconds } = clock.schedule;
  // Si el límite es más corto que la anticipación, se avisaría en cuanto se crea el ticket.
  if (clock.resolutionTarget === null || !warnSeconds || clock.resolutionTarget <= warnSeconds)
    return null;
  return addWorkingSeconds(
    clock.schedule,
    now,
    clock.resolutionTarget - warnSeconds - clock.usedSeconds,
  );
}

export type SlaView = { text: string; tone: "normal" | "danger" };

/** Texto para mostrar, o null si no hay nada que medir. */
export function describeClock(
  clock: Omit<Clock, "schedule">,
  status: Status,
  now: Date,
  timeZone: string,
): SlaView | null {
  if (status === "rejected") return null;
  const { resolutionTarget: target, resolutionDueAt: due } = clock;
  if (status === "resolved" || status === "closed") {
    if (target === null) return null;
    return clock.usedSeconds <= target
      ? { text: "Resuelto a tiempo", tone: "normal" }
      : { text: "Resuelto fuera de tiempo", tone: "danger" };
  }
  if (clock.runningSince) {
    if (due && due <= now) return { text: `Venció el ${formatDue(due, timeZone)}`, tone: "danger" };
    if (clock.responseDueAt && clock.responseDueAt <= now) {
      return { text: "Primera respuesta atrasada", tone: "danger" };
    }
    if (due) return { text: `Vence el ${formatDue(due, timeZone)}`, tone: "normal" };
    if (clock.responseDueAt) {
      return {
        text: `Responder antes del ${formatDue(clock.responseDueAt, timeZone)}`,
        tone: "normal",
      };
    }
    return null;
  }
  if (target === null) return null;
  const remaining = target - clock.usedSeconds;
  return remaining <= 0
    ? { text: "Vencido", tone: "danger" }
    : { text: `En pausa, quedan ${formatDuration(remaining)}`, tone: "normal" };
}

function formatDue(date: Date, timeZone: string): string {
  return date.toLocaleString("es-MX", {
    timeZone,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return [hours && `${hours} h`, rest && `${rest} min`].filter(Boolean).join(" ");
}
