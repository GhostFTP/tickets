import Link from "next/link";
import type { ReactNode } from "react";
import { signOut } from "@/app/actions";
import { Button } from "./ui";

export function Header({ title, userName, children }: { title: string; userName: string; children?: ReactNode }) {
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3">
        <Link href="/" className="flex-1 font-semibold sm:flex-none">
          {title}
        </Link>
        <nav className="order-last flex w-full flex-wrap gap-4 empty:hidden sm:order-none sm:w-auto sm:flex-1 sm:empty:block">{children}</nav>
        <span className="text-sm text-muted">{userName}</span>
        <form action={signOut}>
          <Button type="submit" variant="secondary">
            Salir
          </Button>
        </form>
      </div>
    </header>
  );
}
