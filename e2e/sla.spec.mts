import { expect, test } from "@playwright/test";
import pg from "pg";
import { ROOT } from "./global-setup.mjs";
import { expectNoOverflow, join, login, PASSWORD, registerClient } from "./helpers.mjs";

/** Lee el enlace del último correo por enviar. En estas pruebas no corre src/worker. */
async function linkFor(email: string) {
  const client = new pg.Client({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query(
      "select text_body from email_outbox where recipient = $1 order by created_at desc limit 1",
      [email],
    );
    return /https?:\S+/.exec(rows[0]?.text_body ?? "")?.[0] ?? null;
  } finally {
    await client.end();
  }
}

test("configurar tiempos, verlos en un ticket y recuperar la contraseña", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const id = Date.now().toString(36);
  const slug = `sla-${id}`;
  await login(page, ROOT.email);
  const invitation = await registerClient(page, `Acme ${id}`, slug);
  expect(await linkFor(`${slug}@prueba.test`)).toBe(invitation);
  const admin = await join(browser, invitation, "Ana");

  await admin.getByRole("link", { name: "Configuración" }).click();
  await expect(admin.getByRole("heading", { name: "Configuración" })).toBeVisible();
  await admin.getByRole("checkbox", { name: "Atención las 24 horas" }).check();
  await admin.getByRole("button", { name: "Guardar horario" }).click();
  await expect(admin.getByText("Horario guardado.")).toBeVisible();
  await admin.getByLabel("Salida").fill("08:00");
  await admin.getByRole("button", { name: "Guardar horario" }).click();
  await expect(admin.getByText("La hora de salida debe ser después")).toBeVisible();

  await admin.getByLabel("Fecha").fill("2030-12-25");
  await admin.getByLabel("Motivo (opcional)").fill("Navidad");
  await admin.getByRole("button", { name: "Agregar día" }).click();
  await expect(admin.getByText("25 de diciembre de 2030")).toBeVisible();

  await admin.locator("summary", { hasText: "IT Support" }).click();
  const area = admin.getByRole("listitem").filter({ hasText: "IT Support" });
  await area.getByRole("group", { name: "Normal" }).getByLabel("Resolver en").fill("0.5");
  await area.getByRole("button", { name: "Guardar para IT Support" }).click();
  await expect(area.getByText("Tiempos propios")).toBeVisible();
  await admin.reload();
  await expect(admin.getByRole("checkbox", { name: "Atención las 24 horas" })).toBeChecked();
  await admin.screenshot({ path: "test-results/configuracion.png", fullPage: true });
  await admin.setViewportSize({ width: 375, height: 800 });
  await expectNoOverflow(admin);
  await admin.setViewportSize({ width: 1280, height: 720 });

  await admin.goto(`/o/${slug}/tickets/nuevo`);
  await admin.getByRole("combobox", { name: "¿Con qué necesitas ayuda?" }).selectOption({ label: "Programas" });
  await admin.getByLabel("Título").fill("Excel no abre");
  await admin.getByLabel("Descripción").fill("Desde hoy.");
  await admin.getByRole("button", { name: "Crear ticket" }).click();
  await expect(admin.getByText(/^Vence el/)).toBeVisible();
  await admin.goto(`/o/${slug}/tickets`);
  await expect(admin.getByText(/^Vence el/)).toBeVisible();
  await admin.screenshot({ path: "test-results/lista.png", fullPage: true });
  await admin.getByRole("checkbox", { name: "Solo vencidos" }).check();
  await admin.getByRole("button", { name: "Filtrar" }).click();
  await expect(admin.getByText("No hay tickets con estos filtros.")).toBeVisible();
  await admin.goto(`/o/${slug}/areas`);
  await admin.getByRole("link", { name: /IT Support/ }).click();
  await expect(admin.getByText("Son propios de esta área.")).toBeVisible();

  const visitor = await (await browser.newContext()).newPage();
  const request = async (email: string) => {
    await visitor.goto("/recuperar");
    await visitor.getByLabel("Correo").fill(email);
    await visitor.getByRole("button", { name: "Enviar enlace" }).click();
    await expect(visitor.getByText("Si ese correo tiene una cuenta")).toBeVisible();
  };
  await request(`nadie-${id}@prueba.test`);
  expect(await linkFor(`nadie-${id}@prueba.test`)).toBeNull();
  await request(`${slug}@prueba.test`);
  const link = (await linkFor(`${slug}@prueba.test`))!;
  expect(link).toContain("/restablecer?token=");
  const change = async (password: string) => {
    await visitor.goto(link);
    await visitor.getByLabel("Contraseña nueva").fill(password);
    await visitor.getByRole("button", { name: "Cambiar contraseña" }).click();
  };
  await change("otra-clave-larga");
  await expect(visitor.getByText("Tu contraseña cambió")).toBeVisible();
  await change("tercera-clave-larga");
  await expect(visitor.getByText("El enlace venció o ya se usó.")).toBeVisible();
  // La sesión anterior quedó cerrada, y solo sirve la contraseña nueva.
  await admin.goto(`/o/${slug}`);
  await expect(admin).toHaveURL(/entrar/);
  await login(visitor, `${slug}@prueba.test`, PASSWORD);
  await expect(visitor.getByText("no son correctos")).toBeVisible();
  await login(visitor, `${slug}@prueba.test`, "otra-clave-larga");
  await expect(visitor.getByRole("heading", { name: "Hola, Ana" })).toBeVisible();
});
