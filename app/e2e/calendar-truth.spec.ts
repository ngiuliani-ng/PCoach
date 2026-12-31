// Vale cio' che l'atleta aveva sul calendario (ADR 0090), un invio alla volta e il ricontrollo prima di inviare.
// Nel backend finto oggi e' sabato 10 ottobre 2026.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, onCalendar, type MockState } from "./mockBackend";
import { openSection } from "./helpers";

type Row = Record<string, unknown>;
const A = `./#/atleta/${ATHLETE_ID}`;
const byTitle = (s: MockState, title: string) => s.tables.workouts.find((w) => w.title === title)!;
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
async function openPlan(page: Page, state: MockState) {
  await installMockBackend(page, state);
  await page.goto(`${A}/piano`);
}
const openSync = async (page: Page) => {
  await page.getByRole("button", { name: "Sincronizza settimana" }).click();
  return page.getByRole("dialog");
};
const noSideScroll = (page: Page) => page.evaluate(() => {
  const body = document.querySelector(".dialog-body")!;
  return document.documentElement.scrollWidth <= innerWidth && body.scrollWidth <= body.clientWidth;
});

test("una seduta mai inviata non è mancata: fuori dal conto, con il suo nome nella riga, nel pannello e nello storico", async ({ page }) => {
  const state = createState();
  add(state, "Mai arrivata", "2026-10-06");
  add(state, "Saltata", "2026-10-07", {}, { id: 701, date: "2026-10-07" });
  add(state, "Fatta", "2026-10-08", DONE("i1", "2026-10-08"), { id: 702, date: "2026-10-08" });
  await openPlan(page, state);
  await expect(page.locator(".week-figures > div").nth(2)).toHaveText(/^Svolte\s*1 di 2\s*1 senza attività, 1 mai inviata$/);
  const row = page.getByRole("button", { name: /Apri Mai arrivata.*mai inviata/ });
  await expect(row).toContainText("Mai inviata");
  await expect(page.getByRole("button", { name: /Apri Saltata.*non registrata/ })).toBeVisible();
  await row.click();
  await expect(page.getByText(/Quel giorno l'atleta non l'aveva sul calendario/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Scegli attività" })).toBeVisible();
  await page.keyboard.press("Escape");
  // Inviarla adesso la farebbe risultare saltata: non parte.
  const dialog = await openSync(page);
  await expect(dialog.getByText("L'atleta non l'ha mai avuta: non conta come saltata.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Niente da sincronizzare" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Storico", exact: true }).click();
  await page.locator("select", { has: page.locator("option", { hasText: "Mai inviate" }) }).selectOption({ label: "Mai inviate (1)" });
  await expect(page.locator(".w-row")).toHaveCount(1);
});

test("arriva l'attività giusta: la seduta si corregge da sola, quella scelta dal coach no", async ({ page }) => {
  const state = createState();
  const auto = add(state, "Automatica", "2026-10-07", { ...DONE("breve", "2026-10-07"), activity_minutes: 5 }, { id: 701, date: "2026-10-07" });
  const mine = add(state, "Scelta", "2026-10-08", { ...DONE("corta", "2026-10-08"), activity_choice: { included: ["corta"], excluded: [] } }, { id: 702, date: "2026-10-08" });
  state.activities = [activity("breve", "2026-10-07", 5), activity("giusta", "2026-10-07", 44), activity("corta", "2026-10-08", 5), activity("lunga", "2026-10-08", 45)];
  await openPlan(page, state);
  await expect.poll(() => auto.completed_activity_id).toBe("giusta");
  await expect(page.getByRole("button", { name: /Apri Automatica/ })).toContainText("44/45 min");
  expect(mine.completed_activity_id).toBe("corta");
});

test("già svolta ma ancora in un giorno che deve venire: si propone di toglierla, e decide il coach", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const state = createState();
  add(state, "Anticipata", "2026-10-09", DONE("i1", "2026-10-09"), { id: 701, date: "2026-10-11" });
  add(state, "Abbinata", "2026-10-08", DONE("i2", "2026-10-08"), { id: 702, date: "2026-10-11" });
  state.pairedEvents.add(702);
  await openPlan(page, state);
  const dialog = await openSync(page);
  await expect(dialog.getByRole("heading", { name: /Da rimuovere da Intervals.icu 1/ })).toBeVisible();
  await expect(dialog.getByText(/Già svolta, ma l'atleta la vede ancora domenica 11 ott/)).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Rimuovi da Intervals.icu" })).toBeChecked();
  expect(await noSideScroll(page)).toBe(true);
  await dialog.getByRole("button", { name: "Sincronizza 1 seduta, di cui 1 da rimuovere" }).click();
  await expect(dialog.getByText("L'operazione è riuscita.")).toBeVisible();
  expect(state.applyCalls).toEqual([{ workout_id: byTitle(state, "Anticipata").id, op: "delete" }]);
  expect(byTitle(state, "Anticipata").completed_at).not.toBeNull();
});

test("passata e rimasta più avanti: tolta dal calendario, non torna fra quelle da inviare", async ({ page }) => {
  const state = createState();
  add(state, "Anticipata mai mandata", "2026-10-08", { revision: 2 }, { id: 701, date: "2026-10-11" });
  await openPlan(page, state);
  await expect(page.getByText("1 da sincronizzare")).toBeVisible();
  const dialog = await openSync(page);
  await expect(dialog.getByText(/Il suo giorno è passato, ma l'atleta la vede ancora domenica 11 ott/)).toBeVisible();
  await dialog.getByRole("button", { name: /^Sincronizza 1/ }).click();
  await expect(dialog.getByText("L'operazione è riuscita.")).toBeVisible();
  await dialog.getByRole("button", { name: "Chiudi" }).last().click();
  await expect(page.getByText("1 da sincronizzare")).toHaveCount(0);
  const again = await openSync(page);
  await expect(again.getByRole("heading", { name: /Giorno passato, non si inviano più 1/ })).toBeVisible();
  await expect(again.getByRole("button", { name: "Niente da sincronizzare" })).toBeDisabled();
});

test("se fra anteprima e conferma cambia qualcosa non parte nulla: si ricontrolla", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const state = createState();
  const w = add(state, "Nuova", "2026-10-10");
  add(state, "Altra", "2026-10-11");
  await openPlan(page, state);
  const dialog = await openSync(page);
  await expect(dialog.getByRole("button", { name: "Sincronizza 2 sedute" })).toBeVisible();
  state.beforePreview = () => { Object.assign(w, { revision: 2, planned_date: "2026-10-11", slot: 1 }); };
  await dialog.getByRole("button", { name: "Sincronizza 2 sedute" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("È cambiato qualcosa: ricontrolla. Non è partito nulla.");
  expect(state.applyCalls).toEqual([]);
  expect(await noSideScroll(page)).toBe(true);
  // Riguardata, si conferma: ora non e' cambiato nulla e parte.
  await dialog.getByRole("button", { name: "Sincronizza 2 sedute" }).click();
  await expect(dialog.getByText("Tutte le 2 operazioni sono riuscite.")).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(state.applyCalls).toHaveLength(2);
});

test("una scelta già fatta nell'anteprima resta dopo il ricontrollo", async ({ page }) => {
  const state = createState();
  add(state, "Nuova", "2026-10-10");
  add(state, "Anticipata", "2026-10-09", DONE("i1", "2026-10-09"), { id: 701, date: "2026-10-11" });
  await openPlan(page, state);
  const dialog = await openSync(page);
  await dialog.getByRole("checkbox", { name: "Rimuovi da Intervals.icu" }).uncheck();
  await dialog.getByRole("button", { name: "Sincronizza 1 seduta" }).click();
  await expect(dialog.getByText("L'operazione è riuscita.")).toBeVisible();
  expect(state.applyCalls.map((c) => c.op)).toEqual(["create"]);
});

test("un altro invio in corso per lo stesso atleta: ci si ferma, e si riprova dopo", async ({ page }) => {
  const state = createState();
  add(state, "Prima", "2026-10-10");
  add(state, "Seconda", "2026-10-11");
  state.sendBusy = true;
  await openPlan(page, state);
  const dialog = await openSync(page);
  await dialog.getByRole("button", { name: "Sincronizza 2 sedute" }).click();
  await expect(dialog.getByText(/Un altro invio per questo atleta è in corso/).first()).toBeVisible();
  expect(state.applyCalls).toEqual([]);
  state.sendBusy = false;
  await dialog.getByRole("button", { name: "Riprova le 2 non riuscite" }).click();
  await expect(dialog.getByText("Tutte le 2 operazioni sono riuscite.")).toBeVisible();
  // Un invio solo dall'inizio alla fine, e alla fine liberato.
  expect(new Set(state.sendIds).size).toBe(1);
  expect(state.sendDone.at(-1)).toBe(state.sendIds[0]);
});

test("il file esportato non contiene la chiave Intervals.icu", async ({ page }) => {
  const state = createState();
  const profile = state.tables.athletes[0].data as { integrations: { intervals_icu_api_key: string } };
  profile.integrations.intervals_icu_api_key = "chiave-segreta";
  await installMockBackend(page, state);
  await page.goto(`${A}/profilo`);
  await openSection(page, "Gestione scheda");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Esporta JSON" }).click();
  const text = readFileSync(await (await download).path(), "utf8");
  expect(text).not.toContain("chiave-segreta");
  expect(text).not.toContain("intervals_icu_api_key");
  expect(JSON.parse(text).identity).toBeTruthy();
});
