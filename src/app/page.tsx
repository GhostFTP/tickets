import Link from "next/link";
import { redirect } from "next/navigation";
import { Header } from "@/components/header";
import { requireUser } from "@/lib/session";
import { listMyOrganizations } from "@/modules/members/service";
import { isPlatformAdmin } from "@/modules/platform/service";

export default async function Home() {
  const user = await requireUser();
  const [orgs, admin] = await Promise.all([listMyOrganizations(user.id), isPlatformAdmin(user.id)]);

  if (admin && orgs.length === 0) redirect("/plataforma");
  if (!admin && orgs.length === 1 && orgs[0].status === "active") redirect(`/o/${orgs[0].slug}`);

  return (
    <>
      <Header title="Tickets" userName={user.name}>
        {admin && <Link href="/plataforma">Plataforma</Link>}
      </Header>
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 py-10">
        <h1 className="text-2xl font-semibold">Tus empresas</h1>
        {orgs.length === 0 && <p>Todavía no perteneces a ninguna empresa. Pide una invitación a tu administrador.</p>}
        <ul className="flex flex-col gap-2">
          {orgs.map((org) => (
            <li key={org.id} className="rounded-lg border border-line bg-surface">
              {org.status === "active" ? (
                <Link href={`/o/${org.slug}`} className="block p-4 font-medium">
                  {org.name}
                </Link>
              ) : (
                <p className="p-4 text-muted">{org.name} (acceso suspendido)</p>
              )}
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
