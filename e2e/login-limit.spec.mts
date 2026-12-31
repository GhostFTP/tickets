import { expect, test } from "@playwright/test";
import { ROOT } from "./global-setup.mjs";
import { login } from "./helpers.mjs";

test("una contraseña incorrecta muestra un mensaje y los intentos se limitan", async ({ page }) => {
  await login(page, ROOT.email, "incorrecta-1");
  await expect(page.getByText("no son correctos")).toBeVisible();
  await expect(async () => {
    await page.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(page.getByText("Demasiados intentos")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
});
