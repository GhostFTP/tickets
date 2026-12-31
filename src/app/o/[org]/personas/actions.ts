"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/lib/action";
import { requireOrganization } from "@/lib/session";
import { emailSchema, idSchema, roleSchema } from "@/lib/validation";
import { inviteMember, revokeInvitation, updateMember } from "@/modules/members/service";

// El rol se comprueba en cada servicio, dentro de la misma transacción que hace el cambio.

export async function inviteMemberAction(slug: string, data: FormData) {
  return runAction(async () => {
    const { user, org } = await requireOrganization(slug);
    const input = z
      .object({ email: emailSchema, role: roleSchema })
      .parse(Object.fromEntries(data));
    const link = await inviteMember(org.id, user.id, input);
    revalidatePath(`/o/${org.slug}/personas`);
    return { link };
  });
}

export async function revokeInvitationAction(slug: string, invitationId: string) {
  return runAction(async () => {
    const { user, org } = await requireOrganization(slug);
    await revokeInvitation(org.id, user.id, idSchema.parse(invitationId));
    revalidatePath(`/o/${org.slug}/personas`);
    return {};
  });
}

export async function changeRoleAction(slug: string, memberId: string, data: FormData) {
  return runAction(async () => {
    const { user, org } = await requireOrganization(slug);
    const role = roleSchema.parse(data.get("role"));
    await updateMember(org.id, user.id, idSchema.parse(memberId), { role });
    revalidatePath(`/o/${org.slug}`, "layout");
    return { message: "Rol actualizado." };
  });
}

export async function setMemberStatusAction(
  slug: string,
  memberId: string,
  status: "active" | "disabled",
) {
  return runAction(async () => {
    const { user, org } = await requireOrganization(slug);
    await updateMember(org.id, user.id, idSchema.parse(memberId), {
      status: z.enum(["active", "disabled"]).parse(status),
    });
    revalidatePath(`/o/${org.slug}`, "layout");
    return {};
  });
}
