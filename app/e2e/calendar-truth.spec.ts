// Vale ciò che l'atleta ha davvero sul calendario (ADR 0090): un invio alla volta, ciò che è rimasto in un giorno che
// deve venire, e l'attività giusta. Nel server finto oggi è sabato 10 ottobre 2026.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, onCalendar, type MockState } from "./mockBackend";

test.describe.configure({ mode: "parallel" });

type Row = Record<string, unknown>;
const A = `./#/atleta/${ATHLETE_ID}`;
const byTitle = (s: MockState, title: string) => s.tables.workouts.find((w) => w.title === title)!;
const row = (page: Page, title: string) => page.locator(".nx-row").filter({ hasText: title });
const send = (page: Page) => page.locator("#shell-actions button.solid");
const review = (page: Page) => page.getByRole("dialog");
const heading = (page: Page) => review(page).getByRole("heading", { level: 2 });
const question = (page: Page, title: string) => review(page).getByRole("group", { name: title });
const answer = (page: Page, title: string, name: string) => question(page, title).getByRole("radio", { name, exact: true });

/** Copia di una seduta approvata dello stato di partenza, in un altro giorno; con `event` anche il suo evento. */
function add(s: MockState, title: string, date: string, over: Row = {}, event?: { id: number; date: string }): Row {
  const id = `00000000-0000-4000-9000-${String(s.tables.workouts.length).padStart(12, "0")}`;
  const w: Row = { ...byTitle(s, "Lungo"), id, title, planned_date: date, ...over };
  s.tables.workouts.push(w);
  if (event) onCalendar(s, id, event.id, event.date);
  return w;
}
const DONE = (activity: string, date: string): Row => ({ completed_at: `${date}T16:00:00Z`, completion_source: "intervals", completed_activity_id: activity, completion_outcome: "completed", activity_minutes: 45 });
const activity = (id: string, date: string, minutes: number): Row => ({ id, start_date_local: `${date}T18:00:00`, start_date: `${date}T16:00:00Z`, type: "Run", source: "GARMIN_CONNECT", moving_time: minutes * 60 });

async function openWeek(page: Page, state: MockState) {
  await installMockBackend(page, state);
  await page.goto(`${A}/piano`);
  await expect(page.locator(".nx-week-head h2")).toHaveText("5–11 ottobre");
}
/** «Controlla il calendario» apre il riepilogo anche quando non c'è niente da inviare. */
async function check(page: Page) {
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await page.getByRole("button", { name: "Controlla il calendario" }).click();
}
/** Il riepilogo ignora un doppio tocco sul pulsante che lo apre. */
async function confirm(page: Page) {
  await page.evaluate(() => new Promise((r) => setTimeout(r, 400)));
  await review(page).getByRole("button", { name: "Conferma e invia" }).click();
}

test("la scheda esportata non contiene la chiave di Intervals.icu", async ({ page }) => {
  const state = createState();
  const profile = state.tables.athletes[0].data as { integrations: { intervals_icu_api_key: string } };
  profile.integrations.intervals_icu_api_key = "chiave-segreta";
  await installMockBackend(page, state);
  await page.goto(`${A}/profilo?parte=gestione`);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Esporta la scheda" }).click();
  const text = readFileSync(await (await download).path(), "utf8");
  expect(text).not.toContain("chiave-segreta");
  expect(text).not.toContain("intervals_icu_api_key");
  expect(JSON.parse(text).identity).toMatchObject({ nome: "Giulia", cognome: "Ferri" });
});

test("un altro invio in corso per lo stesso atleta: ci si ferma alla prima, e si riprova dopo", async ({ page }) => {
  const state = createState();
  add(state, "Prima", "2026-10-10");
  add(state, "Seconda", "2026-10-11");
  state.sendBusy = true;
  const tried: string[] = [];
  page.on("request", (r) => { const body = r.method() === "POST" ? r.postData() ?? "" : ""; if (body.includes('"send_id"') && body.includes('"op"')) tried.push(body); });
  await openWeek(page, state);
  await send(page).click();
  await expect(heading(page)).toHaveText("2 sedute nuove per Giulia");
  await confirm(page);
  await expect(heading(page)).toHaveText("0 inviate, 2 non partite");
  await expect(review(page).getByRole("alert")).toContainText("Un altro invio per questo atleta è in corso");
  // La seconda non si prova nemmeno: l'altro invio non è finito.
  expect(tried).toHaveLength(1);
  expect(state.applyCalls).toEqual([]);

  state.sendBusy = false;
  await review(page).getByRole("button", { name: "Riprova 2 sedute" }).click();
  await expect(heading(page)).toHaveText("2 inviate");
  expect(state.applyCalls).toEqual(["Prima", "Seconda"].map((t) => ({ workout_id: byTitle(state, t).id, op: "create" })));
  // Un invio solo dall'inizio alla fine, e alla fine liberato.
  expect(new Set(state.sendIds).size).toBe(1);
  expect(JSON.parse(tried[0]).send_id).toBe(state.sendIds[0]);
  expect(state.sendDone.at(-1)).toBe(state.sendIds[0]);
});

