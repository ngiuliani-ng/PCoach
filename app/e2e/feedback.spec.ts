// Feedback settimanale (ADR 0019), su backend finto: il coach rivede la bozza con gli esiti
// calcolati da PCoach, modifica il testo e lo approva.
import { expect, test } from "@playwright/test";
import { createState, installMockBackend } from "./mockBackend";

test("rivede una bozza di feedback, modifica il testo e la approva", async ({ page }) => {
  const state = createState();
  await installMockBackend(page, state);
  await page.goto("./");
  const menu = page.getByRole("button", { name: "Apri la barra laterale" });
  if (await menu.isVisible().catch(() => false)) await menu.click();
  await page.getByRole("button", { name: /Giulia Ferri/ }).first().click();
  // Il feedback ha una tab sua, con il numero dei feedback da gestire (ADR 0046).
  await page.getByRole("tab", { name: /^Feedback/ }).click();

  await expect(page.getByText("Da approvare", { exact: true })).toBeVisible();
  await expect(page.locator(".fw-figures > div").first()).toContainText("75%");
  // Nella bozza le sedute della settimana sono già aperte (ADR 0059).
  await expect(page.getByText("Nessuna attività registrata")).toBeVisible();

  const text = page.getByLabel("Messaggio per l'atleta");
  await text.fill("Ciao Giulia, tre sedute su quattro: com'è andata giovedì?");
  await page.getByRole("button", { name: "Approva", exact: true }).click();

  await expect(page.getByText("Feedback approvato.", { exact: true })).toBeVisible();
  const review = state.tables.weekly_reviews[0];
  expect(review.status).toBe("approved");
  expect(review.output_text).toBe("Ciao Giulia, tre sedute su quattro: com'è andata giovedì?");
  await expect(page.locator("#feedback-review-1 .feedback-head")).toContainText("Aderenza 75%");
  await expect(page.locator("#feedback-review-1 .feedback-head")).toContainText("3 su 4 svolte");
  await expect(page.locator("#feedback-review-1 .feedback-head .w-badge")).toHaveCount(0);
});
