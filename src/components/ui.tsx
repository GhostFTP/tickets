import Link from "next/link";
import { useId, type ComponentProps, type ReactNode } from "react";

const control =
  "min-h-11 w-full min-w-0 rounded-md border border-line bg-surface px-3 py-2 text-base outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60";

export function Field({ label, hint, ...props }: ComponentProps<"input"> & { label: string; hint?: string }) {
  const hintId = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label className="flex min-w-0 flex-col gap-1.5">
        <span className="text-sm font-medium">{label}</span>
        <input {...props} aria-describedby={hint ? hintId : undefined} className={control} />
      </label>
      {hint && (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

export function TextArea({ label, ...props }: ComponentProps<"textarea"> & { label: string }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <textarea rows={5} {...props} className={control} />
    </label>
  );
}

export function LinkButton({ variant = "primary", ...props }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link {...props} className={`inline-flex items-center justify-center ${buttonLook(variant)}`} />;
}

export function Select({ label, children, ...props }: ComponentProps<"select"> & { label: string }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <select {...props} className={control}>
        {children}
      </select>
    </label>
  );
}

export function Checkbox({ label, hint, ...props }: ComponentProps<"input"> & { label: string; hint?: string }) {
  const hintId = useId();
  return (
    <div>
      <label className="flex min-h-11 items-center gap-3">
        <input
          {...props}
          type="checkbox"
          aria-describedby={hint ? hintId : undefined}
          className="size-5 accent-accent"
        />
        <span>{label}</span>
      </label>
      {hint && (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

type Variant = "primary" | "secondary";

function buttonLook(variant: Variant) {
  const look =
    variant === "primary"
      ? "bg-accent text-on-accent hover:opacity-90"
      : "border border-line bg-surface hover:bg-background";
  return `min-h-11 rounded-md px-4 py-2 font-medium outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60 ${look}`;
}

export function Button({ variant = "primary", ...props }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button {...props} className={buttonLook(variant)} />;
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function Narrow({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-5 py-12">
      {children}
    </main>
  );
}
