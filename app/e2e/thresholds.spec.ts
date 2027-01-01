// Soglie, zone e rulli (ADR 0096): «Quale vale?», l'effetto prima di salvare, le Impostazioni di tutti
// e l'invio che ferma solo ciò che usa il valore diverso.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, type MockState } from "./mockBackend";

test.describe.configure({ mode: "parallel" });
type Any = Record<string, any>;
const P = `./#/atleta/${ATHLETE_ID}/profilo`;
const BIKE = `${P}?parte=soglia-cycling`, RUN = `${P}?parte=soglia-running`;
const thresholds = (s: MockState) => (s.tables.athletes[0].data as Any).physiological_thresholds;
const [RIDE, FOOT] = [0, 1];
async function start(page: Page, url: string, change?: (s: MockState) => void) {
  const s = createState();
  change?.(s);
  await installMockBackend(page, s);
  await page.goto(url);
  return s;
}
const which = (page: Page) => page.locator(".nx-which");
/** Il riepilogo appena aperto ignora un doppio tocco. */
const settle = (page: Page) => page.waitForTimeout(450);
const save = (page: Page) => page.getByRole("button", { name: "Salva", exact: true });
const toast = (page: Page, text: string | RegExp) => expect(page.locator(".toast").getByText(text)).toBeVisible();

test("una soglia diversa: PCoach è già scelto, e «Aggiorna Intervals.icu» scrive quel valore", async ({ page }) => {
  const s = await start(page, RUN, (x) => { x.icuSportSettings[FOOT].threshold_pace = 1000 / 250; });
  await expect(which(page).getByRole("radio", { name: /4:46/ })).toBeChecked();
  await expect(which(page)).toContainText("3 sedute lo usano: cambia anche ciò che vede l'atleta.");
  await which(page).getByRole("button", { name: "Aggiorna Intervals.icu" }).click();
  await toast(page, "Intervals.icu aggiornato.");
  await expect(which(page)).toHaveCount(0);
  expect(s.sportApplyCalls).toEqual([expect.objectContaining({ discipline: "running", values: ["threshold"], seen: { threshold: { pcoach: "4:46/km", intervals: "4:10/km" } } })]);
  expect(thresholds(s).running.thresholds_log).toHaveLength(1);
});

test("prendere la soglia di Intervals.icu: nuova rilevazione con la data scelta, e niente si scrive là", async ({ page }) => {
  const s = await start(page, RUN, (x) => { x.icuSportSettings[FOOT].threshold_pace = 1000 / 250; });
  await which(page).getByRole("radio", { name: /4:10/ }).check({ force: true });
  await which(page).getByLabel("Data della rilevazione").fill("2026-10-08");
  await which(page).getByRole("button", { name: "Usa 4:10/km" }).click();
  await toast(page, "Scheda salvata.");
  await expect(which(page)).toHaveCount(0);
  expect(thresholds(s).running.thresholds_log.at(-1)).toMatchObject({ date: "2026-10-08", threshold_pace_per_km: "4:10", source: "intervals_icu_sync" });
  expect(s.sportApplyCalls).toEqual([]);
});

test("più valori diversi: si sceglie riga per riga, e parte una scrittura sola", async ({ page }) => {
  const s = await start(page, BIKE, (x) => { Object.assign(x.icuSportSettings[RIDE], { ftp: 244, indoor_ftp: 225, power_zones: [55, 75, 88, 105, 120, 150, 999], sweet_spot_min: 88 }); });
  await expect(which(page).getByRole("heading", { name: /Quale vale\?/ })).toBeVisible();
  await expect(which(page).locator(".nx-which-row legend")).toHaveText([/^FTP/, /^FTP sui rulli/, /^Limite Z3/, /^Sweet Spot/]);
  // I limiti e lo Sweet Spot sono di tutti: da Intervals.icu non si prendono.
  await expect(which(page).getByRole("radio", { name: /Sweet Spot.*Intervals/ })).toBeDisabled();
  await which(page).getByRole("radio", { name: "FTP: 244 W, Intervals.icu" }).check({ force: true });
  await which(page).getByRole("button", { name: "Salva le scelte" }).click();
  await toast(page, "Scheda e Intervals.icu aggiornati.");
  await expect(which(page)).toHaveCount(0);
  expect(thresholds(s).cycling.thresholds_log.at(-1)).toMatchObject({ ftp_watts: 244 });
  expect(s.sportApplyCalls).toHaveLength(1);
  // 244 W meno il 5%.
  expect(s.icuSportSettings[RIDE]).toMatchObject({ ftp: 244, indoor_ftp: 232, power_zones: [55, 75, 90, 105, 120, 150, 999], sweet_spot_min: 84 });
});

