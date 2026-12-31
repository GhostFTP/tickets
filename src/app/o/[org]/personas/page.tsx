import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Field, Panel, Select } from "@/components/ui";
import { can, ROLE_LABELS, ROLES } from "@/lib/permissions";
import { requireOrganization } from "@/lib/session";
import { listPeople } from "@/modules/members/service";
import {
  changeRoleAction,
  inviteMemberAction,
  revokeInvitationAction,
  setMemberStatusAction,
} from "./actions";

export const metadata: Metadata = { title: "Personas" };

const roleOptions = ROLES.map((role) => (
  <option key={role} value={role}>
    {ROLE_LABELS[role]}
  </option>
));

export default async function PeoplePage({ params }: PageProps<"/o/[org]/personas">) {
  const { user, org } = await requireOrganization((await params).org);
  if (!can(org.role, "members:manage")) notFound();
  const { members, pending } = await listPeople(org.id, user.id);

  return (
    <main className="mx-auto grid w-full max-w-5xl items-start gap-6 px-5 py-8 md:grid-cols-[20rem_1fr]">
      <h1 className="text-2xl font-semibold md:col-span-2">Personas</h1>
      <Panel title="Invitar">
        <ActionForm action={inviteMemberAction.bind(null, org.slug)} submitLabel="Crear enlace">
          <Field label="Correo" name="email" type="email" required />
          <Select label="Rol" name="role" defaultValue="requester">
            {roleOptions}
          </Select>
        </ActionForm>
      </Panel>
      <div className="flex flex-col gap-6">
        <Panel title="Miembros">
          <ul className="flex flex-col divide-y divide-line">
            {members.map((m) => (
              <li key={m.userId} className="flex flex-wrap items-end justify-between gap-3 py-4 first:pt-0 last:pb-0">
                <div>
                  <p className="font-medium">
                    {m.name}
                    {m.status === "disabled" && <span className="text-danger"> · Sin acceso</span>}
                  </p>
                  <p className="text-sm text-muted">{m.email}</p>
                  {(m.userId === user.id || m.status === "disabled") && (
                    <p className="text-sm">{ROLE_LABELS[m.role]}</p>
                  )}
                </div>
                {/* Nadie cambia su propio rol desde aquí: evita perder el acceso por error. */}
                {m.userId !== user.id && (
                  <div className="flex flex-wrap items-end gap-3">
                    {m.status === "active" && (
                      <ActionForm
                        className="flex flex-wrap items-end gap-2"
                        action={changeRoleAction.bind(null, org.slug, m.userId)}
                        submitLabel="Cambiar rol"
                        variant="secondary"
                      >
                        <Select key={m.role} label={`Rol de ${m.name}`} name="role" defaultValue={m.role}>
                          {roleOptions}
                        </Select>
                      </ActionForm>
                    )}
                    <ActionForm
                      className="flex flex-col gap-2"
                      variant="secondary"
                      action={setMemberStatusAction.bind(
                        null,
                        org.slug,
                        m.userId,
                        m.status === "active" ? "disabled" : "active",
                      )}
                      submitLabel={m.status === "active" ? "Quitar acceso" : "Devolver acceso"}
                      confirm={
                        m.status === "active" ? `${m.name} ya no podrá entrar a ${org.name} y saldrá de sus áreas. ¿Continuar?` : undefined
                      }
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Panel>
        {pending.length > 0 && (
          <Panel title="Invitaciones pendientes">
            <ul className="flex flex-col divide-y divide-line">
              {pending.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0 last:pb-0">
                  <div>
                    <p className="font-medium">{i.email}</p>
                    <p className="text-sm text-muted">
                      {ROLE_LABELS[i.role]} · {i.expired ? "Venció" : "Vence"} el{" "}
                      {i.expiresAt.toLocaleDateString("es-MX", { dateStyle: "medium" })}
                    </p>
                  </div>
                  <ActionForm
                    className="flex flex-col gap-2"
                    variant="secondary"
                    action={revokeInvitationAction.bind(null, org.slug, i.id)}
                    submitLabel="Cancelar"
                  />
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </main>
  );
}
