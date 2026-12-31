"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAction } from "@/lib/action";
import { requireOrganization } from "@/lib/session";
import { areaSchema, categorySchema, idSchema } from "@/lib/validation";
import {
  createArea,
  createCategory,
  removeAreaMember,
  saveAreaMember,
  updateArea,
  updateCategory,
} from "@/modules/areas/service";

const refresh = (slug: string) => revalidatePath(`/o/${slug}`, "layout");

export async function createAreaAction(slug: string, data: FormData) {
  return runAction(async () => {
    const { user, org } = await requireOrganization(slug);
    const { name, description, isConfidential } = areaSchema.parse(Object.fromEntries(data));
    const id = await createArea(org.id, user.id, { name, description, isConfidential });
    refresh(org.slug);
    redirect(`/o/${org.slug}/areas/${id}`);
  });
}

export async function updateAreaAction(slug: string, areaId: string, data: FormData) {
  return runAction(async () => {
    const { user, org } = await requireOrganization(slug);
    const input = areaSchema.parse(Object.fromEntries(data));
    await updateArea(org.id, user.id, idSchema.parse(areaId), input);
    refresh(org.slug);
    return { message: "Área actualizada." };
  });
}

export async function createCategoryAction(slug: string, areaId: string, data: FormData) {
  return runAction(async () => {
    const { user, org } = await requireOrganization(slug);
    const { name, requiresApproval } = categorySchema.parse(Object.fromEntries(data));
    await createCategory(org.id, user.id, idSchema.parse(areaId), { name, requiresApproval });
    refresh(org.slug);
    return { message: "Categoría agregada.", reset: true };
  });
}

export async function updateCategoryAction(slug: string, categoryId: string, data: FormData) {
  return runAction(async () => {
    const { user, org } = await requireOrganization(slug);
    const input = categorySchema.parse(Object.fromEntries(data));
    await updateCategory(org.id, user.id, idSchema.parse(categoryId), input);
    refresh(org.slug);
    return { message: "Categoría actualizada." };
  });
}

export async function addAreaMemberAction(slug: string, areaId: string, data: FormData) {
  return runAction(async () => {
    const { user, org } = await requireOrganization(slug);
    const memberId = idSchema.parse(data.get("userId"));
    const isManager = data.get("isManager") === "on";
    await saveAreaMember(org.id, user.id, idSchema.parse(areaId), memberId, isManager);
    refresh(org.slug);
    return { message: "Persona agregada.", reset: true };
  });
}

export async function setAreaManagerAction(
  slug: string,
  areaId: string,
  memberId: string,
  isManager: boolean,
) {
  return runAction(async () => {
    const { user, org } = await requireOrganization(slug);
    await saveAreaMember(
      org.id,
      user.id,
      idSchema.parse(areaId),
      idSchema.parse(memberId),
      isManager === true,
    );
    refresh(org.slug);
    return {};
  });
}

export async function removeAreaMemberAction(slug: string, areaId: string, memberId: string) {
  return runAction(async () => {
    const { user, org } = await requireOrganization(slug);
    await removeAreaMember(org.id, user.id, idSchema.parse(areaId), idSchema.parse(memberId));
    refresh(org.slug);
    return {};
  });
}
