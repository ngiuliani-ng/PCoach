// Il piano: invio dopo «Ripianifica», scelte e richiesta a Claude, minuti e qualita', e che cosa si fa su una seduta
// svolta (ADR 0017, 0054, 0066, 0073, 0077, 0081, 0082, 0094, 0096).
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, onCalendar, recordVersion, type MockState } from "./mockBackend";
import { QUALITY_RESPONSE, withoutRpe } from "./screens";

test.describe.configure({ mode: "parallel" });

type Any = Record<string, any>;
const PLAN = `./#/atleta/${ATHLETE_ID}/piano`;
const REST = "http://e2e.supabase.test/rest/v1";

const main = (page: Page) => page.locator("#shell-actions button.solid");
const dialog = (page: Page) => page.getByRole("dialog");
const session = (page: Page) => page.locator(".nx-session");
const sum = (page: Page) => page.locator(".nx-plan-sum");
const week = (page: Page, monday: string) => page.locator(`.nx-plan-weeks > li[data-week="${monday}"]`);
const row = (page: Page, title: string) => page.locator(".nx-plan-weeks .nx-row").filter({ hasText: title });
const keepRow = (page: Page, title: string) => page.getByRole("checkbox", { name: new RegExp(title) });
const choice = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });
const withoutSending = (page: Page) => page.getByRole("button", { name: "Applica senza inviare" });
/** Il nome della fase accanto a ogni settimana delle scelte. */
const phases = (page: Page) => page.locator(".nx-plan-row .nx-when small");

const of = (s: MockState, title: string) => s.tables.workouts.find((w) => w.title === title) as Any;
const profileOf = (s: MockState) => s.tables.athletes[0].data as Any;
const request = (s: MockState) => s.tables.plan_generations.at(-1) as Any;
/** Le operazioni sul calendario dell'atleta, nell'ordine in cui sono partite. */
const opsOf = (s: MockState) => s.applyCalls.map((c) => `${c.op} ${s.tables.workouts.find((w) => w.id === c.workout_id)!.title}`);
const easy = (date: string, title: string, sec: number) => ({ date, discipline: "running", title, steps: [{ kind: "step", role: "steady", duration_sec: sec, zone: "Z2" }] });
const failed = (body: unknown, status = 500) => ({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });

async function open(page: Page, state: MockState, query: string) {
  // Le versioni di partenza stanno gia' nella cronologia, come nel database vero, da prima di ogni richiesta.
  for (const w of state.tables.workouts) recordVersion(state, { ...w, revision: 1 }, "created");
  await installMockBackend(page, state);
  await page.goto(PLAN + query);
}
/** Dal menu «Piano», come fa il coach. */
async function fromMenu(page: Page, command: string) {
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await page.locator(".nx-pop:popover-open").getByRole("button", { name: command }).click();
}
const pick = (page: Page, name: string) => choice(page, name).check({ force: true });
const weeks = (page: Page, n: number) => page.getByRole("group", { name: "Settimane", exact: true }).getByRole("radio", { name: String(n), exact: true }).check({ force: true });
/** Le settimane si aprono una alla volta; sul telefono la seduta copre l'elenco. */
async function openWeek(page: Page, monday: string) {
  const back = page.locator(".nx-plan.chosen .nx-back");
  if (await back.isVisible()) await back.click();
  const line = week(page, monday).locator(".nx-plan-line");
  if ((await line.getAttribute("aria-expanded")) !== "true") await line.click();
}
async function generate(page: Page, title = "Proposta") {
  await main(page).click();
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
}
async function writeLevel(page: Page, values: Record<string, string>) {
  await page.getByRole("button", { name: /^Corsa, minuti, sedute e lungo/ }).click();
  for (const [label, value] of Object.entries(values)) await dialog(page).getByLabel(label, { exact: true }).fill(value);
  await dialog(page).getByRole("button", { name: "Salva" }).click();
  await expect(dialog(page)).toHaveCount(0);
}
/** I riepiloghi ignorano un doppio tocco sul pulsante che li apre. */
async function confirm(page: Page, button = "Conferma e invia") {
  await expect(dialog(page).getByRole("button", { name: button })).toBeEnabled();
  await page.evaluate(() => new Promise((r) => setTimeout(r, 400)));
  await dialog(page).getByRole("button", { name: button }).click();
}
/** Trattiene le letture delle sedute finche' la prova non le lascia andare. */
async function holdWorkouts(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route(`${REST}/workouts?**`, async (route) => {
    if (route.request().method() === "GET") await gate;
    await route.fallback();
  });
  return release;
}

// ---------- Invio al calendario dell'atleta ----------

/** Una corsa nuova nel giorno del «Tempo» gia' inviato, e una la settimana dopo. */
const SEND_RESPONSE = { plan_name: "Ripresa", weeks: [], workouts: [easy("2026-10-15", "Corsa facile", 2100), easy("2026-10-21", "Corsa media", 2400)] };
async function proposeFrom15(page: Page, state: MockState) {
  state.claudeResponse = SEND_RESPONSE;
  await open(page, state, "?dialogo=ripianifica");
  await page.getByLabel("Dal", { exact: true }).fill("2026-10-15");
  await weeks(page, 2);
  await page.getByRole("button", { name: "Sedute", exact: true }).click();
  await openWeek(page, "2026-10-12");
  await keepRow(page, "Lungo").click();
  await generate(page);
}

test("una sostituta che non parte: la vecchia resta, e «Riprova l'invio» manda solo ciò che manca", async ({ page }) => {
  const s = createState();
  await proposeFrom15(page, s);
  let failures = 1;
  await page.route("**/functions/v1/intervals-sync", (route) => {
    if (route.request().postDataJSON()?.op !== "create" || !failures) return route.fallback();
    failures--;
    return route.fulfill(failed({ error: "Intervals.icu ha risposto 503." }, 200));
  });
  await main(page).click();
  await confirm(page);
  await expect(page.getByText("Il piano è applicato, l'invio non è completo.")).toBeVisible();
  await expect(page.getByText("Intervals.icu ha risposto 503.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sedute vecchie che l'atleta vede ancora: 1" })).toBeVisible();
  expect(opsOf(s)).toEqual(["delete Forza massima", "create Corsa media"]);
  expect(s.remoteEvents.has(501)).toBe(true);
  await main(page).click();
  await expect(page.getByText("Fatto: Intervals.icu è allineato con il piano.")).toBeVisible();
  // Prima arriva la nuova, poi se ne va la vecchia; il resto non riparte.
  expect(opsOf(s).slice(2)).toEqual(["create Corsa facile", "delete Tempo"]);
  expect(s.remoteEvents.has(501)).toBe(false);
});

