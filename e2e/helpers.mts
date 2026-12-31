import { expect, type Browser, type Page } from "@playwright/test";
import pg from "pg";

export const PASSWORD = "clave-de-prueba";

/** Todas las pruebas comparten dirección, así que juntas agotarían el límite de intentos. */
async function resetLoginLimit() {
  const client = new pg.Client({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL });
  await client.connect();
  try {
    await client.query("delete from rate_limits");
  } finally {
    await client.end();
  }
}

export async function login(page: Page, email: string, password = PASSWORD) {
  await resetLoginLimit();
  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
}

/** Acepta una invitación en una sesión nueva, creando la cuenta. */
export async function join(browser: Browser, link: string, name: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(link);
  await page.getByLabel("Tu nombre").fill(name);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Crear cuenta y entrar" }).click();
  await expect(page.getByRole("heading", { name: `Hola, ${name}` })).toBeVisible();
  return page;
}

/** Registra una empresa desde la plataforma y devuelve el enlace de su administrador. */
export async function registerClient(page: Page, name: string, slug: string) {
  await page.getByLabel("Nombre de la empresa").fill(name);
  await page.getByLabel("Dirección").fill(slug);
  await page.getByLabel("Correo de su administrador").fill(`${slug}@prueba.test`);
  await page.getByRole("button", { name: "Registrar y crear invitación" }).click();
  await expect(page.getByText(`${name} quedó registrada.`)).toBeVisible();
  return page.getByLabel("Enlace de invitación").inputValue();
}

export async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}
