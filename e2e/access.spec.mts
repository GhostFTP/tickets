import { expect, test, type Browser, type Page } from "@playwright/test";
import { ROOT } from "./global-setup.mjs";

const PASSWORD = "clave-de-prueba";

async function login(page: Page, email: string, password = PASSWORD) {
  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
}

async function join(browser: Browser, link: string, name: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(link);
  await page.getByLabel("Tu nombre").fill(name);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Crear cuenta y entrar" }).click();
  await expect(page.getByRole("heading", { name: `Hola, ${name}` })).toBeVisible();
  return page;
}

test("alta de dos clientes, invitaciones y aislamiento", async ({ page, browser }) => {
  const id = Date.now().toString(36);
  await login(page, ROOT.email);
  await expect(page).toHaveURL(/plataforma/);

  const links: string[] = [];
  for (const org of ["uno", "dos"]) {
    await page.getByLabel("Nombre de la empresa").fill(`Empresa ${org} ${id}`);
    await page.getByLabel("Dirección").fill(`${org}-${id}`);
    await page.getByLabel("Correo de su administrador").fill(`${org}-${id}@prueba.test`);
    await page.getByRole("button", { name: "Registrar y crear invitación" }).click();
    await expect(page.getByText(`Empresa ${org} ${id} quedó registrada.`)).toBeVisible();
    links.push(await page.getByLabel("Enlace de invitación").inputValue());
  }
  expect(links[0]).not.toBe(links[1]);

  const one = await join(browser, links[0], "Ana");
  const two = await join(browser, links[1], "Beto");

  await two.goto(`/o/uno-${id}`);
  await expect(two.getByText("No encontramos esta página")).toBeVisible();
  await two.goto("/plataforma");
  await expect(two.getByText("No encontramos esta página")).toBeVisible();

  await one.goto(`/o/uno-${id}`);
  await one.getByRole("link", { name: "Personas" }).click();
  await one.getByLabel("Correo").fill(`agente-${id}@prueba.test`);
  await one.getByLabel("Rol").selectOption("agent");
  await one.getByRole("button", { name: "Crear enlace" }).click();
  const link = await one.getByLabel("Enlace de invitación").inputValue();
  const agent = await join(browser, link, "Carla");
  await expect(agent.getByText(`Tu rol en Empresa uno ${id}: Agente.`)).toBeVisible();
  await agent.goto(`/o/uno-${id}/personas`);
  await expect(agent.getByText("No encontramos esta página")).toBeVisible();

  await one.reload();
  await expect(one.getByText("Beto")).toHaveCount(0);
  one.on("dialog", (dialog) => dialog.accept());
  await one.getByRole("button", { name: "Quitar acceso" }).click();
  await expect(one.getByText("Sin acceso")).toBeVisible();
  await agent.goto(`/o/uno-${id}`);
  await expect(agent.getByText("No encontramos esta página")).toBeVisible();

  await one.screenshot({ path: "test-results/personas.png", fullPage: true });
  await one.setViewportSize({ width: 375, height: 800 });
  const overflow = await one.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await one.screenshot({ path: "test-results/personas-movil.png", fullPage: true });

  await one.getByRole("button", { name: "Salir" }).click();
  await expect(one).toHaveURL(/entrar/);
  await one.goto(`/o/uno-${id}`);
  await expect(one).toHaveURL(/entrar/);
  await page.screenshot({ path: "test-results/plataforma.png", fullPage: true });
});

test("el registro público está cerrado", async ({ request, baseURL }) => {
  const response = await request.post("/api/auth/sign-up/email", {
    headers: { origin: baseURL! },
    data: { email: "intruso@prueba.test", name: "Intruso", password: PASSWORD },
  });
  expect(response.status()).toBe(404);
});

test("una contraseña incorrecta muestra un mensaje y los intentos se limitan", async ({ page }) => {
  await login(page, ROOT.email, "incorrecta-1");
  await expect(page.getByText("no son correctos")).toBeVisible();
  await expect(async () => {
    await page.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(page.getByText("Demasiados intentos")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
});
