// Nuova interfaccia: interruttore, Squadra, navigazione e pulsante principale (ADR 0091).
import { expect, test, type Page } from "@playwright/test";
import { createState, installMockBackend, type MockState } from "./mockBackend";
import { athleteId, squadState, withNextUi } from "./squadState";

test.describe.configure({ mode: "parallel" });

async function open(page: Page, state: MockState = squadState(), url = "./#/") {
  await withNextUi(page);
  await installMockBackend(page, state);
  await page.goto(url);
  return state;
}
const rows = (page: Page) => page.locator(".nx-squad tbody tr");
const names = (page: Page) => page.locator(".nx-squad .nx-cover").allInnerTexts();
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;
const views = (page: Page) => page.locator(isPhone(page) ? ".nx-nav" : ".nx-views");

test("l'interruttore è spento all'inizio, vale subito e resta su questo dispositivo", async ({ page }) => {
  await installMockBackend(page, squadState());
  await page.goto("./#/");
  await expect(page.getByRole("heading", { name: "Da fare", level: 1 })).toBeVisible();
  await expect(page.locator(".nx-shell")).toHaveCount(0);
  await page.goto("./#/impostazioni");
  const box = page.getByRole("checkbox", { name: "Nuova interfaccia" });
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(page.locator(".nx-shell")).toBeVisible();
  await expect(box).toBeFocused();
  await expect(page.getByRole("heading", { name: "Impostazioni", level: 1 })).toHaveCount(1);
  await page.getByRole("link", { name: "Squadra" }).click();
  await expect(rows(page)).toHaveCount(10);
  // La settimana conclusa si legge anche accendendo l'interruttore a pagina già aperta.
  await expect(rows(page).filter({ hasText: "Marco Testa" }).getByRole("cell").nth(0)).toHaveText("4");
  await page.reload();
  await expect(rows(page)).toHaveCount(10);
  await page.goto("./#/impostazioni");
  await page.getByRole("checkbox", { name: "Nuova interfaccia" }).uncheck();
  await expect(page.locator(".nx-shell")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveClass(/next-ui/);
});

test("Squadra: ordine, numeri della settimana conclusa e una sola etichetta per atleta", async ({ page }) => {
  await open(page);
  await expect(rows(page)).toHaveCount(10);
  expect(await names(page)).toEqual(["Luca De Santis", "Alessandra Martinelli Fontanarosa", "Davide Conti", "Giulia Ferri", "Marco Testa", "Sara Montanari", "Paolo Rizzi", "Tommaso Greco", "Elena Prandi", "Chiara Bellini"]);
  await expect(page.locator(".nx-first")).toHaveText(["Invio fallito", "Soglia diversa", "Chiave non valida", "Feedback", "Feedback", "Feedback", "Piano da fare", "3 da verificare", "Piano finisce il 16"]);
  const marco = rows(page).filter({ hasText: "Marco Testa" }).getByRole("cell");
  await expect(marco.nth(0)).toHaveText("4");
  await expect(marco.nth(1)).toHaveText("2");
  await expect(marco.nth(2)).toHaveText("1");
  await expect(marco.nth(3)).toContainText("+8");
  await expect(page).toHaveTitle("Squadra – PCoach");
});

test("«Da fare» toglie chi è a posto e resta nell'indirizzo", async ({ page }) => {
  await open(page);
  await views(page).getByRole("button", { name: "Da fare 9" }).click();
  await expect(rows(page)).toHaveCount(9);
  await expect(page).toHaveURL(/filtro=da-fare/);
  await page.reload();
  await expect(rows(page)).toHaveCount(9);
  await views(page).getByRole("button", { name: "Tutti 10" }).click();
  await expect(rows(page)).toHaveCount(10);
});

test("«+2» elenca tutto con le frasi intere; Esc chiude e torna al pulsante", async ({ page }) => {
  await open(page);
  const more = page.getByRole("button", { name: "Alessandra Martinelli Fontanarosa: tutte le cose da fare" });
  await expect(more).toHaveText("+2");
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  const menu = page.locator(".nx-pop:popover-open");
  await expect(menu).toContainText("Bici, FTP: 230 W in PCoach, 244 W su Intervals.icu");
  await expect(menu).toContainText("Ferma una seduta da inviare.");
  await expect(menu.getByRole("link", { name: /^VO2max, mar 13 ott/ })).toBeVisible();
  await expect(menu.getByRole("link").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("link").nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
  await more.click();
  await menu.getByRole("link", { name: /^VO2max/ }).click();
  await expect(page).toHaveURL(/piano\?seduta=/);
  await expect(menu).toHaveCount(0);
});

test("i feedback si approvano uno dopo l'altro dal pulsante principale", async ({ page }) => {
  const state = await open(page);
  const approve = page.locator("#shell-actions button");
  await page.getByRole("link", { name: "Leggi i 3 feedback" }).click();
  await expect(page).toHaveURL(new RegExp(`${athleteId(0)}/feedback\\?feedback=rev-0`));
  // Prima «Approva e copia», poi lo stesso posto porta al prossimo (ADR 0093).
  await expect(page.getByRole("link", { name: "Prossimo: Marco" })).toHaveCount(0);
  await approve.click();
  await page.getByRole("link", { name: "Prossimo: Marco" }).click();
  await expect(page).toHaveURL(new RegExp(`${athleteId(5)}/feedback\\?feedback=rev-5`));
  await expect(page.locator(".nx-person")).toContainText("Marco Testa");
  await approve.click();
  await page.getByRole("link", { name: "Prossimo: Sara" }).click();
  await approve.click();
  await expect(page.locator(".nx-state")).toHaveText("approvato");
  await expect(page.getByRole("link", { name: /Prossimo/ })).toHaveCount(0);
  expect(state.tables.weekly_reviews.map((r) => r.status)).toEqual(["approved", "approved", "approved"]);
});

test("il pulsante principale apre il riepilogo e non invia da solo", async ({ page }) => {
  const state = squadState();
  state.tables.weekly_reviews = [];
  await open(page, state);
  await page.getByRole("link", { name: "Luca: riprova l'invio" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(state.tables.workout_sync.find((r) => r.state === "error")).toBeTruthy();
});

test("ciò che si sistema sparisce dal pulsante senza cambiare pagina", async ({ page }) => {
  const state = squadState();
  state.tables.weekly_reviews = [];
  state.tables.workouts = state.tables.workouts.filter((w) => w.athlete_id === athleteId(6));
  state.tables.athlete_checks = [];
  await open(page, state, `./#/atleta/${athleteId(6)}/panoramica`);
  await page.getByRole("link", { name: "Approva le bozze" }).click();
  await expect(page).toHaveURL(/piano\?settimana=2026-10-12/);
  // Nella Settimana il pulsante e' quello della pagina, con il numero di sedute (ADR 0092).
  const button = page.locator("#shell-actions button");
  await expect(button).toHaveText("Approva e invia 2 sedute");
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await page.getByRole("button", { name: "Approva le 2 bozze senza inviare" }).click();
  // Approvate, le due sedute sono da inviare: lo stesso pulsante lo dice.
  await expect(button).toHaveText("Invia 2 sedute");
  expect(state.applyCalls).toEqual([]);
});

test("dal Piano già aperto il pulsante porta alla settimana giusta", async ({ page }) => {
  const state = squadState();
  state.tables.weekly_reviews = [];
  state.tables.athlete_checks = [];
  await open(page, state, `./#/atleta/${athleteId(6)}/piano`);
  const week = page.locator(".nx-week-head h2");
  await expect(week).toHaveText("5–11 ottobre");
  await page.getByRole("link", { name: "Approva le bozze" }).click();
  await expect(week).toHaveText("12–18 ottobre");
  await expect(page.getByRole("link", { name: "Approva le bozze" })).toHaveCount(0);
  // Cambiando settimana a mano la cosa da fare torna sul pulsante.
  await page.getByRole("button", { name: "Settimana dopo" }).click();
  await expect(week).toHaveText("19–25 ottobre");
  await page.getByRole("link", { name: "Approva le bozze" }).click();
  await expect(week).toHaveText("12–18 ottobre");
});

test("da un atleta all'altro la sezione del Profilo si apre anche se il link è lo stesso", async ({ page }) => {
  const state = squadState();
  state.tables.weekly_reviews = [];
  state.tables.workouts = [];
  state.tables.training_plans = state.tables.athletes.map((a) => ({ ...state.tables.training_plans[0], id: `p-${a.id}`, athlete_id: a.id, end_date: "2026-11-29" }));
  state.tables.athlete_checks = [];
  for (const i of [0, 1]) (state.tables.athletes[i].data as { integrations: Record<string, unknown> }).integrations.intervals_icu_api_key = "";
  // Davide, senza chiave, non ha nemmeno le soglie di corsa e nuoto.
  Object.assign(state.tables.athletes[2].data as object, { disciplines: [{ sport: "running", level: "intermedio" }, { sport: "swimming", level: "intermedio" }], physiological_thresholds: { running: { thresholds_log: [] }, cycling: { thresholds_log: [] }, swimming: { thresholds_log: [] } } });
  await open(page, state, `./#/atleta/${athleteId(1)}/panoramica`);
  await page.getByRole("link", { name: "Aggiungi la chiave" }).click();
  await expect(page.locator("#sec-intervals .section-toggle")).toHaveAttribute("aria-expanded", "true");
  // Lo stesso indirizzo di sezione, con un altro atleta.
  await page.evaluate((id) => { location.hash = `#/atleta/${id}/profilo?sezione=sec-intervals`; }, athleteId(0));
  await expect(page.locator(".nx-person")).toContainText("Giulia Ferri");
  await expect(page.locator("#sec-intervals .section-toggle")).toHaveAttribute("aria-expanded", "true");
  // La stessa sezione, con un'altra disciplina.
  await page.evaluate((id) => { location.hash = `#/atleta/${id}/profilo?sezione=sec-soglie&disciplina=running`; }, athleteId(2));
  await expect(page.locator("#sec-soglie").getByRole("button", { name: "Corsa", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "Aggiungi la soglia" }).click();
  await expect(page.locator("#sec-soglie").getByRole("button", { name: "Nuoto", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("il primo feedback arrivato a scheda aperta si apre dal link", async ({ page }) => {
  const state = squadState();
  const [mine] = state.tables.weekly_reviews.splice(0, 1);
  await open(page, state, `./#/atleta/${athleteId(0)}/feedback`);
  await expect(page.getByText("Nessun feedback", { exact: true })).toBeVisible();
  state.tables.weekly_reviews.push(mine);
  await page.evaluate((id) => { location.hash = `#/atleta/${id}/feedback?feedback=rev-0`; }, athleteId(0));
  await expect(page.locator(".nx-week-head h2")).toContainText("28 set–4 ott");
});

test("il menu sul nome cambia atleta e resta sulla stessa vista", async ({ page }) => {
  await open(page, squadState(), `./#/atleta/${athleteId(0)}/profilo`);
  await page.getByRole("button", { name: "Giulia Ferri, cambia atleta" }).click();
  const menu = page.locator(".nx-pop:popover-open");
  await expect(menu.getByRole("link")).toHaveCount(12);
  await menu.getByRole("link", { name: "Marco Testa" }).click();
  await expect(page).toHaveURL(new RegExp(`${athleteId(5)}/profilo`));
  await expect(page.locator(".nx-person")).toContainText("Marco Testa");
});

test("«Salva» sta nella testata, e finché ci sono modifiche il pulsante non porta altrove", async ({ page }) => {
  const state = await open(page, createState(), `./#/atleta/${athleteId(0)}/profilo?sezione=sec-identita`);
  const save = page.locator("#shell-actions").getByRole("button", { name: "Salva" });
  await expect(page.getByRole("link", { name: "Leggi il feedback" })).toBeVisible();
  await expect(save).toHaveCount(0);
  await page.getByLabel("Cognome").fill("Ferri Rossi");
  await expect(save).toBeVisible();
  await expect(page.getByRole("link", { name: "Leggi il feedback" })).toHaveCount(0);
  await save.click();
  await expect(save).toHaveCount(0);
  expect((state.tables.athletes[0].data as { identity: { cognome: string } }).identity.cognome).toBe("Ferri Rossi");
});

test("senza rete lo dice e lascia gli ultimi dati", async ({ page }) => {
  await open(page);
  await expect(rows(page)).toHaveCount(10);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.getByRole("status").filter({ hasText: "Senza rete" })).toBeVisible();
  await expect(rows(page)).toHaveCount(10);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText("Senza rete")).toHaveCount(0);
});

test("nessun atleta: si parte da «Nuovo atleta»", async ({ page }) => {
  const state = squadState();
  state.tables.athletes = [];
  await open(page, state);
  await expect(page.getByText("Nessun atleta", { exact: true })).toBeVisible();
  await page.locator(".nx-bar").getByRole("link", { name: "Nuovo atleta" }).click();
  await expect(page).toHaveURL(/atleta\/nuovo/);
});

test("«Esci» è in fondo alle Impostazioni e toglie i dati dalla memoria", async ({ page }) => {
  await open(page, squadState(), "./#/impostazioni");
  await page.getByRole("button", { name: "Esci" }).click();
  await expect(page.getByRole("button", { name: /Accedi|Entra/ })).toBeVisible();
  await expect(page.getByText("Giulia Ferri")).toHaveCount(0);
  const reads: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/rest/v1/")) reads.push(r.url()); });
  await page.waitForTimeout(1500);
  expect(reads).toEqual([]);
});
