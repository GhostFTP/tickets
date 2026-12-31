"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/lib/action";
import { requireUser } from "@/lib/session";
import { emailSchema, idSchema, nameSchema, slugSchema } from "@/lib/validation";
import { createClient, inviteClientAdmin, setClientStatus } from "@/modules/platform/service";

export async function createClientAction(data: FormData) {
  return runAction(async () => {
    const user = await requireUser();
    const input = z
      .object({ name: nameSchema, slug: slugSchema, adminEmail: emailSchema })
      .parse(Object.fromEntries(data));
    const link = await createClient(user.id, input);
    revalidatePath("/plataforma");
    return { message: `${input.name} quedó registrada.`, link };
  });
}

export async function inviteClientAdminAction(organizationId: string, data: FormData) {
  return runAction(async () => {
    const user = await requireUser();
    const link = await inviteClientAdmin(
      user.id,
      idSchema.parse(organizationId),
      emailSchema.parse(data.get("email")),
    );
    revalidatePath("/plataforma");
    return { link };
  });
}

export async function setClientStatusAction(organizationId: string, status: "active" | "suspended") {
  return runAction(async () => {
    const user = await requireUser();
    await setClientStatus(
      user.id,
      idSchema.parse(organizationId),
      z.enum(["active", "suspended"]).parse(status),
    );
    revalidatePath("/plataforma");
    return {};
  });
}
