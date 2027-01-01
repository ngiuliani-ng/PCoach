// Assenze, limiti e rientro (ADR 0097): le date, «Che cosa cambia» seduta per seduta, l'invio con il riepilogo di sempre, la
// Scheda e Squadra.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, type MockState } from "./mockBackend";
import { planState } from "./planState";
import { onMonday, seasonState } from "./seasonState";

test.describe.configure({ mode: "parallel" });
type Any = Record<string, any>;
const WEEK = `./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-12`;
const PART = `./#/atleta/${ATHLETE_ID}/profilo?parte=assenze`;
async function start(page: Page, url = WEEK, change?: (s: MockState) => void) {
  const state = createState();
  change?.(state);
  await installMockBackend(page, state);
  await page.goto(url);
  return state;
}
const dialog = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string | RegExp) => dialog(page).getByRole("button", { name });
async function days(page: Page, from: string, to: string) {
  await dialog(page).getByLabel("Dal").fill(from);
  await dialog(page).getByLabel("Al", { exact: true }).fill(to);
}
const rows = (s: MockState) => s.tables.athlete_absences as Any[];
const byTitle = (s: MockState, title: string) => (s.tables.workouts as Any[]).find((w) => w.title === title)!;
const ROW = (over: Any = {}): Any => ({
  id: "a0000000-0000-4000-8000-000000000001", athlete_id: ATHLETE_ID, kind: "away", start_date: "2026-10-12", end_date: "2026-10-15", max_minutes: null,
  remote_event_id: null, remote_hash: null, sync_state: "pending", last_error: null, adopted: false, pending_delete: false, return_checked_at: null, ...over
});
/** L'invio e' finito: resta solo «Chiudi», in fondo. */
const finished = (page: Page) => expect(dialog(page).locator("footer").getByRole("button", { name: "Chiudi" })).toBeVisible();
const settle = (page: Page) => page.waitForTimeout(450);

test("un'assenza toglie le sedute di quei giorni, e una sola conferma le manda", async ({ page }) => {
  const s = await start(page);
  await page.getByRole("button", { name: "Aggiungi assenza" }).click();
  await days(page, "2026-10-12", "2026-10-15");
  await button(page, "Rivedi").click();
  await expect(dialog(page).getByRole("heading", { name: "Che cosa cambia" })).toBeFocused();
  await expect(dialog(page).getByText("Giulia è assente, 12–15 ott")).toBeVisible();
  await expect(dialog(page).getByLabel("Tempo, gio 15")).toHaveValue("remove");
  await button(page, "Conferma e invia").click();
  await expect(dialog(page).getByText("Assente, 12–15 ott")).toBeVisible();
  await button(page, "Chiudi").last().click();
  expect(rows(s)[0]).toMatchObject({ kind: "away", start_date: "2026-10-12", end_date: "2026-10-15", max_minutes: null, pending_delete: false });
  expect(s.absenceApplyCalls).toHaveLength(1);
  expect(byTitle(s, "Tempo")).toMatchObject({ status: "cancelled", absence_id: rows(s)[0].id });
  await expect(page.getByRole("button", { name: "Assente" })).toHaveCount(4);
  await expect(page.getByText("4 giorni assente")).toBeVisible();
});

test("ogni seduta ha la sua scelta: spostata, tenuta, e il totale segue", async ({ page }) => {
  const s = await start(page);
  await page.getByRole("button", { name: "Aggiungi assenza" }).click();
  await days(page, "2026-10-14", "2026-10-15");
  await button(page, "Rivedi").click();
  await expect(dialog(page).locator(".nx-total")).toContainText("2 h 35");
  await dialog(page).getByLabel("Tempo, gio 15").selectOption({ label: "Sposta a sab 17" });
  await expect(dialog(page).locator(".nx-total")).toHaveCount(0);
  await button(page, "Conferma e invia").click();
  await finished(page);
  expect(byTitle(s, "Tempo")).toMatchObject({ status: "approved", planned_date: "2026-10-17", absence_id: null });
});

