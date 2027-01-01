// Feedback settimanale (ADR 0019), su backend finto: il coach rivede la bozza con gli esiti
// calcolati da PCoach, modifica il testo e lo approva.
import { expect, test } from "@playwright/test";
import { ATHLETE_ID, appReady, createState, installMockBackend } from "./mockBackend";
import { withoutRpe } from "./screens";

test("rivede una bozza di feedback, modifica il testo e la approva", async ({ page }) => {
  const state = createState();
  await installMockBackend(page, state);
  await page.goto("./");
  const menu = page.getByRole("button", { name: "Apri la barra laterale" });
  await appReady(page);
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

test("RPE mancante: si aggiunge dal feedback, poi «Rigenera» dà il giudizio; quello dell'atleta resta (ADR 0086)", async ({ page }) => {
  const state = createState();
  const id = withoutRpe(state);
  state.athleteRpe = 3;
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  const row = page.getByRole("row", { name: /Corsa facile/ });
  await expect(row).toContainText("RPE mancante");
  // Solo dove il giudizio dipende dall'RPE.
  await expect(page.getByRole("button", { name: /^Aggiungi RPE/ })).toHaveCount(1);
  await row.getByRole("button", { name: "Aggiungi RPE a Corsa facile" }).click();
  const ask = page.getByRole("dialog", { name: "RPE di «Corsa facile»" });
  await ask.getByRole("slider").fill("5");
  await ask.getByRole("button", { name: "Salva su Intervals.icu" }).click();
  await expect(page.getByText("L'atleta aveva già messo il suo RPE, 3: resta quello.")).toBeVisible();
  await expect(row).toContainText("RPE 3, da valutare");
  await expect(page.getByText("Ora c'è l'RPE di una seduta che non lo aveva: premi «Rigenera» per avere il giudizio.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Rigenera" })).toBeFocused();
  expect(state.rpeCalls).toEqual([{ workout_id: id, rpe: 5 }]);
});
