import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Field, Select, TextArea } from "@/components/ui";
import { requireOrganization } from "@/lib/session";
import { PRIORITY_LABELS } from "@/modules/tickets/rules";
import { listTicketOptions } from "@/modules/tickets/service";
import { createTicketAction } from "../actions";

export const metadata: Metadata = { title: "Nuevo ticket" };

export default async function NewTicketPage({ params }: PageProps<"/o/[org]/tickets/nuevo">) {
  const { user, org } = await requireOrganization((await params).org);
  const options = await listTicketOptions(org.id, user.id);
  const areas = Map.groupBy(options, (o) => o.areaId);

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-5 py-8">
      <h1 className="text-2xl font-semibold">Nuevo ticket</h1>
      {options.length === 0 ? (
        <p>No hay categorías disponibles. Avisa a un administrador de {org.name}.</p>
      ) : (
        <ActionForm action={createTicketAction.bind(null, org.slug)} submitLabel="Crear ticket">
          <Select label="¿Con qué necesitas ayuda?" name="categoryId" required defaultValue="">
            <option value="" disabled>
              Elige una categoría
            </option>
            {[...areas.values()].map((items) => (
              <optgroup
                key={items[0].areaId}
                label={items[0].isConfidential ? `${items[0].area} (confidencial)` : items[0].area}
              >
                {items.map((o) => (
                  <option key={o.categoryId} value={o.categoryId}>
                    {o.category}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
          <Field
            label="Título"
            name="title"
            required
            minLength={3}
            maxLength={150}
            hint="Ejemplo: La impresora del segundo piso no enciende."
          />
          <TextArea label="Descripción" name="description" required maxLength={10000} rows={7} />
          <Select label="Prioridad" name="priority" defaultValue="normal">
            {Object.entries(PRIORITY_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </ActionForm>
      )}
    </main>
  );
}
