import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Checkbox, Panel, Select, TextArea } from "@/components/ui";
import { requireOrganization } from "@/lib/session";
import { ticketNumberSchema } from "@/lib/validation";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  transitionLabel,
  type Priority,
  type Status,
} from "@/modules/tickets/rules";
import { getTicket } from "@/modules/tickets/service";
import {
  addCommentAction,
  assignTicketAction,
  changePriorityAction,
  changeStatusAction,
  releaseTicketAction,
  takeTicketAction,
} from "../actions";

export const metadata: Metadata = { title: "Ticket" };

type Detail = NonNullable<Awaited<ReturnType<typeof getTicket>>>;

const formatDate = (date: Date) =>
  date.toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });

function describeEvent(event: Detail["events"][number]): string {
  switch (event.type) {
    case "created":
      return "creó el ticket";
    case "status":
      return `cambió el estado a ${STATUS_LABELS[event.toValue as Status]}`;
    case "priority":
      return `cambió la prioridad a ${PRIORITY_LABELS[event.toValue as Priority]}`;
    case "assignee":
      return event.toValue ? `asignó el ticket a ${event.toValue}` : "dejó el ticket sin asignar";
  }
}

export default async function TicketPage({ params }: PageProps<"/o/[org]/tickets/[number]">) {
  const { org: slug, number: rawNumber } = await params;
  const { user, org } = await requireOrganization(slug);
  const number = ticketNumberSchema.safeParse(rawNumber);
  const detail = number.success ? await getTicket(org.id, user.id, number.data) : null;
  if (!detail) notFound();
  const { ticket, area, comments, events, transitions, assignable, isStaff } = detail;

  return (
    <main className="mx-auto grid w-full max-w-5xl items-start gap-6 px-5 py-8 md:grid-cols-[1fr_19rem]">
      <div className="flex flex-col gap-1 md:col-span-2">
        <p className="text-muted">
          #{ticket.number} · {area.name} · {detail.category}
          {area.isConfidential && " · Confidencial"}
        </p>
        <h1 className="text-2xl font-semibold wrap-anywhere">{ticket.title}</h1>
        <p className="font-medium text-accent">{STATUS_LABELS[ticket.status]}</p>
      </div>

      <div className="flex min-w-0 flex-col gap-6">
        <Panel title="Conversación">
          <ol className="flex flex-col gap-4">
            <Message author={detail.requester} date={ticket.createdAt} body={ticket.description} />
            {comments.map((c) => (
              <Message
                key={c.id}
                author={c.author}
                date={c.createdAt}
                body={c.body}
                internal={c.isInternal}
              />
            ))}
          </ol>
          {detail.canComment ? (
            <div className="border-t border-line pt-4">
              <ActionForm action={addCommentAction.bind(null, org.slug, ticket.number)} submitLabel="Comentar">
                <TextArea label="Comentario" name="body" required maxLength={10000} rows={4} />
                {isStaff && (
                  <Checkbox
                    label="Nota interna"
                    name="isInternal"
                    hint={`${detail.requester} no la verá, salvo que también atienda el área.`}
                  />
                )}
              </ActionForm>
            </div>
          ) : (
            <p className="text-muted">El ticket está cerrado. Si necesitas algo más, crea uno nuevo.</p>
          )}
        </Panel>
        <details>
          <summary className="cursor-pointer font-medium">Historial ({events.length})</summary>
          <ol className="flex flex-col gap-2 pt-3">
            {events.map((e) => (
              <li key={e.id} className="text-sm">
                {e.actor ?? "El sistema"} {describeEvent(e)}{" "}
                <span className="text-muted">· {formatDate(e.createdAt)}</span>
              </li>
            ))}
          </ol>
        </details>
      </div>

      <div className="flex flex-col gap-6">
        <Panel title="Atención">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="text-muted">Solicita</dt>
            <dd>{detail.requester}</dd>
            <dt className="text-muted">Atiende</dt>
            <dd>{detail.assignee ?? "Sin asignar"}</dd>
            <dt className="text-muted">Prioridad</dt>
            <dd>{PRIORITY_LABELS[ticket.priority]}</dd>
            <dt className="text-muted">Creado</dt>
            <dd>{formatDate(ticket.createdAt)}</dd>
          </dl>
          {detail.canTake && (
            <ActionForm action={takeTicketAction.bind(null, org.slug, ticket.number)} submitLabel="Tomar ticket" />
          )}
          {/* Avanzar exige que alguien lo atienda; cerrar y reabrir, no. */}
          {(ticket.assigneeId || ticket.status === "resolved") &&
            transitions.map((to, index) => (
              <ActionForm
                key={to}
                action={changeStatusAction.bind(null, org.slug, ticket.number, to)}
                submitLabel={transitionLabel(ticket.status, to)}
                variant={index === transitions.length - 1 ? "primary" : "secondary"}
              />
            ))}
          {detail.canRelease && !assignable && (
            <ActionForm
              action={releaseTicketAction.bind(null, org.slug, ticket.number)}
              submitLabel="Dejar sin asignar"
              variant="secondary"
            />
          )}
        </Panel>
        {isStaff && detail.isOpen && (
          <Panel title="Gestión">
            {assignable && (
              <ActionForm
                key={`a-${ticket.assigneeId}`}
                action={assignTicketAction.bind(null, org.slug, ticket.number)}
                submitLabel="Asignar"
                variant="secondary"
              >
                <Select label="Asignar a" name="assigneeId" defaultValue={ticket.assigneeId ?? ""}>
                  <option value="">Sin asignar</option>
                  {assignable.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
                </Select>
              </ActionForm>
            )}
            <ActionForm
              key={`p-${ticket.priority}`}
              action={changePriorityAction.bind(null, org.slug, ticket.number)}
              submitLabel="Cambiar prioridad"
              variant="secondary"
            >
              <Select label="Prioridad" name="priority" defaultValue={ticket.priority}>
                {Object.entries(PRIORITY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </ActionForm>
          </Panel>
        )}
      </div>
    </main>
  );
}

function Message(props: { author: string; date: Date; body: string; internal?: boolean }) {
  return (
    <li className={props.internal ? "rounded-md border border-dashed border-muted bg-background p-3" : ""}>
      <p className="text-sm">
        <span className="font-medium">{props.author}</span>
        {props.internal && <span className="font-medium"> · Nota interna</span>}
        <span className="text-muted"> · {formatDate(props.date)}</span>
      </p>
      <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{props.body}</p>
    </li>
  );
}
