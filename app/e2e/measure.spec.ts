// Battiti e misura per sport (ADR 0105): FC di soglia nella Scheda, la misura delle sedute nuove, quelle in piano che si
// passano e si riportano, «Quale vale?» sui battiti, la seduta a frequenza e la pagina dell'atleta.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, step, workout, type MockState } from "./mockBackend";
import { ownState } from "./ownState";

test.describe.configure({ mode: "parallel" });
type Any = Record<string, any>;
const P = `./#/atleta/${ATHLETE_ID}/profilo`;
const BIKE = `${P}?parte=soglia-cycling`, RUN = `${P}?parte=soglia-running`, WEEK = `./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-12`;
const thresholds = (s: MockState) => (s.tables.athletes[0].data as Any).physiological_thresholds;
const FOOT = 1;
async function start(page: Page, url: string, change?: (s: MockState) => void) {
  const s = createState();
  change?.(s);
  await installMockBackend(page, s);
  await page.goto(url);
  return s;
}
const which = (page: Page) => page.locator(".nx-which");
const pick = (page: Page) => page.locator(".nx-pick").filter({ hasText: /Corsa facile a|Sedute di bici a/ });
const save = (page: Page) => page.getByRole("button", { name: "Salva", exact: true });
const toast = (page: Page, text: string | RegExp) => expect(page.locator(".toast").getByText(text)).toBeVisible();
const metricOf = (s: MockState, title: string) => s.tables.workouts.find((w) => w.title === title)!.primary_target;
const heart = (sport: "running" | "cycling", lthr: number, more: Any = {}) => (s: MockState) => { Object.assign(thresholds(s)[sport].thresholds_log[0], { lthr_bpm: lthr }); Object.assign(thresholds(s)[sport], more); };
const RUNS = ["Corsa rigenerativa", "Tempo", "Lungo"];

test("la corsa facile a frequenza: FC di soglia, scelta, e le sedute in piano passano e tornano", async ({ page }) => {
  const s = await start(page, RUN);
  // Finché lo sport va a passo, ciò che sta su Intervals.icu non interessa.
  await expect(which(page)).toHaveCount(0);
  await expect(pick(page).getByText(/sedute in piano/)).toHaveCount(0);
  await page.getByRole("button", { name: "Nuova rilevazione" }).click();
  await page.getByLabel("FC di soglia").fill("170");
  await pick(page).getByRole("radio", { name: "Frequenza" }).check({ force: true });
  await save(page).click();
  await toast(page, /Scheda salvata/);
  expect(thresholds(s).running).toMatchObject({ measure: "hr" });
  // Il passo di prima resta: la rilevazione nuova ha solo i battiti.
  expect(thresholds(s).running.thresholds_log.at(-1)).toMatchObject({ lthr_bpm: 170 });
  await expect(pick(page)).toContainText("3 sedute in piano sono a passo.");
  await pick(page).getByRole("button", { name: "Passale a frequenza" }).click();
  await expect(pick(page)).toContainText("3 sedute sono passate a frequenza: vanno inviate.");
  expect(RUNS.map((t) => metricOf(s, t))).toEqual(["hr", "hr", "hr"]);
  await pick(page).getByRole("button", { name: "Rimettile com'erano" }).click();
  await toast(page, "3 sedute riportate com'erano.");
  expect(RUNS.map((t) => metricOf(s, t))).toEqual(["pace", "pace", "pace"]);
  await expect(pick(page)).toContainText("3 sedute in piano sono a passo.");
});

test("la bici a frequenza: con lo Sweet Spot restano in potenza e da verificare", async ({ page }) => {
  const sweet = workout({ planned_date: "2026-10-14", discipline: "cycling", title: "Sweet Spot 3 × 12'", primary_target: "power", structure: { version: 2, steps: [{ kind: "step", role: "work", duration: { type: "time", seconds: 720 }, target: { zone: 3, zone_to: 4, sweet_spot: true } }] } });
  const s = await start(page, BIKE, (x) => { heart("cycling", 165, { measure: "hr" })(x); x.tables.workouts.push(sweet); });
  await expect(pick(page)).toContainText("Una seduta in piano è a potenza. Un'altra ha lo Sweet Spot, che vale solo in potenza: sarà da verificare.");
  await pick(page).getByRole("button", { name: "Passala a frequenza" }).click();
  await expect(pick(page)).toContainText("Una seduta è passata a frequenza");
  expect([metricOf(s, "VO2max 5 × 4'"), metricOf(s, "Sweet Spot 3 × 12'")]).toEqual(["hr", "power"]);
  expect(s.tables.workouts.find((w) => w.title === "Sweet Spot 3 × 12'")!.needs_review).toContain("Sweet Spot");
});