test("riepilogo dell'invio: la sostituita si toglie solo dopo che è arrivata la sua sostituta", async ({ page }) => {
  const s = createState();
  const bike = of(s, "VO2max 5 × 4'");
  Object.assign(of(s, "Tempo"), { status: "superseded", superseded_by: bike.id });
  s.tables.workout_sync.find((x) => x.workout_id === of(s, "Tempo").id)!.pending_delete = true;
  bike.needs_review = "Da controllare: dura più del giorno.";
  await open(page, s, "?settimana=2026-10-12&dialogo=sincronizza");
  // La sostituta non puo' partire: sulla vecchia decide il coach, e niente e' gia' scelto.
  const decision = dialog(page).getByRole("group", { name: /Tempo/ });
  await expect(decision).toContainText("È sostituita, ma la nuova non parte ancora");
  await expect(decision.getByRole("radio")).toHaveCount(2);
  await expect(decision.getByRole("radio", { checked: true })).toHaveCount(0);
  await confirm(page);
  // L'invio e' finito: «Chiudi» in fondo c'e' solo allora.
  await expect(dialog(page).locator("footer").getByRole("button", { name: "Chiudi" })).toBeVisible();
  expect(opsOf(s)).toContain("delete Forza massima");
  expect(opsOf(s)).not.toContain("delete Tempo");

  // Controllata, parte lei e poi la rimozione. Al primo tentativo non arriva, e la vecchia resta.
  bike.needs_review = null;
  s.failOnceIds.add(String(bike.id));
  await page.reload();
  await confirm(page);
  await expect(dialog(page).getByText("Resta la vecchia: la nuova non è partita.")).toBeVisible();
  expect(opsOf(s)).not.toContain("delete Tempo");
  await dialog(page).getByRole("button", { name: "Riprova 2 sedute" }).click();
  await expect.poll(() => opsOf(s).slice(-2)).toEqual(["create VO2max 5 × 4'", "delete Tempo"]);
});

test("soglia della corsa diversa: «Invia il resto» lascia la vecchia, e corretta la soglia si riprende da lì", async ({ page }) => {
  const s = createState();
  await proposeFrom15(page, s);
  s.icuSportSettings[1].threshold_pace = 1000 / 250;
  await main(page).click();
  await confirm(page, "Invia il resto");
  await expect(page.getByText("Il piano è applicato, l'invio non è completo.")).toBeVisible();
  await expect(page.getByText("Passo di soglia diverso: 4:46/km in PCoach, 4:10/km su Intervals.icu.").first()).toBeAttached();
  // La rimozione che non aspetta una corsa parte lo stesso.
  expect(opsOf(s)).toEqual(["delete Forza massima"]);
  expect(s.sportApplyCalls).toEqual([]);
  expect(of(s, "Corsa facile").status).toBe("approved");
  s.icuSportSettings[1].threshold_pace = 3.5;
  await main(page).click();
  await expect(page.getByText("Fatto: Intervals.icu è allineato con il piano.")).toBeVisible();
  expect(s.applyCalls).toHaveLength(4);
});

test("«Solo la qualità» con «Applica e invia»: la bozza riscritta si approva e parte", async ({ page }) => {
  const s = createState();
  s.claudeResponse = QUALITY_RESPONSE;
  await open(page, s, "?dialogo=ripianifica");
  await pick(page, "Solo la qualità");
  await generate(page, "Modifiche");
  await main(page).click();
  await expect(dialog(page).getByRole("heading").first()).toHaveText("Modifiche per Giulia");
  await confirm(page);
  await expect(page.getByText("Fatto: Intervals.icu è allineato con il piano.")).toBeVisible();
  expect(opsOf(s)).toContain("create Soglia 4 × 5'");
  expect(of(s, "Soglia 4 × 5'").status).toBe("approved");
});

