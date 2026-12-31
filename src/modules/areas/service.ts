import { and, asc, eq, ne, notExists, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { isUniqueViolation } from "@/db/errors";
import { areaMembers, areas, categories, memberships, users } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { UserError } from "@/lib/errors";
import { assertCan, can } from "@/lib/permissions";

export type AreaInput = { name: string; description: string; isConfidential: boolean };
export type CategoryInput = { name: string; requiresApproval: boolean };

async function rejectDuplicate<T>(message: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isUniqueViolation(error)) throw new UserError(message);
    throw error;
  }
}

async function canManageMembers(tx: Tx, areaId: string): Promise<boolean> {
  const { rows } = await tx.execute<{ ok: boolean }>(
    sql`select can_manage_area_members(${areaId}) as ok`,
  );
  return rows[0].ok;
}

/** Áreas que atiende la persona. */
export function listMyAreas(orgId: string, userId: string) {
  return withTenant(orgId, userId, (tx) =>
    tx
      .select({ id: areas.id, name: areas.name, isManager: areaMembers.isManager })
      .from(areaMembers)
      .innerJoin(areas, eq(areas.id, areaMembers.areaId))
      .where(and(eq(areaMembers.organizationId, orgId), eq(areaMembers.userId, userId)))
      .orderBy(asc(areas.name)),
  );
}

/** Todas las áreas para un administrador; para los demás, solo las que tienen a su cargo. */
export function listAreas(orgId: string, userId: string) {
  return withTenant(orgId, userId, async (tx, role) => {
    const all = await tx
      .select()
      .from(areas)
      .where(eq(areas.organizationId, orgId))
      .orderBy(asc(areas.name));
    const members = await tx
      .select({ areaId: areaMembers.areaId, userId: areaMembers.userId, isManager: areaMembers.isManager })
      .from(areaMembers)
      .where(eq(areaMembers.organizationId, orgId));
    return all
      .map((area) => {
        const own = members.filter((m) => m.areaId === area.id);
        return {
          ...area,
          memberCount: own.length,
          hasManager: own.some((m) => m.isManager),
          isMine: own.some((m) => m.isManager && m.userId === userId),
        };
      })
      .filter((area) => area.isMine || can(role, "areas:manage"));
  });
}

/** Detalle de un área, o null si no existe o la persona no la administra ni es responsable. */
export function getArea(orgId: string, userId: string, areaId: string) {
  return withTenant(orgId, userId, async (tx, role) => {
    const [area] = await tx
      .select()
      .from(areas)
      .where(and(eq(areas.id, areaId), eq(areas.organizationId, orgId)));
    if (!area) return null;

    const members = await tx
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        isManager: areaMembers.isManager,
      })
      .from(areaMembers)
      .innerJoin(users, eq(users.id, areaMembers.userId))
      .where(eq(areaMembers.areaId, areaId))
      .orderBy(asc(users.name));
    const canConfigure = can(role, "areas:manage");
    if (!canConfigure && !members.some((m) => m.isManager && m.userId === userId)) return null;

    const areaCategories = await tx
      .select()
      .from(categories)
      .where(eq(categories.areaId, areaId))
      .orderBy(asc(categories.name));
    const canChangeMembers = await canManageMembers(tx, areaId);
    const candidates = canChangeMembers
      ? await tx
          .select({ userId: users.id, name: users.name, email: users.email })
          .from(memberships)
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(
            and(
              eq(memberships.organizationId, orgId),
              eq(memberships.status, "active"),
              ne(memberships.role, "requester"),
              notExists(
                tx
                  .select()
                  .from(areaMembers)
                  .where(and(eq(areaMembers.areaId, areaId), eq(areaMembers.userId, memberships.userId))),
              ),
            ),
          )
          .orderBy(asc(users.name))
      : [];
    return { area, members, categories: areaCategories, candidates, canConfigure, canChangeMembers };
  });
}

export function createArea(orgId: string, userId: string, input: AreaInput): Promise<string> {
  return rejectDuplicate("Ya existe un área con ese nombre.", () =>
    withTenant(orgId, userId, async (tx, role) => {
      assertCan(role, "areas:manage");
      const [area] = await tx
        .insert(areas)
        .values({ ...input, organizationId: orgId })
        .returning({ id: areas.id });
      return area.id;
    }),
  );
}

