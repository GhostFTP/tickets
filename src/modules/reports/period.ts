/** Fechas como "2026-12-30", en la zona horaria de la empresa. Ambos extremos se incluyen. */
export type Period = { from: string; to: string };
export type Unit = "day" | "week" | "month";

export const MAX_DAYS = 366;

export const addDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);

export const daysIn = ({ from, to }: Period) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

/** Los últimos `days` días, contando hoy. */
export const lastDays = (days: number, today: string): Period => ({
  from: addDays(today, 1 - days),
  to: today,
});

export const todayIn = (timeZone: string, now = new Date()) =>
  now.toLocaleDateString("en-CA", { timeZone });

/** Completa y corrige lo que se pidió: sin fechas futuras, en orden y con un máximo de un año. */
export function resolvePeriod(asked: Partial<Period>, today: string): Period {
  let to = asked.to ?? today;
  let from = asked.from ?? addDays(to < today ? to : today, -29);
  if (from > to) [from, to] = [to, from];
  if (to > today) to = today;
  if (from > to) from = to;
  const earliest = addDays(to, 1 - MAX_DAYS);
  return { from: from < earliest ? earliest : from, to };
}

export function unitFor(period: Period): Unit {
  const days = daysIn(period);
  return days <= 31 ? "day" : days <= 183 ? "week" : "month";
}