test("se Intervals.icu non si aggiorna lo dice, e il confronto resta", async ({ page }) => {
  const s = await start(page, RUN, (x) => { x.icuSportSettings[FOOT].threshold_pace = 1000 / 250; x.sportApplyError = "La chiave non può cambiare le impostazioni di Intervals.icu."; });
  await which(page).getByRole("button", { name: "Aggiorna Intervals.icu" }).click();
  await expect(page.getByRole("alert")).toContainText("La chiave non può cambiare le impostazioni");
  await expect(which(page)).toBeVisible();
  expect(s.icuSportSettings[FOOT].threshold_pace).toBe(4);
});

test("un valore che nessuna seduta usa si può lasciare com'è, e non torna", async ({ page }) => {
  await start(page, BIKE, (x) => { x.icuSportSettings[RIDE].sweet_spot_min = 88; });
  await expect(which(page)).toContainText("Nessuna seduta in piano lo usa.");
  await which(page).getByRole("button", { name: "Va bene così" }).click();
  await expect(which(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".nx-indoor")).toBeVisible();
  await expect(which(page)).toHaveCount(0);
});

test("una nuova soglia: si vede che cosa cambia, e va anche su Intervals.icu con i rulli", async ({ page }) => {
  const s = await start(page, BIKE);
  await page.getByRole("button", { name: "Nuova rilevazione" }).click();
  await page.getByLabel("FTP, W", { exact: true }).fill("240");
  await expect(page.locator(".nx-impact")).toContainText(/Z4: 207–242 W diventa 216–252 W|Z4: 207–242 W\s+216–252 W/);
  await expect(page.locator(".nx-impact")).toContainText("228 W");
  await expect(page.getByLabel("Aggiorna anche Intervals.icu")).toBeChecked();
  await save(page).click();
  await toast(page, "Scheda salvata. Aggiornato anche Intervals.icu.");
  expect(s.icuSportSettings[RIDE]).toMatchObject({ ftp: 240, indoor_ftp: 228 });
  expect(s.sportApplyCalls).toHaveLength(1);
  await expect(which(page)).toHaveCount(0);
});

test("spegnendo «Aggiorna anche» Intervals.icu resta com'è, e il confronto appare", async ({ page }) => {
  const s = await start(page, RUN);
  await page.getByRole("button", { name: "Nuova rilevazione" }).click();
  await page.getByLabel("Passo di soglia").fill("4:30");
  await page.getByLabel("Aggiorna anche Intervals.icu").uncheck();
  await save(page).click();
  await toast(page, "Scheda salvata.");
  await expect(which(page)).toContainText("4:30/km");
  expect(s.sportApplyCalls).toEqual([]);
});

test("i rulli: la percentuale di tutti, o la sua, con i watt accanto", async ({ page }) => {
  const s = await start(page, BIKE);
  const field = page.getByLabel("Rulli, in meno della strada");
  await expect(field).toHaveValue("");
  await expect(page.locator(".nx-indoor")).toContainText("219 W");
  await field.fill("7,5");
  await expect(page.locator(".nx-indoor")).toContainText("213 W");
  await save(page).click();
  await toast(page, "Scheda salvata. Aggiornato anche Intervals.icu.");
  expect(thresholds(s).cycling.indoor_pct).toBe(7.5);
  expect(s.icuSportSettings[RIDE].indoor_ftp).toBe(213);
  await field.fill("45");
  await save(page).click();
  await expect(page.getByText("Da 0 a 30, al massimo un decimale.", { exact: true })).toBeVisible();
  expect(thresholds(s).cycling.indoor_pct).toBe(7.5);
});

