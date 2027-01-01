// Zone e soglie allineate fra PCoach e Intervals.icu (ADR 0029, 0030) nella tab «Anomalie» (ADR 0031),
// con le azioni nei due sensi, e modelli di zone in Impostazioni.
import { expect, test } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, type MockState } from "./mockBackend";
import { openSection } from "./helpers";

const profileOf = (state: MockState) => state.tables.athletes[0].data as Record<string, any>;

test("con zone e soglie allineate la scheda non mostra anomalie", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto(`./#/atleta/${ATHLETE_ID}/panoramica`);
  await expect(page.getByRole("heading", { name: "Giulia Ferri" })).toBeVisible();
  // Nessun numero accanto a «Anomalie».
  await expect(page.getByRole("tab", { name: "Anomalie", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Anomalie" }).click();
  await expect(page.getByRole("heading", { name: "Nessuna anomalia" })).toBeVisible();
});

test("zone diverse: «Usa 7 zone in PCoach» aggiorna e salva la scheda", async ({ page }) => {
  const state = createState();
  profileOf(state).physiological_thresholds.running.zone_system = "5-zone";
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/panoramica`);
  // Il numero nell'etichetta della tab e' l'unico richiamo fuori dalla tab.
  await expect(page.getByRole("tab", { name: /Anomalie/ })).toContainText("1");
  await page.getByRole("tab", { name: /Anomalie/ }).click();
  // Solo le sedute che le usano (ADR 0096).
  await expect(page.getByText("Ferma: invio di 3 sedute a Intervals.icu", { exact: true })).toBeVisible();
  await expect(page.getByText("Corsa: zone diverse")).toBeVisible();
  // Il dettaglio dice solo la differenza (ADR 0060).
  await expect(page.getByText("5 zone in PCoach, 7 zone su Intervals.icu.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Usa 7 zone in PCoach" }).click();
  // Con un piano in corso la conferma avvisa delle sedute da ricontrollare.
  await expect(page.getByRole("alertdialog")).toContainText("le 3 sedute di corsa (da 5 a 7 zone) da oggi in poi tornano «Da verificare»");
  await page.getByRole("alertdialog").getByRole("button", { name: "Usa 7 zone in PCoach" }).click();
  await expect(page.getByText("3 sedute sono da verificare")).toBeVisible();
  await expect(page.getByText("Corsa: zone diverse")).toHaveCount(0);
  // Le sedute tornate da verificare ora fermano l'invio: sono elencate nella stessa tab.
  await expect(page.getByText("Ferma: invio a Intervals.icu", { exact: true })).toBeVisible();
  await expect(page.getByText("3 sedute da verificare")).toBeVisible();
  expect(profileOf(state).physiological_thresholds.running.zone_system).toBe("7-zone");
  const runs = state.tables.workouts.filter((w) => w.discipline === "running" && String(w.planned_date) >= "2026-10-10");
  expect(runs.map((w) => w.needs_review)).toEqual(Array(3).fill("Il sistema di zone della corsa è passato da 5 a 7 zone il 10/10/2026: adatta le zone della seduta."));
  expect(state.sportApplyCalls).toHaveLength(0);
});

test("zone diverse: «Aggiorna Intervals.icu» mostra i limiti e li scrive dopo la conferma", async ({ page }) => {
  const state = createState();
  profileOf(state).physiological_thresholds.running.zone_system = "5-zone";
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/anomalie`);
  await page.getByRole("button", { name: "Aggiorna Intervals.icu" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Corsa, zone: 7 zone → 5 zone");
  await expect(dialog).toContainText("Z1 fino a 77,5, Z2 fino a 87,7, Z3 fino a 94,3, Z4 fino a 100.");
  await dialog.getByRole("button", { name: "Aggiorna Intervals.icu" }).click();
  await expect(page.getByText("Intervals.icu aggiornato.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nessuna anomalia" })).toBeVisible();
  expect(state.sportApplyCalls).toEqual([expect.objectContaining({ discipline: "running", values: ["zones"], seen: { zones: { pcoach: "5 zone", intervals: "7 zone" } } })]);
  expect(state.icuSportSettings[1].pace_zones).toEqual([77.5, 87.7, 94.3, 100, 999]);
  expect(profileOf(state).physiological_thresholds.running.zone_system).toBe("5-zone");
});

test("dopo un passaggio a 5 zone, con sedute ancora da verificare, Intervals.icu si aggiorna dalle Anomalie", async ({ page }) => {
  const state = createState();
  profileOf(state).physiological_thresholds.running.zone_system = "5-zone";
  state.tables.workouts.find((w) => w.title === "Tempo")!.needs_review = "Il sistema di zone della corsa è passato da 7 a 5 zone il 10/10/2026: adatta le zone della seduta.";
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/anomalie`);
  await page.getByRole("button", { name: "Aggiorna Intervals.icu" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Aggiorna Intervals.icu" }).click();
  await expect.poll(() => state.sportApplyCalls.length).toBe(1);
  expect(state.sportApplyCalls[0]).toMatchObject({ discipline: "running", values: ["zones"] });
});

test("in Impostazioni si sceglie il modello di zone da un preset o con limiti propri", async ({ page }) => {
  const state = createState();
  await installMockBackend(page, state);
  await page.goto("./#/impostazioni");
  await openSection(page, "Modelli di zone");
  // Una misura alla volta, con un selettore a segmenti (ADR 0060): la prima è la potenza della bici.
  const measure = page.getByRole("group", { name: "Misura" });
  await expect(measure.getByRole("button")).toHaveText(["Potenza bici", "FC bici", "Passo corsa", "Passo nuoto"]);
  await expect(measure.getByRole("button", { name: "Potenza bici" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#imp-modelli details")).toHaveCount(0);
  await expect(page.locator("#imp-modelli")).not.toContainText("Fonte:");
  // Solo modelli a 5 e 7 zone (ADR 0050).
  await expect(page.getByRole("combobox", { name: "Modello a 3 zone" })).toHaveCount(0);
  const model5 = page.getByRole("combobox", { name: "Modello a 5 zone" }).first();
  await expect(model5).toHaveValue("coggan5");
  const z1 = page.getByRole("group", { name: "Bici, potenza, 5 zone: limiti in percentuale" }).getByLabel("Z1 fino a");
  await z1.fill("110");
  await expect(page.getByText("I valori devono crescere da una zona alla successiva.")).toBeVisible();
  await z1.fill("50");
  await expect(model5).toHaveValue("custom");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  // I modelli valgono per tutti gli atleti: il salvataggio lo dice e chiede conferma (UX-41).
  await expect(page.getByRole("alertdialog")).toContainText("cambiano la durata stimata degli step a distanza");
  await page.getByRole("alertdialog").getByRole("button", { name: "Salva i modelli" }).click();
  await expect(page.getByText("Impostazioni salvate.")).toBeVisible();
  expect((state.tables.app_settings[0].zone_models as Record<string, any>).cycling_power[5]).toEqual({ preset: "custom", bounds: [50, 75, 90, 105] });
});

test("cambiare il sistema di zone nel Profilo con un piano in corso: conferma, poi le sedute da oggi tornano da verificare", async ({ page }) => {
  const state = createState();
  // Intervals.icu allineato al nuovo sistema, per non mostrare anche l'avviso sulle zone.
  state.icuSportSettings[1].pace_zones = [77.5, 87.7, 94.3, 100, 999];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);
  await openSection(page, "Soglie e zone");
  await page.getByRole("combobox", { name: "Sistema di zone" }).selectOption("5-zone");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Stai cambiando il sistema di zone. Se procedi, le 3 sedute di corsa (da 7 a 5 zone) da oggi in poi tornano «Da verificare»");

  // «Non salvare» lascia tutto com'era.
  await dialog.getByRole("button", { name: "Non salvare" }).click();
  expect(profileOf(state).physiological_thresholds.running.zone_system).toBe("7-zone");
  expect(state.tables.workouts.every((w) => !w.needs_review)).toBe(true);

  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await dialog.getByRole("button", { name: "Salva e segna le sedute" }).click();
  await expect(page.getByText("Scheda salvata. 3 sedute sono da verificare")).toBeVisible();
  expect(profileOf(state).physiological_thresholds.running.zone_system).toBe("5-zone");
  const marked = state.tables.workouts.filter((w) => w.needs_review).map((w) => w.title);
  expect(marked.sort()).toEqual(["Corsa rigenerativa", "Lungo", "Tempo"]);
});

test("soglia diversa da Intervals.icu: «Aggiorna Intervals.icu» scrive il valore della scheda dopo la conferma", async ({ page }) => {
  const state = createState();
  profileOf(state).physiological_thresholds.running.thresholds_log = [{ date: "2026-09-30", source: "manual", threshold_pace_per_km: "4:00" }];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/anomalie`);
  await expect(page.getByText("Corsa: passo di soglia diverso")).toBeVisible();
  await expect(page.getByText("4:00/km in PCoach, 4:46/km su Intervals.icu.")).toBeVisible();
  await page.getByRole("button", { name: "Aggiorna Intervals.icu" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Corsa, passo di soglia: 4:46/km → 4:00/km.");
  await page.getByRole("alertdialog").getByRole("button", { name: "Aggiorna Intervals.icu" }).click();
  await expect(page.getByText("Intervals.icu aggiornato.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nessuna anomalia" })).toBeVisible();
  expect(state.sportApplyCalls).toEqual([expect.objectContaining({ discipline: "running", values: ["threshold"] })]);
});

test("sport praticato senza soglia: l'anomalia porta alle soglie nel Profilo", async ({ page }) => {
  const state = createState();
  profileOf(state).physiological_thresholds.running.thresholds_log = [];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/anomalie`);
  await expect(page.getByText("Manca il passo di soglia della corsa")).toBeVisible();
  // Senza la soglia della scheda non c'e' nulla da confrontare: nessuna soglia diversa.
  await expect(page.getByText(/passo di soglia diverso/)).toHaveCount(0);
  await page.getByRole("button", { name: "Aggiungila nella scheda" }).click();
  await expect(page.getByRole("tab", { name: "Profilo" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: /^Soglie e zone/ })).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("button", { name: /^Soglie e zone/ })).toBeInViewport();
});

test("seduta da verificare: dalla tab si apre il pannello della seduta, e «indietro» torna alle anomalie", async ({ page }) => {
  const state = createState();
  state.tables.workouts.find((w) => w.title === "Tempo")!.needs_review = "Il giovedì l'atleta ha al massimo 60 minuti: le sedute del giorno ne fanno 67.";
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/panoramica`);
  await expect(page.getByRole("tab", { name: /Anomalie/ })).toContainText("1");
  await page.getByRole("tab", { name: /Anomalie/ }).click();
  await expect(page.getByText("ne fanno 67.")).toBeVisible();
  await page.getByRole("button", { name: /Tempo/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Segna verificata" })).toBeVisible();
  await page.goBack();
  await expect(page.getByText("Ferma: invio a Intervals.icu", { exact: true })).toBeVisible();
});

test("modello di zone non valido: niente conferma prima del rifiuto, sezione segnata e riaperta (A-14)", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto("./#/impostazioni?sezione=imp-modelli");
  const section = page.locator("#imp-modelli");
  // La prima misura mostrata è la potenza della bici (ADR 0060).
  await section.locator("input[type=number]").first().fill("500");
  await expect(section.getByText("Ogni valore va da 1 a 400.")).toBeVisible();
  await section.locator(".section-toggle").click();
  await expect(section.locator(".section-summary")).toHaveText("Un limite non è valido");
  await expect(section.locator(".section-summary")).toHaveClass(/has-anomaly/);

  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByRole("alert")).toContainText("Correggi i modelli di zone prima di salvare.");
  await expect(section.locator(".section-toggle")).toHaveAttribute("aria-expanded", "true");
  await expect(section.getByRole("button", { name: "Potenza bici" })).toHaveAttribute("aria-pressed", "true");
});

test("anomalie con la scheda modificata: «Salva o annulla prima…» è un errore che resta (A-19)", async ({ page }) => {
  const state = createState();
  profileOf(state).physiological_thresholds.running.zone_system = "5-zone";
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);
  await openSection(page, "Note libere");
  await page.locator("textarea[aria-label='Note libere']").fill("modifica non salvata");
  await page.getByRole("tab", { name: /Anomalie/ }).click();
  await page.getByRole("button", { name: "Usa 7 zone in PCoach" }).click();
  // Spiega perché l'azione non è partita: errore persistente (role=alert), non un messaggio che sparisce.
  await expect(page.getByRole("alert")).toHaveText("Salva o annulla prima le modifiche della scheda.");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(profileOf(state).physiological_thresholds.running.zone_system).toBe("5-zone");
});

