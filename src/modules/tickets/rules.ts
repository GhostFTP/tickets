// Reglas de los tickets sin acceso a la base, para probarlas y usarlas también en pantallas.

export const STATUS_LABELS = {
  pending_approval: "Pendiente de aprobación",
  new: "Nuevo",
  in_progress: "En progreso",
  waiting: "En espera del solicitante",
  resolved: "Resuelto",
  closed: "Cerrado",
  rejected: "Rechazado",
} as const;
export type Status = keyof typeof STATUS_LABELS;

export const PRIORITY_LABELS = { low: "Baja", normal: "Normal", high: "Alta", urgent: "Urgente" } as const;
export type Priority = keyof typeof PRIORITY_LABELS;

export const STATUSES = Object.keys(STATUS_LABELS) as [Status, ...Status[]];
export const PRIORITIES = Object.keys(PRIORITY_LABELS) as [Priority, ...Priority[]];
/** Los que ya se pueden atender. */
export const ACTIVE_STATUSES: Status[] = ["new", "in_progress", "waiting"];
export const OPEN_STATUSES: Status[] = ["pending_approval", ...ACTIVE_STATUSES];

const STAFF: Partial<Record<Status, Status[]>> = {
  new: ["in_progress"],
  in_progress: ["waiting", "resolved"],
  waiting: ["in_progress", "resolved"],
  resolved: ["in_progress", "closed"],
};
const REQUESTER: Partial<Record<Status, Status[]>> = {
  resolved: ["in_progress", "closed"],
};

/** Estados a los que la persona puede pasar el ticket. */
export function nextStatuses(status: Status, isStaff: boolean): Status[] {
  return (isStaff ? STAFF : REQUESTER)[status] ?? [];
}

/** Texto del botón que hace el cambio. */
export function transitionLabel(from: Status, to: Status): string {
  if (from === "resolved" && to === "in_progress") return "Reabrir";
  if (from === "waiting" && to === "in_progress") return "Continuar";
  const labels: Partial<Record<Status, string>> = {
    in_progress: "Iniciar",
    waiting: "Poner en espera del solicitante",
    resolved: "Marcar como resuelto",
    closed: "Cerrar ticket",
  };
  return labels[to] ?? STATUS_LABELS[to];
}

export type AssignContext = {
  userId: string;
  assigneeId: string | null;
  /** Integra el área del ticket. */
  isMember: boolean;
  /** Responsable del área, o administrador si el área no es confidencial. */
  canAssignOthers: boolean;
};

/** Un agente solo toma un ticket libre o suelta el suyo; el responsable asigna a cualquiera. */
export function canAssign(ctx: AssignContext, newAssigneeId: string | null): boolean {
  if (ctx.canAssignOthers) return true;
  if (!ctx.isMember) return false;
  if (newAssigneeId === null) return ctx.assigneeId === ctx.userId;
  return newAssigneeId === ctx.userId && ctx.assigneeId === null;
}
