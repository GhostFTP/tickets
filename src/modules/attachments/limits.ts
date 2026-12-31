// Sin dependencias del servidor: el formulario usa los mismos límites.
export const MAX_FILES = 5;
export const MAX_FILE_SIZE = 10 * 1024 * 1024;
/** Total por envío. next.config.ts permite un poco más, para el resto del formulario. */
export const MAX_TOTAL_SIZE = 25 * 1024 * 1024;

export const CONTENT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  txt: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
};

export const extensionOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";

/** Problema con los archivos elegidos, o null si se pueden enviar. */
export function checkFiles(files: { name: string; size: number }[]): string | null {
  if (files.length > MAX_FILES) return `Puedes adjuntar máximo ${MAX_FILES} archivos a la vez.`;
  for (const file of files) {
    if (!Object.hasOwn(CONTENT_TYPES, extensionOf(file.name))) {
      return `No se admite "${file.name}". Usa imágenes, PDF, Word (.docx), Excel (.xlsx), TXT o CSV.`;
    }
    if (file.size > MAX_FILE_SIZE) return `"${file.name}" pesa más de 10 MB.`;
    if (file.size === 0) return `"${file.name}" está vacío.`;
  }
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_SIZE) {
    return "Los archivos juntos pesan más de 25 MB. Envíalos en varios comentarios.";
  }
  return null;
}

export const isImage = (contentType: string) => contentType.startsWith("image/");

export function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
