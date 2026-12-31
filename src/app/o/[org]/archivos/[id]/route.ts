import { UserError } from "@/lib/errors";
import { getUser } from "@/lib/session";
import { idSchema } from "@/lib/validation";
import { listMyOrganizations } from "@/modules/members/service";
import { openAttachment } from "@/modules/attachments/service";

const notFound = () => new Response("No encontrado", { status: 404 });

export async function GET(_request: Request, { params }: RouteContext<"/o/[org]/archivos/[id]">) {
  const { org: slug, id } = await params;
  const user = await getUser();
  if (!user || !idSchema.safeParse(id).success) return notFound();
  const org = (await listMyOrganizations(user.id)).find((o) => o.slug === slug);
  if (!org) return notFound();

  const file = await openAttachment(org.id, user.id, id).catch((error) => {
    if (error instanceof UserError) return null;
    throw error;
  });
  if (!file) return notFound();
  return new Response(file.body, {
    headers: {
      "Content-Type": file.contentType,
      "Content-Length": String(file.size),
      // Siempre como descarga y sin adivinar el tipo: el navegador nunca ejecuta un adjunto.
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeRfc5987(file.fileName)}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value.toWellFormed()).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}
