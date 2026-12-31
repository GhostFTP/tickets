import { createReadStream } from "node:fs";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

/** Contenido de los adjuntos. En producción lo reemplazará una versión compatible con S3. */
export interface FileStorage {
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<ReadableStream | null>;
  delete(key: string): Promise<void>;
}

// Las llaves las genera el servidor; validarlas evita salir de la carpeta ante cualquier error.
const KEY = /^[0-9a-f-]{36}\/[0-9a-f-]{36}$/;

export class LocalStorage implements FileStorage {
  constructor(private readonly root: string) {}

  private pathOf(key: string): string {
    if (!KEY.test(key)) throw new Error("Llave de archivo no válida.");
    return path.join(this.root, key);
  }

  async put(key: string, data: Uint8Array) {
    const file = this.pathOf(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data, { flag: "wx" });
  }

  async get(key: string) {
    const file = this.pathOf(key);
    if (!(await stat(file).catch(() => null))) return null;
    return Readable.toWeb(createReadStream(file)) as ReadableStream;
  }

  async delete(key: string) {
    await rm(this.pathOf(key), { force: true });
  }
}

let storage: FileStorage | undefined;

export function getStorage(): FileStorage {
  return (storage ??= new LocalStorage(
    path.resolve(/* turbopackIgnore: true */ process.env.STORAGE_DIR ?? "storage"),
  ));
}