test("se l'FTP sui rulli manca su Intervals.icu si aggiunge con un tocco", async ({ page }) => {
  const s = await start(page, BIKE, (x) => { x.icuSportSettings[RIDE].indoor_ftp = null; });
  await expect(which(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Aggiungilo" }).click();
  await toast(page, "Intervals.icu aggiornato.");
  expect(s.icuSportSettings[RIDE].indoor_ftp).toBe(219);
  await expect(page.getByRole("button", { name: "Aggiungilo" })).toHaveCount(0);
});

test("una rilevazione senza FTP non toglie quello di prima", async ({ page }) => {
  await start(page, BIKE, (x) => { thresholds(x).cycling.thresholds_log.push({ date: "2026-10-09", source: "manual", note: "Solo una nota" }); });
  await expect(page.locator(".nx-threshold").first()).toContainText("230");
  await expect(page.getByRole("heading", { name: "Altre rilevazioni" })).toBeVisible();
});

test("zone da 7 a 5 con sedute da verificare: Intervals.icu cambia con il primo invio, e qui lo dice", async ({ page }) => {
  const s = await start(page, RUN);
  await page.getByRole("radio", { name: "5 zone" }).check({ force: true });
  await expect(page.getByLabel("Aggiorna anche Intervals.icu")).toHaveCount(0);
  await save(page).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Salva e segna le sedute" }).click();
  await toast(page, /3 sedute sono da verificare/);
  await expect(page.getByText("Su Intervals.icu le zone cambiano con il primo invio di una seduta verificata.")).toBeVisible();
  await expect(which(page)).toHaveCount(0);
  expect(s.sportApplyCalls).toEqual([]);
});

test("la differenza che ferma delle sedute si legge in cima alla pagina, e da lì si sceglie", async ({ page }) => {
  const s = await start(page, `./#/atleta/${ATHLETE_ID}/piano`, (x) => { x.icuSportSettings[FOOT].threshold_pace = 1000 / 250; });
  const row = page.getByRole("region", { name: "Da sistemare" });
  await row.getByRole("link", { name: "Soglia diversa da Intervals.icu" }).click();
  await expect(page).toHaveURL(/parte=soglia-running/);
  await which(page).getByRole("button", { name: "Aggiorna Intervals.icu" }).click();
  await expect(which(page)).toHaveCount(0);
  await expect(row.filter({ hasText: "Soglia diversa" })).toHaveCount(0);
  expect(s.sportApplyCalls).toHaveLength(1);
});

test("invio: si fermano solo le corse; «Aggiorna Intervals.icu e invia» le fa partire", async ({ page }) => {
  const s = await start(page, `./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-12&dialogo=sincronizza`, (x) => { x.icuSportSettings[FOOT].threshold_pace = 1000 / 250; });
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".nx-fixes")).toContainText("Corsa, passo di soglia 4:10/km");
  await expect(dialog.getByText("Parte solo se aggiorni Intervals.icu.").first()).toBeVisible();
  await settle(page);
  await dialog.getByRole("button", { name: /^Aggiorna Intervals.icu e invia/ }).click();
  await expect.poll(() => s.applyCalls.map((c) => s.tables.workouts.find((w) => w.id === c.workout_id)!.discipline)).toContain("running");
  expect(s.sportApplyCalls).toHaveLength(1);
});

test("invio: «Invia solo» lascia ferme le corse e non tocca Intervals.icu", async ({ page }) => {
  const s = await start(page, `./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-12&dialogo=sincronizza`, (x) => { x.icuSportSettings[FOOT].threshold_pace = 1000 / 250; });
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: /^Invia solo/ })).toBeVisible();
  await settle(page);
  await dialog.getByRole("button", { name: /^Invia solo/ }).click();
  await expect.poll(() => s.applyCalls.length).toBe(2);
  expect(s.sportApplyCalls).toEqual([]);
  for (const c of s.applyCalls) {
    const w = s.tables.workouts.find((x) => x.id === c.workout_id)!;
    expect(c.op === "delete" || w.discipline !== "running").toBe(true);
  }
});

