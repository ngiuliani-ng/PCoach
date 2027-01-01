// Gare sul calendario e invio all'orologio (ADR 0099): dopo «Salva» il riepilogo con le sedute vicine, le gare scritte
// dall'atleta, la Settimana, Squadra, e che cosa si dice dell'orologio.
import { expect, test, type Page } from "@playwright/test";
import { raceHash } from "../../supabase/functions/_shared/workouts/raceEvent.ts";
import { ATHLETE_ID, createState, installMockBackend, type MockState } from "./mockBackend";

test.describe.configure({ mode: "parallel" });
type Any = Record<string, any>;
const SHEET = `./#/atleta/${ATHLETE_ID}/profilo`;
const RACE = { id: "g1", name: "Dieci in città", date: "2026-11-15", discipline: "running", distance_or_duration: "10 km", priority: "B", target_result: "40:00" };
const races = (s: MockState) => (s.tables.athletes[0].data as Any).goals.target_events as Any[];
const CHECK = (over: Any = {}): Any => ({ athlete_id: ATHLETE_ID, checked_at: "2026-10-10T08:20:00Z", key_status: "valid", zone_problems: [], threshold_problems: [], absences_found: [], absences_ignored: [], races_found: [], races_ignored: [], watch: null, watch_ok: false, push_problems: [], ...over });
const FOUND = { id: 77, name: "La mia gara", date: "2026-11-14", priority: "C", discipline: "running", distance: "" };
/** Gia' sul calendario, com'era prima. */
const SENT = (over: Any = {}): Any => ({ athlete_id: ATHLETE_ID, race_id: "g1", name: RACE.name, race_date: RACE.date, remote_event_id: 950, remote_hash: "vecchia", sync_state: "synced", last_error: null, adopted: false, ...over });
async function start(page: Page, url = SHEET, o: { races?: Any[]; rows?: Any[]; check?: Any } = {}) {
  const state = createState();
  (state.tables.athletes[0].data as Any).goals.target_events = o.races ?? [];
  state.tables.race_events = o.rows ?? [];
  state.tables.athlete_checks = [CHECK(o.check)];
  await installMockBackend(page, state);
  await page.goto(url);
  return state;
}
const dialog = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string | RegExp) => dialog(page).getByRole("button", { name });
const save = (page: Page) => page.getByRole("button", { name: "Salva", exact: true }).click();
const finished = (page: Page) => expect(dialog(page).locator("footer").getByRole("button", { name: "Chiudi" })).toBeVisible();
const row = (page: Page, name: string) => page.locator(".nx-races > button", { hasText: name });

test("una gara nuova: salvata, si vede dove va, e le sedute vicine si tolgono solo se lo si sceglie", async ({ page }) => {
  const s = await start(page);
  await page.getByRole("button", { name: "Aggiungi una gara" }).click();
  await page.getByLabel("Nome").fill("Dieci in città");
  await page.getByLabel("Data").fill("2026-10-16");
  await save(page);
  await expect(dialog(page).getByRole("heading", { name: "Una gara per Giulia" })).toBeFocused();
  await expect(dialog(page)).toContainText("Dieci in città ven 16 ott");
  const tempo = dialog(page).getByRole("checkbox", { name: "Togli Tempo" });
  await expect(tempo).not.toBeChecked();
  await tempo.check({ force: true });
  await button(page, "Invia").click();
  await finished(page);
  expect(races(s)[0].id).toBeTruthy();
  expect(s.raceApplyCalls).toEqual([races(s)[0].id]);
  expect((s.tables.workouts as Any[]).find((w) => w.title === "Tempo")).toMatchObject({ status: "cancelled" });
  await button(page, "Chiudi").last().click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(row(page, "Dieci in città")).not.toContainText("da inviare");
});