test("già svolta, o con il giorno passato, ma ancora in un giorno che deve venire: si toglie solo se lo dice il coach", async ({ page }) => {
  const state = createState();
  add(state, "Anticipata", "2026-10-09", DONE("i1", "2026-10-09"), { id: 701, date: "2026-10-11" });
  add(state, "Abbinata", "2026-10-07", DONE("i2", "2026-10-07"), { id: 702, date: "2026-10-11" });
  // Spostata indietro senza inviarla: il giorno è passato, e l'atleta la vede ancora domenica.
  add(state, "Mai mandata", "2026-10-08", { revision: 2 }, { id: 703, date: "2026-10-11" });
  state.pairedEvents.add(702);
  await openWeek(page, state);
  await check(page);
  await expect(heading(page)).toHaveText("Da decidere per Giulia");
  // L'evento abbinato all'attività non si tocca, quindi non si chiede.
  await expect(review(page).locator(".nx-decide fieldset")).toHaveCount(2);
  await expect(question(page, "Anticipata")).toContainText("Sul calendario è ancora dom 11");
  await expect(question(page, "Mai mandata")).toContainText("Sul calendario è ancora dom 11");
  await expect(review(page).getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(review(page).getByRole("button", { name: "Conferma e invia" })).toBeDisabled();
  await answer(page, "Anticipata", "Lasciala").check({ force: true });
  await expect(review(page).getByRole("button", { name: "Conferma e invia" })).toBeDisabled();
  await answer(page, "Mai mandata", "Toglila").check({ force: true });
  await confirm(page);
  await expect(heading(page)).toHaveText("1 inviata");
  expect(state.applyCalls).toEqual([{ workout_id: byTitle(state, "Mai mandata").id, op: "delete" }]);

  // Tolta, non si chiede più; quella lasciata si può ancora togliere, e resta svolta.
  await review(page).getByRole("button", { name: "Chiudi" }).last().click();
  await check(page);
  await expect(review(page).locator(".nx-decide fieldset")).toHaveCount(1);
  await answer(page, "Anticipata", "Toglila").check({ force: true });
  await confirm(page);
  await expect(heading(page)).toHaveText("1 inviata");
  expect(state.applyCalls.slice(1)).toEqual([{ workout_id: byTitle(state, "Anticipata").id, op: "delete" }]);
  expect(byTitle(state, "Anticipata")).toMatchObject({ completed_activity_id: "i1", status: "approved" });
  await review(page).getByRole("button", { name: "Chiudi" }).last().click();
  await check(page);
  await expect(heading(page)).toHaveText("Niente da inviare");
  await expect(review(page).locator(".nx-decide")).toHaveCount(0);
  await review(page).getByText("Non partono: 1").click();
  await expect(review(page).locator(".nx-held")).toContainText("Mai mandata, gio 8: il suo giorno è passato");
});

test("se l'atleta vede ancora domenica una seduta spostata a un giorno passato, la Settimana lo segnala", async ({ page }) => {
  const state = createState();
  add(state, "Mai mandata", "2026-10-08", { revision: 2 }, { id: 701, date: "2026-10-11" });
  await openWeek(page, state);
  await expect(row(page, "Mai mandata")).toBeVisible();
  // Senza il pulsante che apre il riepilogo il coach non sa che c'è da decidere, e l'atleta la rifà.
  await expect(row(page, "Mai mandata")).toContainText("da decidere");
  await expect(send(page)).toHaveText("1 da decidere");
  await send(page).click();
  await expect(question(page, "Mai mandata")).toContainText("Sul calendario è ancora dom 11");
});

test("la scelta già fatta resta dopo il ricontrollo, anche se un'altra seduta è cambiata", async ({ page }) => {
  const state = createState();
  const fresh = add(state, "Nuova", "2026-10-10");
  const moved = add(state, "Anticipata", "2026-10-09", DONE("i1", "2026-10-09"), { id: 701, date: "2026-10-11" });
  await openWeek(page, state);
  await send(page).click();
  await answer(page, "Anticipata", "Toglila").check({ force: true });
  state.beforePreview = () => { Object.assign(fresh, { revision: 2, title: "Nuova corretta" }); };
  await confirm(page);
  await expect(review(page).getByRole("alert")).toHaveText("È cambiato qualcosa: ricontrolla. Non è partito nulla.");
  await expect(review(page).locator(".nx-lines")).toContainText("Nuova corretta");
  expect(state.applyCalls).toEqual([]);
  await expect(answer(page, "Anticipata", "Toglila")).toBeChecked();
  await confirm(page);
  await expect(heading(page)).toHaveText("2 inviate");
  expect(state.applyCalls).toEqual([{ workout_id: moved.id, op: "delete" }, { workout_id: fresh.id, op: "create" }]);
});

test("arriva l'attività giusta: la seduta si corregge da sola, quella scelta dal coach no", async ({ page }) => {
  const state = createState();
  const auto = add(state, "Automatica", "2026-10-07", { ...DONE("breve", "2026-10-07"), activity_minutes: 5 }, { id: 701, date: "2026-10-07" });
  const mine = add(state, "Scelta", "2026-10-08", { ...DONE("corta", "2026-10-08"), activity_minutes: 5, activity_choice: { included: ["corta"], excluded: [] } }, { id: 702, date: "2026-10-08" });
  state.activities = [activity("breve", "2026-10-07", 5), activity("giusta", "2026-10-07", 44), activity("corta", "2026-10-08", 5), activity("lunga", "2026-10-08", 45)];
  await openWeek(page, state);
  await expect.poll(() => auto.completed_activity_id).toBe("giusta");
  await expect(row(page, "Automatica")).toContainText("44 min");
  expect(auto.activity_minutes).toBe(44);
  await expect(row(page, "Scelta")).toContainText("5 min");
  expect(mine).toMatchObject({ completed_activity_id: "corta", activity_minutes: 5 });
});
