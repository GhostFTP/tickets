// Cálculo de tiempo laboral. Sin acceso a la base, para probarlo a fondo.

export type Schedule = {
  timeZone: string;
  /** 1 = lunes … 7 = domingo. */
  days: number[];
  /** Minutos desde la medianoche. De 0 a 1440 es el día completo. */
  opens: number;
  closes: number;
  /** Fechas locales sin servicio, como AAAA-MM-DD. */
  holidays: string[];
  /** Segundos laborales antes del vencimiento en que se avisa. */
  warnSeconds: number;
};

const DAY = 86_400_000;
/** Tope de búsqueda: evita un ciclo sin fin si nunca hay horario disponible. */
const MAX_DAYS = 3700;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** La hora local de un instante, expresada como si fuera UTC. */
function localTime(time: number, timeZone: string): number {
  const parts: Record<string, number> = {};
  for (const { type, value } of formatterFor(timeZone).formatToParts(time))
    parts[type] = Number(value);
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

/** Instante de una hora local. Se corrige dos veces por si el desfase cambia ese día. */
function toInstant(local: number, timeZone: string): number {
  const first = local - (localTime(local, timeZone) - local);
  return local - (localTime(first, timeZone) - first);
}

/** Periodos de servicio que terminan después de `from`, en orden. */
function* workingWindows(schedule: Schedule, from: number): Generator<[number, number]> {
  const days = new Set(schedule.days);
  const holidays = new Set(schedule.holidays);
  const firstDay = Math.floor(localTime(from, schedule.timeZone) / DAY) * DAY;
  for (let i = 0; i < MAX_DAYS; i++) {
    const day = firstDay + i * DAY;
    const date = new Date(day);
    if (!days.has(date.getUTCDay() || 7)) continue;
    if (holidays.has(date.toISOString().slice(0, 10))) continue;
    const start = toInstant(day + schedule.opens * 60_000, schedule.timeZone);
    const end = toInstant(day + schedule.closes * 60_000, schedule.timeZone);
    if (end > from) yield [Math.max(start, from), end];
  }
}

/** Segundos laborales entre dos instantes. */
export function workingSeconds(schedule: Schedule, from: Date, to: Date): number {
  let total = 0;
  for (const [start, end] of workingWindows(schedule, from.getTime())) {
    if (start >= to.getTime()) break;
    total += Math.min(end, to.getTime()) - start;
  }
  return Math.floor(total / 1000);
}

/** Instante en que se habrán cumplido `seconds` laborales, o null si no ocurre en unos 10 años. */
export function addWorkingSeconds(schedule: Schedule, from: Date, seconds: number): Date | null {
  if (seconds <= 0) return from;
  let remaining = seconds * 1000;
  for (const [start, end] of workingWindows(schedule, from.getTime())) {
    if (remaining <= end - start) return new Date(start + remaining);
    remaining -= end - start;
  }
  return null;
}