test("con poco tempo la seduta si accorcia ai minuti di quel giorno", async ({ page }) => {
  const s = await start(page);
  await page.getByRole("button", { name: "Aggiungi assenza" }).click();
  await days(page, "2026-10-15", "2026-10-15");
  await dialog(page).getByRole("radio", { name: "Poco" }).check({ force: true });
  await dialog(page).getByLabel(/Minuti al giorno/).fill("5");
  await button(page, "Rivedi").click();
  await expect(dialog(page).getByText("Da 10 a 600 minuti.")).toBeVisible();
  await dialog(page).getByLabel(/Minuti al giorno/).fill("30");
  await button(page, "Rivedi").click();
  await expect(dialog(page).getByText("Al massimo 30 min al giorno, 15 ott")).toBeVisible();
  await button(page, "Conferma e invia").click();
  await finished(page);
  // Un giorno solo resta in PCoach: sul calendario cambia la seduta, non c'e' un'assenza.
  expect(s.absenceApplyCalls).toHaveLength(0);
  expect(byTitle(s, "Tempo").status).toBe("approved");
  await expect(page.getByRole("button", { name: "Al massimo 30 min" })).toBeVisible();
});

test("tolta l'assenza, le sedute si rimettono e vanno di nuovo sul calendario", async ({ page }) => {
  const s = await start(page, WEEK, (x) => {
    (x.tables as Any).athlete_absences = [ROW({ remote_event_id: 900, remote_hash: JSON.stringify(["2026-10-12", "2026-10-15", null]), sync_state: "synced" })];
    Object.assign(byTitle(x, "Tempo"), { status: "cancelled", absence_id: ROW().id });
  });
  await page.getByRole("button", { name: "Assente" }).first().click();
  await button(page, "Togli l'assenza").click();
  await expect(dialog(page).getByText("Via anche dal calendario")).toBeVisible();
  await expect(dialog(page).getByLabel("Tempo, gio 15")).toHaveValue("restore");
  await button(page, "Conferma e invia").click();
  await finished(page);
  expect(byTitle(s, "Tempo")).toMatchObject({ status: "approved", absence_id: null });
  expect(rows(s)).toHaveLength(0);
  expect(s.absenceApplyCalls).toHaveLength(1);
});

test("se l'assenza non parte lo dice, e si riprova", async ({ page }) => {
  const s = await start(page);
  s.absenceApplyError = "Intervals.icu non risponde: riprova fra poco.";
  await page.getByRole("button", { name: "Aggiungi assenza" }).click();
  await days(page, "2026-10-14", "2026-10-15");
  await button(page, "Rivedi").click();
  await button(page, "Conferma e invia").click();
  await expect(dialog(page).getByText("Intervals.icu non risponde: riprova fra poco.")).toBeVisible();
  s.absenceApplyError = null;
  await button(page, /Riprova/).click();
  await expect(dialog(page).locator(".nx-away-lines").getByText("Fatto")).toBeVisible();
  expect(s.absenceApplyCalls).toHaveLength(2);
});

test("le date sbagliate e un doppione si dicono sul campo", async ({ page }) => {
  await start(page, WEEK, (x) => { (x.tables as Any).athlete_absences = [ROW({ start_date: "2026-10-20", end_date: "2026-10-22" })]; });
  await page.getByRole("button", { name: "Aggiungi assenza" }).click();
  await days(page, "2026-10-21", "2026-10-23");
  await button(page, "Rivedi").click();
  await expect(dialog(page).getByText("C'è già: 20–22 ott.")).toBeVisible();
  await dialog(page).getByLabel("Al", { exact: true }).fill("2026-10-10");
  await button(page, "Rivedi").click();
  await expect(dialog(page).getByText("Viene prima di «Dal».")).toBeVisible();
});

