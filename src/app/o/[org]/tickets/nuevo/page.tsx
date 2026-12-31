import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { CategoryOptions } from "@/components/category-options";
import { FileField } from "@/components/file-field";
import { Field, Select, TextArea } from "@/components/ui";
import { requireOrganization } from "@/lib/session";
import { PRIORITY_LABELS } from "@/modules/tickets/rules";
import { listTicketOptions } from "@/modules/tickets/service";
import { createTicketAction } from "../actions";

export const metadata: Metadata = { title: "Nuevo ticket" };

export default async function NewTicketPage({ params }: PageProps<"/o/[org]/tickets/nuevo">) {
  const { user, org } = await requireOrganization((await params).org);
  const options = await listTicketOptions(org.id, user.id);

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
            <CategoryOptions options={options} />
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
          <FileField />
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
