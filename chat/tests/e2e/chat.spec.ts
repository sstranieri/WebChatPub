import { test, expect } from "@playwright/test";

test("dos usuarios chatean por WebRTC en la misma sala", async ({ browser }) => {
  const a = await browser.newPage();
  await a.goto("/");
  await a.getByLabel(/nickname/i).fill("Ana");
  await a.getByRole("button", { name: /crear sala/i }).click();
  await expect(a).toHaveURL(/\/room\/[A-Za-z0-9_-]{22}/);
  const u = new URL(a.url());
  expect(u.hash).toMatch(/^#k=[A-Za-z0-9_-]{43}$/);

  const b = await browser.newPage();
  await b.goto(`${u.pathname}?nick=Beto${u.hash}`);

  // Ambos deben terminar el saludo (signaling "joined") antes de intentar el P2P.
  await a.waitForSelector('main[data-status="joined"]');
  await b.waitForSelector('main[data-status="joined"]');
  // Margen para que el DataChannel WebRTC quede abierto (no hay señal DOM de esto).
  await a.waitForTimeout(1500);
  await a.getByPlaceholder(/mensaje/i).fill("hola beto");
  await a.getByPlaceholder(/mensaje/i).press("Enter");
  await expect(b.getByText("hola beto")).toBeVisible({ timeout: 10000 });
});

test("el HTML se muestra como texto (anti-XSS)", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel(/nickname/i).fill("Eve");
  await page.getByRole("button", { name: /crear sala/i }).click();
  // Esperar a que joinRoom resuelva (el handle queda listo) antes de enviar.
  await page.waitForSelector('main[data-status="joined"]');
  await page.getByPlaceholder(/mensaje/i).fill("<img src=x onerror=alert(1)>");
  await page.getByPlaceholder(/mensaje/i).press("Enter");
  await expect(page.getByText("<img src=x onerror=alert(1)>")).toBeVisible();
});

test("el link compartido incluye la llave y entrar sin ella muestra 'Link incompleto'", async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const a = await ctx.newPage();
  await a.goto("/");
  await a.getByLabel(/nickname/i).fill("Ana");
  await a.getByRole("button", { name: /crear sala/i }).click();
  await a.waitForSelector('main[data-status="joined"]');
  await a.getByRole("button", { name: /copiar link/i }).click();
  const shared = await a.evaluate(() => navigator.clipboard.readText());
  expect(shared).toMatch(/\/room\/[A-Za-z0-9_-]{22}#k=[A-Za-z0-9_-]{43}$/);

  const b = await ctx.newPage();
  await b.goto(new URL(shared).pathname); // sin el #k=
  await expect(b.getByRole("heading", { name: /link incompleto/i })).toBeVisible();
  await ctx.close();
});

test("con una llave distinta no se reciben mensajes (MITM sin el link)", async ({ browser }) => {
  const a = await browser.newPage();
  await a.goto("/");
  await a.getByLabel(/nickname/i).fill("Ana");
  await a.getByRole("button", { name: /crear sala/i }).click();
  await a.waitForSelector('main[data-status="joined"]');
  const u = new URL(a.url());

  const b = await browser.newPage();
  const wrongKey = "A".repeat(42) + "E"; // 32 bytes válidos pero no es la llave de la sala
  await b.goto(`${u.pathname}?nick=Mallory#k=${wrongKey}`);
  await b.waitForSelector('main[data-status="joined"]');
  await a.waitForTimeout(3000);
  await a.getByPlaceholder(/mensaje/i).fill("solo para la sala");
  await a.getByPlaceholder(/mensaje/i).press("Enter");
  await b.waitForTimeout(3000);
  await expect(b.getByText("solo para la sala")).toHaveCount(0);
});
