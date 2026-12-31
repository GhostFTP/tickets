import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Checkbox, Field, Panel, Select } from "@/components/ui";
import { requireOrganization } from "@/lib/session";
import { idSchema } from "@/lib/validation";
import { getArea } from "@/modules/areas/service";
import { formatDuration } from "@/modules/sla/clock";
import { getAreaTimes } from "@/modules/sla/service";
import { PRIORITIES, PRIORITY_LABELS } from "@/modules/tickets/rules";
import {
  addAreaMemberAction,
  createCategoryAction,
  removeAreaMemberAction,
  setAreaManagerAction,
  updateAreaAction,
  updateCategoryAction,
} from "../actions";

export const metadata: Metadata = { title: "Área" };

export default async function AreaPage({ params }: PageProps<"/o/[org]/areas/[area]">) {
  const { org: slug, area: areaId } = await params;
  const { user, org } = await requireOrganization(slug);
  if (!idSchema.safeParse(areaId).success) notFound();
  const detail = await getArea(org.id, user.id, areaId);
  if (!detail) notFound();
  const { area, members, categories, candidates, canConfigure, canChangeMembers } = detail;

  const sla = await getAreaTimes(org.id, user.id, areaId);
  const duration = (minutes: number | null) =>
    minutes ? formatDuration(minutes * 60) : "Sin límite";

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 py-8">
      <div className="flex flex-col gap-1">
        <Link href={`/o/${org.slug}/areas`} className="text-sm text-accent underline">
          Todas las áreas
        </Link>
        <h1 className="text-2xl font-semibold">{area.name}</h1>
        {area.isConfidential && <p className="text-muted">Área confidencial</p>}
      </div>

      <div className="grid items-start gap-6 md:grid-cols-2">
        <Panel title="Integrantes">
          {members.length === 0 && <p>Nadie atiende esta área todavía.</p>}
          <ul className="flex flex-col divide-y divide-line">
            {members.map((m) => (
              <li key={m.userId} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
                <div>
                  <p className="font-medium">
                    {m.name}
                    {m.isManager && <span className="text-accent"> · Responsable</span>}
                  </p>
                  <p className="text-sm text-muted">{m.email}</p>
                </div>
                {canChangeMembers && (
                  <div className="flex flex-wrap gap-2">
                    <ActionForm
                      className="flex flex-col gap-2"
                      variant="secondary"
                      action={setAreaManagerAction.bind(
                        null,
                        org.slug,
                        area.id,
                        m.userId,
                        !m.isManager,
                      )}
                      submitLabel={m.isManager ? "Quitar como responsable" : "Hacer responsable"}
                    />
                    <ActionForm
                      className="flex flex-col gap-2"
                      variant="secondary"
                      action={removeAreaMemberAction.bind(null, org.slug, area.id, m.userId)}
                      submitLabel="Quitar del área"
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
          {!canChangeMembers && (
            <p className="text-sm text-muted">
              Por ser confidencial, solo sus responsables pueden cambiar a los integrantes.
            </p>
          )}
          {canChangeMembers && candidates.length === 0 && (
            <p className="text-sm text-muted">
              No hay más agentes ni administradores disponibles para agregar.
            </p>
          )}
          {canChangeMembers && candidates.length > 0 && (
            <div className="border-t border-line pt-4">
              <ActionForm
                action={addAreaMemberAction.bind(null, org.slug, area.id)}
                submitLabel="Agregar al área"
              >
                <Select label="Persona" name="userId" required defaultValue="">
                  <option value="" disabled>
                    Elige a una persona
                  </option>
                  {candidates.map((c) => (
                    <option key={c.userId} value={c.userId}>
                      {c.name} ({c.email})
                    </option>
                  ))}
                </Select>
                <Checkbox
                  label="Es responsable del área"
                  name="isManager"
                  hint={
                    area.isConfidential && members.every((m) => !m.isManager)
                      ? "Al nombrar al primero, solo los responsables podrán cambiar a los integrantes."
                      : undefined
                  }
                />
              </ActionForm>
            </div>
          )}
        </Panel>

        <Panel title="Categorías">
          {categories.length === 0 && <p>Agrega categorías para clasificar los tickets.</p>}
          <ul className="flex flex-col divide-y divide-line">
            {categories.map((c) => {
              const summary = (
                <>
                  {c.name}
                  {c.requiresApproval && <span className="text-muted"> · Requiere aprobación</span>}
                  {!c.isActive && <span className="text-danger"> · Inactiva</span>}
                </>
              );
              return (
                <li key={c.id} className="py-3 first:pt-0 last:pb-0">
                  {canConfigure ? (
                    <details>
                      <summary className="cursor-pointer">{summary}</summary>
                      <div className="pt-3">
                        <ActionForm
                          action={updateCategoryAction.bind(null, org.slug, c.id)}
                          submitLabel="Guardar categoría"
                          variant="secondary"
                        >
                          <Field
                            label="Nombre"
                            name="name"
                            required
                            maxLength={100}
                            defaultValue={c.name}
                          />
                          <Checkbox
                            label="Requiere aprobación"
                            name="requiresApproval"
                            defaultChecked={c.requiresApproval}
                          />
                          <Checkbox label="Activa" name="isActive" defaultChecked={c.isActive} />
                        </ActionForm>
                      </div>
                    </details>
                  ) : (
                    summary
                  )}
                </li>
              );
            })}
          </ul>
          {canConfigure && (
            <div className="border-t border-line pt-4">
              <ActionForm
                action={createCategoryAction.bind(null, org.slug, area.id)}
                submitLabel="Agregar categoría"
              >
                <Field label="Nueva categoría" name="name" required maxLength={100} />
                <Checkbox label="Requiere aprobación" name="requiresApproval" />
              </ActionForm>
            </div>
          )}
        </Panel>

        {sla.enabled && (
          <Panel title="Tiempos de atención">
            <table className="w-full text-left">
              <thead className="text-sm text-muted">
                <tr>
                  <th className="py-2 font-medium">Prioridad</th>
                  <th className="py-2 font-medium">Responder</th>
                  <th className="py-2 font-medium">Resolver</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {PRIORITIES.toReversed().map((priority) => (
                  <tr key={priority}>
                    <td className="py-2">{PRIORITY_LABELS[priority]}</td>
                    <td className="py-2">{duration(sla.times[priority].responseMinutes)}</td>
                    <td className="py-2">{duration(sla.times[priority].resolutionMinutes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-sm text-muted">
              En horas laborales.{" "}
              {sla.isOwn ? "Son propios de esta área." : "Son los generales de la empresa."}{" "}
              {canConfigure && (
                <Link href={`/o/${org.slug}/configuracion`} className="text-accent underline">
                  Cambiar
                </Link>
              )}
            </p>
          </Panel>
        )}

        {canConfigure && (
          <Panel title="Configuración">
            <ActionForm
              action={updateAreaAction.bind(null, org.slug, area.id)}
              submitLabel="Guardar área"
            >
              <Field label="Nombre" name="name" required maxLength={100} defaultValue={area.name} />
              <Field
                label="Descripción"
                name="description"
                maxLength={200}
                defaultValue={area.description}
              />
              <Checkbox
                label="Confidencial"
                name="isConfidential"
                defaultChecked={area.isConfidential}
                hint="Solo quien pide y los integrantes del área verán sus tickets."
              />
              <Checkbox
                label="Activa"
                name="isActive"
                defaultChecked={area.isActive}
                hint="Un área inactiva no recibirá tickets nuevos."
              />
            </ActionForm>
          </Panel>
        )}
      </div>
    </main>
  );
}