test("un limite su una parte dello sport elenca le sedute da guardare e non ne cambia nessuna", async ({ page }) => {
  const s = await start(page, PART);
  await page.getByRole("button", { name: "Aggiungi limite" }).click();
  await button(page, "Rivedi").click();
  await expect(dialog(page).getByText("Serve una scadenza.")).toBeVisible();
  await expect(dialog(page).getByText("Scrivi che cosa evitare.")).toBeVisible();
  await dialog(page).getByRole("checkbox", { name: "Corsa" }).check({ force: true });
  await dialog(page).getByLabel("Che cosa evitare", { exact: true }).fill("salite ripide");
  await dialog(page).getByLabel("Al", { exact: true }).fill("2026-10-31");
  await button(page, "Rivedi").click();
  await expect(dialog(page).getByText("Corsa: evita salite ripide, 10–31 ott")).toBeVisible();
  await expect(dialog(page).getByText("3 sedute da guardare")).toBeVisible();
  await button(page, "Conferma").click();
  await expect(page.locator(".nx-off-list").getByText("Corsa: evita salite ripide")).toBeVisible();
  await expect(page.locator(".nx-week-list").getByText("fino al 31 ott")).toBeAttached();
  expect((s.tables as Any).athlete_limits).toHaveLength(1);
  expect(byTitle(s, "Tempo").status).toBe("approved");
});

test("un'assenza scritta dall'atleta sul calendario si aggiunge o si ignora", async ({ page }) => {
  const found = [{ id: 77, kind: "away", start_date: "2026-10-14", end_date: "2026-10-15" }, { id: 78, kind: "away", start_date: "2026-11-20", end_date: "2026-11-22" }];
  const s = await start(page, "./#/squadra", (x) => { (x.tables as Any).athlete_checks = [{ athlete_id: ATHLETE_ID, checked_at: "2026-10-10T08:20:00Z", key_status: "valid", zone_problems: [], threshold_problems: [], absences_found: found, absences_ignored: [] }]; });
  await page.getByRole("button", { name: /Giulia Ferri: tutte/ }).click();
  await page.getByRole("link", { name: /Assente sul suo calendario, 14–15 ott/ }).click();
  await expect(page.getByText("Sul suo calendario: assente, 20–22 nov")).toBeVisible();
  await page.locator(".nx-alert", { hasText: "20–22 nov" }).getByRole("button", { name: "Ignora" }).click();
  await expect(page.getByText("Sul suo calendario: assente, 20–22 nov")).toBeHidden();
  await page.getByRole("button", { name: "Aggiungi", exact: true }).click();
  await button(page, "Rivedi").click();
  await button(page, "Conferma e invia").click();
  await finished(page);
  expect(rows(s)[0]).toMatchObject({ remote_event_id: 77, adopted: true });
});