test("«Rimettile com'erano» resta scrivendo un altro passo e tornando sulla parte", async ({ page }) => {
  const s = await start(page, RUN, heart("running", 170, { measure: "hr" }));
  await pick(page).getByRole("button", { name: "Passale a frequenza" }).click();
  await expect(pick(page).getByRole("button", { name: "Rimettile com'erano" })).toBeFocused();
  await page.getByRole("button", { name: "Nuova rilevazione" }).click();
  await page.getByLabel("Passo di soglia").fill("4:");
  await expect(pick(page)).toBeVisible();
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(pick(page).getByRole("button", { name: "Rimettile com'erano" })).toBeVisible();
  await page.goto(BIKE);
  await expect(page.getByText("Sedute di bici a")).toBeVisible();
  await page.goto(RUN);
  await pick(page).getByRole("button", { name: "Rimettile com'erano" }).click();
  await expect.poll(() => RUNS.map((t) => metricOf(s, t))).toEqual(["pace", "pace", "pace"]);
});

test("tornando a passo, anche riaprendo la parte si propone di riportare le sedute; con «Annulla» no", async ({ page }) => {
  const s = await start(page, RUN, (x) => { heart("running", 170, { measure: "hr" })(x); for (const w of x.tables.workouts) if (w.title === "Tempo" || w.title === "Lungo") w.primary_target = "hr"; });
  const pace = pick(page).getByRole("radio", { name: "Passo" });
  await pace.check({ force: true });
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(pick(page).getByRole("radio", { name: "Frequenza" })).toBeChecked();
  await expect(pick(page)).not.toContainText("a frequenza.");
  await pace.check({ force: true });
  await save(page).click();
  await toast(page, /Scheda salvata/);
  await page.goto(BIKE);
  await expect(page.getByText("Sedute di bici a")).toBeVisible();
  await page.goto(RUN);
  await expect(pick(page)).toContainText("2 sedute in piano sono a frequenza.");
  await pick(page).getByRole("button", { name: "Passale a passo" }).click();
  await expect.poll(() => RUNS.map((t) => metricOf(s, t))).toEqual(["pace", "pace", "pace"]);
});

test("una gita voluta a frequenza resta com'è: provando e annullando non si propone niente", async ({ page }) => {
  await start(page, RUN, (x) => { heart("running", 170)(x); x.tables.workouts.find((w) => w.title === "Lungo")!.primary_target = "hr"; });
  await pick(page).getByRole("radio", { name: "Frequenza" }).check({ force: true });
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(pick(page).getByRole("radio", { name: "Passo" })).toBeChecked();
  await expect(pick(page).getByRole("button", { name: /^Passa/ })).toHaveCount(0);
});

test("la piega «Battiti» non si chiude svuotando il campo, e si riapre se c'è un errore", async ({ page }) => {
  await start(page, BIKE);
  await page.getByRole("button", { name: "Nuova rilevazione" }).click();
  const field = page.getByLabel("FC di soglia");
  await expect(field).toBeHidden();
  await page.locator("summary").filter({ hasText: "Battiti" }).first().click();
  await field.fill("1");
  await field.fill("");
  await expect(field).toBeVisible();
  await field.fill("17");
  for (let i = 0; i < 2; i++) {
    await page.locator("summary").filter({ hasText: "Battiti" }).first().click();
    await expect(field).toBeHidden();
    await save(page).click();
    await expect(page.getByText("Da 80 a 230.", { exact: true })).toBeVisible();
    await expect(field).toBeFocused();
  }
});

test("presa una FC nuova, in testa si legge quella", async ({ page }) => {
  await start(page, RUN, heart("running", 176, { measure: "hr" }));
  await expect(page.locator(".nx-threshold")).toContainText("FC di soglia 176");
  await which(page).getByRole("radio", { name: /170/ }).check({ force: true });
  await which(page).getByRole("button", { name: /^Usa 170/ }).click();
  await expect(page.locator(".nx-threshold")).toContainText("FC di soglia 170");
});

