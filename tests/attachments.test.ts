import { readdir } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { withTenant } from "@/db/tenant";
import { getArea, listAreas, saveAreaMember } from "@/modules/areas/service";
import { checkFiles, MAX_FILE_SIZE } from "@/modules/attachments/limits";
import { matchesExtension, openAttachment } from "@/modules/attachments/service";
import { LocalStorage } from "@/modules/attachments/storage";
import { addComment, createTicket, getTicket } from "@/modules/tickets/service";
import { addMember, makeOrg } from "./helpers";

const PNG = Buffer.from("89504e470d0a1a0a0000", "hex");
const file = (name: string, data: Uint8Array<ArrayBuffer> | string = new Uint8Array(PNG)) => new File([data], name);
const storedCount = async (orgId: string) => (await readdir(`${process.env.STORAGE_DIR}/${orgId}`).catch(() => [])).length;

async function setup() {
  const org = await makeOrg();
  const [admin, agent, asker, stranger] = [
    await addMember(org.id, "admin"), await addMember(org.id, "agent"),
    await addMember(org.id, "requester"), await addMember(org.id, "requester"),
  ];
  const areas = await listAreas(org.id, admin.id);
  const it = (await getArea(org.id, admin.id, areas.find((a) => a.name === "IT Support")!.id))!;
  await saveAreaMember(org.id, admin.id, it.area.id, agent.id, false);
  const create = (files: File[]) =>
    createTicket(org.id, asker.id, { categoryId: it.categories[0].id, title: "Falla", description: "x", priority: "normal" }, files);
  return { org, agent, asker, stranger, create };
}

test("solo quien ve el ticket descarga su archivo", async () => {
  const { org, agent, asker, stranger, create } = await setup();
  const other = await setup();
  const n = await create([file("C:\\fotos\\pantalla ñ.PNG")]);
  const [info] = (await getTicket(org.id, asker.id, n))!.files;
  expect(info).toMatchObject({ fileName: "pantalla ñ.png", contentType: "image/png", size: PNG.length });
  for (const user of [asker, agent]) {
    const opened = (await openAttachment(org.id, user.id, info.id))!;
    expect(Buffer.from(await new Response(opened.body).arrayBuffer())).toEqual(PNG);
  }
  expect(await openAttachment(org.id, stranger.id, info.id)).toBeNull();
  expect(await openAttachment(other.org.id, other.agent.id, info.id)).toBeNull();
});

test("el archivo de una nota interna no llega al solicitante", async () => {
  const { org, agent, asker, create } = await setup();
  const n = await create([]);
  await addComment(org.id, agent.id, n, { body: "Interno", isInternal: true }, [file("interno.txt", "dato")]);
  const [info] = (await getTicket(org.id, agent.id, n))!.comments[0].files;
  expect(await openAttachment(org.id, asker.id, info.id)).toBeNull();
  await withTenant(org.id, asker.id, async (tx) => {
    expect((await tx.execute(sql`select * from attachments`)).rows).toEqual([]);
  });
});

test("si algo falla no queda ni el ticket ni el archivo", async () => {
  const { org, asker, create } = await setup();
  await expect(create([file("ok.png"), file("falso.pdf")])).rejects.toThrow(/no corresponde/);
  const n = await create([]);
  expect(n).toBe(1);
  await expect(addComment(org.id, asker.id, 99, { body: "x", isInternal: false }, [file("a.png")])).rejects.toThrow(/No se encontró/);
  expect(await storedCount(org.id)).toBe(0);
});

test("límites y tipos", () => {
  expect(checkFiles([{ name: "a.png", size: 1 }])).toBeNull();
  expect(checkFiles([{ name: "a.exe", size: 1 }])).toMatch(/No se admite/);
  expect(checkFiles([{ name: "a.constructor", size: 1 }])).toMatch(/No se admite/);
  expect(checkFiles([{ name: "a.svg", size: 1 }])).toMatch(/No se admite/);
  expect(checkFiles([{ name: "a.pdf", size: MAX_FILE_SIZE + 1 }])).toMatch(/10 MB/);
  expect(checkFiles([{ name: "a.pdf", size: 0 }])).toMatch(/vacío/);
  expect(checkFiles(Array(6).fill({ name: "a.pdf", size: 1 }))).toMatch(/máximo 5/);
  expect(checkFiles(Array(3).fill({ name: "a.pdf", size: MAX_FILE_SIZE }))).toMatch(/25 MB/);
});

test("el contenido debe corresponder a la extensión", () => {
  const zip = (content: string) => Buffer.concat([Buffer.from("504b0304", "hex"), Buffer.from(content)]);
  expect(matchesExtension(zip("word/document.xml"), "docx")).toBe(true);
  expect(matchesExtension(zip("xl/workbook.xml"), "xlsx")).toBe(true);
  expect(matchesExtension(zip("otra/cosa"), "docx")).toBe(false);
  expect(matchesExtension(zip("xl/vbaProject.bin"), "xlsx")).toBe(false);
  expect(matchesExtension(Buffer.from("%PDF-1.7"), "pdf")).toBe(true);
  expect(matchesExtension(Buffer.from("<html>"), "png")).toBe(false);
  expect(matchesExtension(Buffer.from([0x4d, 0x5a, 0]), "txt")).toBe(false);
});

test("el almacenamiento no sale de su carpeta", async () => {
  const storage = new LocalStorage("test-results/storage-unit");
  await expect(storage.get("../../.env.local")).rejects.toThrow(/no válida/);
  await expect(storage.put("a/../../x", PNG)).rejects.toThrow(/no válida/);
});