test("il rientro si conferma da Squadra: la qualità dei primi giorni si propone facile", async ({ page }) => {
  const s = await start(page, "./#/squadra", (x) => { (x.tables as Any).athlete_absences = [ROW({ kind: "illness", start_date: "2026-10-07", end_date: "2026-10-11", remote_event_id: 900, remote_hash: JSON.stringify(["2026-10-07", "2026-10-11", null]), sync_state: "synced" })]; });
  await expect(page.getByText("torna lun 12")).toBeVisible();
  await page.getByRole("button", { name: /Giulia Ferri: tutte/ }).click();
  await page.getByRole("link", { name: /Rientro lun 12/ }).click();
  await page.getByText("Rientra lunedì 12?").getByRole("button", { name: "Conferma o allunga" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Rientra lunedì 12?" })).toBeVisible();
  await expect(dialog(page).getByText("Pausa di 5 giorni.")).toBeVisible();
  await expect(dialog(page).getByLabel(/VO2max/)).toHaveValue("easy");
  await settle(page);
  await button(page, "Sì, rientra").click();
  await expect(dialog(page)).toBeHidden();
  expect(rows(s)[0].return_checked_at).toBeTruthy();
});

test("«Allunga» riapre le date della stessa assenza", async ({ page }) => {
  await start(page, `${WEEK}&dialogo=rientro&assenza=${ROW().id}`, (x) => { (x.tables as Any).athlete_absences = [ROW({ kind: "illness", start_date: "2026-10-07", end_date: "2026-10-11" })]; });
  await button(page, "Allunga").click();
  await expect(dialog(page).getByRole("heading", { name: "Assenza di Giulia" })).toBeVisible();
  await expect(dialog(page).getByLabel("Al", { exact: true })).toHaveValue("2026-10-11");
});

// ---------- Piano, settimana ridotta, feedback e Storico: lunedì 12 ottobre, una stagione intera ----------
async function season(page: Page, state: MockState, query: string, absences: Any[] = []) {
  (state.tables as Any).athlete_absences = absences;
  await installMockBackend(page, state);
  await onMonday(page);
  await page.goto(`./#/atleta/${ATHLETE_ID}/${query}`);
  return state;
}
const cell = (page: Page, sport: string, day: string) => page.getByRole("button", { name: new RegExp(`^${sport}, settimana del ${day}`) });
const noteOf = (page: Page, text: string) => page.locator(".nx-plan-notes", { hasText: text });

test("piano: la settimana con due giorni assente perde i minuti di quei giorni, e lo dice", async ({ page }) => {
  await season(page, planState(), "piano?dialogo=ripianifica", [ROW({ start_date: "2026-10-31", end_date: "2026-11-01" })]);
  // Senza assenza sono 4 h 25 di corsa: la domenica c'è il lungo.
  await expect(cell(page, "Corsa", "26 ott")).toBeVisible();
  await expect(cell(page, "Corsa", "26 ott")).toHaveAccessibleName(/26 ott: (\d h \d\d|\d\d min)\./);
  await expect(cell(page, "Corsa", "26 ott")).not.toHaveAccessibleName(/4 h 25/);
  await expect(noteOf(page, "2 giorni assente")).toBeVisible();
  await noteOf(page, "2 giorni assente").getByRole("button", { name: /Perché/ }).click();
  await expect(page.getByText("Tolti i minuti che di solito cadono in quei giorni: non si recuperano.")).toBeVisible();
  await expect(page.locator(".nx-plan").getByText("Pausa di", { exact: false })).toHaveCount(0);
});

test("piano: dopo una settimana ferma il rientro prudente è già acceso e si spegne con un tocco", async ({ page }) => {
  const state = planState();
  // Senza la gara B del 25 ottobre, che chiuderebbe subito il rientro.
  const goals = (state.tables.athletes[0].data as Any).goals;
  goals.target_events = goals.target_events.filter((e: Any) => e.priority === "A");
  // Il piano salvato sa a che punto del ciclo è ogni settimana.
  for (const m of state.tables.training_plans[0].weeks_meta as Any[]) m.cycle_week = /^carico/.test(m.phase) ? Number(m.phase[7]) : m.phase === "scarico" ? 4 : null;
  await season(page, state, "piano?dialogo=ripianifica", [ROW({ start_date: "2026-10-12", end_date: "2026-10-18" })]);
  const prudent = page.getByRole("checkbox", { name: "Rientro prudente" });
  await expect(prudent).toBeVisible();
  await expect(prudent).toBeChecked();
  // La settimana ferma era una pausa: il ciclo riparte da carico 1, se il coach non dice «Prosegue».
  await expect(page.getByRole("radio", { name: "Riparte da carico 1" })).toBeChecked();
  const name = await cell(page, "Corsa", "19 ott").getAttribute("aria-label");
  await prudent.uncheck({ force: true });
  await expect(cell(page, "Corsa", "19 ott")).not.toHaveAccessibleName(name!);
  // Cambiare le settimane non lo riaccende: l'ha deciso il coach.
  await page.getByRole("button", { name: "Corsa, 10 minuti in più" }).click();
  await expect(prudent).not.toBeChecked();
});

test("«Torna com'era» rimette la settimana ridotta com'era prima", async ({ page }) => {
  const s = await season(page, seasonState(), "feedback");
  const mine = () => (s.tables.workouts as Any[]).filter((w) => w.planned_date >= "2026-10-12" && w.planned_date <= "2026-10-18" && w.status === "approved").map((w) => JSON.stringify(w.structure));
  const before = mine();
  await page.locator(".nx-message").getByRole("button", { name: "Riduci la settimana che inizia" }).click();
  await page.getByRole("button", { name: "Riduci senza inviare" }).click();
  await expect(page.getByRole("link", { name: /^Carico 1, ridotta/ })).toBeVisible();
  expect(mine()).not.toEqual(before);
  await page.getByRole("link", { name: /^Carico 1, ridotta/ }).click();
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await page.getByRole("button", { name: "Torna com'era" }).click();
  await dialog(page).getByRole("button", { name: "Rimetti senza inviare" }).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(mine()).toEqual(before);
});

test("feedback e Storico: le sedute dei giorni assenti non contano, e si vede quanti giorni", async ({ page }) => {
  // «Bici facile sui colli» era senza attività mercoledì 7.
  await season(page, seasonState(), "feedback", [ROW({ start_date: "2026-10-07", end_date: "2026-10-07" })]);
  await expect(page.locator(".nx-week-sum")).toContainText("4 di 6 svolte, 2 in parte, 1 giorno assente");
  await expect(page.locator(".nx-past-item").filter({ hasText: "Bici facile sui colli" })).toContainText("assente");
  // Nella seduta: perché non conta, e come si dice che invece l'ha fatta.
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-05`);
  await page.locator(".nx-row").filter({ hasText: "Bici facile sui colli" }).click();
  await expect(page.locator(".nx-session")).toContainText("Quel giorno era assente: non conta. Se l'ha svolta lo stesso, scegli l'attività o segnala come svolta.");
  await expect(page.locator(".nx-session").getByRole("button", { name: "Segna come svolta" })).toBeVisible();
  await page.goto(`./#/atleta/${ATHLETE_ID}/panoramica?vista=storico`);
  await expect(page.locator(".nx-week-rows")).toContainText("1 giorno assente");
  await page.getByLabel("Esito").selectOption("assente");
  await expect(page.getByText("Solo assente: 1 seduta")).toBeVisible();
});

test("assenze non lette: il piano lo dice e «Riprova» le legge, la finestra non si apre a vuoto", async ({ page }) => {
  let broken = true;
  const state = planState();
  (state.tables as Any).athlete_absences = [ROW({ start_date: "2026-10-31", end_date: "2026-11-01" })];
  await installMockBackend(page, state);
  await page.route("http://e2e.supabase.test/rest/v1/athlete_absences*", (route) => (broken ? route.fulfill({ status: 500, json: { message: "giù" } }) : route.fallback()));
  await onMonday(page);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano?dialogo=assenza`);
  await expect(page.getByText("Non riesco a leggere le assenze: controlla la connessione e riprova.")).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await page.getByRole("button", { name: /Ripianifica/ }).first().click();
  const alert = page.locator(".nx-alert").filter({ hasText: "Non riesco a leggere assenze e limiti" });
  await expect(alert).toBeVisible();
  broken = false;
  await alert.getByRole("button", { name: "Riprova" }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.getByText("2 giorni assente")).toBeVisible();
});

test("due sedute portate nello stesso giorno si salvano tutte e due", async ({ page }) => {
  const s = await start(page);
  await page.getByRole("button", { name: "Aggiungi assenza" }).click();
  await days(page, "2026-10-13", "2026-10-15");
  await button(page, "Rivedi").click();
  const picks = dialog(page).locator("select");
  const before = await picks.count();
  expect(before).toBeGreaterThan(1);
  for (let i = 0; i < 2; i++) await picks.nth(i).selectOption({ label: "Sposta a sab 17" });
  await button(page, "Conferma e invia").click();
  await finished(page);
  const moved = (s.tables.workouts as Any[]).filter((w) => w.planned_date === "2026-10-17" && w.status !== "cancelled");
  expect(moved.length).toBeGreaterThan(1);
  expect(new Set(moved.map((w) => `${w.discipline}-${w.slot}`)).size).toBe(moved.length);
});
