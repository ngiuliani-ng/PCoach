// Scheda: un salvataggio non perde ciò che non si vede, e gare e rilevazioni stanno in ordine di data.
// Oggi è sabato 10 ottobre 2026.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, type MockState } from "./mockBackend";

test.describe.configure({ mode: "parallel" });
type Any = Record<string, any>;
const P = `#/atleta/${ATHLETE_ID}/profilo`;
const data = (s: MockState) => s.tables.athletes[0].data as Any;
async function start(page: Page, part: string, change?: (s: MockState) => void) {
  const s = createState();
  change?.(s);
  await installMockBackend(page, s);
  await page.goto(`./${P}${part && `?parte=${part}`}`);
  return s;
}
/** Un'altra parte della stessa scheda, senza ricaricare: le modifiche restano. */
const go = (page: Page, part: string) => page.evaluate((url) => { location.hash = url; }, `${P}?parte=${part}`);
const save = (page: Page) => page.getByRole("button", { name: "Salva", exact: true });
const side = (page: Page) => page.locator(".nx-week-side");
const title = (page: Page, name: string) => side(page).getByRole("heading", { level: 2, name });
const saved = (page: Page) => expect(page.locator(".toast").getByText("Scheda salvata.")).toBeVisible();

test("volumi e calo degli allenamenti non si vedono e un salvataggio li conserva; un giorno tolto segna solo le sue sedute", async ({ page }) => {
  const s = await start(page, "discipline", (x) => {
    data(x).training_status.detraining_period = { active: true, duration_weeks: 8, cause: "motivazionale", severity: "forte_riduzione" };
  });
  const hidden = page.getByLabel(/Volume settimanale|Picco settimanale|calo degli allenamenti/i);
  await expect(side(page).getByLabel("Livello").first()).toBeVisible();
  await expect(hidden).toHaveCount(0);
  await side(page).getByLabel("Livello").first().selectOption({ label: "Avanzato" });
  await go(page, "sapere");
  await expect(page.getByLabel("Note libere")).toBeVisible();
  await expect(hidden).toHaveCount(0);

  // Il 15 ottobre è giovedì: «Tempo» è già approvata e inviata.
  await go(page, "giorni");
  await page.getByLabel("Giovedì, disponibile").uncheck();
  await save(page).click();
  await expect(page.locator(".toast")).toContainText("Una seduta non sta più nei giorni o nelle durate dell'atleta: è da verificare.");
  const flagged = s.tables.workouts.filter((w) => w.needs_review);
  expect(flagged.map((w) => [w.title, w.needs_review])).toEqual([["Tempo", "Il giovedì non è un giorno disponibile per l'atleta."]]);
  expect(data(s).constraints.days_available.find((d: Any) => d.day === "giovedi").active).toBe(false);
  expect(data(s).training_status.detraining_period).toEqual({ active: true, duration_weeks: 8, cause: "motivazionale", severity: "forte_riduzione" });
  expect(data(s).disciplines[0]).toMatchObject({ level: "avanzato", current_weekly_volume: { value: 30, unit: "km" }, peak_weekly_volume_last_12_months: { value: 50, unit: "km" } });
});

test("altezza e VO2max non si vedono e un salvataggio li conserva; da dove viene la soglia si scrive per corsa e bici", async ({ page }) => {
  const s = await start(page, "soglia-running", (x) => {
    data(x).physiological_thresholds.running.thresholds_log = [{ date: "2026-09-20", source: "manual", threshold_pace_per_km: "4:21", vo2max_estimated: 55 }];
  });
  const origin = async (sport: string, label: string) => {
    await expect(title(page, sport)).toBeVisible();
    await side(page).getByRole("button", { name: "Correggi", exact: true }).click();
    await side(page).getByText("Altri dati", { exact: true }).click();
    await expect(page.getByLabel(/VO2max/i)).toHaveCount(0);
    await side(page).getByLabel("Da dove viene").selectOption({ label });
  };
  await origin("Corsa", "Stima dell'orologio");
  await go(page, "soglia-cycling");
  await origin("Bici", "Stima del coach");
  await go(page, "dati");
  await page.getByLabel("Peso").fill("57");
  await expect(page.getByLabel(/Altezza/i)).toHaveCount(0);
  await save(page).click();
  await saved(page);
  expect(data(s).identity).toMatchObject({ height_cm: 168, weight_kg: 57 });
  expect(data(s).physiological_thresholds.running.thresholds_log).toEqual([expect.objectContaining({ date: "2026-09-20", threshold_pace_per_km: "4:21", vo2max_estimated: 55, test_type: "stima_orologio" })]);
  expect(data(s).physiological_thresholds.cycling.thresholds_log[0]).toMatchObject({ ftp_watts: 230, test_type: "stima_coach" });
});