test("più valori diversi in battiti stanno anche su uno schermo stretto", async ({ page }) => {
  for (const width of [280, 320]) {
    await page.setViewportSize({ width, height: 700 });
    await start(page, RUN, (x) => { heart("running", 170, { measure: "hr" })(x); Object.assign(x.icuSportSettings[FOOT], { threshold_pace: 1000 / 250, hr_zones: [130, 140, 150, 160, 168, 174, 190] }); });
    await expect(which(page).locator(".nx-which-row")).toHaveCount(2);
    // La larghezza del testo, non della casella: uscendo ai lati non allunga lo scorrimento.
    const wide = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".nx-which .nx-choices span")].filter((e) => {
      const text = document.createRange();
      text.selectNodeContents(e);
      return text.getBoundingClientRect().width > e.clientWidth;
    }).length + Math.max(0, document.documentElement.scrollWidth - innerWidth));
    expect(await wide()).toBe(0);
  }
});

/** «Modifica la seduta» › «Zone in», dalla settimana. */
async function setMetric(page: Page, s: MockState, title: string, metric: string) {
  await page.goto(WEEK);
  await page.locator(".nx-row").filter({ hasText: title }).click();
  await page.getByRole("button", { name: /Modifica la seduta/ }).first().click();
  await page.getByText("Data, sport e obiettivo").click();
  await page.getByRole("combobox", { name: "Zone in" }).selectOption(metric);
  await expect.poll(() => metricOf(s, title)).toBe(metric);
}

test("cambiata da un altro dispositivo: non si propone di disfarla", async ({ page }) => {
  // Già tutte a frequenza, per scelta: qui si legge ancora la scheda di prima, e sembrerebbero da riportare a passo.
  const s = await start(page, RUN, (x) => { heart("running", 170)(x); for (const w of x.tables.workouts) if (RUNS.includes(w.title as string)) w.primary_target = "hr"; });
  await expect(pick(page).getByRole("radio", { name: "Passo" })).toBeChecked();
  // Dal telefono: «Frequenza». L'elenco si rilegge ogni 15 secondi.
  thresholds(s).running.measure = "hr";
  s.tables.athletes[0].updated_at = "2026-10-12T10:00:00+00:00";
  await expect(page.getByText("Questa scheda è stata modificata altrove.")).toBeVisible({ timeout: 25000 });
  await expect(pick(page).getByRole("button", { name: /^(Passa|Rimetti)/ })).toHaveCount(0);
});

test("provando l'altra misura e tornando, la proposta resta", async ({ page }) => {
  await start(page, RUN, (x) => { heart("running", 170, { measure: "hr" })(x); for (const w of x.tables.workouts) if (w.title === "Tempo" || w.title === "Lungo") w.primary_target = "hr"; });
  await pick(page).getByRole("radio", { name: "Passo" }).check({ force: true });
  await save(page).click();
  await expect(pick(page)).toContainText("2 sedute in piano sono a frequenza.");
  await pick(page).getByRole("radio", { name: "Frequenza" }).check({ force: true });
  await expect(pick(page)).not.toContainText("2 sedute in piano");
  await pick(page).getByRole("radio", { name: "Passo" }).check({ force: true });
  await expect(pick(page)).toContainText("2 sedute in piano sono a frequenza.");
  // Anche dopo averle passate e rimesse: la scelta è ancora da fare.
  await pick(page).getByRole("button", { name: "Passale a passo" }).click();
  await pick(page).getByRole("button", { name: "Rimettile com'erano" }).click();
  await expect(pick(page)).toContainText("2 sedute in piano sono a frequenza.");
});

test("senza sedute da passare il cambio è chiuso: una messa a frequenza dopo è una scelta", async ({ page }) => {
  const s = await start(page, RUN, heart("running", 170, { measure: "hr" }));
  await pick(page).getByRole("radio", { name: "Passo" }).check({ force: true });
  await save(page).click();
  await toast(page, /Scheda salvata/);
  await setMetric(page, s, "Lungo", "hr");
  await page.goto(RUN);
  await expect(pick(page).getByRole("radio", { name: "Passo" })).toBeChecked();
  await expect(pick(page).getByRole("button", { name: /^Passa/ })).toHaveCount(0);
});

