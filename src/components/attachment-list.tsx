import { formatSize, isImage } from "@/modules/attachments/limits";

type FileInfo = { id: string; fileName: string; contentType: string; size: number };

export function AttachmentList({ slug, files }: { slug: string; files: FileInfo[] }) {
  if (files.length === 0) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-3">
      {files.map((file) => {
        const href = `/o/${slug}/archivos/${file.id}`;
        return (
          <li key={file.id} className="max-w-full">
            <a
              href={href}
              download
              className="flex max-w-64 flex-col gap-1 rounded-md border border-line p-2 text-sm outline-offset-2 hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              {isImage(file.contentType) && (
                // next/image pide el archivo sin la sesión de la persona, y este es privado.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={href} alt="" loading="lazy" className="max-h-40 rounded object-contain" />
              )}
              <span className="wrap-anywhere">{file.fileName}</span>
              <span className="text-muted">{formatSize(file.size)}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
