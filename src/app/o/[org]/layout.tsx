import Link from "next/link";
import { Header } from "@/components/header";
import { can } from "@/lib/permissions";
import { requireOrganization } from "@/lib/session";

// Cada página vuelve a validar el acceso: un layout no se ejecuta en todas las navegaciones.
export default async function OrganizationLayout({ children, params }: LayoutProps<"/o/[org]">) {
  const { user, org } = await requireOrganization((await params).org);
  return (
    <>
      <Header title={org.name} userName={user.name}>
        <Link href={`/o/${org.slug}`}>Inicio</Link>
        {can(org.role, "members:manage") && <Link href={`/o/${org.slug}/personas`}>Personas</Link>}
      </Header>
      {children}
    </>
  );
}
