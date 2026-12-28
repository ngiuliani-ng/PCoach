// Profilo › Obiettivi: gare in ordine di data, quelle passate in sola lettura (oggi è il 10 ottobre 2026).
import { expect, test } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend } from "./mockBackend";
import { openSection } from "./helpers";

test("le gare sono in ordine di data; quelle passate non si modificano né si rimuovono", async ({ page }) => {
  const state = createState();
  const goals = (state.tables.athletes[0].data as Record<string, any>).goals;
  Object.assign(goals, { primary_objective: "preparazione_gara", periodization_model: "race_peak_taper" });
  goals.target_events = [
    { name: "Maratona", date: "2027-04-11", discipline: "running", distance_or_duration: "42 km", priority: "A", target_result: "" },
    { name: "Cross", date: "2026-09-20", discipline: "running", distance_or_duration: "8 km", priority: "C", target_result: "", taper_weeks: 1 },
    { name: "Mezza", date: "2026-11-15", discipline: "running", distance_or_duration: "21 km", priority: "B", target_result: "" }
  ];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);
  await openSection(page, "Obiettivi");

  // In ordine di data all'apertura, senza che la scheda risulti modificata.
  const section = page.locator("#sec-obiettivi");
  const titles = section.locator(".unit .unit-title");
  await expect(titles).toHaveText(["Cross", "Mezza", "Maratona"]);
  await expect(page.getByRole("button", { name: "Salva", exact: true })).toHaveCount(0);

  // La gara passata è un riepilogo: niente campi, niente rimozione.
  const cross = section.locator(".unit").first();
  await expect(cross).toContainText("20 set 2026 · Corsa · 8 km · priorità C · tapering 1 settimana");
  await expect(cross.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Rimuovi Cross" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Rimuovi Mezza" })).toBeVisible();

  // Una gara nuova con una data passata resta modificabile fino al salvataggio, poi va al suo posto, bloccata.
  await page.getByRole("button", { name: "Aggiungi evento" }).click();
  const added = section.locator(".unit").last();
  await added.getByLabel("Nome", { exact: true }).fill("Trail");
  await added.getByLabel("Data", { exact: true }).fill("2026-10-04");
  await expect(titles).toHaveText(["Cross", "Mezza", "Maratona", "Trail"]);
  await expect(page.getByRole("button", { name: "Rimuovi Trail" })).toBeVisible();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Scheda salvata.")).toBeVisible();
  await expect(titles).toHaveText(["Cross", "Trail", "Mezza", "Maratona"]);
  await expect(page.getByRole("button", { name: "Rimuovi Trail" })).toHaveCount(0);
  const saved = (state.tables.athletes[0].data as Record<string, any>).goals.target_events as { name: string }[];
  expect(saved.map((e) => e.name)).toEqual(["Cross", "Trail", "Mezza", "Maratona"]);
});

test("rilevazioni: la più recente in cima e «Attuale», le precedenti in sola lettura finché non si usa «Correggi» (ADR 0068)", async ({ page }) => {
  const state = createState();
  const running = (state.tables.athletes[0].data as Record<string, any>).physiological_thresholds.running;
  running.thresholds_log = [
    { date: "2026-09-20", source: "manual", threshold_pace_per_km: "4:21", lthr_bpm: 172, vo2max_estimated: 55, test_type: "campo_time_trial" },
    { date: "2026-06-24", source: "manual", threshold_pace_per_km: "4:26", note: "Test in pista" },
    { date: "2026-10-05", source: "manual", threshold_pace_per_km: "4:19" }
  ];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);
  await openSection(page, "Soglie e zone");
  const section = page.locator("#sec-soglie");
  const units = section.locator(".unit");
  const titles = section.locator(".unit-title");
  const save = page.getByRole("button", { name: "Salva", exact: true });
  await expect(titles).toHaveText(["Rilevazione del 5 ott 2026Attuale", "Rilevazione del 20 set 2026", "Rilevazione del 24 giu 2026"]);
  await expect(save).toHaveCount(0);
  await expect(units.nth(1)).toContainText("4:21 /km, LTHR 172, VO2max 55, time trial in campo");
  await expect(units.nth(2)).toContainText("Test in pista");
  await expect(units.nth(1).locator("input, select")).toHaveCount(0);
  await expect(section.getByRole("button", { name: /^Rimuovi/ })).toHaveCount(1);

  // «Correggi» riapre solo quella; uscendo senza salvare torna com'era.
  await page.getByRole("button", { name: "Correggi la rilevazione del 20 set 2026" }).click();
  await expect(units.nth(1).getByLabel("Data", { exact: true })).toBeFocused();
  await units.nth(1).getByLabel("Passo soglia (min/km)").fill("4:23");
  await units.nth(1).getByLabel("Passo soglia (min/km)").blur();
  await expect(units.nth(2).locator("input, select")).toHaveCount(0);
  await page.evaluate(() => { location.hash = "#/"; });
  await page.getByRole("alertdialog").getByRole("button", { name: "Esci senza salvare" }).click();
  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);
  await openSection(page, "Soglie e zone");
  await expect(units.nth(1)).toContainText("4:21 /km");
  await expect(units.nth(1).locator("input, select")).toHaveCount(0);

  // Una nuova rilevazione compare in cima; al salvataggio diventa l'attuale e la precedente si chiude.
  await page.getByRole("button", { name: "Aggiungi rilevazione" }).click();
  await expect(units.first().getByLabel("Data", { exact: true })).toBeFocused();
  await units.first().getByLabel("Passo soglia (min/km)").fill("4:15");
  await units.first().getByLabel("Passo soglia (min/km)").blur();
  await expect(titles.nth(1)).toHaveText("Rilevazione del 5 ott 2026Attuale");
  await save.click();
  await expect(page.getByText("Scheda salvata.")).toBeVisible();
  await expect(titles.first()).toHaveText("Rilevazione del 10 ott 2026Attuale");
  await expect(units.nth(1)).toContainText("4:19 /km");
  await expect(units.nth(1).locator("input, select")).toHaveCount(0);
  const saved = (state.tables.athletes[0].data as Record<string, any>).physiological_thresholds.running.thresholds_log as { date: string }[];
  expect(saved.map((e) => e.date)).toEqual(["2026-06-24", "2026-09-20", "2026-10-05", "2026-10-10"]);
});