test("rilevazioni: vale la più recente, le altre si leggono e si riaprono una alla volta, e si salvano in ordine di data", async ({ page }) => {
  const s = await start(page, "soglia-running", (x) => {
    data(x).physiological_thresholds.running.thresholds_log = [
      { date: "2026-09-20", source: "manual", threshold_pace_per_km: "4:21", lthr_bpm: 172, vo2max_estimated: 55, test_type: "campo_time_trial" },
      { date: "2026-06-24", source: "manual", threshold_pace_per_km: "4:26", note: "Test in pista" },
      { date: "2026-10-05", source: "manual", threshold_pace_per_km: "4:19" }
    ];
  });
  const older = side(page).locator(".nx-older li");
  const field = side(page).getByLabel("Passo di soglia");
  await expect(side(page).locator(".nx-threshold")).toContainText("4:19");
  await expect(side(page).locator(".nx-threshold")).toContainText("5 ott 2026");
  await expect(older).toHaveCount(2);
  await expect(older.first()).toContainText("4:21");
  await expect(older.first()).toContainText("20 set 2026");
  await expect(older.last()).toContainText("4:26");
  await expect(older.last()).toContainText("Test in pista");
  // In ordine all'apertura, senza che ci sia qualcosa da salvare, e niente si scrive per sbaglio.
  await expect(save(page)).toHaveCount(0);
  await expect(field).toHaveCount(0);

  // «Correggi» riapre solo quella; uscendo senza salvare torna com'era.
  await side(page).getByRole("button", { name: "Correggi la rilevazione del 20 set 2026" }).click();
  await expect(field).toHaveCount(1);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("4:21");
  await field.fill("4:23");
  await page.evaluate(() => { location.hash = "#/"; });
  await page.getByRole("alertdialog").getByRole("button", { name: "Esci senza salvare" }).click();
  await expect(page).toHaveURL(/#\/$/);
  await go(page, "soglia-running");
  await expect(older.first()).toContainText("4:21");
  await expect(field).toHaveCount(0);

  // Salvata, la nuova è quella che vale, e l'attuale di prima si chiude fra le altre.
  await side(page).getByRole("button", { name: "Nuova rilevazione" }).click();
  await field.fill("4:15");
  await save(page).click();
  await saved(page);
  await expect(older.first()).toContainText("4:19");
  await expect(older).toHaveCount(3);
  expect(data(s).physiological_thresholds.running.thresholds_log.map((r: Any) => [r.date, r.threshold_pace_per_km])).toEqual([["2026-06-24", "4:26"], ["2026-09-20", "4:21"], ["2026-10-05", "4:19"], ["2026-10-10", "4:15"]]);
});

test("gare scritte alla rinfusa: si leggono in ordine di data senza nulla da salvare, e una nuova va al suo posto", async ({ page }) => {
  const s = await start(page, "", (x) => {
    Object.assign(data(x).goals, { primary_objective: "preparazione_gara", periodization_model: "race_peak_taper" });
    data(x).goals.target_events = [
      { name: "Maratona", date: "2027-04-11", discipline: "running", priority: "A" },
      { name: "Cross", date: "2026-09-20", discipline: "running", distance_or_duration: "8 km", priority: "C", taper_weeks: 1 },
      { name: "Mezza", date: "2026-11-15", discipline: "running", priority: "B" }
    ];
  });
  const races = page.locator(".nx-races button[data-part^='gara-']");
  await page.getByRole("button", { name: "1 passata" }).click();
  await expect(races).toHaveText([/Cross/, /Mezza/, /Maratona/]);
  await expect(save(page)).toHaveCount(0);

  // Con una data già passata resta da scrivere finché non si salva; poi si legge soltanto.
  await page.getByRole("button", { name: "Aggiungi una gara" }).click();
  await side(page).getByLabel("Nome", { exact: true }).fill("Trail");
  await side(page).getByLabel("Data", { exact: true }).fill("2026-10-04");
  await expect(side(page).getByRole("button", { name: "Togli la gara" })).toBeVisible();
  await save(page).click();
  await saved(page);
  await expect(title(page, "Trail")).toBeVisible();
  await expect(side(page).getByLabel("Nome", { exact: true })).toHaveCount(0);
  await expect(side(page).getByRole("button", { name: "Togli la gara" })).toHaveCount(0);
  expect(data(s).goals.target_events.map((e: Any) => e.name)).toEqual(["Cross", "Trail", "Mezza", "Maratona"]);
});

test("una rilevazione e uno sport già salvati si tolgono solo dopo averlo confermato", async ({ page }) => {
  const s = await start(page, "soglia-running");
  const ask = page.getByRole("alertdialog");
  const count = data(s).physiological_thresholds.running.thresholds_log.length;
  await side(page).getByRole("button", { name: /^Correggi/ }).first().click();
  await side(page).getByRole("button", { name: "Togli la rilevazione" }).click();
  await ask.getByRole("button", { name: "Mantieni" }).click();
  await expect(side(page).getByRole("button", { name: "Togli la rilevazione" })).toBeVisible();
  await side(page).getByRole("button", { name: "Togli la rilevazione" }).click();
  await ask.getByRole("button", { name: "Togli la rilevazione" }).click();
  // Il pulsante non c'è più: da tastiera si riparte dal titolo della parte.
  await expect(title(page, "Corsa")).toBeFocused();
  await go(page, "discipline");
  await side(page).getByRole("button", { name: "Togli bici" }).click();
  await ask.getByRole("button", { name: "Togli", exact: true }).click();
  await expect(title(page, "Discipline")).toBeFocused();
  await save(page).click();
  await saved(page);
  expect(data(s).physiological_thresholds.running.thresholds_log).toHaveLength(count - 1);
  expect(data(s).disciplines.map((d: { sport: string }) => d.sport)).not.toContain("cycling");
});
