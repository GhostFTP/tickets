import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { TicketList } from "@/components/ticket-list";
import { Button, Checkbox, Field, LinkButton, Select } from "@/components/ui";
import { can } from "@/lib/permissions";
import { getMyAreas, getSettings, requireOrganization } from "@/lib/session";
import { idSchema, prioritySchema, statusSchema } from "@/lib/validation";
import { PRIORITY_LABELS, STATUS_LABELS } from "@/modules/tickets/rules";
import { listTicketOptions, listTickets } from "@/modules/tickets/service";

export const metadata: Metadata = { title: "Tickets" };

// Un filtro no válido en la dirección se ignora.
const filterSchema = z.object({
  vista: z.enum(["pedidos", "atender"]).optional().catch(undefined),
  estado: z.union([statusSchema, z.enum(["open", "all"])]).catch("open"),
  area: idSchema.optional().catch(undefined),
  prioridad: prioritySchema.optional().catch(undefined),
  asignado: z.enum(["me", "none"]).optional().catch(undefined),
  vencidos: z.literal("1").optional().catch(undefined),
  q: z.string().trim().max(150).optional().catch(undefined),
  pagina: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export default async function TicketsPage({ params, searchParams }: PageProps<"/o/[org]/tickets">) {
  const { user, org } = await requireOrganization((await params).org);
  const query = filterSchema.parse(await searchParams);
  const isStaff = can(org.role, "areas:manage") || (await getMyAreas(org.id, user.id)).length > 0;
  const view = isStaff ? (query.vista ?? "atender") : "pedidos";

  const { tickets, hasMore } = await listTickets(org.id, user.id, {
    scope: view === "atender" ? "staff" : "mine",
    status: query.estado === "all" ? undefined : query.estado,
    areaId: query.area,
    priority: query.prioridad,
    assignee: view === "atender" ? query.asignado : undefined,
    overdue: view === "atender" && query.vencidos === "1",
    search: query.q,
    page: query.pagina,
  });
  const { timeZone, enabled } = await getSettings(org.id, user.id);
  const options = await listTicketOptions(org.id, user.id);
  const areas = [...new Map(options.map((o) => [o.areaId, o.area]))];

  const base = `/o/${org.slug}/tickets`;
  const pageHref = (page: number) => {
    const next = new URLSearchParams({ vista: view, estado: query.estado, pagina: String(page) });
    for (const key of ["area", "prioridad", "asignado", "vencidos", "q"] as const) {
      if (query[key]) next.set(key, query[key]);
    }
    return `${base}?${next}`;
  };
  const tab = (value: string, label: string) => (
    <Link
      href={`${base}?vista=${value}`}
      aria-current={view === value ? "page" : undefined}
      className="border-b-2 border-transparent py-2 aria-[current]:border-accent aria-[current]:font-medium"
    >
      {label}
    </Link>
  );

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Tickets</h1>
        <LinkButton href={`${base}/nuevo`}>Nuevo ticket</LinkButton>
      </div>
      {isStaff && (
        <nav aria-label="Vista" className="flex gap-6 border-b border-line">
          {tab("atender", "Por atender")}
          {tab("pedidos", "Mis solicitudes")}
        </nav>
      )}
      {/* La llave reinicia los campos cuando cambian los filtros de la dirección. */}
      <form key={pageHref(1)} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <input type="hidden" name="vista" value={view} />
        <Field
          label="Buscar"
          name="q"
          type="search"
          placeholder="Título o número"
          defaultValue={query.q}
        />
        <Select label="Estado" name="estado" defaultValue={query.estado}>
          <option value="open">Abiertos</option>
          <option value="all">Todos</option>
          {Object.entries(STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <Select label="Área" name="area" defaultValue={query.area ?? ""}>
          <option value="">Todas</option>
          {areas.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
        <Select label="Prioridad" name="prioridad" defaultValue={query.prioridad ?? ""}>
          <option value="">Todas</option>
          {Object.entries(PRIORITY_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        {view === "atender" && (
          <Select label="Asignación" name="asignado" defaultValue={query.asignado ?? ""}>
            <option value="">Todas</option>
            <option value="me">Asignados a mí</option>
            <option value="none">Sin asignar</option>
          </Select>
        )}
        {view === "atender" && enabled && (
          <Checkbox
            label="Solo vencidos"
            name="vencidos"
            value="1"
            defaultChecked={query.vencidos === "1"}
          />
        )}
        <Button type="submit" variant="secondary">
          Filtrar
        </Button>
      </form>
      <TicketList
        slug={org.slug}
        tickets={tickets}
        timeZone={view === "atender" ? timeZone : undefined}
        empty="No hay tickets con estos filtros."
      />
      {(query.pagina > 1 || hasMore) && (
        <nav aria-label="Páginas" className="flex items-center gap-4">
          {query.pagina > 1 && <Link href={pageHref(query.pagina - 1)}>Anterior</Link>}
          <span className="text-muted">Página {query.pagina}</span>
          {hasMore && <Link href={pageHref(query.pagina + 1)}>Siguiente</Link>}
        </nav>
      )}
    </main>
  );
}
