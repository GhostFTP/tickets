"use client";

import Link from "next/link";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { Button, Field } from "./ui";

const problemText = (status: number) =>
  status === 429
    ? "Demasiados intentos. Espera un minuto."
    : "No se pudo completar. Inténtalo de nuevo.";

export function RequestResetForm() {
  const [state, setState] = useState<{ pending?: boolean; sent?: boolean; error?: string }>({});

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email"));
    setState({ pending: true });
    const { error } = await authClient
      .requestPasswordReset({ email })
      .catch(() => ({ error: { status: 0 } }));
    setState(error ? { error: problemText(error.status) } : { sent: true });
  }

  // El mismo mensaje exista o no la cuenta, para no revelar quién está registrado.
  if (state.sent) {
    return (
      <p role="status">Si ese correo tiene una cuenta, te enviamos un enlace. Vence en una hora.</p>
    );
  }
  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field label="Correo" name="email" type="email" autoComplete="username" required />
      <Button type="submit" disabled={state.pending}>
        {state.pending ? "Enviando…" : "Enviar enlace"}
      </Button>
      <p role="alert" className="text-sm text-danger empty:hidden">
        {state.error}
      </p>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, setState] = useState<{ pending?: boolean; done?: boolean; error?: string }>({});

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const newPassword = String(new FormData(event.currentTarget).get("password"));
    setState({ pending: true });
    const { error } = await authClient
      .resetPassword({ newPassword, token })
      .catch(() => ({ error: { status: 0 } }));
    if (!error) return setState({ done: true });
    setState({
      error:
        error.status === 400
          ? "El enlace venció o ya se usó. Pide uno nuevo."
          : problemText(error.status),
    });
  }

  if (state.done) {
    return (
      <p role="status">
        Tu contraseña cambió y se cerraron tus sesiones.{" "}
        <Link href="/entrar" className="text-accent underline">
          Iniciar sesión
        </Link>
      </p>
    );
  }
  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field
        label="Contraseña nueva"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={10}
        maxLength={128}
        hint="Mínimo 10 caracteres."
      />
      <Button type="submit" disabled={state.pending}>
        {state.pending ? "Guardando…" : "Cambiar contraseña"}
      </Button>
      <p role="alert" className="text-sm text-danger empty:hidden">
        {state.error}
      </p>
    </form>
  );
}
