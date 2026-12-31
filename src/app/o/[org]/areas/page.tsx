import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Checkbox, Field, Panel } from "@/components/ui";
import { can } from "@/lib/permissions";
import { requireOrganization } from "@/lib/session";
import { listAreas } from "@/modules/areas/service";
import { createAreaAction } from "./actions";

export const metadata: Metadata = { title: "Áreas" };

export default async function AreasPage({ params }: PageProps<"/o/[org]/areas">) {
  const { user, org } = await requireOrganization((await params).org);
  const areas = await listAreas(org.id, user.id);
  const canConfigure = can(org.role, "areas:manage");
  if (!canConfigure && areas.length === 0) notFound();

  return (
    <main className="mx-auto grid w-full max-w-5xl items-start gap-6 px-5 py-8 md:grid-cols-[20rem_1fr]">
      <h1 className="text-2xl font-semibold md:col-span-2">Áreas</h1>
      {canConfigure && (
        <Panel title="Nueva área">
          <ActionForm action={createAreaAction.bind(null, org.slug)} submitLabel="Crear área">
            <Field label="Nombre" name="name" required maxLength={100} />
            <Field label="Descripción" name="description" maxLength={200} />
            <Checkbox
              label="Confidencial"
              name="isConfidential"
              hint="Solo quien pide y los integrantes del área verán sus tickets."
            />
          </ActionForm>
        </Panel>
      )}
      <ul className={`flex flex-col gap-3 ${canConfigure ? "" : "md:col-span-2"}`}>
        {areas.map((area) => (
          <li key={area.id}>
            <Link
              href={`/o/${org.slug}/areas/${area.id}`}
              className="flex flex-col gap-1 rounded-lg border border-line bg-surface p-4 outline-offset-2 hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span className="font-medium">
                {area.name}
                {area.isConfidential && <span className="text-muted"> · Confidencial</span>}
                {!area.isActive && <span className="text-danger"> · Inactiva</span>}
              </span>
              {area.description && <span className="text-sm text-muted">{area.description}</span>}
              <span className="text-sm">
                {area.memberCount === 1 ? "1 integrante" : `${area.memberCount} integrantes`}
                {!area.hasManager && <span className="text-danger"> · Sin responsable</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
