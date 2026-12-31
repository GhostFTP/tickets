import { expect, test } from "@playwright/test";
import { ROOT } from "./global-setup.mjs";
import { expectNoOverflow, join, login, registerClient } from "./helpers.mjs";

test("un ticket de inicio a fin", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const id = Date.now().toString(36);
  const slug = `tickets-${id}`;
  await login(page, ROOT.email);
  const admin = await join(browser, await registerClient(page, `Acme ${id}`, slug), "Ana");

  const people = [];
  for (const [role, name] of [["agent", "Gil"], ["requester", "Sol"]] as const) {
    await admin.goto(`/o/${slug}/personas`);
    await admin.getByLabel("Correo").fill(`${name.toLowerCase()}-${id}@prueba.test`);
    await admin.getByRole("combobox", { name: "Rol", exact: true }).selectOption(role);
    await admin.getByRole("button", { name: "Crear enlace" }).click();
    people.push(await join(browser, await admin.getByLabel("Enlace de invitación").inputValue(), name));
  }
  const [agent, asker] = people;
  await admin.goto(`/o/${slug}/areas`);
  await admin.getByRole("link", { name: /IT Support/ }).click();
  await admin.getByRole("combobox", { name: "Persona" }).selectOption({ label: `Gil (gil-${id}@prueba.test)` });
  await admin.getByRole("button", { name: "Agregar al área" }).click();
  await expect(admin.getByRole("button", { name: "Quitar del área" })).toBeVisible();

  await asker.goto(`/o/${slug}/tickets/nuevo`);
  await asker.getByRole("combobox", { name: "¿Con qué necesitas ayuda?" }).selectOption({ label: "Falla de equipo" });
  await asker.getByLabel("Título").fill("La impresora no enciende");
  await asker.getByLabel("Descripción").fill("Desde ayer.\nYa revisé el cable.");
  await asker.getByRole("button", { name: "Crear ticket" }).click();
  await expect(asker.getByRole("heading", { name: "La impresora no enciende" })).toBeVisible();
  await expect(asker).toHaveURL(/tickets\/1$/);
  await expect(asker.getByRole("button", { name: "Tomar ticket" })).toHaveCount(0);

  await agent.goto(`/o/${slug}`);
  await agent.getByRole("link", { name: /La impresora no enciende/ }).click();
  await agent.getByRole("button", { name: "Tomar ticket" }).click();
  await expect(agent.getByText("En progreso", { exact: true })).toBeVisible();
  await agent.getByRole("textbox", { name: "Comentario" }).fill("Es la tercera falla de este modelo.");
  await agent.getByRole("checkbox", { name: "Nota interna" }).check();
  await agent.getByRole("button", { name: "Comentar" }).click();
  await expect(agent.getByText("Es la tercera falla de este modelo.")).toBeVisible();
  await agent.getByRole("textbox", { name: "Comentario" }).fill("¿Qué luz se ve al frente?");
  await agent.getByRole("button", { name: "Comentar" }).click();
  await expect(agent.getByText("¿Qué luz se ve al frente?")).toBeVisible();
  await agent.getByRole("button", { name: "Poner en espera del solicitante" }).click();
  await expect(agent.getByText("En espera del solicitante", { exact: true })).toBeVisible();

  await asker.reload();
  await expect(asker.getByText("¿Qué luz se ve al frente?")).toBeVisible();
  await expect(asker.getByText("tercera falla")).toHaveCount(0);
  await asker.getByRole("textbox", { name: "Comentario" }).fill("Una roja.");
  await asker.getByRole("button", { name: "Comentar" }).click();
  await expect(asker.getByText("En progreso", { exact: true })).toBeVisible();

  await agent.reload();
  await expect(agent.getByText("Una roja.")).toBeVisible();
  await agent.screenshot({ path: "test-results/ticket.png", fullPage: true });
  await agent.getByRole("button", { name: "Marcar como resuelto" }).click();
  await expect(agent.getByText("Resuelto", { exact: true })).toBeVisible();
  await asker.reload();
  await asker.getByRole("button", { name: "Cerrar ticket" }).click();
  await expect(asker.getByText("El ticket está cerrado.")).toBeVisible();
  await asker.getByText(/^Historial/).click();
  await expect(asker.getByText("cambió el estado a Cerrado")).toBeVisible();

  await agent.goto(`/o/${slug}/tickets`);
  await expect(agent.getByText("No hay tickets con estos filtros.")).toBeVisible();
  await agent.getByRole("combobox", { name: "Estado" }).selectOption("closed");
  await agent.getByRole("button", { name: "Filtrar" }).click();
  await expect(agent.getByRole("link", { name: /La impresora no enciende/ })).toBeVisible();
  const filter = (await agent.getByRole("button", { name: "Filtrar" }).boundingBox())!;
  const list = (await agent.getByRole("link", { name: /La impresora no enciende/ }).boundingBox())!;
  expect(filter.x + filter.width).toBeLessThanOrEqual(list.x + list.width + 2);
  await agent.screenshot({ path: "test-results/lista.png", fullPage: true });
  await agent.setViewportSize({ width: 375, height: 800 });
  await expectNoOverflow(agent);
  await agent.goto(`/o/${slug}/tickets/1`);
  await expect(agent.getByRole("heading", { name: "La impresora no enciende" })).toBeVisible();
  await expectNoOverflow(agent);
  await agent.screenshot({ path: "test-results/ticket-movil.png", fullPage: true });
});
