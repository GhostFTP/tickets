import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { Narrow } from "@/components/ui";
import { getUser } from "@/lib/session";

export const metadata: Metadata = { title: "Iniciar sesión" };

export default async function LoginPage() {
  if (await getUser()) redirect("/");
  return (
    <Narrow>
      <h1 className="text-2xl font-semibold">Iniciar sesión</h1>
      <LoginForm redirectTo="/" />
      <Link href="/recuperar" className="text-accent underline">
        Olvidé mi contraseña
      </Link>
      <p className="text-sm text-muted">
        ¿No tienes cuenta? Pide una invitación al administrador de tu empresa.
      </p>
    </Narrow>
  );
}
