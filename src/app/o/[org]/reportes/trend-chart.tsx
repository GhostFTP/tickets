"use client";

import { useState } from "react";
import type { Unit } from "@/modules/reports/period";

type Point = { start: string; created: number; resolved: number };

const SERIES = [
  { key: "created", label: "Creados", color: "var(--series-1)" },
  { key: "resolved", label: "Resueltos", color: "var(--series-2)" },
] as const;

/** Marcas del eje en números enteros y redondos. */
function axis(max: number): number[] {
  const rough = Math.max(1, max / 4);
  const base = 10 ** Math.floor(Math.log10(rough));
  const step = Math.ceil([1, 2, 5, 10].map((n) => n * base).find((n) => n >= rough)!);
  return Array.from({ length: Math.max(1, Math.ceil(max / step)) + 1 }, (_, i) => i * step);
}

function format(date: string, unit: Unit, long = false) {
  const text = new Date(date).toLocaleDateString("es-MX", {
    timeZone: "UTC",
    ...(unit === "month" ? { month: "short", year: "numeric" } : { day: "numeric", month: "short" }),
  });
  return long && unit === "week" ? `Semana del ${text}` : text;
}

export function TrendChart({ points, unit }: { points: Point[]; unit: Unit }) {
  const [active, setActive] = useState<number | null>(null);
  const last = points.length - 1;
  const ticks = axis(Math.max(...points.flatMap((p) => [p.created, p.resolved])));
  const top = ticks.at(-1)!;
  const x = (index: number) => (last ? (index / last) * 100 : 50);
  const y = (value: number) => 100 - (value / top) * 100;
  const labels = [...new Set([0, 1, 2, 3].map((n) => Math.round((n * last) / 3)))];

  function onPointer(event: React.PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - box.left) / box.width;
    setActive(Math.min(last, Math.max(0, Math.round(ratio * last))));
  }
  function onKeyDown(event: React.KeyboardEvent) {
    const current = active ?? last;
    const next = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: last }[event.key];
    if (event.key === "Escape") setActive(null);
    if (next === undefined) return;
    event.preventDefault();
    setActive(Math.min(last, Math.max(0, next)));
  }

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex gap-5 text-sm">
        {SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span aria-hidden className="h-0.5 w-4 rounded-full" style={{ background: s.color }} />
            {s.label}
          </li>
        ))}
      </ul>

      <div className="grid grid-cols-[auto_1fr] gap-x-3">
        <div aria-hidden className="relative h-56 text-right text-xs tabular-nums text-muted">
          {/* Reserva el ancho de la cifra más larga. */}
          <span className="invisible">{top.toLocaleString("es-MX")}</span>
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${y(t)}%` }}>
              {t.toLocaleString("es-MX")}
            </span>
          ))}
        </div>
        <div
          role="group"
          tabIndex={0}
          aria-label="Gráfica de tickets creados y resueltos. Usa las flechas para recorrerla."
          className="relative mr-2 h-56 outline-offset-4 focus-visible:outline-2 focus-visible:outline-accent"
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive((current) => current ?? last)}
          onBlur={() => setActive(null)}
          onKeyDown={onKeyDown}
        >
          {ticks.map((t) => (
            <div key={t} className="absolute inset-x-0 border-t border-line" style={{ top: `${y(t)}%` }} />
          ))}
          <svg
            aria-hidden
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 size-full overflow-visible"
          >
            {SERIES.map((s) => (
              <polyline
                key={s.key}
                points={points.map((p, i) => `${x(i)},${y(p[s.key])}`).join(" ")}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {active !== null && (
            <div className="absolute inset-y-0 w-px bg-muted" style={{ left: `${x(active)}%` }} />
          )}
          {SERIES.map((s) => (
            <span
              key={s.key}
              aria-hidden
              className="absolute size-2.5 -translate-1/2 rounded-full ring-2 ring-surface"
              style={{
                background: s.color,
                left: `${x(active ?? last)}%`,
                top: `${y(points[active ?? last][s.key])}%`,
              }}
            />
          ))}
          <div role="status" className="pointer-events-none">
            {active !== null && (
              <div
                className="absolute top-0 z-10 rounded-md border border-line bg-surface px-3 py-2 text-sm whitespace-nowrap shadow-sm"
                style={
                  x(active) > 50
                    ? { right: `calc(${100 - x(active)}% + 12px)` }
                    : { left: `calc(${x(active)}% + 12px)` }
                }
              >
                <p className="text-muted">{format(points[active].start, unit, true)}</p>
                {SERIES.map((s) => (
                  <p key={s.key} className="flex items-center gap-2">
                    <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: s.color }} />
                    <strong className="font-semibold tabular-nums">{points[active][s.key]}</strong>
                    <span className="text-muted">{s.label.toLowerCase()}</span>
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>
        <div aria-hidden className="relative col-start-2 mr-2 mt-2 h-5 text-xs text-muted">
          {labels.map((i) => (
            <span
              key={i}
              className="absolute whitespace-nowrap"
              style={{ left: `${x(i)}%`, transform: `translateX(-${x(i)}%)` }}
            >
              {format(points[i].start, unit)}
            </span>
          ))}
        </div>
      </div>

      <details>
        <summary className="cursor-pointer text-sm text-accent">Ver como tabla</summary>
        <div className="mt-3 max-h-80 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="py-1 font-medium">{{ day: "Día", week: "Semana del", month: "Mes" }[unit]}</th>
                <th className="py-1 text-right font-medium">Creados</th>
                <th className="py-1 text-right font-medium">Resueltos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line tabular-nums">
              {points.map((p) => (
                <tr key={p.start}>
                  <td className="py-1">{format(p.start, unit)}</td>
                  <td className="py-1 text-right">{p.created}</td>
                  <td className="py-1 text-right">{p.resolved}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
