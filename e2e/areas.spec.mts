import { expect, test } from "@playwright/test";
import { ROOT } from "./global-setup.mjs";
import { expectNoOverflow, join, login, registerClient } from "./helpers.mjs";

test("áreas propias, responsables y confidencialidad", async ({ page, browser }) => {
  const id = Date.now().toString(36);
  const slug = `areas-${id}`;
  await login(page, ROOT.email);
  const admin = await join(browser, await registerClient(page, `Industrias ${id}`, slug), "Ana");

  await admin.goto(`/o/${slug}/personas`);
  await admin.getByLabel("Correo").fill(`rh-${id}@prueba.test`);
  await admin.getByLabel("Rol").selectOption("agent");
  await admin.getByRole("button", { name: "Crear enlace" }).click();
  const manager = await join(browser, await admin.getByLabel("Enlace de invitación").inputValue(), "Rita");
  await expect(manager.getByRole("link", { name: "Áreas" })).toHaveCount(0);

  await admin.goto(`/o/${slug}/areas`);
  await expect(admin.getByRole("listitem")).toHaveCount(4);
  await admin.screenshot({ path: "test-results/areas.png", fullPage: true });
  await admin.getByLabel("Nombre").fill("Legal");
  await admin.getByRole("button", { name: "Crear área" }).click();
  await expect(admin.getByRole("heading", { name: "Legal" })).toBeVisible();
  await admin.getByLabel("Nueva categoría").fill("Contratos");
  await admin.getByRole("button", { name: "Agregar categoría" }).click();
  await expect(admin.locator("summary", { hasText: "Contratos" })).toBeVisible();

  await admin.goto(`/o/${slug}/areas`);
  await admin.getByRole("link", { name: /Recursos Humanos/ }).click();
  await expect(admin.getByRole("heading", { name: "Recursos Humanos" })).toBeVisible();
  await admin.getByRole("combobox", { name: "Persona" }).selectOption({ label: `Rita (rh-${id}@prueba.test)` });
  await admin.getByRole("checkbox", { name: "Es responsable del área" }).check();
  await admin.getByRole("button", { name: "Agregar al área" }).click();
  await expect(admin.getByText("solo sus responsables pueden cambiar")).toBeVisible();
  await expect(admin.getByRole("button", { name: "Agregar al área" })).toHaveCount(0);

  await admin.getByRole("checkbox", { name: "Confidencial" }).uncheck();
  await admin.getByRole("button", { name: "Guardar área" }).click();
  await expect(admin.getByText("Solo un responsable del área puede quitar")).toBeVisible();

  await manager.goto(`/o/${slug}`);
  await expect(manager.getByText("Recursos Humanos (responsable)")).toBeVisible();
  await manager.getByRole("link", { name: "Áreas" }).click();
  await expect(manager.getByRole("listitem")).toHaveCount(1);
  await manager.getByRole("link", { name: /Recursos Humanos/ }).click();
  await manager.getByRole("combobox", { name: "Persona" }).selectOption({ index: 1 });
  await manager.getByRole("button", { name: "Agregar al área" }).click();
  await expect(manager.getByText("Persona agregada.").or(manager.getByText("No hay más agentes"))).toBeVisible();
  await expect(manager.getByText("Ana", { exact: true })).toBeVisible();
  await manager.screenshot({ path: "test-results/area-rh.png", fullPage: true });
  await manager.setViewportSize({ width: 375, height: 800 });
  await expectNoOverflow(manager);

  await admin.goto(`/o/${slug}/areas/no-existe`);
  await expect(admin.getByText("No encontramos esta página")).toBeVisible();
});
