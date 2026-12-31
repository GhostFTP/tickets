import type { Metadata } from "next";
import { signOut } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { LoginForm } from "@/components/login-form";
import { Button, Field, Narrow } from "@/components/ui";
import { ROLE_LABELS } from "@/lib/permissions";
import { getUser } from "@/lib/session";
import { previewInvitation } from "@/modules/invitations/service";
import { acceptInvitationAction, registerAndAcceptAction } from "./actions";

// El enlace es secreto: no debe viajar como referencia a otros sitios ni indexarse.
export const metadata: Metadata = {
  title: "Invitación",
  referrer: "no-referrer",
  robots: { index: false },
};

export default async function InvitationPage({ params }: PageProps<"/invitacion/[token]">) {
  const { token } = await params;
  const user = await getUser();
  const invitation = await previewInvitation(token);

  if (!invitation) {
    return (
      <Narrow>
        <h1 className="text-2xl font-semibold">Esta invitación ya no es válida</h1>
        <p>Pudo vencer, usarse o cancelarse. Pide un enlace nuevo a quien te invitó.</p>
      </Narrow>
    );
  }

  return (
    <Narrow>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">Únete a {invitation.organizationName}</h1>
        <p>
          Invitación para {invitation.email} como {ROLE_LABELS[invitation.role].toLowerCase()}.
        </p>
      </div>
      {user && user.email !== invitation.email && (
        <form action={signOut} className="flex flex-col gap-4">
          <p>Iniciaste sesión como {user.email}. Cierra la sesión y vuelve a abrir este enlace.</p>
          <Button type="submit">Cerrar sesión</Button>
        </form>
      )}
      {user && user.email === invitation.email && (
        <ActionForm action={acceptInvitationAction.bind(null, token)} submitLabel="Aceptar invitación" />
      )}
      {!user && invitation.accountExists && (
        <>
          <p>Ya tienes una cuenta. Inicia sesión para aceptar.</p>
          <LoginForm email={invitation.email} redirectTo={`/invitacion/${encodeURIComponent(token)}`} />
        </>
      )}
      {!user && !invitation.accountExists && (
        <ActionForm
          action={registerAndAcceptAction.bind(null, token)}
          submitLabel="Crear cuenta y entrar"
        >
          <input type="hidden" name="username" autoComplete="username" value={invitation.email} readOnly />
          <Field label="Tu nombre" name="name" autoComplete="name" required maxLength={100} />
          <Field
            label="Contraseña"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            maxLength={128}
            hint="Mínimo 10 caracteres."
          />
        </ActionForm>
      )}
    </Narrow>
  );
}
