import { expect, test } from "@playwright/test";
import pg from "pg";
import { createDemoCompany } from "../scripts/lib/demo";
import { expectNoOverflow, login, PASSWORD } from "./helpers.mjs";

test("reportes: cifras, filtros, gráfica y permisos", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const slug = `reportes-${Date.now().toString(36)}`;
  const client = new pg.Client({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL });
  await client.connect();
  await createDemoCompany(client, { name: "Grupo Norte", slug, password: PASSWORD, tickets: 180, seed: 7 });
  await client.end();

  await login(page, `admin@${slug}.test`);
  await page.getByRole("link", { name: "Reportes" }).click();
  await expect(page.getByRole("heading", { name: "Reportes" })).toBeVisible();
  await expect(page.getByText(/No incluye áreas confidenciales.*Recursos Humanos/)).toBeVisible();
  await page.getByRole("link", { name: "90 días" }).click();
  await expect(page.getByRole("link", { name: "90 días" })).toHaveAttribute("aria-current", "true");
  const chart = page.getByRole("group", { name: /Gráfica/ });
  await chart.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(chart.getByText(/^Semana del/)).toBeVisible();
  await page.screenshot({ path: "test-results/reportes.png", fullPage: true });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: "test-results/reportes-oscuro.png", fullPage: true });
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByText("Ver como tabla").click();
  await expect(page.getByRole("columnheader", { name: "Semana del" })).toBeVisible();

  await page.getByRole("combobox", { name: "Área" }).selectOption({ label: "IT Support" });
  await page.getByRole("button", { name: "Aplicar" }).click();
  await expect(page).toHaveURL(/area=/);
  await expect(page.getByRole("rowheader", { name: "Mantenimiento" })).toHaveCount(0);
  await expect(page.getByRole("rowheader", { name: "IT Support" })).toBeVisible();
  const itReport = page.url();
  await page.setViewportSize({ width: 375, height: 800 });
  await expectNoOverflow(page);
  await page.screenshot({ path: "test-results/reportes-movil.png", fullPage: true });

  const other = async (key: string) => {
    const visitor = await (await browser.newContext()).newPage();
    await login(visitor, `${key}@${slug}.test`);
    await expect(visitor.getByRole("heading", { name: /^Hola/ })).toBeVisible();
    return visitor;
  };
  const agent = await other("agente1");
  await expect(agent.getByRole("link", { name: "Reportes" })).toHaveCount(0);
  await agent.goto(`/o/${slug}/reportes`);
  await expect(agent.getByText("No encontramos esta página")).toBeVisible();
  // El responsable de RH ve lo suyo aunque la dirección pida otra área.
  const hr = await other("rh");
  await hr.goto(itReport);
  await expect(hr.getByRole("rowheader", { name: "Recursos Humanos" })).toBeVisible();
  await expect(hr.getByRole("rowheader", { name: "IT Support" })).toHaveCount(0);
});