test("senza la chiave Intervals.icu il piano si può solo applicare, e la pagina dice perché", async ({ page }) => {
  const s = createState();
  s.claudeResponse = QUALITY_RESPONSE;
  profileOf(s).integrations.intervals_icu_api_key = "";
  await open(page, s, "?dialogo=ripianifica");
  await pick(page, "Solo la qualità");
  await generate(page, "Modifiche");
  await expect(page.locator(".nx-reason").filter({ hasText: "Per inviare serve la chiave Intervals.icu." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Applica e invia" })).toHaveCount(0);
  await expect(withoutSending(page)).toBeEnabled();
  await page.getByRole("button", { name: "Aggiungi la chiave" }).click();
  await expect(page).toHaveURL(/profilo\?.*sezione=sec-intervals/);
});

// ---------- Periodo, ciclo e richiesta ----------

test("ripianificare una settimana non tocca quelle dopo: restano le sedute, le fasi e la fine del piano", async ({ page }) => {
  const s = createState();
  s.claudeResponse = { plan_name: "Ripresa graduale", weeks: [{ week_start: "2026-10-12", label: "Ripresa", is_deload: true }], workouts: [
    easy("2026-10-14", "Corsa facile", 2100), { ...easy("2026-10-15", "Bici aerobica", 3600), discipline: "cycling" }] };
  const later = { ...s.tables.workouts[0], id: "dopo-il-periodo", planned_date: "2026-10-21", title: "Medio della settimana dopo" };
  s.tables.workouts.push(later);
  (s.tables.training_plans[0].weeks_meta as unknown[]).push({ week_start: "2026-10-19", label: "Settimana dopo", is_deload: false });
  await open(page, s, "?dialogo=ripianifica");
  await expect(page.getByLabel("Dal", { exact: true })).toHaveValue("2026-10-12");
  await expect(choice(page, "4")).toBeChecked();
  await page.getByLabel("Dal", { exact: true }).fill("2026-10-14");
  await weeks(page, 1);
  await page.getByRole("button", { name: "Sedute", exact: true }).click();
  await openWeek(page, "2026-10-12");
  await expect(page.locator(".nx-row.check").filter({ hasText: "Medio della settimana dopo" })).toHaveCount(0);
  await keepRow(page, "Lungo").click();
  await page.getByLabel("Che cosa è cambiato").fill("Meno intensità");
  await generate(page);
  await withoutSending(page).click();
  await expect(page.getByText("Nuova programmazione applicata: 2 sedute in bozza.")).toBeVisible();

  const p = (s.rpcCalls.find((c) => c.name === "apply_plan_generation")!.body as Any).p;
  expect(p.keep.map((k: Any) => k.id).sort()).toEqual([of(s, "Lungo").id, "dopo-il-periodo"].sort());
  expect(p.supersede).toHaveLength(1);
  // Con l'FTP la bici va in potenza.
  expect(p.insert.find((i: Any) => i.title === "Bici aerobica").primary_target).toBe("power");
  expect(later.status).toBe("approved");
  const plan = s.tables.training_plans.at(-1) as Any;
  expect(plan.end_date).toBe("2026-11-08");
  expect(plan.weeks_meta.map((m: Any) => m.week_start)).toEqual(["2026-10-12", "2026-10-19"]);
  expect(request(s).user_prompt).toContain("Meno intensità");
  expect(request(s).user_prompt).not.toContain("Medio della settimana dopo");
  expect(s.applyCalls).toEqual([]);
});

test("«Prosegui il piano» parte dal giorno dopo la fine, dal menu e dopo un ricaricamento, per 1-4 settimane", async ({ page }) => {
  const s = createState();
  s.claudeResponse = { plan_name: "Prosecuzione", weeks: [], workouts: [easy("2026-11-10", "Corsa facile", 2400)] };
  await open(page, s, "?settimana=2026-10-12");
  await fromMenu(page, "Prosegui il piano");
  await expect(page.getByRole("heading", { name: "Prosegui il piano" })).toBeVisible();
  await expect(page.getByLabel("Primo giorno")).toHaveValue("2026-11-09");
  await page.reload();
  await expect(page.getByLabel("Primo giorno")).toHaveValue("2026-11-09");
  // Dopo la fine non c'e' niente da tenere.
  await expect(page.getByRole("button", { name: "Sedute", exact: true })).toHaveCount(0);
  const numbers = page.getByRole("group", { name: "Settimane", exact: true });
  await expect(numbers.locator("label")).toHaveText(["1", "2", "3", "4"]);
  await expect(choice(page, "4")).toBeChecked();
  await expect(page.locator(".nx-plan-head")).toContainText("4 settimane, 9 nov – 6 dic");
  await weeks(page, 2);
  await expect(page.locator(".nx-plan-head")).toContainText("2 settimane, 9 nov – 22 nov");
  await generate(page);
  expect(request(s)).toMatchObject({ kind: "continue", from_date: "2026-11-09", weeks: 2 });
});

test("una seduta bloccata è già tra quelle da tenere, anche dopo un ricaricamento, e Claude lo sa", async ({ page }) => {
  const s = createState();
  of(s, "Tempo").locked = true;
  await open(page, s, "?dialogo=ripianifica");
  for (const again of [false, true]) {
    if (again) await page.reload();
    await page.getByRole("button", { name: "Sedute", exact: true }).click();
    await openWeek(page, "2026-10-12");
    await expect(keepRow(page, "Tempo")).toBeChecked();
    await expect(keepRow(page, "Lungo")).not.toBeChecked();
  }
  await main(page).click();
  await expect.poll(() => s.tables.plan_generations.length).toBe(1);
  expect(request(s).kept_workout_ids).toEqual([of(s, "Tempo").id]);
  expect(request(s).user_prompt).toContain("Tempo");
});

test("dopo «Prosegui» lo scarico in corso resta scarico; «Riparte da carico 1» avvisa sulle settimane dopo", async ({ page }) => {
  const s = createState();
  const [old] = s.tables.training_plans;
  Object.assign(old, { status: "ended", end_date: "2026-10-18", weeks_meta: [{ week_start: "2026-10-05", label: "", is_deload: false, cycle_week: 3 }, { week_start: "2026-10-12", label: "", is_deload: true, cycle_week: 4 }] });
  s.tables.training_plans.push({ ...old, id: "plan-2", name: "Prosecuzione", status: "active", start_date: "2026-10-19", end_date: "2026-10-25", created_at: "2026-10-08T10:00:00Z", weeks_meta: [{ week_start: "2026-10-19", label: "", is_deload: false, cycle_week: 1 }] });
  s.tables.workouts.push({ ...s.tables.workouts[0], id: "futura", plan_id: "plan-2", planned_date: "2026-10-20", title: "Futura" });
  await open(page, s, "?dialogo=ripianifica");
  await expect(phases(page)).toHaveText(["Scarico", "Carico 1"]);
  await page.getByText("Altre scelte").click();
  await pick(page, "Riparte da carico 1");
  await expect(phases(page)).toHaveText(["Carico 1", "Carico 2"]);
  // Il periodo arriva alla fine del piano: dopo non c'e' niente da avvisare.
  const warning = page.getByText("Le settimane dopo il 18 ott tengono le fasi di prima.");
  await expect(warning).toHaveCount(0);
  await weeks(page, 1);
  await expect(warning).toBeVisible();
});

test("se dopo domenica il piano è finito, «Ripianifica» porta a «Prosegui»", async ({ page }) => {
  const s = createState();
  s.tables.training_plans[0].end_date = "2026-10-11";
  s.tables.workouts = [{ ...s.tables.workouts[0], planned_date: "2026-10-11" }];
  s.tables.workout_sync = [];
  await open(page, s, "?dialogo=ripianifica");
  await expect(page.getByLabel("Dal", { exact: true })).toHaveValue("2026-10-11");
  const over = page.locator(".nx-alert").filter({ hasText: "Dopo domenica il piano finisce" });
  await over.getByRole("button", { name: "Prosegui il piano" }).click();
  await expect(page.getByRole("heading", { name: "Prosegui il piano" })).toBeVisible();
  await expect(page.getByLabel("Primo giorno")).toHaveValue("2026-10-12");
  await expect(over).toHaveCount(0);
});

test("«Riparte da carico 1» arriva a Claude, resta dopo un ricaricamento e si salva nel piano", async ({ page }) => {
  const s = createState();
  s.tables.training_plans[0].weeks_meta = [{ week_start: "2026-11-02", label: "Carico 3", is_deload: false, cycle_week: 3 }];
  s.claudeResponse = { plan_name: "Prosecuzione", weeks: [{ week_start: "2026-11-09", label: "Ripresa", is_deload: false }], workouts: [easy("2026-11-10", "Corsa facile", 2400)] };
  await open(page, s, "?dialogo=prosegui");
  await expect(phases(page)).toHaveText(["Scarico", "Carico 1", "Carico 2", "Carico 3"]);
  await page.getByText("Altre scelte").click();
  await pick(page, "Riparte da carico 1");
  await expect(phases(page)).toHaveText(["Carico 1", "Carico 2", "Carico 3", "Scarico"]);
  await generate(page);
  expect(request(s).cycle_restart).toBe(true);
  expect(request(s).user_prompt).toContain('"data":"2026-11-09","giorno":"lunedì","disponibile":true,"durata_massima_min":null,"attivita_prevista":"","settimana":1,"fase":"carico 1 di 3"');
  await page.reload();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
  await withoutSending(page).click();
  await expect(page).toHaveURL(/settimana=2026-11-09$/);
  expect((s.tables.training_plans.at(-1) as Any).weeks_meta.map((m: Any) => m.cycle_week)).toEqual([1, 2, 3, 4]);
});

test("lo storico per Claude viene da Intervals.icu, o dai feedback salvati se non risponde", async ({ page }) => {
  const s = createState();
  s.activities = [
    { id: "a1", type: "Ride", source: "GARMIN_CONNECT", start_date_local: "2026-09-30T18:00:00", start_date: "2026-09-30T16:00:00Z", moving_time: 5400, distance: 45000 },
    { id: "a2", type: "Run", source: "MANUAL", start_date_local: "2026-09-29T12:00:00", start_date: "2026-09-29T10:00:00Z", moving_time: 3000, distance: 10000 }
  ];
  s.claudeResponse = { plan_name: "x", weeks: [], workouts: [easy("2026-11-10", "Corsa", 2400)] };
  await open(page, s, "?dialogo=prosegui");
  await generate(page);
  const first = String(request(s).user_prompt);
  expect(first).toContain('"fonte": "attività di Intervals.icu"');
  expect(first).toMatch(/"settimana": "2026-09-28",\s+"running": \{\s+"minuti": 50,\s+"seduta_piu_lunga_min": 50,\s+"km": 10\s+\},\s+"cycling": \{\s+"minuti": 90,\s+"seduta_piu_lunga_min": 90,\s+"km": 45/);
  expect(first).not.toContain("current_weekly_volume");
  await page.getByRole("button", { name: "Scarta", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Scarta", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Prosegui il piano" })).toBeVisible();

  s.tables.weekly_reviews[0].period_end = "2026-10-09"; // conclusa rispetto a oggi
  await page.unroute("https://intervals.icu/**");
  await page.route("https://intervals.icu/**", (route) => route.abort());
  await page.reload();
  await generate(page);
  expect(s.tables.plan_generations).toHaveLength(2);
  expect(request(s).user_prompt).toContain('"fonte": "attività salvate con i feedback settimanali"');
});

test("una soglia vecchia si segnala solo se l'atleta ha ripetute da fare con quella", async ({ page }) => {
  const s = createState();
  profileOf(s).physiological_thresholds.cycling.thresholds_log[0].date = "2026-04-10";
  await open(page, s, "?dialogo=prosegui");
  const old = page.locator(".nx-alert").filter({ hasText: "Soglia di bici di 6 mesi fa" });
  // Le ripetute di bici sono in bozza: l'atleta non le ha.
  await expect(page.getByLabel("Primo giorno")).toBeVisible();
  await expect(old).toHaveCount(0);
  of(s, "VO2max 5 × 4'").status = "approved";
  await page.reload();
  await expect(old).toBeVisible();
  await old.getByRole("button", { name: "Apri le soglie" }).click();
  await expect(page).toHaveURL(/profilo\?.*sezione=sec-soglie/);
  // Proprio quella vecchia, non la prima della scheda.
  await expect(page.locator(".nx-week-side").getByRole("heading", { level: 2, name: "Bici" })).toBeVisible();
});

test("senza la chiave di Claude «Genera la proposta» passa da Claude a mano", async ({ page }) => {
  const s = createState();
  await installMockBackend(page, s);
  await page.route(`${REST}/rpc/claude_key_configured`, (route) => route.fulfill(failed(false, 200)));
  await page.goto(`${PLAN}?dialogo=prosegui`);
  await main(page).click();
  const box = dialog(page).getByLabel("Risposta di Claude");
  await expect(box).toBeVisible();
  // Niente da perdere: nessuna conferma.
  await dialog(page).getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await main(page).click();
  await box.fill(JSON.stringify({ plan_name: "x", weeks: [], workouts: [easy("2026-11-10", "Corsa facile", 2400)] }));
  await dialog(page).getByRole("button", { name: "Annulla", exact: true }).click();
  await page.getByRole("button", { name: "Continua", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Leggi la risposta" }).click();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
  await expect(sum(page)).toContainText("1 seduta");
});

// ---------- Dati non ancora letti ----------

test("finché le sedute non sono lette non si sceglie né si genera nulla; se non si leggono, «Riprova»", async ({ page }) => {
  await installMockBackend(page, createState());
  let broken = true;
  await page.route(`${REST}/workouts?**`, (route) => (broken && route.request().method() === "GET" ? route.fulfill(failed({ message: "errore" })) : route.fallback()));
  const release = await holdWorkouts(page);
  await page.goto(`${PLAN}?dialogo=prosegui`);
  await expect(page.getByText("Leggo il piano")).toBeVisible();
  await expect(page.getByLabel("Primo giorno")).toHaveCount(0);
  await expect(main(page)).toHaveCount(0);
  release();
  await expect(page.getByText("Non riesco a leggere le sedute")).toBeVisible();
  await expect(page.getByLabel("Primo giorno")).toHaveCount(0);
  await expect(main(page)).toHaveCount(0);
  broken = false;
  await page.getByRole("button", { name: "Riprova" }).first().click();
  await expect(page.getByLabel("Primo giorno")).toHaveValue("2026-11-09");
  await expect(main(page)).toBeEnabled();
});

const PENDING = { id: "gen-pending", athlete_id: ATHLETE_ID, kind: "regenerate", weeks: 1, reason: "", status: "proposed", kept_workout_ids: [] as unknown[], created_at: "2026-10-10T08:00:00Z" };

test("una proposta ripresa si confronta solo a sedute lette: quella bloccata resta", async ({ page }) => {
  const s = createState();
  of(s, "Tempo").locked = true;
  s.tables.plan_generations.push({ ...PENDING, from_date: "2026-10-14", kept_workout_ids: [of(s, "Tempo").id], proposal: { plan_name: "Ripresa", weeks: [], workouts: [easy("2026-10-17", "Corsa facile", 2400)] } });
  await installMockBackend(page, s);
  const release = await holdWorkouts(page);
  await page.goto(`${PLAN}?dialogo=ripianifica`);
  await expect(page.getByText("Leggo il piano")).toBeVisible();
  await expect(page.locator("#shell-actions button")).toHaveCount(0);
  await expect(page.locator(".nx-plan-weeks")).toHaveCount(0);
  release();
  await openWeek(page, "2026-10-12");
  await expect(row(page, "Tempo")).toContainText("resta");
  await expect(row(page, "Lungo")).toContainText("tolta");
  await expect(withoutSending(page)).toBeEnabled();
});

test("sedute bloccate, aggiunte o spostate dopo la richiesta: restano, e la proposta le nomina", async ({ page }) => {
  const s = createState();
  of(s, "Tempo").locked = true;
  of(s, "Lungo").planned_date = "2026-10-17";
  s.tables.workouts.push({ ...s.tables.workouts[0], id: "aggiunta", planned_date: "2026-10-16", title: "Aggiunta dal coach" });
  const event = (w: Any, type: string, at = "2026-10-10T09:00:00Z") => ({ id: `e-${type}-${w.id}`, workout_id: w.id, athlete_id: ATHLETE_ID, at, type, before: { planned_date: "2026-10-18" }, after: { planned_date: w.planned_date } });
  s.tables.workout_events.push(
    event(of(s, "Tempo"), "locked"), event(of(s, "Lungo"), "moved"), event(of(s, "Aggiunta dal coach"), "created"),
    // Prima della richiesta: non conta, la seduta si sostituisce.
    event(of(s, "Corsa rigenerativa"), "created", "2026-10-09T09:00:00Z")
  );
  s.tables.plan_generations.push({ ...PENDING, from_date: "2026-10-12", proposal: { plan_name: "Ripresa", weeks: [], workouts: [easy("2026-10-12", "Corsa nuova", 2400)] } });
  await installMockBackend(page, s);
  // Senza la cronologia la proposta non si riprende alla cieca: cancellerebbe il lavoro del coach.
  let broken = true;
  await page.route(`${REST}/workout_events?**`, (route) => (broken ? route.fulfill(failed({ message: "errore" })) : route.fallback()));
  await page.goto(`${PLAN}?dialogo=ripianifica`);
  await expect(page.getByText("Non riesco a leggere le modifiche alle sedute")).toBeVisible();
  await expect(page.locator("#shell-actions button")).toHaveCount(0);
  broken = false;
  await page.getByRole("button", { name: "Riprova" }).first().click();

  const note = page.locator(".nx-reason").filter({ hasText: "dopo la richiesta" });
  await expect(note).toContainText("3 sedute bloccate, aggiunte o spostate dopo la richiesta: restano");
  await note.getByRole("button", { name: "Quali sedute" }).click();
  await expect(page.locator(".nx-pop:popover-open p")).toHaveText([/controlla quei giorni/, "Tempo, giovedì 15 ott", "Aggiunta dal coach, venerdì 16 ott", "Lungo, sabato 17 ott"]);
  await page.keyboard.press("Escape");
  await openWeek(page, "2026-10-12");
  for (const title of ["Tempo", "Aggiunta dal coach", "Lungo"]) await expect(row(page, title)).toContainText("resta");
  await expect(row(page, "Corsa nuova")).toContainText("era Corsa rigenerativa");
  await withoutSending(page).click();
  await expect(page).toHaveURL(/settimana=2026-10-12$/);
  expect(["Tempo", "Lungo", "Aggiunta dal coach", "Corsa rigenerativa"].map((t) => of(s, t).status)).toEqual(["approved", "approved", "approved", "superseded"]);
});

// ---------- Minuti e qualita' ----------

test("i minuti li decide il coach: vanno a Claude, le sedute ci arrivano e il piano li salva", async ({ page }) => {
  const s = createState();
  (s.tables.app_settings[0] as Any).load_rules = { taper_pct: 45, race_pct: 55, light_pct: 20, comeback_growth_pct: 10, warmup_max_running: 30, warmup_max_cycling: 40 };
  s.claudeResponse = { plan_name: "Minuti", weeks: [], workouts: [easy("2026-10-13", "Facile", 2400), easy("2026-10-15", "Media", 2700), easy("2026-10-18", "Lungo nuovo", 3000)] };
  await open(page, s, "?dialogo=ripianifica");
  const running = page.getByRole("group", { name: "Corsa, minuti a settimana" }).getByRole("status");
  const second = page.getByRole("button", { name: /^Corsa, settimana del 19 ott/ });
  // Proposti dai minuti gia' in piano: tre corse da 45'.
  await expect(running).toHaveText("2 h 15");
  await weeks(page, 2);
  await writeLevel(page, { Minuti: "160", "Di cui lungo, minuti": "70" });
  await expect(second).toHaveAccessibleName(/2 h 50/); // 160 + 7,5%
  await second.click();
  await dialog(page).getByLabel("Minuti", { exact: true }).fill("150");
  await dialog(page).getByRole("button", { name: "Fissa" }).click();
  await expect(second).toHaveAccessibleName(/2 h 30, fissati da te/);
  await generate(page);

  expect(request(s).user_prompt).toContain('"running":{"minuti":160,"lungo_min":70,"sedute":3}');
  expect(request(s).system_prompt).toContain("I minuti li ha già decisi il coach");
  // La finestra mostra anche il lungo della settimana (70 + 7,5%): si fissa quello che si vede.
  expect(request(s).targets.own.running["2026-10-19"]).toEqual({ total: 150, long: 75 });
  // 40 + 45 + 50 minuti diventano 45 + 45 + 70; la bici manca, e la settimana lo dice.
  await page.getByRole("button", { name: "Le sedute e l'intensità" }).click();
  await expect(page.locator(".nx-pop:popover-open")).toContainText("PCoach ha adattato 2 sedute ai tuoi minuti.");
  await page.keyboard.press("Escape");
  await expect(week(page, "2026-10-12").locator(".nx-plan-notes")).toContainText("Bici: 0' invece di 65': nessuna seduta in settimana.");
  await openWeek(page, "2026-10-12");
  await row(page, "Lungo nuovo").click();
  await expect(session(page).locator(".nx-session-facts").last()).toContainText("1 h 10");
  await expect(session(page).locator(".nx-session-facts").last()).toContainText("Claude: 50 min");

  await page.reload();
  await withoutSending(page).click();
  await expect(page).toHaveURL(/settimana=2026-10-12$/);
  const [first, next] = (s.tables.training_plans.at(-1) as Any).weeks_meta;
  expect(first.minutes.running).toEqual({ total: 160, long: 70, kind: "carico" });
  expect(next.minutes.running.total).toBe(150);
  const applied = s.tables.workouts.filter((w) => w.status === "draft" && w.discipline === "running") as Any[];
  expect(applied.reduce((t, w) => t + w.structure.steps[0].duration.seconds, 0)).toBe(160 * 60);
  expect(s.tables.plan_generations).toHaveLength(1);
});

test("minuti che con quelle sedute non si raggiungono: lo dice subito, e con una seduta in più torna tutto", async ({ page }) => {
  await open(page, createState(), "?dialogo=prosegui");
  const impossible = page.locator(".nx-reason").filter({ hasText: "con 2 sedute e un lungo di 80' si arriva a 160', non a 200'" });
  await writeLevel(page, { Minuti: "200", "Di cui lungo, minuti": "80", Sedute: "2" });
  await expect(impossible).toBeVisible();
  await writeLevel(page, { Sedute: "3" });
  await expect(impossible).toHaveCount(0);
});

test("«Solo i minuti»: cambiano le stesse sedute, senza Claude, e la settimana del piano tiene i minuti nuovi", async ({ page }) => {
  const s = createState();
  await open(page, s, "?dialogo=ripianifica");
  const before = { ids: s.tables.workouts.map((w) => w.id), revision: of(s, "Tempo").revision };
  await pick(page, "Solo i minuti");
  await weeks(page, 1);
  await expect(page.getByLabel("Che cosa è cambiato")).toHaveCount(0);
  await writeLevel(page, { Minuti: "190", "Di cui lungo, minuti": "80" });
  await generate(page, "Modifiche");
  await expect(sum(page)).toContainText("3 sedute cambiano, 1 come ora");
  await openWeek(page, "2026-10-12");
  await expect(row(page, "Lungo")).toContainText("era 45 min");
  await expect(row(page, "Lungo").locator(".nx-row-time")).toHaveText("1 h 20");
  await withoutSending(page).click();
  await expect(page.getByText(/^3 sedute aggiornate/)).toBeVisible();

  expect(s.tables.plan_generations).toHaveLength(0);
  expect(s.tables.workouts.map((w) => w.id)).toEqual(before.ids);
  expect(of(s, "Lungo").structure.steps[0].duration.seconds).toBe(80 * 60);
  expect(of(s, "Tempo")).toMatchObject({ status: "approved", revision: before.revision + 1, planned_date: "2026-10-15" });
  expect(s.tables.training_plans).toHaveLength(1);
  expect((s.tables.training_plans[0] as Any).weeks_meta[0]).toMatchObject({ week_start: "2026-10-12", minutes: { running: { total: 190, long: 80, kind: "carico" } } });
});

test("«Solo la qualità»: la scelta di lasciarne una resta ricaricando, e una cambiata nel frattempo non si tocca", async ({ page }) => {
  const s = createState();
  s.claudeResponse = QUALITY_RESPONSE;
  await open(page, s, "?dialogo=ripianifica");
  const bike = of(s, "VO2max 5 × 4'");
  await pick(page, "Solo la qualità");
  await expect(page.locator(".nx-plan-tools")).toContainText("1 seduta di qualità da riscrivere");
  await page.getByLabel("Che cosa è cambiato").fill("Più soglia");
  await generate(page, "Modifiche");
  await expect(sum(page)).toContainText("1 seduta cambia, 3 come ora");
  expect(request(s).targets).toMatchObject({ scope: "quality", items: [{ id: bike.id, revision: 1 }] });
  expect(request(s).user_prompt).toContain('"n":1,"data":"2026-10-13"');
  expect(request(s).user_prompt).toContain("Più soglia");
  expect(request(s).system_prompt).toContain("riscrivi solo le sedute di qualità");

  // Se intanto la seduta e' cambiata resta com'e', e non c'e' niente da applicare.
  bike.revision = 2;
  await page.reload();
  await expect(week(page, "2026-10-12").locator(".nx-plan-notes")).toContainText("è cambiata dopo la richiesta: resta com'è");
  await expect(withoutSending(page)).toBeDisabled();
  bike.revision = 1;
  await page.reload();

  await openWeek(page, "2026-10-12");
  await row(page, "Soglia 4 × 5'").click();
  // 10' di riscaldamento scritti da Claude: in bici il minimo e' 30'.
  await session(page).getByRole("list", { name: "Blocchi" }).getByRole("button").first().click();
  await expect(session(page).locator(".nx-parts li").first()).toContainText("30 min Z2");
  await session(page).getByRole("button", { name: "Tieni quella di ora" }).click();
  await expect.poll(() => request(s).targets.skipped).toEqual([bike.id]);
  await page.reload();
  await expect(session(page).locator("h2")).toContainText("VO2max 5 × 4'");
  await expect(withoutSending(page)).toBeDisabled();
  await session(page).getByRole("button", { name: "Rimetti quella nuova" }).click();
  await withoutSending(page).click();
  await expect(page.getByText(/^Una seduta aggiornata/)).toBeVisible();
  expect(bike).toMatchObject({ title: "Soglia 4 × 5'", planned_date: "2026-10-13", status: "draft", revision: 2, primary_target: "power" });
  expect(request(s).status).toBe("applied");
  expect(s.tables.workouts).toHaveLength(5);
});

test("una seduta nel giorno di una gara: i soli minuti non bastano, e «Rifai tutto» dà a Claude il passo dell'obiettivo", async ({ page }) => {
  const s = createState();
  profileOf(s).goals.target_events = [{ name: "Dieci", date: "2026-10-18", discipline: "running", priority: "B", distance_or_duration: "10Km", target_result: "45m" }];
  s.tables.workouts = s.tables.workouts.filter((w) => w.discipline !== "cycling");
  await open(page, s, "?dialogo=ripianifica");
  await pick(page, "Solo la qualità");
  await expect(page.getByText("Nel periodo non c'è qualità da riscrivere: scegli «Tutto» o cambia periodo.")).toBeVisible();
  await expect(main(page)).toBeDisabled();
  await pick(page, "Solo i minuti");
  const race = page.locator(".nx-alert").filter({ hasText: "«Lungo», 18 ott: quel giorno c'è una gara" });
  await expect(race).toBeVisible();
  await expect(main(page)).toBeDisabled();
  await race.getByRole("button", { name: "Rifai tutto" }).click();
  await expect(choice(page, "Tutto")).toBeChecked();
  await main(page).click();
  await expect.poll(() => s.tables.plan_generations.length).toBe(1);
  expect(request(s).user_prompt).toContain('"passo_obiettivo": "4:30/km"');
  expect(request(s).user_prompt).toContain('"passo_obiettivo_rispetto_a_oggi": "6% più veloce della soglia attuale (4:46/km)"');
});

// ---------- Guida e riepilogo ----------

test("«Come si fa un piano»: dal menu e dalla pagina senza piano; chiusa, si torna dov'era", async ({ page }) => {
  const s = createState();
  await open(page, s, "?settimana=2026-10-12");
  const guide = page.getByRole("dialog", { name: "Come si fa un piano" });
  const menu = page.getByRole("button", { name: "Piano", exact: true });
  await fromMenu(page, "Come si fa un piano");
  await expect(guide.getByRole("heading", { level: 3 })).toHaveCount(7);
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  await expect(menu).toBeFocused();
  // «Indietro» chiude la guida, non la settimana.
  await fromMenu(page, "Come si fa un piano");
  await expect(guide).toBeVisible();
  await page.goBack();
  await expect(guide).toHaveCount(0);
  await expect(page).toHaveURL(/settimana=2026-10-12$/);

  Object.assign(s.tables, { workouts: [], training_plans: [], workout_sync: [] });
  await page.reload();
  const start = page.locator(".nx-start").getByRole("button", { name: "Come si fa un piano" });
  await start.click();
  await guide.getByRole("button", { name: "Chiudi" }).click();
  await expect(start).toBeFocused();
  await menu.click();
  const commands = page.locator(".nx-pop:popover-open").getByRole("button");
  await expect(commands.filter({ hasText: "Come si fa un piano" })).toHaveCount(1);
  await commands.filter({ hasText: "Genera il piano" }).click();
  await expect(page.getByRole("heading", { name: "Genera il piano" })).toBeVisible();
});

test("la settimana dice di quale piano è e quanta intensità prevede", async ({ page }) => {
  await open(page, createState(), "?settimana=2026-10-12");
  const info = page.locator(".nx-pop:popover-open");
  await page.getByRole("button", { name: "La fase" }).click();
  await expect(info).toContainText("Piano: Base autunnale.");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Come si legge la settimana" }).click();
  // Corsa 3 × 45 min e bici 1 h 05, con 20 minuti in Z5.
  await expect(info).toContainText("Intensità prevista: bassa 90%, alta 10%.");
});

// ---------- La seduta ----------

const openSession = (page: Page, s: MockState, monday: string, id: unknown) => open(page, s, `?settimana=${monday}&seduta=${id}`);

test("la seduta traduce le zone in watt e passo con la soglia di quel giorno, e conta i minuti in zona", async ({ page }) => {
  const s = createState();
  // Una rilevazione dopo la seduta del 13 non ne cambia i watt.
  profileOf(s).physiological_thresholds.cycling.thresholds_log.push({ date: "2026-10-20", source: "manual", ftp_watts: 260 });
  await openSession(page, s, "2026-10-12", of(s, "VO2max 5 × 4'").id);
  // FTP 230 e Coggan 7: Z2 e' 55-75%, Z5 105-120%.
  const parts = session(page).locator(".nx-parts li");
  await expect(parts.first()).toContainText("15 min Z2");
  await expect(parts.first()).toContainText("127–173 W");
  await expect(session(page).locator(".nx-parts")).toContainText("242–276 W");
  const zones = session(page).locator("details").filter({ hasText: "Minuti in zona" });
  await expect(zones).not.toHaveAttribute("open");
  await zones.locator("summary").click();
  await expect(zones.locator(".nx-session-facts")).toHaveText("Z5 e oltre: 20 min");
  await expect(zones.locator(".nx-zone-times li")).toHaveText([/Z1\s*30 min, 46%/, /Z2\s*15 min, 23%/, /Z5\s*20 min, 31%/]);
  await expect(zones).toContainText("FTP 230 W");
  await expect(zones).toContainText("rilevazione del 1 set 2026");
  await expect(session(page).locator("details").filter({ hasText: "Cronologia" })).not.toHaveAttribute("open");
  // Corsa, soglia 4:46/km e Friel 7: Z2 e' 77,5-87,7% della velocita' di soglia.
  await page.goto(`${PLAN}?settimana=2026-10-12&seduta=${of(s, "Corsa rigenerativa").id}`);
  await expect(session(page).locator("h2")).toContainText("Corsa rigenerativa");
  await expect(parts.first()).toContainText("6:09–5:26 /km");
});

test("una parte a distanza: i chilometri e i minuti stimati si dicono stimati", async ({ page }) => {
  const s = createState();
  // 2 km in Z2, poi 30 minuti in Z2: all'82,6% della velocita' di soglia.
  s.tables.workouts.push({ ...of(s, "Corsa rigenerativa"), id: "00000000-0000-4000-8000-000000000997", planned_date: "2026-10-17", title: "Fondo misto",
    structure: { version: 2, steps: [
      { kind: "step", role: "warmup", duration: { type: "distance", meters: 2000 }, target: { zone: 2 } },
      { kind: "step", role: "steady", duration: { type: "time", seconds: 1800 }, target: { zone: 2 } }
    ] } });
  await openSession(page, s, "2026-10-12", "00000000-0000-4000-8000-000000000997");
  await expect(session(page).locator(".nx-session-facts").first()).toContainText("42 min");
  await expect(session(page).locator(".nx-parts li").first()).toContainText("circa 12 min");
  const zones = session(page).locator("details").filter({ hasText: "Minuti in zona" });
  await zones.locator("summary").click();
  await expect(zones.locator(".nx-session-facts")).toContainText("circa 7,2 km");
  await expect(zones).toContainText("12 min stimati dai 2 km dal passo delle zone.");
  await expect(zones.locator(".nx-zone-times li")).toHaveText([/Z2\s*42 min, 100%/]);
});

const DONE_ID = "00000000-0000-4000-8000-000000000999";
/** «Corsa facile» di ieri, che Intervals.icu non ha visto svolta. */
function yesterday() {
  const s = createState();
  s.tables.workouts.push({ ...of(s, "Corsa rigenerativa"), id: DONE_ID, planned_date: "2026-10-09", title: "Corsa facile" });
  onCalendar(s, DONE_ID, 777);
  return s;
}
const saved = (s: MockState) => s.tables.workouts.find((w) => w.id === DONE_ID) as Any;
const form = (page: Page) => page.getByRole("form");
const effort = (page: Page, n: number) => form(page).getByRole("radio", { name: new RegExp(`^${n},`) });

test("«Segna come svolta» vuole l'RPE e registra l'attività; «Non l'ha svolta» la toglie", async ({ page }) => {
  const s = yesterday();
  await openSession(page, s, "2026-10-05", DONE_ID);
  await session(page).getByRole("button", { name: "Segna come svolta" }).click();
  const submit = form(page).getByRole("button", { name: "Segna come svolta" });
  await expect(form(page).getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(submit).toBeDisabled();
  await effort(page, 7).check({ force: true });
  await expect(form(page).locator(".nx-effort-word")).toContainText("Molto difficile");
  await expect(form(page).locator(".nx-effort-word")).toContainText("una parola alla volta, volevi che finisse");
  await submit.click();
  await expect(page.getByText("Seduta segnata come svolta e registrata su Intervals.icu.")).toBeVisible();
  await expect(session(page)).toContainText("RPE 7");
  await expect(session(page)).toContainText(/Segnata a mano, registrata su Intervals\.icu, carico \d+\./);
  expect(saved(s)).toMatchObject({ completion_source: "manual", activity_rpe: 7 });
  expect(s.manualActivityCalls).toEqual([{ workout_id: DONE_ID, op: "create" }]);

  await session(page).getByRole("button", { name: "Non l'ha svolta" }).click();
  await expect(session(page).getByRole("button", { name: "Segna come svolta" })).toBeVisible();
  expect(s.manualActivityCalls.at(-1)).toEqual({ workout_id: DONE_ID, op: "delete" });
  expect(saved(s)).toMatchObject({ completed_at: null, activity_rpe: null, completed_activity_id: null });
});

test("se Intervals.icu non registra l'attività la seduta resta svolta, e si riprova con lo stesso RPE", async ({ page }) => {
  const s = yesterday();
  s.manualActivityError = "Intervals.icu ha risposto 503.";
  await openSession(page, s, "2026-10-05", DONE_ID);
  await session(page).getByRole("button", { name: "Segna come svolta" }).click();
  await effort(page, 5).check({ force: true });
  await form(page).getByRole("button", { name: "Segna come svolta" }).click();
  await expect(page.getByText("Seduta segnata come svolta, ma non registrata su Intervals.icu: Intervals.icu ha risposto 503.")).toBeVisible();
  await expect(session(page)).toContainText("Segnata a mano: il grafico del carico non la conta.");
  expect(saved(s)).toMatchObject({ completion_source: "manual", activity_rpe: 5 });

  s.manualActivityError = null;
  await session(page).getByRole("button", { name: "Registrala su Intervals.icu" }).click();
  await expect(effort(page, 5)).toBeChecked();
  await form(page).getByRole("button", { name: "Registra", exact: true }).click();
  await expect(page.getByText("Seduta registrata su Intervals.icu.")).toBeVisible();
  await expect(session(page)).toContainText(/Segnata a mano, registrata su Intervals\.icu, carico \d+\./);
});

test("«Aggiungi RPE» a una seduta riconosciuta: se non si salva si riprova, e la scala si copia per l'atleta", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const s = createState();
  const id = withoutRpe(s);
  s.rpeError = "RPE non salvato: Intervals.icu ha risposto 503.";
  await openSession(page, s, "2026-10-05", id);
  const add = session(page).getByRole("button", { name: "Aggiungi RPE a Corsa facile" });
  const save = form(page).getByRole("button", { name: "Salva su Intervals.icu" });
  await add.click();
  // Copiare la spiegazione non sceglie un valore.
  await form(page).getByRole("button", { name: "Copia la spiegazione per l'atleta" }).click();
  await expect(form(page).getByRole("status").filter({ hasText: "Copiata" })).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain("5-6 Difficile: poche parole alla volta, dovevi concentrarti");
  expect(text).toContain("Vota sull'orologio appena finisci, prima di salvare");
  await expect(save).toBeDisabled();
  // Esc chiude solo la domanda, non la seduta.
  await page.keyboard.press("Escape");
  await expect(form(page)).toHaveCount(0);
  await expect(add).toBeFocused();
  expect(s.rpeCalls).toEqual([]);

  await add.click();
  await effort(page, 4).check({ force: true });
  await save.click();
  await expect(page.getByText("RPE non salvato: Intervals.icu ha risposto 503.")).toBeVisible();
  s.rpeError = null;
  await expect(add).toBeFocused();
  await add.click();
  await effort(page, 4).check({ force: true });
  await save.click();
  await expect(page.getByText("RPE 4 salvato su Intervals.icu.")).toBeVisible();
  await expect(session(page)).toContainText("102% del prescritto, RPE 4");
  await expect(add).toHaveCount(0);
  // Il pulsante non c'e' piu': chi usa la tastiera riparte dal titolo della seduta, non dall'inizio della pagina.
  await expect(session(page).getByRole("heading", { name: "Corsa facile" })).toBeFocused();
  expect(s.rpeCalls).toEqual([{ workout_id: id, rpe: 4 }, { workout_id: id, rpe: 4 }]);
});

test("«Cambia attività»: il coach sceglie quelle della seduta, le toglie tutte e torna all'automatico", async ({ page }) => {
  const s = yesterday();
  const run = (id: string, time: string, minutes: number, extra = {}) => ({
    id, type: "Run", source: "GARMIN_CONNECT", name: `Corsa ${id}`, start_date_local: `2026-10-09T${time}:00`, start_date: `2026-10-09T${time}:00Z`,
    moving_time: minutes * 60, distance: minutes * 200, icu_training_load: minutes, icu_rpe: 3, ...extra
  });
  // Un avvio per sbaglio abbinato all'evento su Intervals.icu, poi la corsa vera e il defaticamento.
  s.activities = [run("falsa", "08:00", 4, { paired_event_id: 777 }), run("vera", "09:00", 40, { icu_rpe: 7 }), run("fine", "09:41", 5)];
  await openSession(page, s, "2026-10-05", DONE_ID);
  await expect.poll(() => saved(s).completed_activity_id).toBe("falsa");

  await session(page).getByRole("button", { name: "Cambia attività" }).click();
  const at = (time: string) => dialog(page).getByRole("checkbox", { name: new RegExp(time) });
  const save = dialog(page).getByRole("button", { name: "Salva" });
  const automatic = dialog(page).getByRole("button", { name: "Torna all'automatico" });
  await expect(dialog(page).getByRole("checkbox")).toHaveCount(3);
  await expect(at("08:00")).toBeChecked();
  await expect(save).toBeDisabled();
  await expect(automatic).toHaveCount(0);
  await at("08:00").uncheck({ force: true });
  await at("09:00").check({ force: true });
  await at("09:41").check({ force: true });
  await expect(dialog(page)).toContainText("Totale 45 min, 9 km su 45 min previsti.");
  await save.click();
  await expect(session(page)).toContainText("2 attività scelte da te");
  expect(saved(s)).toMatchObject({ completed_activity_id: "vera", completion_outcome: "completed", activity_minutes: 45, activity_rpe: 7, activity_choice: { included: ["vera", "fine"], excluded: ["falsa"] } });
  const history = session(page).locator("details").filter({ hasText: "Cronologia" });
  await history.locator("summary").click();
  const events = history.locator(".nx-history li");
  await expect(events.first()).toContainText("Attività scelte dal coach: 2 attività, 45 min (prima 4 min)");

  // Nessuna attivita': la seduta non risulta svolta e, rileggendo Intervals.icu, le escluse non tornano.
  await session(page).getByRole("button", { name: "Cambia attività" }).click();
  await at("09:00").uncheck({ force: true });
  await at("09:41").uncheck({ force: true });
  await save.click();
  await expect(session(page).getByRole("button", { name: "Segna come svolta" })).toBeVisible();
  await expect(events.first()).toContainText("Nessuna attività, scelta dal coach (prima 2 attività, 45 min)");
  const reread = page.waitForResponse((r) => r.url().includes("intervals.icu") && r.url().includes("/activities"));
  await page.reload();
  await reread;
  await expect(session(page).getByRole("button", { name: "Segna come svolta" })).toBeVisible();
  expect(saved(s).completed_at).toBeNull();

  await session(page).getByRole("button", { name: "Scegli l'attività" }).click();
  await automatic.click();
  await expect(session(page).getByRole("button", { name: "Cambia attività" })).toBeVisible();
  expect(saved(s)).toMatchObject({ completed_activity_id: "falsa", activity_choice: null });
});
