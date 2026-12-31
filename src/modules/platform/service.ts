import { and, asc, eq, isNull } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { invitations, organizations, platformAdmins } from "@/db/schema";
import { withUser } from "@/db/tenant";
import { UserError } from "@/lib/errors";
import { createInvitation } from "@/modules/invitations/service";

export function isPlatformAdmin(userId: string): Promise<boolean> {
  return withUser(userId, checkPlatformAdmin);
}

async function checkPlatformAdmin(tx: Tx): Promise<boolean> {
  return (await tx.select().from(platformAdmins)).length > 0;
}

function withPlatformAdmin<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withUser(userId, async (tx) => {
    if (!(await checkPlatformAdmin(tx))) throw new UserError("No tienes permiso para hacer esto.");
    return fn(tx);
  });
}

export function listClients(userId: string) {
  return withPlatformAdmin(userId, async (tx) => {
    const orgs = await tx.select().from(organizations).orderBy(asc(organizations.name));
    const pending = await tx
      .select({ organizationId: invitations.organizationId, email: invitations.email })
      .from(invitations)
      .where(and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt)));
    return orgs.map((org) => ({
      ...org,
      pendingAdmins: pending.filter((i) => i.organizationId === org.id).map((i) => i.email),
    }));
  });
}

export function createClient(
  userId: string,
  input: { name: string; slug: string; adminEmail: string },
): Promise<string> {
  return withPlatformAdmin(userId, async (tx) => {
    const [org] = await tx
      .insert(organizations)
      .values({ name: input.name, slug: input.slug })
      .onConflictDoNothing({ target: organizations.slug })
      .returning({ id: organizations.id });
    if (!org) throw new UserError("Esa dirección ya está en uso. Elige otra.");
    return createInvitation(tx, {
      organizationId: org.id,
      email: input.adminEmail,
      role: "admin",
      invitedBy: userId,
    });
  });
}

export function inviteClientAdmin(userId: string, organizationId: string, email: string) {
  return withPlatformAdmin(userId, async (tx) => {
    const [org] = await tx
      .select({ status: organizations.status })
      .from(organizations)
      .where(eq(organizations.id, organizationId));
    if (org?.status !== "active") throw new UserError("La empresa no existe o está suspendida.");
    // El super admin no ve las invitaciones de otros roles, y solo puede haber una por correo.
    try {
      return await createInvitation(tx, { organizationId, email, role: "admin", invitedBy: userId });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      throw new UserError("Ese correo ya tiene una invitación pendiente con otro rol.");
    }
  });
}

function isUniqueViolation(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined;
  return (cause as { code?: string } | undefined)?.code === "23505";
}

export async function setClientStatus(
  userId: string,
  organizationId: string,
  status: "active" | "suspended",
): Promise<void> {
  await withPlatformAdmin(userId, (tx) =>
    tx.update(organizations).set({ status }).where(eq(organizations.id, organizationId)),
  );
}
