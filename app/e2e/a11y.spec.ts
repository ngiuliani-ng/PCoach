// Controllo automatico di accessibilità con axe-core (decisione D-03): regole WCAG 2.0, 2.1 e 2.2 di
// livello A e AA sulle schermate principali, nei due temi. Non è una prova di conformità WCAG: axe trova
// una parte dei problemi (nomi, ruoli, contrasti calcolabili, struttura); tastiera, focus, lettori di
// schermo e comprensibilità restano verifiche manuali (docs/audit/2026-10-ux-ui-1-2-0).
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createState, installMockBackend } from "./mockBackend";
import { ALL_SCREENS } from "./screens";
import { onMonday } from "./seasonState";
import { withNextUi } from "./squadState";

// Ogni schermata ha la sua pagina e il suo backend finto: si provano insieme.
test.describe.configure({ mode: "parallel" });

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

for (const scheme of ["light", "dark"] as const) {
  test.describe(`axe, tema ${scheme === "light" ? "chiaro" : "scuro"}`, () => {
    test.use({ colorScheme: scheme });
    for (const screen of ALL_SCREENS) {
      test(screen.name, async ({ page }) => {
        const state = createState();
        screen.state?.(state);
        await installMockBackend(page, state);
        if (screen.monday) await onMonday(page);
        if (screen.next) await withNextUi(page);
        if (screen.noSession) await page.addInitScript(() => localStorage.clear());
        await page.goto(screen.url(state));
        await expect(page.locator("h1").first()).toBeVisible();
        await page.waitForTimeout(400);
        if (screen.prep) { await screen.prep(page); await page.waitForTimeout(300); }
        if (screen.name.includes("carico")) await expect(page.locator(".load-chart")).toBeVisible();
        // Dall'alto: a pagina scorsa un comando a meta' sotto la testata fissa risulterebbe troppo piccolo.
        await page.evaluate(() => window.scrollTo(0, 0));
        const axe = new AxeBuilder({ page }).withTags(WCAG_TAGS);
        const results = await (screen.only ? axe.include(screen.only) : axe).analyze();
        const found = results.violations.map((v) => ({
          rule: v.id, impact: v.impact, help: v.help,
          nodes: v.nodes.slice(0, 5).map((n) => `${n.target.join(" ")} — ${n.failureSummary?.split("\n").slice(1, 3).join(" ")}`)
        }));
        expect(found, JSON.stringify(found, null, 1)).toEqual([]);
      });
    }
  });
}

// Sensibilità: se axe non girasse (configurazione, versione), tutte le schermate risulterebbero «pulite».
test("axe è attivo: un pulsante senza nome viene segnalato", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto("./#/");
  await expect(page.locator("h1").first()).toBeVisible();
  await page.evaluate(() => document.querySelector("main")!.appendChild(document.createElement("button")));
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((v) => v.id)).toContain("button-name");
});
