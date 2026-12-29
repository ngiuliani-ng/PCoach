// Aiuti comuni dei test end-to-end.
import type { Locator, Page } from "@playwright/test";

/** Apre una sezione comprimibile (Profilo, Impostazioni) se e' chiusa: il pulsante inizia con il titolo. */
export async function openSection(page: Page, title: string) {
  const toggle = page.locator(".section-toggle", { has: page.locator(".section-name", { hasText: new RegExp(`^${title}$`) }) });
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
}

/** Clicca «Prosegui il piano» o «Ripianifica da…», che stanno nel menu «Piano» (ADR 0062). */
export async function planAction(page: Page, name: RegExp | string) {
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await page.getByRole("button", { name }).click();
}

/** Apre «Cambia periodo o ciclo» nel dialogo di generazione: data, settimane e ciclo stanno dietro una riga (ADR 0077). */
export async function openPeriod(dialog: Locator) {
  const period = dialog.locator("details.regen-period").first();
  await period.waitFor();
  if ((await period.getAttribute("open")) === null) await period.locator("summary").click();
}
