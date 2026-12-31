import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { isPlatformAdmin } from "@/modules/platform/service";
import { listMyAreas } from "@/modules/areas/service";
import { listMyOrganizations } from "@/modules/members/service";
import { getSlaSettings } from "@/modules/sla/service";
import { getAuth } from "./auth";

// `cache` evita repetir la consulta dentro de una misma petición.
export const getUser = cache(async () => {
  const session = await getAuth().api.getSession({ headers: await headers() });
  return session?.user ?? null;
});

export async function requireUser() {
  return (await getUser()) ?? redirect("/entrar");
}

/** A quien no es super admin le responde como si la página no existiera. */
export async function requirePlatformAdmin() {
  const user = await requireUser();
  if (!(await isPlatformAdmin(user.id))) notFound();
  return user;
}

const getMyOrganizations = cache(listMyOrganizations);

export const getMyAreas = cache(listMyAreas);
export const getSettings = cache(getSlaSettings);

/** Empresa de la URL. No distingue entre "no existe" y "no eres miembro". */
export async function requireOrganization(slug: string) {
  const user = await requireUser();
  const org = (await getMyOrganizations(user.id)).find((o) => o.slug === slug);
  if (!org || org.status !== "active") notFound();
  return { user, org };
}