export async function updateArea(
  orgId: string,
  userId: string,
  areaId: string,
  input: AreaInput & { isActive: boolean },
) {
  await rejectDuplicate("Ya existe un área con ese nombre.", () =>
    withTenant(orgId, userId, async (tx, role) => {
      assertCan(role, "areas:manage");
      const [current] = await tx
        .select({ isConfidential: areas.isConfidential })
        .from(areas)
        .where(and(eq(areas.id, areaId), eq(areas.organizationId, orgId)));
      if (!current) throw new UserError("No se encontró el área.");
      if (current.isConfidential && !input.isConfidential && !(await canManageMembers(tx, areaId))) {
        throw new UserError("Solo un responsable del área puede quitar la confidencialidad.");
      }
      await tx.update(areas).set(input).where(eq(areas.id, areaId));
    }),
  );
}

export async function createCategory(
  orgId: string,
  userId: string,
  areaId: string,
  input: CategoryInput,
) {
  await rejectDuplicate("Esa categoría ya existe en el área.", () =>
    withTenant(orgId, userId, async (tx, role) => {
      assertCan(role, "areas:manage");
      const [area] = await tx
        .select({ id: areas.id })
        .from(areas)
        .where(and(eq(areas.id, areaId), eq(areas.organizationId, orgId)));
      if (!area) throw new UserError("No se encontró el área.");
      await tx.insert(categories).values({ ...input, organizationId: orgId, areaId });
    }),
  );
}

export async function updateCategory(
  orgId: string,
  userId: string,
  categoryId: string,
  input: CategoryInput & { isActive: boolean },
) {
  await rejectDuplicate("Esa categoría ya existe en el área.", () =>
    withTenant(orgId, userId, async (tx, role) => {
      assertCan(role, "areas:manage");
      const updated = await tx
        .update(categories)
        .set(input)
        .where(and(eq(categories.id, categoryId), eq(categories.organizationId, orgId)))
        .returning({ id: categories.id });
      if (!updated.length) throw new UserError("No se encontró la categoría.");
    }),
  );
}

/** Transacción para cambiar integrantes, en serie con los cambios de rol de la empresa. */
function withAreaMembers(
  orgId: string,
  userId: string,
  areaId: string,
  fn: (tx: Tx) => Promise<void>,
): Promise<void> {
  return withTenant(orgId, userId, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${orgId}, 0))`);
    if (!(await canManageMembers(tx, areaId))) {
      throw new UserError("No tienes permiso para cambiar a los integrantes de esta área.");
    }
    await fn(tx);
  });
}

/** Si el área confidencial se quedara sin responsable, un administrador podría agregarse. */
async function assertKeepsManager(tx: Tx, areaId: string, leavingId: string) {
  const [area] = await tx
    .select({ isConfidential: areas.isConfidential })
    .from(areas)
    .where(eq(areas.id, areaId));
  if (!area.isConfidential) return;
  const managers = await tx
    .select({ userId: areaMembers.userId })
    .from(areaMembers)
    .where(and(eq(areaMembers.areaId, areaId), eq(areaMembers.isManager, true)));
  if (managers.length === 1 && managers[0].userId === leavingId) {
    throw new UserError("Un área confidencial debe conservar un responsable. Nombra antes a otro.");
  }
}

export async function saveAreaMember(
  orgId: string,
  userId: string,
  areaId: string,
  memberId: string,
  isManager: boolean,
) {
  await withAreaMembers(orgId, userId, areaId, async (tx) => {
    const [member] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(
        and(
          eq(memberships.organizationId, orgId),
          eq(memberships.userId, memberId),
          eq(memberships.status, "active"),
        ),
      );
    if (!member) throw new UserError("Esa persona no tiene acceso a la empresa.");
    if (member.role === "requester") {
      throw new UserError("Un solicitante no puede atender un área. Cambia antes su rol a agente.");
    }
    if (!isManager) await assertKeepsManager(tx, areaId, memberId);
    await tx
      .insert(areaMembers)
      .values({ organizationId: orgId, areaId, userId: memberId, isManager })
      .onConflictDoUpdate({ target: [areaMembers.areaId, areaMembers.userId], set: { isManager } });
  });
}

export async function removeAreaMember(
  orgId: string,
  userId: string,
  areaId: string,
  memberId: string,
) {
  await withAreaMembers(orgId, userId, areaId, async (tx) => {
    await assertKeepsManager(tx, areaId, memberId);
    await tx
      .delete(areaMembers)
      .where(and(eq(areaMembers.areaId, areaId), eq(areaMembers.userId, memberId)));
  });
}
