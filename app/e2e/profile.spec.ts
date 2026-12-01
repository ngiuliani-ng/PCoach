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
  await expect(titles).toHaveText(["CrossPassata", "Mezza", "Maratona"]);
  await expect(page.getByRole("button", { name: "Salva", exact: true })).toHaveCount(0);

  // La gara passata è un riepilogo: niente campi, niente rimozione.
  const cross = section.locator(".unit", { has: page.getByText("CrossPassata") });
  await expect(cross).toContainText("20 set 2026 · Corsa · 8 km · priorità C · tapering 1 settimana");
  await expect(cross.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Rimuovi Cross" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Rimuovi Mezza" })).toBeVisible();

  // Una gara nuova con una data passata resta modificabile fino al salvataggio, poi va al suo posto, bloccata.
  await page.getByRole("button", { name: "Aggiungi evento" }).click();
  const added = section.locator(".unit").last();
  await added.getByLabel("Nome", { exact: true }).fill("Trail");
  await added.getByLabel("Data", { exact: true }).fill("2026-10-04");
  await expect(titles).toHaveText(["CrossPassata", "Mezza", "Maratona", "Trail"]);
  await expect(page.getByRole("button", { name: "Rimuovi Trail" })).toBeVisible();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Scheda salvata.")).toBeVisible();
  await expect(titles).toHaveText(["CrossPassata", "TrailPassata", "Mezza", "Maratona"]);
  await expect(page.getByRole("button", { name: "Rimuovi Trail" })).toHaveCount(0);
  const saved = (state.tables.athletes[0].data as Record<string, any>).goals.target_events as { name: string }[];
  expect(saved.map((e) => e.name)).toEqual(["Cross", "Trail", "Mezza", "Maratona"]);
});
