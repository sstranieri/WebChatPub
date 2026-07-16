import { test, expect } from "@playwright/test";

test("dos usuarios chatean por WebRTC en la misma sala", async ({ browser }) => {
  const a = await browser.newPage();
  await a.goto("/");
  await a.getByLabel(/nickname/i).fill("Ana");
  await a.getByRole("button", { name: /crear sala/i }).click();
  await expect(a).toHaveURL(/\/room\/[A-Za-z0-9_-]{22}/);
  const url = a.url().split("?")[0];

  const b = await browser.newPage();
  await b.goto(url + "?nick=Beto");

  // esperar a que la malla WebRTC se establezca antes de enviar
  await a.waitForTimeout(2000);
  await a.getByPlaceholder(/mensaje/i).fill("hola beto");
  await a.getByPlaceholder(/mensaje/i).press("Enter");
  await expect(b.getByText("hola beto")).toBeVisible({ timeout: 10000 });
});

test("el HTML se muestra como texto (anti-XSS)", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel(/nickname/i).fill("Eve");
  await page.getByRole("button", { name: /crear sala/i }).click();
  await page.getByPlaceholder(/mensaje/i).fill("<img src=x onerror=alert(1)>");
  await page.getByPlaceholder(/mensaje/i).press("Enter");
  await expect(page.getByText("<img src=x onerror=alert(1)>")).toBeVisible();
});
