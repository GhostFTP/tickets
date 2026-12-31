import Link from "next/link";
import { describeClock, type Clock } from "@/modules/sla/clock";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  type Priority,
  type Status,
} from "@/modules/tickets/rules";

type Item = {
  id: string;
  number: number;
  title: string;
  status: Status;
  priority: Priority;
  area: string;
  requester: string;
  assignee: string | null;
  sla: Omit<Clock, "schedule"> | null;
};

type Props = {
  slug: string;
  tickets: Item[];
  empty: string;
  /** Zona horaria de la empresa. Sin ella no se muestran los tiempos límite. */
  timeZone?: string;
};

export function TicketList({ slug, tickets, empty, timeZone }: Props) {
  if (tickets.length === 0) return <p className="text-muted">{empty}</p>;
  return (
    <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
      {tickets.map((t) => (
        <li key={t.id}>
          <Link
            href={`/o/${slug}/tickets/${t.number}`}
            className="flex flex-col gap-1 px-4 py-3 outline-offset-2 hover:bg-background focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span className="font-medium wrap-anywhere">
              <span className="text-muted">#{t.number}</span> {t.title}
            </span>
            <span className="flex flex-wrap gap-x-3 text-sm">
              <span className="text-accent">{STATUS_LABELS[t.status]}</span>
              <span
                className={t.priority === "urgent" || t.priority === "high" ? "text-danger" : ""}
              >
                Prioridad {PRIORITY_LABELS[t.priority].toLowerCase()}
              </span>
              {timeZone && <SlaText ticket={t} timeZone={timeZone} />}
              <span className="text-muted">
                {t.area} · De {t.requester} · {t.assignee ? `Atiende ${t.assignee}` : "Sin asignar"}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function SlaText({ ticket, timeZone }: { ticket: Item; timeZone: string }) {
  const view = ticket.sla && describeClock(ticket.sla, ticket.status, new Date(), timeZone);
  if (!view) return null;
  return (
    <span className={view.tone === "danger" ? "font-medium text-danger" : ""}>{view.text}</span>
  );
}
