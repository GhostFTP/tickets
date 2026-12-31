import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Tx } from "@/db/client";
import {
  approvals,
  areaMembers,
  areas,
  attachments,
  categories,
  comments,
  slaSettings,
  ticketEvents,
  tickets,
  ticketSla,
  users,
} from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { UserError } from "@/lib/errors";
import type { Role } from "@/lib/permissions";
import { recordAttachments, withStoredFiles } from "@/modules/attachments/service";
import { notifyTicket } from "@/modules/notifications/tickets";
import { startTicketSla, updateTicketSla } from "@/modules/sla/service";
import {
  ACTIVE_STATUSES,
  canAssign,
  nextStatuses,
  OPEN_STATUSES,
  type AssignContext,
  type Priority,
  type Status,
} from "./rules";

export const PAGE_SIZE = 25;

const requester = alias(users, "requester");
const assignee = alias(users, "assignee");
const isStaffArea = sql<boolean>`${tickets.areaId} in (select staff_area_ids())`;

// Al desactivar el SLA se dejan de mostrar los límites, sin borrar lo medido.
const slaEnabled = (orgId: string) =>
  sql`exists (select 1 from ${slaSettings} where ${slaSettings.organizationId} = ${orgId} and ${slaSettings.enabled})`;

export const isOverdue = and(
  inArray(tickets.status, ACTIVE_STATUSES),
  or(
    sql`${ticketSla.resolutionDueAt} <= now()`,
    sql`${ticketSla.responseDueAt} <= now()`,
    sql`${ticketSla.runningSince} is null and ${ticketSla.usedSeconds} >= ${ticketSla.resolutionTarget}`,
  ),
);

/** Categorías disponibles para un ticket nuevo, con su área. */
export function listTicketOptions(orgId: string, userId: string) {
  return withTenant(orgId, userId, (tx) =>
    tx
      .select({
        categoryId: categories.id,
        category: categories.name,
        areaId: areas.id,
        area: areas.name,
        isConfidential: areas.isConfidential,
        requiresApproval: categories.requiresApproval,
      })
      .from(categories)
      .innerJoin(areas, eq(areas.id, categories.areaId))
      .where(
        and(
          eq(areas.organizationId, orgId),
          eq(areas.isActive, true),
          eq(categories.isActive, true),
        ),
      )
      .orderBy(asc(areas.name), asc(categories.name)),
  );
}

export function createTicket(
  orgId: string,
  userId: string,
  input: { categoryId: string; title: string; description: string; priority: Priority },
  files: File[] = [],
): Promise<number> {
  return withStoredFiles(orgId, files, (stored) =>
    withTenant(orgId, userId, async (tx) => {
      const [category] = await tx
        .select({ areaId: categories.areaId })
        .from(categories)
        .innerJoin(areas, eq(areas.id, categories.areaId))
        .where(
          and(
            eq(categories.id, input.categoryId),
            eq(categories.organizationId, orgId),
            eq(categories.isActive, true),
            eq(areas.isActive, true),
          ),
        );
      if (!category) throw new UserError("Esa categoría ya no está disponible. Elige otra.");
      const [ticket] = await tx
        .insert(tickets)
        .values({ ...input, areaId: category.areaId, organizationId: orgId, requesterId: userId })
        .returning();
      await recordAttachments(
        tx,
        { organizationId: orgId, ticketId: ticket.id, uploadedBy: userId },
        stored,
      );
      await startTicketSla(tx, ticket);
      await notifyTicket(tx, ticket, userId, { kind: "created" });
      return ticket.number;
    }),
  );
}

export type TicketFilter = {
  /** `mine`: los que pidió. `staff`: los de las áreas que atiende. */
  scope: "mine" | "staff";
  /** `active`: abiertos que ya no esperan aprobación. */
  status?: Status | "open" | "active";
  areaId?: string;
  priority?: Priority;
  assignee?: "me" | "none";
  /** Rebasó el límite para responder o para resolver. */
  overdue?: boolean;
  search?: string;
  page?: number;
  pageSize?: number;
};

