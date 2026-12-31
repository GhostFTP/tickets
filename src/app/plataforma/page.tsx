import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Header } from "@/components/header";
import { Field, Panel } from "@/components/ui";
import { requirePlatformAdmin } from "@/lib/session";
import { listClients } from "@/modules/platform/service";
import { createClientAction, inviteClientAdminAction, setClientStatusAction } from "./actions";

export const metadata: Metadata = { title: "Clientes" };

export default async function PlatformPage() {
  const user = await requirePlatformAdmin();
  const clients = await listClients(user.id);

  return (
    <>
      <Header title="Tickets · Plataforma" userName={user.name} />
      <main className="mx-auto grid w-full max-w-5xl items-start gap-6 px-5 py-8 md:grid-cols-[20rem_1fr]">
        <Panel title="Registrar cliente">
          <ActionForm action={createClientAction} submitLabel="Registrar y crear invitación">
            <Field label="Nombre de la empresa" name="name" required maxLength={100} />
            <Field
              label="Dirección"
              name="slug"
              required
              maxLength={40}
              autoCapitalize="none"
              hint="Ejemplo: acme-mx. No se puede cambiar después."
            />
            <Field label="Correo de su administrador" name="adminEmail" type="email" required />
          </ActionForm>
        </Panel>
        <Panel title="Clientes">
          {clients.length === 0 && <p>Registra tu primer cliente para generar su invitación.</p>}
          <ul className="flex flex-col divide-y divide-line">
            {clients.map((client) => (
              <li key={client.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-medium">
                      {client.name}
                      {client.status === "suspended" && <span className="text-danger"> · Suspendida</span>}
                    </h3>
                    <p className="text-sm text-muted">/o/{client.slug}</p>
                    {client.pendingAdmins.length > 0 && (
                      <p className="text-sm text-muted">Sin aceptar: {client.pendingAdmins.join(", ")}</p>
                    )}
                  </div>
                  <ActionForm
                    className="flex flex-col gap-2"
                    variant="secondary"
                    action={setClientStatusAction.bind(
                      null,
                      client.id,
                      client.status === "active" ? "suspended" : "active",
                    )}
                    submitLabel={client.status === "active" ? "Suspender" : "Reactivar"}
                    confirm={
                      client.status === "active"
                        ? `Nadie de ${client.name} podrá entrar hasta que la reactives. ¿Suspender?`
                        : undefined
                    }
                  />
                </div>
                {client.status === "active" && (
                  <details>
                    <summary className="cursor-pointer text-sm text-accent">Invitar administrador</summary>
                    <div className="pt-3">
                      <ActionForm
                        action={inviteClientAdminAction.bind(null, client.id)}
                        submitLabel="Crear enlace"
                        variant="secondary"
                      >
                        <Field
                          label="Correo"
                          name="email"
                          type="email"
                          required
                          hint="Si ya tenía un enlace pendiente, el anterior deja de funcionar."
                        />
                      </ActionForm>
                    </div>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      </main>
    </>
  );
}
