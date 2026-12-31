"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { Button, Field } from "./ui";

// Va por HTTP y no por una acción del servidor para que aplique el límite de intentos.
export function LoginForm({ email, redirectTo }: { email?: string; redirectTo: string }) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    const result = await authClient.signIn
      .email({ email: String(data.get("email")), password: String(data.get("password")) })
      .catch(() => ({ error: { status: 0 } }));
    if (!result.error) {
      window.location.assign(redirectTo);
      return;
    }
    setPending(false);
    const status = result.error.status;
    setError(
      status === 429
        ? "Demasiados intentos. Espera unos segundos."
        : status === 400 || status === 401
          ? "El correo o la contraseña no son correctos."
          : "No se pudo iniciar sesión. Inténtalo de nuevo.",
    );
  }

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field
        label="Correo"
        name="email"
        type="email"
        autoComplete="username"
        required
        defaultValue={email}
        readOnly={Boolean(email)}
      />
      <Field
        label="Contraseña"
        name="password"
        type="password"
        autoComplete="current-password"
        required
      />
      <Button type="submit" disabled={pending}>
        {pending ? "Entrando…" : "Iniciar sesión"}
      </Button>
      <p role="alert" className="text-sm text-danger empty:hidden">
        {error}
      </p>
    </form>
  );
}
