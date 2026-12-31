import { expect, test } from "@playwright/test";
import { ROOT } from "./global-setup.mjs";
import { expectNoOverflow, join, login, registerClient } from "./helpers.mjs";

// PNG válido de 1×1.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test("una compra con cotización: aprobar, rechazar y mover", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const id = Date.now().toString(36);
  const slug = `compras-${id}`;
  await login(page, ROOT.email);
  const admin = await join(browser, await registerClient(page, `Acme ${id}`, slug), "Ana");
  await admin.goto(`/o/${slug}/personas`);
  await admin.getByLabel("Correo").fill(`sol-${id}@prueba.test`);
  await admin.getByRole("button", { name: "Crear enlace" }).click();
  const asker = await join(browser, await admin.getByLabel("Enlace de invitación").inputValue(), "Sol");

  const request = async (title: string) => {
    await asker.goto(`/o/${slug}/tickets/nuevo`);
    await asker.getByRole("combobox", { name: "¿Con qué necesitas ayuda?" }).selectOption({ label: "Equipo de cómputo (requiere aprobación)" });
    await asker.getByLabel("Título").fill(title);
    await asker.getByLabel("Descripción").fill("Para la persona nueva.");
  };
  await request("Laptop");
  const files = asker.getByLabel("Archivos");
  await files.setInputFiles({ name: "virus.exe", mimeType: "application/octet-stream", buffer: PNG });
  await expect(asker.getByText(/No se admite "virus.exe"/)).toBeVisible();
  // Más de 1 MB: comprueba que el límite de las acciones está ampliado.
  const quote = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(3 * 1024 * 1024, 32)]);
  await files.setInputFiles([
    { name: "cotización.pdf", mimeType: "application/pdf", buffer: quote },
    { name: "foto.png", mimeType: "image/png", buffer: PNG },
  ]);
  await asker.getByRole("button", { name: "Crear ticket" }).click();
  await expect(asker.getByText("Pendiente de aprobación", { exact: true })).toBeVisible();
  await expect(asker.getByRole("button", { name: "Aprobar" })).toHaveCount(0);

  const link = asker.getByRole("link", { name: /cotización.pdf/ });
  const [download] = await Promise.all([asker.waitForEvent("download"), link.click()]);
  expect(download.suggestedFilename()).toBe("cotización.pdf");
  const href = (await link.getAttribute("href"))!;
  const response = await asker.request.get(href);
  expect(response.headers()["content-disposition"]).toContain("attachment");
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  expect((await response.body()).equals(quote)).toBe(true);
  const image = asker.locator("li img");
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
  // Sin sesión, o desde la cuenta de super admin, el enlace no sirve.
  const anonymous = await browser.newContext();
  expect((await anonymous.request.get(new URL(href, asker.url()).href)).status()).toBe(404);
  expect((await page.request.get(href)).status()).toBe(404);

  await admin.goto(`/o/${slug}`);
  await expect(admin.getByRole("heading", { name: "Esperan aprobación" })).toBeVisible();
  await admin.getByRole("link", { name: /Laptop/ }).click();
  await expect(admin.getByRole("button", { name: "Aprobar" })).toBeVisible();
  await admin.screenshot({ path: "test-results/aprobacion.png", fullPage: true });
  await admin.getByRole("button", { name: "Aprobar" }).click();
  await expect(admin.getByText("Nuevo", { exact: true })).toBeVisible();
  await expect(admin.getByText(/Aprobó Ana/)).toBeVisible();

  await admin.getByText("Mover a otra área o categoría").click();
  await admin.getByRole("combobox", { name: "Mover a" }).selectOption({ label: "Programas" });
  await admin.getByRole("button", { name: "Mover ticket" }).click();
  await expect(admin.getByText("#1 · IT Support · Programas")).toBeVisible();

  await request("Monitor");
  await asker.getByRole("button", { name: "Crear ticket" }).click();
  await expect(asker).toHaveURL(/tickets\/2$/);
  await admin.goto(`/o/${slug}/tickets/2`);
  await admin.getByText("Rechazar", { exact: true }).click();
  await admin.getByRole("textbox", { name: "Motivo" }).fill("Ya hay uno disponible.");
  await admin.getByRole("button", { name: "Rechazar solicitud" }).click();
  await expect(admin.getByText("Rechazado", { exact: true })).toBeVisible();
  await asker.reload();
  await expect(asker.getByText("Motivo: Ya hay uno disponible.")).toBeVisible();
  await asker.setViewportSize({ width: 375, height: 800 });
  await expectNoOverflow(asker);
});
