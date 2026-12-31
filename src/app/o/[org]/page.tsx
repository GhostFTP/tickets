import { TicketList } from "@/components/ticket-list";
import { LinkButton } from "@/components/ui";
import { can, ROLE_LABELS } from "@/lib/permissions";
import { getMyAreas, getSettings, requireOrganization } from "@/lib/session";
import { listTickets } from "@/modules/tickets/service";

export default async function OrganizationHome({ params }: PageProps<"/o/[org]">) {
  const { user, org } = await requireOrganization((await params).org);
  const myAreas = await getMyAreas(org.id, user.id);
  const { timeZone } = await getSettings(org.id, user.id);
  const isStaff = myAreas.length > 0 || can(org.role, "areas:manage");
  const recent = (filter: Parameters<typeof listTickets>[2]) =>
    listTickets(org.id, user.id, { ...filter, pageSize: 5 });
  const decides = myAreas.some((a) => a.isManager) || can(org.role, "areas:manage");
  const [mine, assigned, unassigned, pending] = await Promise.all([
    recent({ scope: "mine" }),
    isStaff ? recent({ scope: "staff", status: "active", assignee: "me" }) : null,
    isStaff ? recent({ scope: "staff", status: "active", assignee: "none" }) : null,
    decides ? recent({ scope: "staff", status: "pending_approval" }) : null,
  ]);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-5 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">Hola, {user.name}</h1>
          <p>
            Tu rol en {org.name}: {ROLE_LABELS[org.role]}.
          </p>
          {myAreas.length > 0 && (
            <p className="text-muted">
              Áreas que atiendes:{" "}
              {myAreas.map((a) => (a.isManager ? `${a.name} (responsable)` : a.name)).join(", ")}.
            </p>
          )}
        </div>
        <LinkButton href={`/o/${org.slug}/tickets/nuevo`}>Nuevo ticket</LinkButton>
      </div>
      {pending && pending.tickets.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Esperan aprobación</h2>
          <TicketList slug={org.slug} tickets={pending.tickets} empty="" />
        </section>
      )}
      {unassigned && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Sin asignar</h2>
          <TicketList
            slug={org.slug}
            tickets={unassigned.tickets}
            timeZone={timeZone}
            empty="No hay tickets sin asignar."
          />
        </section>
      )}
      {assigned && myAreas.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Asignados a ti</h2>
          <TicketList
            slug={org.slug}
            tickets={assigned.tickets}
            timeZone={timeZone}
            empty="No tienes tickets asignados."
          />
        </section>
      )}
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Tus solicitudes recientes</h2>
        <TicketList
          slug={org.slug}
          tickets={mine.tickets}
          empty="Aún no has pedido nada. Crea un ticket cuando necesites ayuda."
        />
      </section>
    </main>
  );
}
