// Che cosa chiede un atleta, dal lato del coach (ADR 0104): si vede in Squadra, si decide nella Scheda, e salvandola la
// risposta parte da se'.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, type MockState } from "./mockBackend";
import { ASKED, ownCardState } from "./ownState";

test.describe.configure({ mode: "parallel" });
type Row = Record<string, any>;
async function open(page: Page, part: string | null, only: (keyof typeof ASKED)[], change?: (s: MockState) => void) {
  const s = createState();
  ownCardState(s);
  s.who = "coach";
  s.tables.athlete_proposals = s.tables.athlete_proposals.filter((p) => only.some((k) => ASKED[k] === p.id));
  change?.(s);
  await installMockBackend(page, s);
  await page.goto(part ? `./#/atleta/${ATHLETE_ID}/profilo?parte=${part}` : "./#/");
  return s;
}
const card = (s: MockState) => s.tables.athletes[0].data as Row;
const states = (s: MockState) => s.tables.athlete_proposals.map((p) => p.state);
const box = (page: Page) => page.getByRole("group", { name: "Richiesta dell'atleta" });
const save = (page: Page) => page.getByRole("button", { name: "Salva", exact: true }).click();

test("da Squadra ai giorni: prima e dopo, nella scheda, salvata, e la risposta parte", async ({ page }) => {
  const s = await open(page, null, ["days"], (x) => { x.tables.weekly_reviews = []; x.tables.workouts = []; x.tables.workout_sync = []; });
  await page.getByRole("button", { name: "Giulia Ferri: tutte le cose da fare" }).click();
  await page.getByRole("link", { name: /Giorni da confermare/ }).click();
  await expect(box(page)).toContainText("Giulia chiede");
  await expect(box(page).getByRole("listitem")).toHaveText([/Venerdì.*fino a 1 h.*riposo/]);
  await expect(page.getByLabel("Venerdì, disponibile")).toBeChecked();
  await box(page).getByRole("button", { name: "Metti nella scheda" }).click();
  await expect(page.getByLabel("Venerdì, disponibile")).not.toBeChecked();
  await expect(box(page)).toHaveText("Nella scheda: adesso salva");
  await expect(box(page).getByText("Nella scheda: adesso salva")).toBeFocused();
  expect(states(s)).toEqual(["open"]);
  await save(page);
  await expect(box(page)).toHaveCount(0);
  await expect.poll(() => states(s)).toEqual(["accepted"]);
  expect(card(s).constraints.days_available.find((d: Row) => d.day === "venerdi").active).toBe(false);
  expect(card(s).constraints.days_available.find((d: Row) => d.day === "martedi").fixed_activity).toBe("nuoto con la squadra, 19:30");
});