test("«Non ora»: resta da inviare, e si manda dalla gara", async ({ page }) => {
  const s = await start(page, SHEET, { races: [RACE], rows: [SENT()] });
  await expect(row(page, RACE.name)).toContainText("da aggiornare sul calendario");
  await row(page, RACE.name).click();
  await page.getByLabel("Data").fill("2026-11-22");
  await save(page);
  await expect(dialog(page)).toContainText("dom 15 nov");
  await expect(dialog(page)).toContainText("dom 22 nov");
  await button(page, "Non ora").click();
  expect(s.raceApplyCalls).toEqual([]);
  await expect(page.getByText("Sul suo calendario è diversa.")).toBeVisible();
  await page.getByRole("button", { name: "Invia", exact: true }).click();
  await button(page, "Invia").click();
  await finished(page);
  expect(s.tables.race_events[0]).toMatchObject({ remote_event_id: 950, race_date: "2026-11-22" });
  await expect(dialog(page).getByText("Calendario aggiornato")).toBeVisible();
});

test("l'obiettivo non va sul calendario: salvarlo non apre niente", async ({ page }) => {
  const s = await start(page, `${SHEET}?parte=gara-0`, { races: [RACE] });
  await page.getByLabel("Obiettivo", { exact: true }).fill("39:30");
  await save(page);
  await expect(page.getByText("Scheda salvata.")).toBeVisible();
  await page.waitForTimeout(300);
  await expect(dialog(page)).toHaveCount(0);
  expect(races(s)[0]).toMatchObject({ target_result: "39:30", id: "g1" });
});

