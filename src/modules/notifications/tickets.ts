import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { areaMembers, areas, memberships, organizations, tickets, users } from "@/db/schema";
import { parseEnv } from "@/lib/env";
import type { Status } from "@/modules/tickets/rules";
import { queueEmail } from "./email";

export type TicketEvent =
  | { kind: "created" }
  | { kind: "moved" }
  | { kind: "decided"; approved: boolean; reason: string }
  | { kind: "assigned" }
  | { kind: "commented"; body: string; isInternal: boolean }
  | { kind: "status"; from: Status; to: Status };

type Ticket = Pick<
  typeof tickets.$inferSelect,
  "organizationId" | "areaId" | "number" | "title" | "status" | "requesterId" | "assigneeId"
>;

export const ticketUrl = (slug: string, number: number) =>
  new URL(`/o/${slug}/tickets/${number}`, parseEnv(process.env).BETTER_AUTH_URL).href;

/** En un área confidencial el correo no lleva el título ni lo que se escribió: solo avisa. */
export const ticketName = (t: {
  number: number;
  title: string;
  area: string;
  isConfidential: boolean;
}) => (t.isConfidential ? `#${t.number} de ${t.area}` : `#${t.number} ${t.title}`);

/**
 * Avisa de un cambio a quienes les toca, menos a quien lo hizo.
 * `ticket` es como quedó después del cambio.
 */
export async function notifyTicket(tx: Tx, ticket: Ticket, actorId: string, event: TicketEvent) {
  const [info] = await tx
    .select({
      organization: organizations.name,
      slug: organizations.slug,
      area: areas.name,
      isConfidential: areas.isConfidential,
    })
    .from(areas)
    .innerJoin(organizations, eq(organizations.id, areas.organizationId))
    .where(eq(areas.id, ticket.areaId));
  const [actor] = await tx.select({ name: users.name }).from(users).where(eq(users.id, actorId));
  const team = await tx
    .select({ userId: areaMembers.userId, isManager: areaMembers.isManager })
    .from(areaMembers)
    .where(eq(areaMembers.areaId, ticket.areaId));

  const everyone = team.map((m) => m.userId);
  const assigneeOrTeam = ticket.assigneeId ? [ticket.assigneeId] : everyone;
  const name = ticketName({ ...ticket, ...info });
  const isRequester = actorId === ticket.requesterId;

  const send = async (userIds: (string | null)[], line: string, label: string, quote?: string) => {
    const ids = userIds.filter((id): id is string => id !== null && id !== actorId);
    if (!ids.length) return;
    const people = await tx
      .select({ email: users.email })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.organizationId, ticket.organizationId),
          eq(memberships.status, "active"),
          inArray(memberships.userId, ids),
        ),
      );
    await queueEmail(
      tx,
      people.map((p) => p.email),
      {
        subject: `[${info.organization}] ${label}: ${name}`,
        lines: [line, `Ticket ${name}`],
        quote: info.isConfidential ? undefined : quote,
        action: { label: "Ver ticket", url: ticketUrl(info.slug, ticket.number) },
      },
    );
  };

  /** Ticket que llega a un área: a quien decide si espera aprobación, o a todo el equipo. */
  const announce = async (line: string) => {
    if (ticket.status !== "pending_approval") return send(everyone, line, "Nuevo ticket");
    const managers = team.filter((m) => m.isManager && m.userId !== ticket.requesterId);
    const admins = info.isConfidential
      ? []
      : await tx
          .select({ userId: memberships.userId })
          .from(memberships)
          .where(
            and(
              eq(memberships.organizationId, ticket.organizationId),
              eq(memberships.role, "admin"),
            ),
          );
    const deciders = (managers.length ? managers : admins).map((m) => m.userId);
    await send(
      deciders.filter((id) => id !== ticket.requesterId),
      `${line} Necesita aprobación.`,
      "Por aprobar",
    );
  };

  switch (event.kind) {
    case "created":
      return announce(`${actor.name} creó un ticket en ${info.area}.`);
    case "moved":
      return announce(`${actor.name} movió un ticket a ${info.area}.`);
    case "decided":
      await send(
        [ticket.requesterId],
        event.approved
          ? `${actor.name} aprobó tu solicitud. El equipo de ${info.area} ya puede atenderla.`
          : `${actor.name} rechazó tu solicitud.`,
        event.approved ? "Solicitud aprobada" : "Solicitud rechazada",
        event.reason || undefined,
      );
      if (event.approved) {
        await send(
          everyone,
          `${actor.name} aprobó una solicitud que ya pueden atender.`,
          "Nuevo ticket",
        );
      }
      return;
    case "assigned":
      return send([ticket.assigneeId], `${actor.name} te asignó un ticket.`, "Asignado a ti");
    case "commented": {
      if (event.isInternal) {
        return send(
          [ticket.assigneeId],
          `${actor.name} dejó una nota interna.`,
          "Nota interna",
          event.body,
        );
      }
      const line = `${actor.name} comentó en el ticket.`;
      if (isRequester) return send(assigneeOrTeam, line, "Nuevo comentario", event.body);
      return send([ticket.requesterId, ticket.assigneeId], line, "Nuevo comentario", event.body);
    }
    case "status":
      if (event.from === "resolved" && event.to !== "closed") {
        await send(
          isRequester ? assigneeOrTeam : [ticket.requesterId, ticket.assigneeId],
          `${actor.name} reabrió el ticket.`,
          "Reabierto",
        );
      } else if (event.to === "waiting") {
        await send(
          [ticket.requesterId],
          `${actor.name} necesita tu respuesta para continuar.`,
          "Esperamos tu respuesta",
        );
      } else if (event.to === "resolved") {
        await send(
          [ticket.requesterId],
          `${actor.name} marcó tu ticket como resuelto. Ciérralo si todo quedó bien, o reábrelo si no.`,
          "Resuelto",
        );
      } else if (event.to === "closed") {
        await send(
          isRequester ? [ticket.assigneeId] : [ticket.requesterId],
          `${actor.name} cerró el ticket.`,
          "Cerrado",
        );
      }
  }
}