test("«Annulla» la lascia da decidere; «Lascia com'è» la chiude senza toccare la scheda", async ({ page }) => {
  const s = await open(page, "sapere", ["about"]);
  const before = JSON.stringify(card(s).training_status.lifestyle_factors_note);
  await box(page).getByRole("button", { name: "Metti nella scheda" }).click();
  await expect(page.getByLabel("Nota sui fattori di vita")).toHaveValue("Turni fino a Natale.");
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(box(page)).toContainText("Giulia chiede");
  await box(page).getByRole("button", { name: "Lascia com'è" }).click();
  await expect(page.getByText("Resta com'è. Giulia lo legge in PCoach.")).toBeVisible();
  await expect(box(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Da sapere", exact: true })).toBeFocused();
  expect([states(s), JSON.stringify(card(s).training_status.lifestyle_factors_note)]).toEqual([["refused"], before]);
});

test("«Annulla» e «Rimetti»: la richiesta ritoccata vale ancora come risposta", async ({ page }) => {
  const s = await open(page, "sapere", ["about"]);
  await box(page).getByRole("button", { name: "Metti nella scheda" }).click();
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(box(page)).toContainText("Giulia chiede");
  await page.getByRole("button", { name: "Rimetti", exact: true }).locator("visible=true").click();
  await page.getByLabel("Nota sui fattori di vita").fill("Turni fino a Natale, poi no.");
  await save(page);
  await expect.poll(() => states(s)).toEqual(["accepted"]);
  expect(card(s).training_status.lifestyle_factors_note).toBe("Turni fino a Natale, poi no.");
});

test("ritirata mentre il coach la guarda: lo si dice, e non c'è più niente da decidere", async ({ page }) => {
  const s = await open(page, "giorni", ["days"]);
  // Nell'attimo in cui risponde: prima, la pagina rileggendo la toglierebbe da sola.
  await page.route("**/rest/v1/athlete_proposals*", (route) => { if (route.request().method() === "PATCH") s.tables.athlete_proposals[0].state = "withdrawn"; return route.fallback(); });
  await box(page).getByRole("button", { name: "Lascia com'è" }).click();
  await expect(page.getByText("Giulia intanto l'ha ritirata: non c'è più niente da decidere.")).toBeVisible();
  await expect(box(page)).toHaveCount(0);
  expect(states(s)).toEqual(["withdrawn"]);
});

test("gara nuova: si apre da sola, entra al suo posto e si ritocca prima di salvare", async ({ page }) => {
  const s = await open(page, `proposta-${ASKED.added}`, ["added"]);
  await expect(page.getByRole("heading", { name: "Mezza del lago" })).toBeVisible();
  await expect(box(page)).toContainText("Giulia vuole aggiungere Mezza del lago");
  // Nell'elenco sta al suo posto per data: il 13 dicembre, prima di aprile.
  await expect(page.locator(".nx-races > button")).toHaveText([/25 ott$/, /29 nov$/, /^Mezza del lago.*13 dic$/, /18 apr 2027$/]);
  await box(page).getByRole("button", { name: "Metti nella scheda" }).click();
  await expect(page.getByLabel("Distanza o durata")).toHaveValue("21,1 km");
  await page.getByLabel("Obiettivo", { exact: true }).fill("sotto 1:50");
  await save(page);
  await expect.poll(() => states(s)).toEqual(["accepted"]);
  expect(card(s).goals.target_events.map((r: Row) => [r.name, r.target_result])).toContainEqual(["Mezza del lago", "sotto 1:50"]);
});

test("gara cambiata e gara che non fa più", async ({ page }) => {
  const s = await open(page, `proposta-${ASKED.race}`, ["race", "gone"]);
  await expect(box(page).getByRole("listitem")).toHaveText([/Data.*25 ott 2026.*1 nov 2026/]);
  await box(page).getByRole("button", { name: "Metti nella scheda" }).click();
  await expect(page.getByLabel("Data")).toHaveValue("2026-11-01");
  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo?parte=proposta-${ASKED.gone}`);
  await expect(box(page)).toContainText("Giulia non la fa più");
  await box(page).getByRole("button", { name: "Togli dalla scheda" }).click();
  await expect(box(page)).toHaveCount(0);
  await save(page);
  await expect.poll(() => states(s)).toEqual(["accepted", "accepted"]);
  expect(card(s).goals.target_events.map((r: Row) => [r.id, r.date])).toEqual([["g0", "2026-11-01"], ["g1", "2026-11-29"]]);
});

test("l'atleta cambia il peso mentre il coach scrive: non si perde niente, e non si avvisa", async ({ page }) => {
  const s = await open(page, "sapere", []);
  await page.getByLabel("Note libere").fill("nota nuova");
  const row = s.tables.athletes[0];
  row.data = { ...card(s), identity: { ...card(s).identity, weight_kg: 59 } };
  row.updated_at = "2026-10-10T09:30:00+00:00";
  await save(page);
  await expect(page.getByText("Scheda salvata.")).toBeVisible();
  expect([card(s).notes_free_text, card(s).identity.weight_kg]).toEqual(["nota nuova", 59]);
  await expect(page.getByText("modificata altrove")).toHaveCount(0);
});
