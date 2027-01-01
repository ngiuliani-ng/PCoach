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

/** Testi che finiscono uno sull'altro, nella finestra aperta o nella pagina. Le barre fisse e i riquadri coprono di proposito. */
function overlapping(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const root = document.querySelector("[role=dialog], [role=alertdialog]") ?? document.body;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const texts: { text: string; rects: DOMRect[] }[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode, el = node.parentElement!;
      if (!node.textContent?.trim() || el.closest(".visually-hidden, .toast, [popover], svg, option, textarea") || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      // La parte che si vede: chi sta in un riquadro che scorre si ferma al suo bordo.
      let [left, top, right, bottom] = [-Infinity, -Infinity, Infinity, Infinity], covers = false;
      for (let x: Element | null = el; x && x !== document.documentElement; x = x.parentElement) {
        const style = getComputedStyle(x), box = x.getBoundingClientRect();
        if (x !== root && (style.position === "fixed" || style.position === "sticky") && !x.classList.contains("nx-week-side")) covers = true;
        if (style.overflowX !== "visible" || style.clipPath !== "none") [left, top, right, bottom] = [Math.max(left, box.left), Math.max(top, box.top), Math.min(right, box.right), Math.min(bottom, box.bottom)];
      }
      if (covers) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].map((r) => new DOMRect(Math.max(r.left, left), Math.max(r.top, top), Math.min(r.right, right) - Math.max(r.left, left), Math.min(r.bottom, bottom) - Math.max(r.top, top))).filter((r) => r.width > 1 && r.height > 1);
      if (rects.length) texts.push({ text: node.textContent.trim().slice(0, 30), rects });
    }
    const found: string[] = [];
    texts.forEach((a, i) => texts.slice(i + 1).forEach((b) => {
      // Due righe vicine si sfiorano: conta solo chi copre quasi metà dell'altezza.
      if (a.rects.some((p) => b.rects.some((q) => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 2 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 0.45 * Math.min(p.height, q.height)))) found.push(`«${a.text}» su «${b.text}»`);
    }));
    return found;
  });
}

for (const screen of SCREENS) {
  test(`nessuno scorrimento orizzontale, nessun testo su un altro: ${screen.name}`, async ({ page }) => {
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
      const here = [...(await scrollable(page)), ...(await overlapping(page))];
      if (here.length) found[width] = here;
    }
    expect(found).toEqual({});
  });
}
