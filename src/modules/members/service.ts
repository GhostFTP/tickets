import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { invitations, memberships, organizations, users } from "@/db/schema";
import { withTenant, withUser } from "@/db/tenant";
import { UserError } from "@/lib/errors";
import { assertCan, type Role } from "@/lib/permissions";
import { createInvitation } from "@/modules/invitations/service";

export function listMyOrganizations(userId: string) {
  return withUser(userId, (tx) =>
    tx
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        status: organizations.status,
        role: memberships.role,
      })
      .from(memberships)
      .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
      .where(and(eq(memberships.userId, userId), eq(memberships.status, "active")))
      .orderBy(asc(organizations.name)),
  );
}

export function listPeople(orgId: string, userId: string) {
  return withTenant(orgId, userId, async (tx, role) => {
    assertCan(role, "members:manage");
    const members = await tx
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        role: memberships.role,
        status: memberships.status,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.organizationId, orgId))
      .orderBy(asc(users.name));
    const pending = await tx
      .select({
        id: invitations.id,
        email: invitations.email,
        role: invitations.role,
        expiresAt: invitations.expiresAt,
        expired: sql<boolean>`${invitations.expiresAt} <= now()`,
      })
      .from(invitations)
      .where(
        and(
          eq(invitations.organizationId, orgId),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
        ),
      )
      .orderBy(asc(invitations.email));
    return { members, pending };
  });
}

export function inviteMember(
  orgId: string,
  userId: string,
  input: { email: string; role: Role },
): Promise<string> {
  return withTenant(orgId, userId, async (tx, role) => {
    assertCan(role, "members:manage");
    const [member] = await tx
      .select({ userId: users.id })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.organizationId, orgId),
          eq(memberships.status, "active"),
          eq(users.email, input.email),
        ),
      );
    if (member) throw new UserError("Esa persona ya pertenece a la empresa.");
    return createInvitation(tx, { organizationId: orgId, ...input, invitedBy: userId });
  });
}

export async function revokeInvitation(orgId: string, userId: string, invitationId: string) {
  await withTenant(orgId, userId, async (tx, role) => {
    assertCan(role, "members:manage");
    await tx
      .update(invitations)
      .set({ revokedAt: sql`now()` })
      .where(
        and(
          eq(invitations.id, invitationId),
          eq(invitations.organizationId, orgId),
          isNull(invitations.acceptedAt),
        ),
      );
  });
}

export async function updateMember(
  orgId: string,
  userId: string,
  memberId: string,
  change: { role: Role } | { status: "active" | "disabled" },
) {
  await withTenant(orgId, userId, async (tx, role) => {
    assertCan(role, "members:manage");
    // En serie por empresa: dos administradores no pueden quitarse el rol a la vez.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${orgId}, 0))`);
    const updated = await tx
      .update(memberships)
      .set(change)
      .where(and(eq(memberships.organizationId, orgId), eq(memberships.userId, memberId)))
      .returning({ userId: memberships.userId });
    // También ocurre si, mientras esperaba, quien hace el cambio dejó de ser administrador.
    if (!updated.length) throw new UserError("No se encontró a esa persona en la empresa.");
    const admins = await tx.$count(
      memberships,
      and(
        eq(memberships.organizationId, orgId),
        eq(memberships.role, "admin"),
        eq(memberships.status, "active"),
      ),
    );
    // Lanzar el error revierte el cambio.
    if (admins === 0) throw new UserError("La empresa debe conservar al menos un administrador.");
  });
}
