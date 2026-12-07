import { test, expect } from "@playwright/test";

// Regresión: con la pantalla llena de mensajes, el composer quedaba empujado fuera
// del viewport y scrolleaba el documento entero en vez de la lista. Causa: el <main>
// usaba min-h-dvh (min-height) en vez de h-dvh, así que el flex-1 overflow-y-auto de
// MessageList nunca formaba un viewport de scroll y crecía con el contenido.
test("con la pantalla llena, el composer sigue visible y scrollea la lista", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByLabel(/nickname/i).fill("Ana");
  await page.getByRole("button", { name: /crear sala/i }).click();
  await page.waitForSelector('main[data-status="joined"]');

  const url = page.url();
  const roomId = new URL(url).pathname.split("/").pop()!;

  // Precargar scrollback: page.tsx restaura sessionStorage al conectar.
  await page.evaluate(([id]) => {
    const msgs = Array.from({ length: 60 }, (_, i) => ({
      id: "m" + i,
      nickname: i % 2 ? "Ana" : "Beto",
      color: "#ea580c",
      body: `mensaje de prueba numero ${i} para llenar la pantalla`,
      ts: 1700000000000 + i,
    }));
    sessionStorage.setItem(`chat:${id}`, JSON.stringify(msgs));
  }, [roomId]);

  await page.reload(); // (goto a la misma URL con #k= no recarga: es navegación por fragmento)
  await page.waitForSelector('main[data-status="joined"]');
  await expect(page.getByText("mensaje de prueba numero 59")).toBeVisible();
  await page.waitForTimeout(2000); // el scroll suave hasta el final tarda

  const m = await page.evaluate(() => {
    const scroller = document.querySelector(".scroll-area") as HTMLElement;
    const inner = scroller.firstElementChild as HTMLElement;
    const kids = Array.from(inner.children) as HTMLElement[];
    const bottom = scroller.getBoundingClientRect().bottom;
    return {
      viewport: window.innerHeight,
      composerBottom: Math.round(document.querySelector("form")!.getBoundingClientRect().bottom),
      pageScrolls: document.scrollingElement!.scrollHeight > window.innerHeight,
      listScrolls: scroller.scrollHeight > scroller.clientHeight,
      // El ancla del auto-scroll (último hijo) debe terminar en el borde visible;
      // se compara contra el borde, no contra scrollHeight, porque el padding-bottom
      // del scroller queda por debajo del ancla y nunca se scrollea.
      anchorOffset: Math.round(kids[kids.length - 1].getBoundingClientRect().bottom - bottom),
      lastMsgOffset: Math.round(kids[kids.length - 2].getBoundingClientRect().bottom - bottom),
    };
  });

  expect(m.composerBottom, "el composer entra en el viewport").toBeLessThanOrEqual(m.viewport);
  expect(m.pageScrolls, "el documento no scrollea").toBe(false);
  expect(m.listScrolls, "scrollea la lista de mensajes").toBe(true);
  expect(Math.abs(m.anchorOffset), "el auto-scroll llega al final de la lista").toBeLessThanOrEqual(2);
  expect(m.lastMsgOffset, "el último mensaje se ve entero").toBeLessThanOrEqual(0);
});
