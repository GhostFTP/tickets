import type { Metadata } from "next";
import Link from "next/link";
import { RequestResetForm } from "@/components/password-forms";
import { Narrow } from "@/components/ui";

export const metadata: Metadata = { title: "Recuperar contraseña" };

export default function RequestResetPage() {
  return (
    <Narrow>
      <h1 className="text-2xl font-semibold">Recuperar contraseña</h1>
      <p>Escribe tu correo y te enviaremos un enlace para cambiarla.</p>
      <RequestResetForm />
      <Link href="/entrar" className="text-accent underline">
        Volver a iniciar sesión
      </Link>
    </Narrow>
  );
}