// ---------- Sweet Spot (ADR 0063) ----------
test("SS diversa da Intervals.icu: l'anomalia la porta ai limiti di Impostazioni senza toccare le zone", async ({ page }) => {
  const state = createState();
  Object.assign(state.icuSportSettings[0], { sweet_spot_min: 88, sweet_spot_max: 94 });
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/anomalie`);
  await expect(page.getByText("Bici: Sweet Spot diverso")).toBeVisible();
  await expect(page.getByText("84-97% in PCoach, 88-94% su Intervals.icu.", { exact: true })).toBeVisible();
  // Nessuna seduta in piano la usa (ADR 0096).
  await expect(page.getByText("Non ferma niente: nessuna seduta da oggi in poi lo usa", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Aggiorna Intervals.icu" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Aggiorna Intervals.icu" }).click();
  await expect(page.getByText("Intervals.icu aggiornato.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nessuna anomalia" })).toBeVisible();
  expect(state.sportApplyCalls).toEqual([expect.objectContaining({ discipline: "cycling", values: ["sweet_spot"] })]);
});

test("in Impostazioni i limiti della SS stanno con la potenza della bici", async ({ page }) => {
  const state = createState();
  await installMockBackend(page, state);
  await page.goto("./#/impostazioni");
  await openSection(page, "Modelli di zone");
  const group = page.getByRole("group", { name: "Sweet Spot (SS), a 5 e a 7 zone" });
  await expect(group.getByLabel("SS da")).toHaveValue("84");
  await group.getByLabel("SS fino a").fill("80");
  await expect(page.getByText("Il minimo della SS deve essere più basso del massimo.")).toBeVisible();
  await group.getByLabel("SS fino a").fill("94");
  await page.getByRole("button", { name: "Passo corsa" }).click();
  await expect(group).toHaveCount(0);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Salva i modelli" }).click();
  await expect(page.getByText("Impostazioni salvate.")).toBeVisible();
  expect((state.tables.app_settings[0].zone_models as Record<string, any>).sweet_spot).toEqual({ min: 84, max: 94 });
});

test("editor: la SS si sceglie solo per la bici in potenza, con i watt accanto, e si salva nello step", async ({ page }) => {
  const state = createState();
  await installMockBackend(page, state);
  const vo2 = state.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!;
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano?seduta=${vo2.id}`);
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("button", { name: "Modifica", exact: true }).click();
  const zone = drawer.getByRole("combobox", { name: "Zona", exact: true }).first();
  await zone.selectOption("SS");
  // FTP 230 W, SS 84-97%.
  await expect(drawer.getByText("193–223 W")).toBeVisible();
  // Con i target in FC la SS non vale: errore sullo step, e il salvataggio e' fermo.
  const metric = drawer.getByRole("group", { name: "Target espressi in" });
  await metric.getByRole("button", { name: "Frequenza cardiaca" }).click();
  await expect(drawer.getByText("La SS vale solo per la bici con i target in potenza: scegli una zona.")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Salva modifiche" })).toBeDisabled();
  await metric.getByRole("button", { name: "Potenza" }).click();
  await drawer.getByRole("button", { name: "Salva modifiche" }).click();
  await expect(drawer.locator(".wv-zone", { hasText: /^SS$/ })).toBeVisible();
  const saved = state.tables.workouts.find((w) => w.id === vo2.id)!.structure as { steps: { target: unknown }[] };
  expect(saved.steps[0].target).toEqual({ zone: 3, zone_to: 4, sweet_spot: true });
});
