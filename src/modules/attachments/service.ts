import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { attachments } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { UserError } from "@/lib/errors";
import { checkFiles, CONTENT_TYPES, extensionOf } from "./limits";
import { getStorage } from "./storage";

type StoredFile = { fileName: string; contentType: string; size: number; storageKey: string };

const startsWith = (data: Buffer, ...bytes: number[]) => bytes.every((byte, i) => data[i] === byte);

/** El contenido debe corresponder a la extensión: el nombre y el tipo los elige quien envía. */
export function matchesExtension(data: Buffer, extension: string): boolean {
  switch (extension) {
    case "png":
      return startsWith(data, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case "jpg":
    case "jpeg":
      return startsWith(data, 0xff, 0xd8, 0xff);
    case "gif":
      return /^GIF8[79]a/.test(data.toString("latin1", 0, 6));
    case "webp":
      return data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "WEBP";
    case "pdf":
      return data.toString("latin1", 0, 5) === "%PDF-";
    case "docx":
    case "xlsx":
      // Un ZIP con la carpeta del formato y sin macros.
      return (
        startsWith(data, 0x50, 0x4b, 0x03, 0x04) &&
        data.includes(extension === "docx" ? "word/" : "xl/") &&
        !data.includes("vbaProject.bin")
      );
    case "txt":
    case "csv":
      return !data.includes(0);
    default:
      return false;
  }
}

function cleanName(name: string): string {
  const base = name.split(/[\\/]/).at(-1)!.replace(/[\p{Cc}\p{Cf}]/gu, "").trim();
  const extension = extensionOf(base);
  return `${base.slice(0, -(extension.length + 1)).slice(0, 150) || "archivo"}.${extension}`;
}

/**
 * Guarda los archivos y ejecuta `save`, que registra sus datos en la base.
 * Si `save` falla, los borra para no dejar archivos sin dueño.
 */
export async function withStoredFiles<T>(
  orgId: string,
  files: File[],
  save: (stored: StoredFile[]) => Promise<T>,
): Promise<T> {
  const problem = checkFiles(files);
  if (problem) throw new UserError(problem);

  const prepared: (StoredFile & { data: Buffer })[] = [];
  for (const file of files) {
    const data = Buffer.from(await file.arrayBuffer());
    const extension = extensionOf(file.name);
    if (!matchesExtension(data, extension)) {
      throw new UserError(`El contenido de "${file.name}" no corresponde a un archivo .${extension} válido.`);
    }
    prepared.push({
      data,
      fileName: cleanName(file.name),
      contentType: CONTENT_TYPES[extension],
      size: data.length,
      storageKey: `${orgId}/${randomUUID()}`,
    });
  }

  const storage = getStorage();
  try {
    for (const file of prepared) await storage.put(file.storageKey, file.data);
    return await save(
      prepared.map(({ fileName, contentType, size, storageKey }) => ({
        fileName,
        contentType,
        size,
        storageKey,
      })),
    );
  } catch (error) {
    await Promise.allSettled(prepared.map((file) => storage.delete(file.storageKey)));
    throw error;
  }
}

export async function recordAttachments(
  tx: Tx,
  owner: { organizationId: string; ticketId: string; commentId?: string; uploadedBy: string },
  files: StoredFile[],
) {
  if (files.length) await tx.insert(attachments).values(files.map((file) => ({ ...owner, ...file })));
}

/** Archivo listo para descargar, o null si no existe o la persona no puede verlo. */
export async function openAttachment(orgId: string, userId: string, id: string) {
  // RLS aplica la misma visibilidad que al ticket o a la nota interna.
  const [file] = await withTenant(orgId, userId, (tx) =>
    tx
      .select()
      .from(attachments)
      .where(and(eq(attachments.id, id), eq(attachments.organizationId, orgId))),
  );
  if (!file) return null;
  const body = await getStorage().get(file.storageKey);
  if (!body) {
    console.error("Falta en el almacenamiento el adjunto", file.id);
    return null;
  }
  return { ...file, body };
}
