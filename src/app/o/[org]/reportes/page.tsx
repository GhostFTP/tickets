import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Button, Field, Panel, Select } from "@/components/ui";
import { getSettings, requireOrganization } from "@/lib/session";
import { idSchema } from "@/lib/validation";
import { lastDays, resolvePeriod, todayIn, type Period } from "@/modules/reports/period";
import { getReport, listReportAreas, type Figures } from "@/modules/reports/service";
import { formatDuration } from "@/modules/sla/clock";
import { STATUS_LABELS } from "@/modules/tickets/rules";
import { TrendChart } from "./trend-chart";

export const metadata: Metadata = { title: "Reportes" };

// Un filtro no válido en la dirección se ignora.
const filterSchema = z.object({
  desde: z.iso.date().optional().catch(undefined),
  hasta: z.iso.date().optional().catch(undefined),
  area: idSchema.optional().catch(undefined),
});

const percent = (part: number, whole: number) =>
  whole ? `${Math.round((part / whole) * 100)}%` : "—";
const duration = (seconds: number | null) => (seconds === null ? "—" : formatDuration(seconds));

export default async function ReportsPage({ params, searchParams }: PageProps<"/o/[org]/reportes">) {
  const { user, org } = await requireOrganization((await params).org);
  const { areas, excluded } = await listReportAreas(org.id, user.id);
  if (!areas.length) notFound();

  const query = filterSchema.parse(await searchParams);
  const areaId = areas.some((a) => a.id === query.area) ? query.area : undefined;
  const { timeZone } = await getSettings(org.id, user.id);
  const today = todayIn(timeZone);
  const period = resolvePeriod({ from: query.desde, to: query.hasta }, today);
  const report = await getReport(org.id, user.id, { ...period, areaId });
  if (!report) notFound();

  const { total, measuresSla } = report;
  const base = `/o/${org.slug}/reportes`;
  const href = ({ from, to }: Period) =>
    `${base}?${new URLSearchParams({ desde: from, hasta: to, ...(areaId && { area: areaId }) })}`;
  const maxOpen = Math.max(1, ...report.openByStatus.map((s) => s.count));

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 py-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Reportes</h1>
        {excluded.length > 0 && (
          <p className="text-muted">
            No incluye áreas confidenciales que no tienes a tu cargo: {excluded.join(", ")}.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <nav aria-label="Periodo" className="flex flex-wrap gap-x-5">
          {[7, 30, 90, 365].map((days) => {
            const range = lastDays(days, today);
            const isCurrent = range.from === period.from && range.to === period.to;
            return (
              <Link
                key={days}
                href={href(range)}
                aria-current={isCurrent ? "true" : undefined}
                className="border-b-2 border-transparent py-2 aria-[current]:border-accent aria-[current]:font-medium"
              >
                {days === 365 ? "Último año" : `${days} días`}
              </Link>
            );
          })}
        </nav>
        {/* La llave reinicia los campos cuando cambian los filtros de la dirección. */}
        <form key={href(period)} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Desde" name="desde" type="date" max={today} defaultValue={period.from} />
          <Field label="Hasta" name="hasta" type="date" max={today} defaultValue={period.to} />
          <Select label="Área" name="area" defaultValue={areaId ?? ""}>
            <option value="">Todas</option>
            {areas.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="secondary">
            Aplicar
          </Button>
        </form>
      </div>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Creados" value={total.created.toLocaleString("es-MX")} />
        <Stat label="Resueltos" value={total.resolved.toLocaleString("es-MX")} />
        <Stat
          label="Abiertos ahora"
          value={total.open.toLocaleString("es-MX")}
          note={measuresSla ? `${total.overdue.toLocaleString("es-MX")} fuera de tiempo` : undefined}
        />
        {measuresSla && (
          <>
            <Stat
              label="Resueltos a tiempo"
              value={percent(total.onTime, total.withTarget)}
              note={`${total.onTime} de ${total.withTarget} con límite`}
            />
            <Stat
              label="Primera respuesta a tiempo"
              value={percent(total.respondedOnTime, total.withResponseTarget)}
              note={`${total.respondedOnTime} de ${total.withResponseTarget} con límite`}
            />
          </>
        )}
        <Stat
          label="Tiempo de resolución"
          value={duration(total.medianSeconds)}
          note={measuresSla ? "Mediana, en horas laborales" : "Mediana, en horas naturales"}
        />
      </dl>

      <Panel title="Creados y resueltos">
        {total.created + total.resolved === 0 ? (
          <p className="text-muted">No hubo tickets en este periodo.</p>
        ) : (
          <TrendChart key={href(period)} points={report.trend} unit={report.unit} />
        )}
      </Panel>

      <Panel title="Abiertos ahora, por estado">
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3">
          {report.openByStatus.map(({ status, count }) => (
            <div key={status} className="contents">
              <dt className="max-w-32 text-sm sm:max-w-none">{STATUS_LABELS[status]}</dt>
              <dd className="flex items-center gap-2 pr-10">
                {count > 0 && (
                  <span
                    aria-hidden
                    className="h-5 min-w-1 rounded-r bg-(--series-1)"
                    style={{ width: `${(count / maxOpen) * 100}%` }}
                  />
                )}
                <span className="-mr-10 w-8 tabular-nums">{count}</span>
              </dd>
            </div>
          ))}
        </dl>
      </Panel>

      <Panel title="Por área">
        <FiguresTable
          heading="Área"
          measuresSla={measuresSla}
          showCreated
          rows={report.byArea.map((row) => ({
            ...row,
            key: row.id,
            overdueHref: `/o/${org.slug}/tickets?vista=atender&vencidos=1&area=${row.id}`,
          }))}
        />
      </Panel>

      <Panel title="Por persona">
        <FiguresTable
          heading="Persona"
          measuresSla={measuresSla}
          rows={report.byAgent.map((row) => ({
            ...row,
            key: row.id ?? "none",
            name: row.name ?? "Sin asignar",
          }))}
        />
      </Panel>

      <p className="text-sm text-muted">
        Un ticket reabierto deja de contar como resuelto. Los abiertos y fuera de tiempo son los de
        este momento, sin importar el periodo. Cada ticket cuenta para quien lo tiene asignado.
      </p>
    </main>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface p-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-2xl font-semibold">{value}</dd>
      {note && <dd className="text-sm text-muted">{note}</dd>}
    </div>
  );
}

type Row = Figures & { key: string; name: string; overdueHref?: string };

function FiguresTable(props: {
  heading: string;
  rows: Row[];
  measuresSla: boolean;
  showCreated?: boolean;
}) {
  const { heading, rows, measuresSla, showCreated } = props;
  if (!rows.length) return <p className="text-muted">Sin datos en este periodo.</p>;
  const columns: [string, (row: Row) => React.ReactNode][] = [
    ...(showCreated ? [["Creados", (r: Row) => r.created] as [string, (r: Row) => number]] : []),
    ["Resueltos", (r) => r.resolved],
    ["Abiertos", (r) => r.open],
  ];
  if (measuresSla) {
    columns.push(
      [
        "Fuera de tiempo",
        (r) =>
          r.overdue && r.overdueHref ? (
            <Link href={r.overdueHref} className="text-accent underline">
              {r.overdue}
            </Link>
          ) : (
            r.overdue
          ),
      ],
      ["A tiempo", (r) => percent(r.onTime, r.withTarget)],
    );
  }
  columns.push(["Resolución", (r) => duration(r.medianSeconds)]);
  return (
    <div className="overflow-x-auto" role="region" aria-label={`Por ${heading.toLowerCase()}`} tabIndex={0}>
      <table className="w-full text-left">
        <thead className="text-sm text-muted">
          <tr>
            <th className="py-2 pr-4 font-medium">{heading}</th>
            {columns.map(([label]) => (
              <th key={label} className="py-2 pl-4 text-right font-medium whitespace-nowrap">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row" className="py-2 pr-4 font-normal">
                {row.name}
              </th>
              {columns.map(([label, value]) => (
                <td key={label} className="py-2 pl-4 text-right whitespace-nowrap tabular-nums">
                  {value(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
