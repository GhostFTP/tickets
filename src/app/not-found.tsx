import Link from "next/link";
import { Narrow } from "@/components/ui";

export default function NotFound() {
  return (
    <Narrow>
      <h1 className="text-2xl font-semibold">No encontramos esta página</h1>
      <p>Puede que la dirección esté mal escrita o que no tengas acceso.</p>
      <Link href="/" className="text-accent underline">
        Ir al inicio
      </Link>
    </Narrow>
  );
}
