"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { runAction, type ActionResult } from "@/lib/action";
import { requireOrganization } from "@/lib/session";
import {
  commentSchema,
  idSchema,
  prioritySchema,
  statusSchema,
  ticketNumberSchema,
  ticketSchema,
} from "@/lib/validation";
import {
  addComment,
  assignTicket,
  changePriority,
  changeStatus,
  createTicket,
  decideApproval,
  moveTicket,
} from "@/modules/tickets/service";

/** Un campo de archivos sin selección llega como un archivo vacío, sin nombre o llamado "undefined". */
const filesOf = (data: FormData) =>
  data
    .getAll("files")
    .filter((value) => value instanceof File)
    .filter((file) => file.size > 0 || (file.name !== "" && file.name !== "undefined"));

export async function createTicketAction(slug: string, data: FormData) {
  return runAction(async () => {
    const { user, org } = await requireOrganization(slug);
    const number = await createTicket(
      org.id,
      user.id,
      ticketSchema.parse(Object.fromEntries(data)),
      filesOf(data),
    );
    revalidatePath(`/o/${org.slug}`, "layout");
    redirect(`/o/${org.slug}/tickets/${number}`);
  });
}

function onTicket(
  slug: string,
  number: number,
  fn: (orgId: string, userId: string, number: number) => Promise<ActionResult | void>,
) {
  return runAction(async () => {
    const { user, org } = await requireOrganization(slug);
    const result = await fn(org.id, user.id, ticketNumberSchema.parse(number));
    revalidatePath(`/o/${org.slug}`, "layout");
    return result ?? {};
  });
}

export async function takeTicketAction(slug: string, number: number) {
  return onTicket(slug, number, (orgId, userId, n) => assignTicket(orgId, userId, n, userId));
}

export async function releaseTicketAction(slug: string, number: number) {
  return onTicket(slug, number, (orgId, userId, n) => assignTicket(orgId, userId, n, null));
}

export async function assignTicketAction(slug: string, number: number, data: FormData) {
  return onTicket(slug, number, async (orgId, userId, n) => {
    const value = data.get("assigneeId");
    await assignTicket(orgId, userId, n, value ? idSchema.parse(value) : null);
    return { message: "Asignación actualizada." };
  });
}

export async function changeStatusAction(slug: string, number: number, status: string) {
  return onTicket(slug, number, (orgId, userId, n) =>
    changeStatus(orgId, userId, n, statusSchema.parse(status)),
  );
}

export async function changePriorityAction(slug: string, number: number, data: FormData) {
  return onTicket(slug, number, async (orgId, userId, n) => {
    await changePriority(orgId, userId, n, prioritySchema.parse(data.get("priority")));
    return { message: "Prioridad actualizada." };
  });
}

export async function addCommentAction(slug: string, number: number, data: FormData) {
  return onTicket(slug, number, async (orgId, userId, n) => {
    await addComment(
      orgId,
      userId,
      n,
      commentSchema.parse(Object.fromEntries(data)),
      filesOf(data),
    );
    return { reset: true };
  });
}

export async function approveAction(slug: string, number: number) {
  return onTicket(slug, number, (orgId, userId, n) =>
    decideApproval(orgId, userId, n, { decision: "approved", reason: "" }),
  );
}

export async function rejectAction(slug: string, number: number, data: FormData) {
  return onTicket(slug, number, async (orgId, userId, n) => {
    const reason = z
      .string({ error: "Escribe el motivo del rechazo." })
      .trim()
      .min(1, "Escribe el motivo del rechazo.")
      .max(1000, "El motivo debe tener máximo 1,000 caracteres.")
      .parse(data.get("reason"));
    await decideApproval(orgId, userId, n, { decision: "rejected", reason });
  });
}

export async function moveTicketAction(slug: string, number: number, data: FormData) {
  let visible = true;
  const result = await onTicket(slug, number, async (orgId, userId, n) => {
    visible = await moveTicket(orgId, userId, n, idSchema.parse(data.get("categoryId")));
    return { message: "Ticket movido." };
  });
  // Quien lo mueve a un área que no atiende deja de verlo.
  if (!result.error && !visible) redirect(`/o/${encodeURIComponent(slug)}/tickets`);
  return result;
}
