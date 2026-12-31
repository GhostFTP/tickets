import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ActionForm } from "@/components/action-form";
import { AttachmentList } from "@/components/attachment-list";
import { CategoryOptions } from "@/components/category-options";
import { FileField } from "@/components/file-field";
import { Checkbox, Panel, Select, TextArea } from "@/components/ui";
import { getSettings, requireOrganization } from "@/lib/session";
import { ticketNumberSchema } from "@/lib/validation";
import { describeClock } from "@/modules/sla/clock";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  transitionLabel,
  type Priority,
  type Status,
} from "@/modules/tickets/rules";
import { getTicket, listTicketOptions } from "@/modules/tickets/service";
import {
  addCommentAction,
  approveAction,
  assignTicketAction,
  changePriorityAction,
  changeStatusAction,
  moveTicketAction,
  rejectAction,
  releaseTicketAction,
  takeTicketAction,
} from "../actions";

export const metadata: Metadata = { title: "Ticket" };

type Detail = NonNullable<Awaited<ReturnType<typeof getTicket>>>;

function describeEvent(event: Detail["events"][number]): string {
  switch (event.type) {
    case "created":
      return "creó el ticket";
    case "status":
      return `cambió el estado a ${STATUS_LABELS[event.toValue as Status]}`;
    case "priority":
      return `cambió la prioridad a ${PRIORITY_LABELS[event.toValue as Priority]}`;
    case "category":
      return `movió el ticket de ${event.fromValue} a ${event.toValue}`;
    case "approval":
      return event.toValue === "approved" ? "aprobó la solicitud" : "rechazó la solicitud";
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
  const { ticket, area, comments, events, transitions, assignable, isStaff, decision } = detail;
  const { timeZone } = await getSettings(org.id, user.id);
  const formatDate = (date: Date) =>
    date.toLocaleString("es-MX", { timeZone, dateStyle: "medium", timeStyle: "short" });
  const sla =
    isStaff && detail.sla ? describeClock(detail.sla, ticket.status, new Date(), timeZone) : null;
  const moveOptions = detail.canMove
    ? (await listTicketOptions(org.id, user.id)).filter((o) => o.categoryId !== ticket.categoryId)
    : [];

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
            <Message
              author={detail.requester}
              date={formatDate(ticket.createdAt)}
              body={ticket.description}
            >
              <AttachmentList slug={org.slug} files={detail.files} />
            </Message>
            {comments.map((c) => (
              <Message
                key={c.id}
                author={c.author}
                date={formatDate(c.createdAt)}
                body={c.body}
                internal={c.isInternal}
              >
                <AttachmentList slug={org.slug} files={c.files} />
              </Message>
            ))}
          </ol>
          {detail.canComment ? (
            <div className="border-t border-line pt-4">
              <ActionForm
                action={addCommentAction.bind(null, org.slug, ticket.number)}
                submitLabel="Comentar"
              >
                <TextArea label="Comentario" name="body" required maxLength={10000} rows={4} />
                <FileField />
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
            <p className="text-muted">
              El ticket está {STATUS_LABELS[ticket.status].toLowerCase()}. Si necesitas algo más,
              crea uno nuevo.
            </p>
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
        {(ticket.status === "pending_approval" || decision) && (
          <Panel title="Aprobación">
            {ticket.status === "pending_approval" ? (
              <>
                <p>
                  {detail.canApprove
                    ? "Revisa la solicitud y decide si procede."
                    : "Se atenderá cuando la apruebe un responsable del área."}
                </p>
                {detail.canApprove && (
                  <>
                    <ActionForm
                      action={approveAction.bind(null, org.slug, ticket.number)}
                      submitLabel="Aprobar"
                    />
                    <details>
                      <summary className="cursor-pointer text-accent">Rechazar</summary>
                      <div className="pt-3">
                        <ActionForm
                          action={rejectAction.bind(null, org.slug, ticket.number)}
                          submitLabel="Rechazar solicitud"
                          variant="secondary"
                        >
                          <TextArea
                            label="Motivo"
                            name="reason"
                            required
                            maxLength={1000}
                            rows={3}
                          />
                        </ActionForm>
                      </div>
                    </details>
                  </>
                )}
              </>
            ) : (
              decision && (
                <>
                  <p>
                    {decision.decision === "approved" ? "Aprobó" : "Rechazó"} {decision.decidedBy}
                    <span className="text-muted"> · {formatDate(decision.decidedAt)}</span>
                  </p>
                  {decision.reason && (
                    <p className="whitespace-pre-wrap wrap-anywhere">Motivo: {decision.reason}</p>
                  )}
                </>
              )
            )}
          </Panel>
        )}
        <Panel title="Atención">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="text-muted">Solicita</dt>
            <dd>{detail.requester}</dd>
            <dt className="text-muted">Atiende</dt>
            <dd>{detail.assignee ?? "Sin asignar"}</dd>
            <dt className="text-muted">Prioridad</dt>
            <dd>{PRIORITY_LABELS[ticket.priority]}</dd>
            {sla && (
              <>
                <dt className="text-muted">Tiempo</dt>
                <dd className={sla.tone === "danger" ? "font-medium text-danger" : ""}>
                  {sla.text}
                </dd>
              </>
            )}
            <dt className="text-muted">Creado</dt>
            <dd>{formatDate(ticket.createdAt)}</dd>
          </dl>
          {detail.canTake && (
            <ActionForm
              action={takeTicketAction.bind(null, org.slug, ticket.number)}
              submitLabel="Tomar ticket"
            />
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
            {moveOptions.length > 0 && (
              <details>
                <summary className="cursor-pointer text-accent">
                  Mover a otra área o categoría
                </summary>
                <div className="pt-3">
                  <ActionForm
                    key={ticket.categoryId}
                    action={moveTicketAction.bind(null, org.slug, ticket.number)}
                    submitLabel="Mover ticket"
                    variant="secondary"
                    confirm={
                      area.isConfidential
                        ? "El equipo de la nueva área verá toda la conversación, las notas internas y los archivos. ¿Mover?"
                        : undefined
                    }
                  >
                    <Select label="Mover a" name="categoryId" required defaultValue="">
                      <option value="" disabled>
                        Elige una categoría
                      </option>
                      <CategoryOptions options={moveOptions} />
                    </Select>
                    <p className="text-sm text-muted">
                      Al cambiar de área queda sin asignar. Si no la atiendes, dejarás de ver el
                      ticket.
                    </p>
                  </ActionForm>
                </div>
              </details>
            )}
          </Panel>
        )}
      </div>
    </main>
  );
}

function Message(props: {
  author: string;
  date: string;
  body: string;
  internal?: boolean;
  children?: ReactNode;
}) {
  return (
    <li
      className={
        props.internal ? "rounded-md border border-dashed border-muted bg-background p-3" : ""
      }
    >
      <p className="text-sm">
        <span className="font-medium">{props.author}</span>
        {props.internal && <span className="font-medium"> · Nota interna</span>}
        <span className="text-muted"> · {props.date}</span>
      </p>
      <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{props.body}</p>
      {props.children}
    </li>
  );
}