test("riportata una a mano, le altre si contano giuste; rimesse, non c'è niente da inviare", async ({ page }) => {
  const s = await start(page, RUN, heart("running", 170, { measure: "hr" }));
  const sent = () => { const w = s.tables.workouts.find((x) => x.title === "Lungo")!; return [w.revision, s.tables.workout_sync.find((x) => x.workout_id === w.id)!.synced_revision]; };
  const [before, sentBefore] = sent();
  expect(sentBefore).toBe(before);
  await pick(page).getByRole("button", { name: "Passale a frequenza" }).click();
  await expect(pick(page)).toContainText("3 sedute sono passate a frequenza");
  await setMetric(page, s, "Tempo", "pace");
  await page.goto(RUN);
  await expect(pick(page)).toContainText("2 sedute sono passate a frequenza");
  await expect(pick(page)).toContainText("Una seduta in piano è a passo.");
  await pick(page).getByRole("button", { name: "Rimettile com'erano" }).click();
  await toast(page, "2 sedute riportate com'erano.");
  await expect.poll(() => { const [now, done] = sent(); return Number(now) > Number(before) && now === done; }).toBe(true);
});

test("FTP scritto e salvato da un'altra parte: le sedute a frequenza si propongono a potenza", async ({ page }) => {
  await start(page, BIKE, (x) => {
    delete thresholds(x).cycling.thresholds_log[0].ftp_watts;
    heart("cycling", 165)(x);
    for (const w of x.tables.workouts) if (w.discipline === "cycling") w.primary_target = "hr";
  });
  await page.getByRole("button", { name: "Nuova rilevazione" }).click();
  await page.getByLabel("FTP").fill("240");
  await page.goto(`${P}?parte=dati`);
  await save(page).click();
  await toast(page, /Scheda salvata/);
  await page.goto(BIKE);
  await expect(pick(page)).toContainText("Una seduta in piano è a frequenza.");
  await expect(pick(page).getByRole("button", { name: "Passala a potenza" })).toBeVisible();
});

test("se intanto una seduta è cambiata, non se ne passa nessuna", async ({ page }) => {
  const s = await start(page, RUN, heart("running", 170, { measure: "hr" }));
  await expect(pick(page)).toContainText("3 sedute in piano sono a passo.");
  s.tables.workouts.find((w) => w.title === "Tempo")!.revision = 9;
  await pick(page).getByRole("button", { name: "Passale a frequenza" }).click();
  await expect(page.locator(".toast")).toBeVisible();
  expect(RUNS.map((t) => metricOf(s, t))).toEqual(["pace", "pace", "pace"]);
});

test("«Quale vale?» sui battiti: aggiornando si scrivono soglia, massima e zone insieme", async ({ page }) => {
  const s = await start(page, RUN, (x) => { heart("running", 176, { measure: "hr" })(x); });
  await expect(which(page).getByRole("radio", { name: /176/ })).toBeChecked();
  await which(page).getByRole("button", { name: "Aggiorna Intervals.icu" }).click();
  await toast(page, "Intervals.icu aggiornato.");
  await expect(which(page)).toHaveCount(0);
  expect(s.sportApplyCalls).toEqual([expect.objectContaining({ discipline: "running", values: ["lthr"] })]);
  expect(s.icuSportSettings[FOOT]).toMatchObject({ lthr: 176, max_hr: 190, threshold_pace: 3.5, hr_zones: [150, 157, 165, 174, 180, 187, 190] });
});

test("«Quale vale?» sui battiti: presi da Intervals.icu, entrano nella Scheda", async ({ page }) => {
  const s = await start(page, RUN, heart("running", 176, { measure: "hr" }));
  await which(page).getByRole("radio", { name: /170/ }).check({ force: true });
  await which(page).getByRole("button", { name: /^Usa 170/ }).click();
  await toast(page, "Scheda salvata.");
  await expect(which(page)).toHaveCount(0);
  expect(thresholds(s).running.thresholds_log.at(-1)).toMatchObject({ lthr_bpm: 170, source: "intervals_icu_sync" });
  expect(s.sportApplyCalls).toEqual([]);
});

test("una FC diversa non interessa a chi va a passo", async ({ page }) => {
  await start(page, RUN, heart("running", 176));
  await expect(pick(page)).toBeVisible();
  await expect(which(page)).toHaveCount(0);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);
  await expect(page.locator(".nx-week-head")).toBeVisible();
  await expect(page.locator(".nx-trouble").filter({ hasText: /divers/ })).toHaveCount(0);
});

