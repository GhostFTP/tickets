"use client";

import { unstable_rethrow } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import type { ActionResult } from "@/lib/action";
import { Button } from "./ui";

type Props = {
  action: (data: FormData) => Promise<ActionResult>;
  submitLabel: string;
  variant?: "primary" | "secondary";
  confirm?: string;
  className?: string;
  children?: ReactNode;
};

export function ActionForm({ action, submitLabel, variant, confirm, className, children }: Props) {
  const [result, setResult] = useState<ActionResult>({});
  const [pending, startTransition] = useTransition();

  // Se envía a mano porque `action={...}` vacía el formulario aunque haya un error.
  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirm && !window.confirm(confirm)) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    startTransition(async () => {
      let next: ActionResult;
      try {
        next = (await action(data)) ?? {};
      } catch (error) {
        unstable_rethrow(error);
        next = { error: "No se pudo completar. Revisa tu conexión e inténtalo de nuevo." };
      }
      setResult(next);
      if (next.link || next.reset) form.reset();
    });
  }

  return (
    <form onSubmit={onSubmit} className={className ?? "flex flex-col gap-4"}>
      {children}
      <Button type="submit" variant={variant} disabled={pending}>
        {pending ? "Procesando…" : submitLabel}
      </Button>
      <div aria-live="polite" className="empty:hidden">
        {result.error && <p className="text-sm text-danger">{result.error}</p>}
        {result.message && <p className="text-sm">{result.message}</p>}
        {result.link && <CopyLink key={result.link} link={result.link} />}
      </div>
    </form>
  );
}

function CopyLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 flex flex-col gap-2 rounded-md border border-line p-3">
      <p className="text-sm">
        También se enviará por correo. El enlace vence en 7 días y no se volverá a mostrar.
      </p>
      <input
        readOnly
        aria-label="Enlace de invitación"
        value={link}
        onFocus={(e) => e.currentTarget.select()}
        className="min-h-11 rounded-md border border-line bg-background px-3 font-mono text-sm"
      />
      <Button
        type="button"
        variant="secondary"
        onClick={() =>
          navigator.clipboard.writeText(link).then(
            () => setCopied(true),
            () => {},
          )
        }
      >
        {copied ? "Copiado" : "Copiar enlace"}
      </Button>
    </div>
  );
}
