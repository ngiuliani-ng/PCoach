// Aiuti comuni dei test end-to-end.
import type { Page } from "@playwright/test";

/** Apre una sezione comprimibile (Profilo, Impostazioni) se e' chiusa: il pulsante inizia con il titolo. */
export async function openSection(page: Page, title: string) {
  const toggle = page.locator(".section-toggle", { has: page.locator(".section-name", { hasText: new RegExp(`^${title}$`) }) });
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
}

/** Clicca «Prosegui il piano» o «Ripianifica da…»: sul telefono stanno nel menu «Piano» (ADR 0056). */
export async function planAction(page: Page, name: RegExp | string) {
  const menu = page.getByRole("button", { name: "Piano", exact: true });
  const action = page.getByRole("button", { name });
  // Il menu compare con le sedute: si aspetta che uno dei due sia visibile prima di scegliere.
  await menu.or(action).filter({ visible: true }).first().waitFor();
  if (await menu.isVisible()) await menu.click();
  await action.click();
}