test("valori fuori misura: l'errore sta accanto al campo", async ({ page }) => {
  await start(page, RUN);
  await page.getByRole("button", { name: "Nuova rilevazione" }).click();
  await page.getByLabel("FC di soglia").fill("190");
  await page.getByLabel("FC massima").fill("180");
  await save(page).click();
  await expect(page.getByText("Più alta della FC di soglia.", { exact: true })).toBeVisible();
});

test("una seduta a frequenza: i battiti accanto alle zone, e l'avviso sui blocchi brevi", async ({ page }) => {
  await start(page, WEEK, (x) => {
    heart("running", 170)(x);
    Object.assign(x.tables.workouts.find((w) => w.title === "Tempo")!, { primary_target: "hr", structure: { version: 2, steps: [step(900, 2, "warmup"), { kind: "repeat", count: 8, steps: [step(60, 5, "work"), step(60, 1, "recovery")] }] } });
  });
  await page.locator(".nx-row").filter({ hasText: "Tempo" }).click();
  await expect(page.locator(".nx-session")).toContainText("15 min Z2146–151 battiti");
  await expect(page.locator(".nx-session")).toContainText("fino a 145 battiti");
  await expect(page.locator(".nx-session")).toContainText("Blocchi brevi: a battiti non funzionano");
});

test("senza FC di soglia una seduta a frequenza non parte, e si dice dove metterla", async ({ page }) => {
  const s = await start(page, `${WEEK}&dialogo=sincronizza`, (x) => { x.tables.workouts.find((w) => w.title === "Lungo")!.primary_target = "hr"; x.tables.workouts.find((w) => w.title === "Lungo")!.revision = 2; });
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Manca la FC di soglia della corsa nella scheda.");
  await page.waitForTimeout(450);
  await dialog.getByRole("button", { name: /^(Conferma e invia|Invia solo)/ }).click();
  await expect.poll(() => s.applyCalls.length).toBeGreaterThan(0);
  expect(s.applyCalls.map((c) => c.workout_id)).not.toContain(s.tables.workouts.find((w) => w.title === "Lungo")!.id);
});

test("una gita in salita: «Frequenza cardiaca» nella seduta, con i battiti", async ({ page }) => {
  const s = await start(page, WEEK, heart("running", 170));
  await page.locator(".nx-row").filter({ hasText: "Lungo" }).click();
  await page.getByRole("button", { name: /Modifica la seduta/ }).first().click();
  await page.getByText("Data, sport e obiettivo").click();
  await page.getByRole("combobox", { name: "Zone in" }).selectOption("hr");
  await expect(page.locator(".nx-zone-label b").first()).toContainText("146–151");
  await expect.poll(() => metricOf(s, "Lungo")).toBe("hr");
});

test("Impostazioni: i limiti della FC di corsa sono suoi", async ({ page }) => {
  const s = await start(page, "./#/impostazioni?parte=zone", heart("running", 170, { measure: "hr" }));
  await page.getByRole("radio", { name: "FC corsa" }).check({ force: true });
  await page.getByText("Cambia i limiti").click();
  await page.getByLabel("Z2 fino a").fill("90");
  await save(page).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Salva solo in PCoach" }).click();
  await toast(page, "Impostazioni salvate.");
  expect((s.tables.app_settings[0].zone_models as Any).running_hr[7].bounds.slice(0, 3)).toEqual([85, 90, 94]);
});

test("l'atleta vede le sue zone a passo e in battiti, mai la FC massima", async ({ page }) => {
  const s = createState();
  ownState(s);
  Object.assign(thresholds(s).running.thresholds_log[0], { lthr_bpm: 172, max_hr_bpm: 199 });
  // I battiti si vedono solo se servono: qui la corsa facile va a frequenza.
  thresholds(s).running.measure = "hr";
  await installMockBackend(page, s);
  await page.goto("./#/tu");
  const run = page.locator("details.nx-fold").filter({ hasText: "172 battiti" });
  await run.locator("summary").click();
  await expect(run).toContainText("147–153");
  await expect(run).toContainText("FC di soglia 172 battiti, dal 1 set 2026");
  await expect(run).not.toContainText("199");
});
