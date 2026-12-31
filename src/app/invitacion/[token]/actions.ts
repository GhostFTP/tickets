"use server";

import { redirect } from "next/navigation";
import { isAPIError } from "better-auth/api";
import { runAction } from "@/lib/action";
import { getAuth } from "@/lib/auth";
import { UserError } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { nameSchema, passwordSchema } from "@/lib/validation";
import { acceptInvitation, previewInvitation } from "@/modules/invitations/service";

export async function acceptInvitationAction(token: string) {
  return runAction(async () => {
    const user = await requireUser();
    const slug = await acceptInvitation(String(token), user.id);
    redirect(`/o/${slug}`);
  });
}

export async function registerAndAcceptAction(token: string, data: FormData) {
  return runAction(async () => {
    const name = nameSchema.parse(data.get("name"));
    const password = passwordSchema.parse(data.get("password"));
    // El correo sale de la invitación, nunca del formulario.
    const invitation = await previewInvitation(String(token));
    if (!invitation) throw new UserError("La invitación ya no es válida. Pide una nueva.");

    let userId: string;
    try {
      const { user } = await getAuth().api.signUpEmail({
        body: { name, password, email: invitation.email },
      });
      userId = user.id;
    } catch (error) {
      if (!isAPIError(error)) throw error;
      throw new UserError("No se pudo crear la cuenta. Recarga la página e inténtalo de nuevo.");
    }
    const slug = await acceptInvitation(String(token), userId);
    redirect(`/o/${slug}`);
  });
}
