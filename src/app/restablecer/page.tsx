import type { Metadata } from "next";
import Link from "next/link";
import { ResetPasswordForm } from "@/components/password-forms";
import { Narrow } from "@/components/ui";

// El enlace es secreto: no debe viajar como referencia a otros sitios ni indexarse.
export const metadata: Metadata = {
  title: "Contraseña nueva",
  referrer: "no-referrer",
  robots: { index: false },
};

export default async function ResetPasswordPage({ searchParams }: PageProps<"/restablecer">) {
  const { token } = await searchParams;
  return (
    <Narrow>
      <h1 className="text-2xl font-semibold">Contraseña nueva</h1>
      {typeof token === "string" && token ? (
        <ResetPasswordForm token={token} />
      ) : (
        <p>
          El enlace no es válido.{" "}
          <Link href="/recuperar" className="text-accent underline">
            Pide uno nuevo
          </Link>
          .
        </p>
      )}
    </Narrow>
  );
}
