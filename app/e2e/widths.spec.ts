// Mai uno scorrimento orizzontale, a nessuna larghezza da 280 px in su (richiesta del coach, ADR 0071):
// né della pagina né di una sua parte, anche quando la barra di scorrimento è nascosta.
import { expect, test, type Page } from "@playwright/test";
import { createState, installMockBackend } from "./mockBackend";
import { SCREENS } from "./screens";
import { onMonday } from "./seasonState";

test.describe.configure({ mode: "parallel" });

const WIDTHS = [280, 320, 360, 390, 412, 480, 600, 768, 1024, 1440];

/** Elementi che si possono scorrere in orizzontale, pagina compresa. Un campo di testo scorre da solo mentre si scrive. */
function scrollable(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) {
      // Chi sporge: l'ultimo della catena è quello da stringere.
      const out = [...document.querySelectorAll<HTMLElement>("body *")].filter((el) => el.getBoundingClientRect().right > root.clientWidth + 0.5).slice(-3);
      found.push(`pagina: ${root.scrollWidth} su ${root.clientWidth}, sporge ${out.map((el) => `${el.tagName.toLowerCase()}.${el.className} «${el.textContent?.trim().slice(0, 30)}»`).join(", ")}`);
    }
    document.querySelectorAll<HTMLElement>("body *").forEach((el) => {
      if (el instanceof HTMLInputElement) return;
      const x = getComputedStyle(el).overflowX;
      if ((x === "auto" || x === "scroll") && el.clientWidth > 0 && el.scrollWidth > el.clientWidth) {
        found.push(`${el.tagName.toLowerCase()}.${el.className}: ${el.scrollWidth} su ${el.clientWidth}`);
      }
    });
    return found;
  });
}

for (const screen of SCREENS) {
  test(`nessuno scorrimento orizzontale: ${screen.name}`, async ({ page }) => {
    const state = createState();
    // Con la riga «Da sistemare» in cima: il caso peggiore.
    (state.tables.workouts[0] as Record<string, unknown>).needs_review = "Durata oltre il massimo del giorno.";
    screen.state?.(state);
    await installMockBackend(page, state);
    if (screen.monday) await onMonday(page);
    if (screen.noSession) await page.addInitScript(() => localStorage.clear());
    await page.goto(screen.url(state));
    await expect(page.locator("h1").first()).toBeVisible();
    await page.waitForTimeout(400);
    if (screen.prep) await screen.prep(page);
    const found: Record<number, string[]> = {};
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(60);
      const here = await scrollable(page);
      if (here.length) found[width] = here;
    }
    expect(found).toEqual({});
  });
}