export function listTickets(orgId: string, userId: string, filter: TicketFilter) {
  const { page = 1, pageSize = PAGE_SIZE } = filter;
  const conditions: (SQL | undefined)[] = [
    eq(tickets.organizationId, orgId),
    filter.scope === "mine" ? eq(tickets.requesterId, userId) : isStaffArea,
    filter.status === "open" ? inArray(tickets.status, OPEN_STATUSES) : undefined,
    filter.status === "active" ? inArray(tickets.status, ACTIVE_STATUSES) : undefined,
    filter.status && filter.status !== "open" && filter.status !== "active"
      ? eq(tickets.status, filter.status)
      : undefined,
    filter.areaId ? eq(tickets.areaId, filter.areaId) : undefined,
    filter.priority ? eq(tickets.priority, filter.priority) : undefined,
    filter.assignee === "me" ? eq(tickets.assigneeId, userId) : undefined,
    filter.assignee === "none" ? isNull(tickets.assigneeId) : undefined,
    filter.overdue ? isOverdue : undefined,
    filter.search ? matches(filter.search) : undefined,
  ];
  return withTenant(orgId, userId, async (tx) => {
    const rows = await tx
      .select({
        id: tickets.id,
        number: tickets.number,
        title: tickets.title,
        status: tickets.status,
        priority: tickets.priority,
        area: areas.name,
        requester: requester.name,
        assignee: assignee.name,
        updatedAt: tickets.updatedAt,
        sla: ticketSla,
      })
      .from(tickets)
      .innerJoin(areas, eq(areas.id, tickets.areaId))
      .innerJoin(requester, eq(requester.id, tickets.requesterId))
      .leftJoin(assignee, eq(assignee.id, tickets.assigneeId))
      .leftJoin(ticketSla, and(eq(ticketSla.ticketId, tickets.id), slaEnabled(orgId)))
      .where(and(...conditions))
      // Al atender: primero lo más urgente y lo que lleva más tiempo. Al pedir: lo más reciente.
      .orderBy(
        ...(filter.scope === "staff"
          ? [desc(tickets.priority), asc(tickets.number)]
          : [desc(tickets.number)]),
      )
      .limit(pageSize + 1)
      .offset((page - 1) * pageSize);
    return { tickets: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
  });
}

function matches(search: string): SQL | undefined {
  const number = /^#?(\d{1,9})$/.exec(search)?.[1];
  const title = ilike(tickets.title, `%${search.replace(/[\\%_]/g, "\\$&")}%`);
  return number ? or(eq(tickets.number, Number(number)), title) : title;
}

type Access = AssignContext & { isStaff: boolean };

/** Ticket con lo que la persona puede hacer en él. Con `lock`, lo bloquea para modificarlo. */
async function loadTicket(
  tx: Tx,
  role: Role,
  orgId: string,
  userId: string,
  number: number,
  { lock = false } = {},
) {
  const query = tx
    .select({
      ticket: tickets,
      area: { name: areas.name, isConfidential: areas.isConfidential },
      category: categories.name,
      isStaff: isStaffArea,
      isManager: areaMembers.isManager,
    })
    .from(tickets)
    .innerJoin(areas, eq(areas.id, tickets.areaId))
    .innerJoin(categories, eq(categories.id, tickets.categoryId))
    .leftJoin(
      areaMembers,
      and(eq(areaMembers.areaId, tickets.areaId), eq(areaMembers.userId, userId)),
    )
    .where(and(eq(tickets.organizationId, orgId), eq(tickets.number, number)));
  const [row] = lock ? await query.for("update", { of: tickets }) : await query;
  if (!row) return null;
  const access: Access = {
    userId,
    assigneeId: row.ticket.assigneeId,
    isStaff: row.isStaff,
    isMember: row.isManager !== null,
    canAssignOthers: row.isManager === true || (role === "admin" && !row.area.isConfidential),
  };
  return { ...row, access };
}

function changeTicket<T>(
  orgId: string,
  userId: string,
  number: number,
  fn: (tx: Tx, loaded: NonNullable<Awaited<ReturnType<typeof loadTicket>>>) => Promise<T>,
): Promise<T> {
  return withTenant(orgId, userId, async (tx, role) => {
    const loaded = await loadTicket(tx, role, orgId, userId, number, { lock: true });
    if (!loaded) throw new UserError("No se encontró el ticket.");
    return fn(tx, loaded);
  });
}

function listAreaMembers(tx: Tx, areaId: string) {
  return tx
    .select({ userId: users.id, name: users.name })
    .from(areaMembers)
    .innerJoin(users, eq(users.id, areaMembers.userId))
    .where(eq(areaMembers.areaId, areaId))
    .orderBy(asc(users.name));
}

/** Detalle completo, o null si no existe o la persona no puede verlo. */
export function getTicket(orgId: string, userId: string, number: number) {
  return withTenant(orgId, userId, async (tx, role) => {
    const loaded = await loadTicket(tx, role, orgId, userId, number);
    if (!loaded) return null;
    const { ticket, area, category, access } = loaded;

    const ticketComments = await tx
      .select({
        id: comments.id,
        author: users.name,
        body: comments.body,
        isInternal: comments.isInternal,
        createdAt: comments.createdAt,
      })
      .from(comments)
      .innerJoin(users, eq(users.id, comments.authorId))
      .where(eq(comments.ticketId, ticket.id))
      .orderBy(asc(comments.createdAt));
    const events = await tx
      .select({
        id: ticketEvents.id,
        actor: users.name,
        type: ticketEvents.type,
        fromValue: ticketEvents.fromValue,
        toValue: ticketEvents.toValue,
        createdAt: ticketEvents.createdAt,
      })
      .from(ticketEvents)
      .leftJoin(users, eq(users.id, ticketEvents.actorId))
      .where(eq(ticketEvents.ticketId, ticket.id))
      .orderBy(asc(ticketEvents.createdAt));

    // Los eventos de asignación guardan el id; aquí se cambia por el nombre.
    const personIds = new Set([ticket.requesterId]);
    if (ticket.assigneeId) personIds.add(ticket.assigneeId);
    for (const e of events) {
      if (e.type !== "assignee") continue;
      if (e.fromValue) personIds.add(e.fromValue);
      if (e.toValue) personIds.add(e.toValue);
    }
    const people = await tx
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(inArray(users.id, [...personIds]));
    const nameOf = (id: string | null) => people.find((p) => p.id === id)?.name ?? null;

    const files = await tx
      .select({
        id: attachments.id,
        commentId: attachments.commentId,
        fileName: attachments.fileName,
        contentType: attachments.contentType,
        size: attachments.size,
      })
      .from(attachments)
      .where(eq(attachments.ticketId, ticket.id))
      .orderBy(asc(attachments.createdAt), asc(attachments.fileName));
    const [decision] = await tx
      .select({
        decision: approvals.decision,
        reason: approvals.reason,
        decidedBy: users.name,
        decidedAt: approvals.decidedAt,
      })
      .from(approvals)
      .innerJoin(users, eq(users.id, approvals.decidedBy))
      .where(eq(approvals.ticketId, ticket.id))
      .orderBy(desc(approvals.decidedAt))
      .limit(1);
    const [sla] = await tx
      .select()
      .from(ticketSla)
      .where(and(eq(ticketSla.ticketId, ticket.id), slaEnabled(orgId)));
    const { rows: allowed } = await tx.execute<{ approve: boolean; move: boolean }>(
      sql`select can_approve(${ticket.id}) as approve, can_move_ticket(${ticket.id}) as move`,
    );

    const isActive = ACTIVE_STATUSES.includes(ticket.status);
    const isOpen = OPEN_STATUSES.includes(ticket.status);
    return {
      ticket,
      area,
      category,
      requester: nameOf(ticket.requesterId)!,
      assignee: nameOf(ticket.assigneeId),
      files: files.filter((f) => !f.commentId),
      comments: ticketComments.map((c) => ({
        ...c,
        files: files.filter((f) => f.commentId === c.id),
      })),
      decision: decision ?? null,
      sla: sla ?? null,
      canApprove: allowed[0].approve,
      canMove: allowed[0].move,
      events: events.map((e) =>
        e.type === "assignee"
          ? { ...e, fromValue: nameOf(e.fromValue), toValue: nameOf(e.toValue) }
          : e,
      ),
      isOpen,
      isStaff: access.isStaff,
      transitions: nextStatuses(ticket.status, access.isStaff),
      canComment: ticket.status !== "closed" && ticket.status !== "rejected",
      canTake: isActive && access.isMember && ticket.assigneeId === null,
      canRelease: isActive && ticket.assigneeId === userId,
      assignable:
        isActive && access.canAssignOthers ? await listAreaMembers(tx, ticket.areaId) : null,
    };
  });
}

export async function assignTicket(
  orgId: string,
  userId: string,
  number: number,
  assigneeId: string | null,
) {
  await changeTicket(orgId, userId, number, async (tx, { ticket, access }) => {
    if (ticket.status === "pending_approval") {
      throw new UserError("El ticket todavía espera aprobación.");
    }
    if (!OPEN_STATUSES.includes(ticket.status))
      throw new UserError("El ticket ya no está abierto.");
    if (!canAssign(access, assigneeId)) {
      throw new UserError(
        access.isMember && ticket.assigneeId && assigneeId === userId
          ? "Otra persona ya tomó este ticket."
          : "No tienes permiso para asignar este ticket.",
      );
    }
    if (assigneeId) {
      const members = await listAreaMembers(tx, ticket.areaId);
      if (!members.some((m) => m.userId === assigneeId)) {
        throw new UserError("Esa persona no atiende el área de este ticket.");
      }
    }
    // Tomar un ticket nuevo es empezar a atenderlo; asignarlo a alguien más, no.
    const starts = assigneeId === userId && ticket.status === "new";
    const [updated] = await tx
      .update(tickets)
      .set({ assigneeId, ...(starts && { status: "in_progress" }) })
      .where(eq(tickets.id, ticket.id))
      .returning();
    await updateTicketSla(tx, updated, { status: updated.status });
    if (assigneeId && assigneeId !== ticket.assigneeId) {
      await notifyTicket(tx, updated, userId, { kind: "assigned" });
    }
  });
}

export async function changeStatus(orgId: string, userId: string, number: number, status: Status) {
  await changeTicket(orgId, userId, number, async (tx, { ticket, access }) => {
    if (!nextStatuses(ticket.status, access.isStaff).includes(status)) {
      throw new UserError("El ticket cambió o no puedes hacer ese cambio. Recarga la página.");
    }
    let change: { status: Status; assigneeId?: null } = { status };
    if (ticket.status === "resolved" && status === "in_progress") {
      // Quien lo atendía pudo haber salido del área mientras estaba resuelto.
      const members = await listAreaMembers(tx, ticket.areaId);
      const available = members.some((m) => m.userId === ticket.assigneeId);
      if (!available) change = { status: "new", assigneeId: null };
    } else if (status !== "closed" && !ticket.assigneeId) {
      throw new UserError("Primero alguien debe tomar el ticket.");
    }
    const [updated] = await tx
      .update(tickets)
      .set(change)
      .where(eq(tickets.id, ticket.id))
      .returning();
    await updateTicketSla(tx, updated, { status: updated.status });
    await notifyTicket(tx, updated, userId, {
      kind: "status",
      from: ticket.status,
      to: updated.status,
    });
  });
}

export async function changePriority(
  orgId: string,
  userId: string,
  number: number,
  priority: Priority,
) {
  await changeTicket(orgId, userId, number, async (tx, { ticket, access }) => {
    if (!access.isStaff) throw new UserError("No tienes permiso para cambiar la prioridad.");
    if (!OPEN_STATUSES.includes(ticket.status))
      throw new UserError("El ticket ya no está abierto.");
    if (ticket.priority === priority) return;
    await tx.update(tickets).set({ priority }).where(eq(tickets.id, ticket.id));
    await updateTicketSla(tx, ticket, {
      status: ticket.status,
      retarget: { areaId: ticket.areaId, priority },
    });
  });
}

export async function addComment(
  orgId: string,
  userId: string,
  number: number,
  input: { body: string; isInternal: boolean },
  files: File[] = [],
) {
  await withStoredFiles(orgId, files, (stored) =>
    changeTicket(orgId, userId, number, async (tx, { ticket, access }) => {
      if (ticket.status === "closed" || ticket.status === "rejected") {
        throw new UserError("El ticket está cerrado y ya no admite comentarios.");
      }
      if (input.isInternal && !access.isStaff) {
        throw new UserError("Solo el equipo que atiende puede escribir notas internas.");
      }
      const [comment] = await tx
        .insert(comments)
        .values({ ...input, organizationId: orgId, ticketId: ticket.id, authorId: userId })
        .returning({ id: comments.id });
      await recordAttachments(
        tx,
        { organizationId: orgId, ticketId: ticket.id, commentId: comment.id, uploadedBy: userId },
        stored,
      );
      // La respuesta que se esperaba ya llegó.
      const isPublic = !input.isInternal;
      const isRequester = ticket.requesterId === userId;
      const resumes = ticket.status === "waiting" && isRequester && isPublic;
      const status = resumes ? "in_progress" : ticket.status;
      if (resumes) await tx.update(tickets).set({ status }).where(eq(tickets.id, ticket.id));
      await updateTicketSla(tx, ticket, {
        status,
        responded: isPublic && access.isStaff && !isRequester,
      });
      await notifyTicket(tx, ticket, userId, { kind: "commented", ...input });
    }),
  );
}

export async function decideApproval(
  orgId: string,
  userId: string,
  number: number,
  input: { decision: "approved" | "rejected"; reason: string },
) {
  await changeTicket(orgId, userId, number, async (tx, { ticket }) => {
    if (ticket.status !== "pending_approval") {
      throw new UserError("Esta solicitud ya no espera aprobación. Recarga la página.");
    }
    if (ticket.requesterId === userId)
      throw new UserError("No puedes decidir sobre tu propia solicitud.");
    const { rows } = await tx.execute<{ ok: boolean }>(sql`select can_approve(${ticket.id}) as ok`);
    if (!rows[0].ok) throw new UserError("Solo un responsable del área puede decidir.");
    if (input.decision === "rejected" && !input.reason) {
      throw new UserError("Escribe el motivo del rechazo.");
    }
    // Un trigger cambia el estado del ticket.
    await tx
      .insert(approvals)
      .values({ ...input, organizationId: orgId, ticketId: ticket.id, decidedBy: userId });
    const approved = input.decision === "approved";
    const status = approved ? "new" : "rejected";
    await updateTicketSla(tx, ticket, { status });
    await notifyTicket(tx, { ...ticket, status }, userId, {
      kind: "decided",
      approved,
      reason: input.reason,
    });
  });
}

/** Cambia la categoría y, con ella, el área. Devuelve si la persona aún puede ver el ticket. */
export function moveTicket(
  orgId: string,
  userId: string,
  number: number,
  categoryId: string,
): Promise<boolean> {
  return changeTicket(orgId, userId, number, async (tx, { ticket }) => {
    const { rows } = await tx.execute<{ ok: boolean }>(
      sql`select can_move_ticket(${ticket.id}) as ok`,
    );
    if (!rows[0].ok) throw new UserError("No tienes permiso para mover este ticket.");
    if (ticket.categoryId === categoryId)
      throw new UserError("El ticket ya está en esa categoría.");
    const [target] = await tx
      .select({ areaId: categories.areaId, requiresApproval: categories.requiresApproval })
      .from(categories)
      .innerJoin(areas, eq(areas.id, categories.areaId))
      .where(
        and(
          eq(categories.id, categoryId),
          eq(categories.organizationId, orgId),
          eq(categories.isActive, true),
          eq(areas.isActive, true),
        ),
      );
    if (!target) throw new UserError("Esa categoría ya no está disponible. Elige otra.");

    // Mismo resultado que move_ticket. El reloj se ajusta antes: después de mover, quizá ya no
    // se pueda ver el ticket.
    const changesArea = target.areaId !== ticket.areaId;
    const status: Status = target.requiresApproval
      ? "pending_approval"
      : changesArea || ticket.status === "pending_approval"
        ? "new"
        : ticket.status;
    await updateTicketSla(tx, ticket, {
      status,
      ...(changesArea && { retarget: { areaId: target.areaId, priority: ticket.priority } }),
    });
    await tx.execute(sql`select move_ticket(${ticket.id}, ${categoryId})`);
    if (changesArea || (status === "pending_approval" && ticket.status !== status)) {
      const moved = { ...ticket, areaId: target.areaId, status, assigneeId: null };
      await notifyTicket(tx, moved, userId, { kind: "moved" });
    }
    return (await tx.$count(tickets, eq(tickets.id, ticket.id))) > 0;
  });
}
