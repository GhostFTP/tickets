import Link from "next/link";
import { Header } from "@/components/header";
import { can } from "@/lib/permissions";
import { getMyAreas, requireOrganization } from "@/lib/session";

// Cada página vuelve a validar el acceso: un layout no se ejecuta en todas las navegaciones.
export default async function OrganizationLayout({ children, params }: LayoutProps<"/o/[org]">) {
  const { user, org } = await requireOrganization((await params).org);
  // Las mismas personas ven áreas y reportes: administradores y responsables.
  const isManager =
    can(org.role, "areas:manage") || (await getMyAreas(org.id, user.id)).some((a) => a.isManager);
  return (
    <>
      <Header title={org.name} userName={user.name}>
        <Link href={`/o/${org.slug}`}>Inicio</Link>
        <Link href={`/o/${org.slug}/tickets`}>Tickets</Link>
        {isManager && <Link href={`/o/${org.slug}/areas`}>Áreas</Link>}
        {isManager && <Link href={`/o/${org.slug}/reportes`}>Reportes</Link>}
        {can(org.role, "members:manage") && <Link href={`/o/${org.slug}/personas`}>Personas</Link>}
        {can(org.role, "settings:manage") && (
          <Link href={`/o/${org.slug}/configuracion`}>Configuración</Link>
        )}
      </Header>
      {children}
    </>
  );
}
