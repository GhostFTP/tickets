import { expect, test } from "@playwright/test";
import { ROOT } from "./global-setup.mjs";
import { expectNoOverflow, join, login, PASSWORD, registerClient } from "./helpers.mjs";

test("alta de dos clientes, invitaciones y aislamiento", async ({ page, browser }) => {
  const id = Date.now().toString(36);
  await login(page, ROOT.email);
  await expect(page).toHaveURL(/plataforma/);

  const links: string[] = [];
  for (const org of ["uno", "dos"]) {
    links.push(await registerClient(page, `Empresa ${org} ${id}`, `${org}-${id}`));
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
  await expectNoOverflow(one);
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