test("tolta dalla scheda: si toglie anche dal calendario, se la si manda", async ({ page }) => {
  const s = await start(page, `${SHEET}?parte=gara-0`, { races: [RACE], rows: [SENT()] });
  // Con un tocco non sparisce: prima lo chiede.
  const ask = page.getByRole("alertdialog");
  await page.getByRole("button", { name: "Togli la gara" }).click();
  await expect(ask).toContainText(`Togliere «${RACE.name}» dalla scheda?`);
  await ask.getByRole("button", { name: "Mantieni" }).click();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue(RACE.name);
  await expect(page.getByRole("button", { name: "Salva", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Togli la gara" }).click();
  await ask.getByRole("button", { name: "Togli la gara" }).click();
  await save(page);
  await expect(dialog(page).getByRole("heading", { name: "Togli la gara dal calendario di Giulia" })).toBeVisible();
  await button(page, "Non ora").click();
  await page.getByRole("button", { name: "1 da togliere dal calendario" }).click();
  await button(page, "Togli").click();
  await finished(page);
  expect(s.tables.race_events).toEqual([]);
});

test("non arrivata: lo dicono la finestra, la Scheda e Squadra", async ({ page }) => {
  const s = await start(page, `${SHEET}?parte=gara-0`, { races: [RACE] });
  s.raceApplyError = { error: "Intervals.icu non ha risposto." };
  await page.getByRole("button", { name: "Invia", exact: true }).click();
  await button(page, "Invia").click();
  await expect(dialog(page).getByRole("heading", { name: "Gara non partita" })).toBeVisible();
  await expect(dialog(page)).toContainText("Intervals.icu non ha risposto.");
  await dialog(page).locator("footer").getByRole("button", { name: "Chiudi" }).click();
  await expect(row(page, RACE.name)).toContainText("non arrivata sul calendario");
  await page.goto("./#/squadra");
  await page.getByRole("button", { name: "Giulia Ferri: tutte le cose da fare" }).click();
  await expect(page.getByText("Una gara non arrivata sul calendario")).toBeVisible();
  s.raceApplyError = null;
  await page.getByRole("link", { name: /Una gara non arrivata/ }).click();
  await button(page, "Invia").click();
  await finished(page);
  expect(s.raceApplyCalls).toEqual(["g1", "g1"]);
});

test("solo sul suo calendario: è la stessa, e il giorno lo decide il coach", async ({ page }) => {
  const s = await start(page, SHEET, { races: [RACE], check: { races_found: [FOUND] } });
  await page.getByRole("button", { name: "1 solo sul suo calendario" }).click();
  await expect(page.getByText("È la stessa di «Dieci in città», dom 15 nov?")).toBeVisible();
  await page.getByRole("button", { name: "Sì, è la stessa" }).click();
  await expect(page.getByRole("button", { name: "1 solo sul suo calendario" })).toHaveCount(0);
  await save(page);
  await expect(dialog(page)).toContainText("sab 14 nov");
  await expect(dialog(page)).toContainText("dom 15 nov");
  await button(page, "Invia").click();
  await finished(page);
  expect(races(s)[0].intervals_event_id).toBe(77);
  expect(s.tables.race_events[0]).toMatchObject({ remote_event_id: 77, adopted: true });
});

test("solo sul suo calendario: aggiunta com'è non manda niente; ignorata non torna", async ({ page }) => {
  const s = await start(page, `${SHEET}?parte=calendario`, { check: { races_found: [FOUND, { ...FOUND, id: 78, name: "Campestre", date: "2026-12-06" }] } });
  await page.getByRole("button", { name: "Ignora" }).last().click();
  await expect(page.getByText("Campestre")).toHaveCount(0);
  expect(s.tables.athlete_checks[0]).toMatchObject({ races_ignored: [78] });
  await page.getByRole("button", { name: "Aggiungi", exact: true }).click();
  await expect(page.getByLabel("Nome")).toHaveValue("La mia gara");
  await save(page);
  await expect(page.getByText("Scheda salvata.")).toBeVisible();
  await expect.poll(() => s.tables.race_events.length).toBe(1);
  await expect(dialog(page)).toHaveCount(0);
  await expect(row(page, "La mia gara")).not.toContainText("da inviare");
  expect(s.raceApplyCalls).toEqual([]);
});

const MOVED = { id: 950, name: RACE.name, date: "2026-11-21", priority: "B", discipline: "running", distance: "", race: "g1" };
/** Cio' che PCoach ha inviato, uguale alla scheda. */
const EVEN = SENT({ remote_hash: raceHash(RACE) });

test("l'atleta l'ha spostata: si usa il suo giorno, senza scrivere niente sul suo calendario", async ({ page }) => {
  const s = await start(page, SHEET, { races: [RACE], rows: [EVEN], check: { races_found: [MOVED] } });
  await page.getByRole("button", { name: "1 cambiata sul suo calendario" }).click();
  await expect(page.getByText("Sul suo calendario ha cambiato giorno.")).toBeVisible();
  await page.getByRole("button", { name: "Usa sab 21 nov" }).click();
  await expect(page.getByLabel("Data")).toHaveValue("2026-11-21");
  await save(page);
  await expect.poll(() => s.tables.race_events[0].race_date).toBe("2026-11-21");
  await page.waitForTimeout(300);
  await expect(dialog(page)).toHaveCount(0);
  await expect(row(page, RACE.name)).not.toContainText("calendario");
  await expect(page.getByRole("button", { name: /cambiata sul suo calendario/ })).toHaveCount(0);
  expect(s.raceApplyCalls).toEqual([]);
});

test("l'atleta l'ha spostata: il coach rimette il suo giorno, dopo averlo visto", async ({ page }) => {
  const s = await start(page, `${SHEET}?parte=calendario`, { races: [RACE], rows: [EVEN], check: { races_found: [MOVED] } });
  await page.getByRole("button", { name: "Rimetti dom 15 nov" }).click();
  await expect(dialog(page)).toContainText("sab 21 nov");
  await expect(dialog(page)).toContainText("dom 15 nov");
  await button(page, "Invia").click();
  await finished(page);
  expect(s.raceApplyCalls).toEqual(["g1"]);
  expect(s.tables.athlete_checks[0].races_found).toEqual([]);
});

test("l'atleta l'ha tolta: si toglie anche qui, o si rimette", async ({ page }) => {
  const s = await start(page, "./#/squadra", { races: [RACE, { ...RACE, id: "g2", name: "Cross", date: "2026-12-06" }], rows: [EVEN, SENT({ race_id: "g2", name: "Cross", race_date: "2026-12-06", remote_event_id: 951, remote_hash: raceHash({ ...RACE, name: "Cross", date: "2026-12-06" }) })],
    check: { races_found: [{ ...MOVED, date: RACE.date, gone: true }, { ...MOVED, id: 951, race: "g2", name: "Cross", date: "2026-12-06", gone: true }] } });
  await page.getByRole("button", { name: "Giulia Ferri: tutte le cose da fare" }).click();
  await page.getByRole("link", { name: /Una gara che non c'è più sul suo calendario/ }).first().click();
  await expect(page.getByText("Non c'è più sul suo calendario.")).toHaveCount(2);
  await page.getByRole("button", { name: "Togli la gara" }).first().click();
  await expect(page.getByText("Non c'è più sul suo calendario.")).toHaveCount(1);
  await save(page);
  await expect(page.getByText("Scheda salvata.")).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  expect(races(s).map((r) => r.id)).toEqual(["g2"]);
  await page.getByRole("button", { name: "Rimettila" }).click();
  await button(page, "Invia").click();
  await finished(page);
  expect(s.raceApplyCalls).toEqual(["g2"]);
  expect(s.tables.race_events).toMatchObject([{ race_id: "g2", sync_state: "synced" }]);
});

test("spostata dopo un'altra: resta aperta la stessa gara", async ({ page }) => {
  await start(page, `${SHEET}?parte=gara-0`, { races: [RACE, { ...RACE, id: "g2", name: "Cross", date: "2026-12-06" }] });
  await page.getByLabel("Data").fill("2026-12-13");
  await save(page);
  await expect(dialog(page)).toContainText("Dieci in città");
  await button(page, "Non ora").click();
  await expect(page).toHaveURL(/parte=gara-1/);
  await expect(page.getByLabel("Nome")).toHaveValue("Dieci in città");
});

test("una seduta vicina non si toglie: riprovando vanno via tutte dal calendario", async ({ page }) => {
  const s = await start(page, `${SHEET}?parte=gara-0`, { races: [{ ...RACE, date: "2026-10-16" }] });
  const near = (s.tables.workouts as Any[]).filter((w) => ["Tempo", "Lungo"].includes(w.title));
  near[1].planned_date = "2026-10-16";
  for (const w of near) {
    w.status = "approved";
    s.tables.workout_sync = [...s.tables.workout_sync.filter((x) => x.workout_id !== w.id), { ...(s.tables.workout_sync[0] as Any), workout_id: w.id, athlete_id: ATHLETE_ID, external_id: `pcoach:${w.id}`, remote_event_id: 700 + near.indexOf(w), state: "synced", synced_revision: w.revision, synced_date: w.planned_date, pending_delete: false }];
  }
  await page.reload();
  let broken = true;
  await page.route(new RegExp(`/rest/v1/workouts\\?.*${near[1].id}`), async (route) => {
    if (broken && route.request().method() === "PATCH") { broken = false; return route.fulfill({ status: 500, contentType: "application/json", body: "{}" }); }
    return route.fallback();
  });
  await page.getByRole("button", { name: "Invia", exact: true }).click();
  for (const w of near) await dialog(page).getByRole("checkbox", { name: `Togli ${w.title}` }).check({ force: true });
  await button(page, "Invia").click();
  await expect(dialog(page)).toContainText("La gara non è partita.");
  await button(page, "Invia").click();
  await finished(page);
  expect(near.map((w) => w.status)).toEqual(["cancelled", "cancelled"]);
  expect(s.applyCalls.filter((c: Any) => c.op === "delete").map((c: Any) => c.workout_id).sort()).toEqual(near.map((w) => w.id).sort());
});

test("salvata uscendo dalla Scheda: una gara presa com'è non risulta da inviare", async ({ page }) => {
  const s = await start(page, `${SHEET}?parte=calendario`, { check: { races_found: [FOUND] } });
  await page.getByRole("button", { name: "Aggiungi", exact: true }).click();
  await expect(page.getByLabel("Nome")).toHaveValue("La mia gara");
  await page.goto("./#/squadra");
  await page.getByRole("button", { name: "Salva e continua" }).click();
  await expect.poll(() => s.tables.race_events.length).toBe(1);
  expect(s.tables.race_events[0]).toMatchObject({ remote_event_id: 77, adopted: true, remote_hash: JSON.stringify(["2026-11-14", "RACE_C"]) });
});

test("nella sua settimana la gara parte con le sedute", async ({ page }) => {
  const s = await start(page, `./#/atleta/${ATHLETE_ID}/piano?settimana=2026-11-09`, { races: [RACE] });
  await page.locator("#shell-actions").getByRole("button", { name: "Invia" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Una gara per Giulia" })).toBeVisible();
  await expect(dialog(page)).toContainText("Dieci in città, dom 15 nov");
  await page.waitForTimeout(450);
  await button(page, "Conferma e invia").click();
  await finished(page);
  expect(s.raceApplyCalls).toEqual(["g1"]);
});

test("orologio: acceso, spento e «Va bene così», una seduta non arrivata", async ({ page }) => {
  const s = await start(page, `${SHEET}?parte=intervals`, { check: { watch: { state: "off", service: "Garmin" } } });
  await expect(page.locator(".nx-facts").getByText("invio all'orologio spento")).toBeAttached();
  await expect(page.getByText("L'invio lo accende l'atleta su Intervals.icu, nelle impostazioni di Garmin.")).toBeVisible();
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-12&dialogo=sincronizza`);
  await expect(dialog(page).getByText("Invio all'orologio spento")).toBeVisible();
  await button(page, "Va bene così").click();
  await expect(dialog(page).getByText("Invio all'orologio spento")).toHaveCount(0);
  expect(s.tables.athlete_checks[0]).toMatchObject({ watch_ok: true, watch: { state: "off" } });
});

test("orologio: una seduta che Intervals.icu non è riuscito a passare", async ({ page }) => {
  await start(page, `./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-12`, { check: { watch: { state: "on", service: "Garmin" }, push_problems: [{ event_id: 501, service: "Garmin", message: "Workout too long" }] } });
  await page.getByRole("button", { name: /Tempo/ }).first().click();
  await expect(page.getByText("Non arrivata a Garmin.")).toBeVisible();
});

test("vasca: scelta nella Scheda, le sedute che non finiscono a bordo tornano da verificare", async ({ page }) => {
  const s = await start(page, `${SHEET}?parte=soglia-swimming`);
  const pool = () => (s.tables.athletes[0].data as Any).physiological_thresholds.swimming?.pool_length_m;
  await expect(page.getByRole("radio", { name: "Tutte e due" })).toBeChecked();
  await page.getByRole("radio", { name: "25 m" }).check({ force: true });
  await save(page);
  await expect(page.getByText("Scheda salvata.")).toBeVisible();
  expect(pool()).toBe(25);
  const tempo = (s.tables.workouts as Any[]).find((w) => w.title === "Tempo")!;
  Object.assign(tempo, { discipline: "swimming", structure: { steps: [{ kind: "step", role: "steady", duration: { type: "distance", meters: 75 }, target: { zone: 2 } }] } });
  await page.reload();
  await page.getByRole("radio", { name: "50 m" }).check({ force: true });
  await save(page);
  await expect(page.getByText("Una seduta di nuoto non va nella sua vasca: è da verificare.")).toBeVisible();
  expect(tempo.needs_review).toBe("75 m non va in una vasca da 50 m.");
});
