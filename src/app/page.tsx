import { Suspense } from "react";
import { connection } from "next/server";
import { isDatabaseReady } from "@/db/health";

async function DatabaseStatus() {
  await connection();
  return (await isDatabaseReady())
    ? "Base de datos conectada."
    : "Sin conexión a la base de datos. Ejecuta npm run db:setup y reinicia el servidor.";
}

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Tickets</h1>
      <p className="text-lg opacity-80">
        Solicitudes de IT, Mantenimiento, Recursos Humanos y Compras en un solo lugar.
      </p>
      <p role="status" className="rounded-md border border-current/20 px-4 py-3">
        <Suspense fallback="Comprobando la base de datos…">
          <DatabaseStatus />
        </Suspense>
      </p>
    </main>
  );
}
