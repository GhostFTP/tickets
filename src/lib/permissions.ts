import { UserError } from "./errors";

export const ROLES = ["requester", "agent", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  requester: "Solicitante",
  agent: "Agente",
  admin: "Administrador",
};

// Lo que no aparece aquí no está permitido.
const PERMISSIONS = {
  "members:manage": ["admin"],
  "areas:manage": ["admin"],
  "settings:manage": ["admin"],
} satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export function assertCan(role: Role, permission: Permission): void {
  if (!can(role, permission)) throw new UserError("No tienes permiso para hacer esto.");
}