test("Impostazioni: prima di salvare si legge chi tocca, e Intervals.icu si aggiorna per tutti", async ({ page }) => {
  const s = await start(page, "./#/impostazioni?parte=zone");
  await page.getByLabel("In meno della strada").fill("8");
  await save(page).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Cambia l'FTP sui rulli di un atleta: le sedute in piano restano come sono.");
  await dialog.getByRole("button", { name: "Salva e aggiorna Intervals.icu" }).click();
  await toast(page, "Impostazioni salvate. Intervals.icu aggiornato per un atleta.");
  expect((s.tables.app_settings[0].zone_models as Any).indoor_pct).toBe(8);
  expect(s.icuSportSettings[RIDE].indoor_ftp).toBe(212);
});

test("Impostazioni: i limiti nuovi si salvano anche solo in PCoach", async ({ page }) => {
  const s = await start(page, "./#/impostazioni?parte=zone");
  await page.getByText("Cambia i limiti").click();
  await page.getByLabel("Z3 fino a").fill("88");
  await save(page).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText(/Cambia per un atleta: .*sedut/);
  await dialog.getByRole("button", { name: "Salva solo in PCoach" }).click();
  await toast(page, "Impostazioni salvate.");
  expect((s.tables.app_settings[0].zone_models as Any).cycling_power[7].bounds[2]).toBe(88);
  expect(s.sportApplyCalls).toEqual([]);
});

test("senza un FTP nella scheda, prenderlo da Intervals.icu non tocca l'FTP sui rulli dell'atleta", async ({ page }) => {
  const s = await start(page, BIKE, (x) => {
    thresholds(x).cycling.thresholds_log = [];
    Object.assign(x.icuSportSettings[RIDE], { ftp: 262, indoor_ftp: 240 });
  });
  // Senza FTP la bici va a battiti: accanto all'FTP si puo' prendere anche la FC di soglia.
  await page.locator(".nx-onesided").filter({ hasText: "FTP" }).getByRole("button", { name: "Prendi" }).click();
  await toast(page, "Scheda salvata.");
  expect(thresholds(s).cycling.thresholds_log.at(-1)).toMatchObject({ ftp_watts: 262 });
  expect(s.sportApplyCalls).toEqual([]);
  expect(s.icuSportSettings[RIDE].indoor_ftp).toBe(240);
});

test("la soglia presa non può avere una data prima dell'ultima rilevazione: non varrebbe", async ({ page }) => {
  await start(page, RUN, (x) => {
    thresholds(x).running.thresholds_log = [{ date: "2026-10-06", source: "manual", threshold_pace_per_km: "4:46" }];
    x.icuSportSettings[FOOT].threshold_pace = 1000 / 250;
  });
  await which(page).getByRole("radio", { name: /4:10/ }).check({ force: true });
  await which(page).getByLabel("Data della rilevazione").fill("2026-10-01");
  await expect(which(page)).toContainText("Dal 6 ott 2026, l'ultima rilevazione, in poi.");
  await expect(which(page).getByRole("button", { name: "Usa 4:10/km" })).toBeDisabled();
  await which(page).getByLabel("Data della rilevazione").fill("2026-10-06");
  await which(page).getByRole("button", { name: "Usa 4:10/km" }).click();
  await expect(which(page)).toHaveCount(0);
});

test("dopo un invio che aggiorna Intervals.icu, la Scheda non mostra più i valori di prima", async ({ page }) => {
  const s = await start(page, `./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-12&dialogo=sincronizza`, (x) => { x.icuSportSettings[FOOT].threshold_pace = 1000 / 250; });
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".nx-fixes")).toBeVisible();
  await settle(page);
  await dialog.getByRole("button", { name: /^Aggiorna Intervals.icu e invia/ }).click();
  await expect.poll(() => s.applyCalls.length).toBeGreaterThan(0);
  await dialog.getByRole("button", { name: "Chiudi" }).last().click();
  await page.getByRole("link", { name: "Scheda" }).click();
  await expect(page.getByText("4:46").first()).toBeVisible();
  await expect(page.getByText("4:10")).toHaveCount(0);
});
