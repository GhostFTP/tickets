import Link from "next/link";
import { can, ROLE_LABELS } from "@/lib/permissions";
import { getMyAreas, requireOrganization } from "@/lib/session";

export default async function OrganizationHome({ params }: PageProps<"/o/[org]">) {
  const { user, org } = await requireOrganization((await params).org);
  const myAreas = await getMyAreas(org.id, user.id);
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-5 py-8">
      <h1 className="text-2xl font-semibold">Hola, {user.name}</h1>
      <p>
        Tu rol en {org.name}: {ROLE_LABELS[org.role]}.
      </p>
      {myAreas.length > 0 && (
        <p>
          Áreas que atiendes:{" "}
          {myAreas.map((a) => (a.isManager ? `${a.name} (responsable)` : a.name)).join(", ")}.
        </p>
      )}
      <p className="text-muted">Aquí aparecerán los tickets.</p>
      {can(org.role, "members:manage") && (
        <Link href={`/o/${org.slug}/personas`} className="text-accent underline">
          Invitar a tu equipo
        </Link>
      )}
    </main>
  );
}
