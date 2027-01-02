// Il piano, dalle scelte all'invio (ADR 0094).
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, installMockBackend, type MockState } from "./mockBackend";
import { planState } from "./planState";
import { onMonday } from "./seasonState";

test.describe.configure({ mode: "parallel" });

const PLAN = `./#/atleta/${ATHLETE_ID}/piano`;
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;
const main = (page: Page) => page.locator("#shell-actions button.solid");
const session = (page: Page) => page.locator(".nx-session");
const rows = (page: Page) => page.locator(".nx-plan-weeks .nx-row");
const row = (page: Page, title: string) => rows(page).filter({ hasText: title });
const week = (page: Page, monday: string) => page.locator(`.nx-plan-weeks > li[data-week="${monday}"]`);
const dialog = (page: Page) => page.getByRole("dialog");
const request = (s: MockState, back = 1) => s.tables.plan_generations.at(-back) as Record<string, unknown> & { targets: { edits?: { sessions: Record<string, unknown>; stay: string[] } } | null };
const applied = (s: MockState) => s.rpcCalls.filter((c) => c.name === "apply_plan_generation").map((c) => (c.body as { p: { insert: Record<string, unknown>[]; keep: { id: string }[]; supersede: { id: string }[] } }).p);

async function open(page: Page, state = planState(), query = "?dialogo=ripianifica") {
  await installMockBackend(page, state);
  await onMonday(page);
  await page.goto(PLAN + query);
  await expect(page.locator(".nx-plan h2").first()).toBeVisible();
  return state;
}
async function propose(page: Page, state = planState()) {
  await open(page, state);
  await main(page).click();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
  return state;
}
/** Sul telefono le settimane sono chiuse, e la seduta copre l'elenco. */
async function openWeek(page: Page, monday: string) {
  if (await page.locator(".nx-plan.chosen .nx-back").isVisible()) await page.locator(".nx-plan.chosen .nx-back").click();
  const line = week(page, monday).locator(".nx-plan-line");
  if ((await line.getAttribute("aria-expanded")) !== "true") await line.click();
}
async function openSession(page: Page, title: string, monday = "2026-10-19") {
  await openWeek(page, monday);
  await row(page, title).first().click();
  await expect(session(page).locator("h2")).toContainText(title);
}
/** Il ritocco si salva da solo, dopo un attimo. */
const savedEdits = (s: MockState) => expect.poll(() => request(s).targets?.edits ?? null);

test("scelte: + sul livello cambia le settimane, una cella fissata resta com'è", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("heading", { name: "Ripianifica" })).toBeVisible();
  const cell = page.getByRole("button", { name: /^Corsa, settimana del 26 ott/ });
  await expect(cell).toHaveAccessibleName(/4 h 25/);
  await cell.click();
  await dialog(page).getByLabel("Minuti", { exact: true }).fill("200");
  await dialog(page).getByRole("button", { name: "Fissa" }).click();
  await expect(cell).toHaveAccessibleName(/3 h 20, fissati da te/);
  // La settimana dopo riparte da quella fissata.
  await expect(page.getByRole("button", { name: /^Corsa, settimana del 2 nov/ })).toHaveAccessibleName(/3 h 35/);
  const bike = page.getByRole("button", { name: /^Bici, settimana del 26 ott/ });
  await expect(bike).toHaveAccessibleName(/3 h 55/);
  await page.getByRole("button", { name: "Bici, 10 minuti in più" }).click();
  await expect(page.getByRole("group", { name: "Bici, minuti a settimana" }).getByRole("status")).toHaveText("4 h 05");
  await expect(bike).toHaveAccessibleName(/4 h 05/);
  await expect(cell).toHaveAccessibleName(/3 h 20/);
  await page.getByRole("button", { name: /^Nuoto, minuti, sedute e lungo/ }).click();
  await expect(dialog(page).getByRole("heading")).toHaveText("Nuoto, una settimana di carico");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
});

/** Bici il martedì e il giovedì, oppure corsa: la domenica corsa lunga in tutte e due. */
function alternating(): MockState {
  const s = planState(), d = s.tables.athletes[0].data as { constraints: Record<string, unknown> };
  const week = (sport: string) => ["", sport, "", sport, "Palestra", "", "Corsa Lunga"].map((fixed_activity, i) => ({ day: ["lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato", "domenica"][i], active: true, fixed_activity }));
  d.constraints = { ...d.constraints, days_available: week("Bici"), week_name: "Bici", second_week: { name: "Corsa", days_available: week("Corsa") } };
  return s;
}
test("due settimane tipo: si sceglie per settimana, i minuti seguono, e Claude lo legge", async ({ page }) => {
  const s = await open(page, alternating());
  const pick = (monday: string, name: string) => page.getByRole("radiogroup", { name: `Settimana del ${monday}` }).getByRole("radio", { name });
  const cell = (sport: string, monday: string) => page.getByRole("button", { name: new RegExp(`^${sport}, settimana del ${monday}`) });
  for (const monday of ["26 ott", "2 nov"]) await pick(monday, "Corsa").check({ force: true });
  const full = await cell("Corsa", "2 nov").getAttribute("aria-label");
  await pick("2 nov", "Bici").check({ force: true });
  await expect(cell("Corsa", "2 nov")).not.toHaveAccessibleName(full!);
  await expect(page.locator(".nx-plan")).toContainText("Carico 1, Corsa");
  await expect(page.locator(".nx-plan")).toContainText("Carico 2, Bici");
  await main(page).click();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
  const sent = String(request(s).user_prompt);
  expect(sent).toContain('{"settimana":"2026-10-26","tipo":"Corsa"},{"settimana":"2026-11-02","tipo":"Bici"}');
  expect(sent).not.toContain("second_week");
  expect((request(s).targets as unknown as { usual: Record<string, number> }).usual).toMatchObject({ "2026-10-26": 2, "2026-11-02": 1 });
  // Ricaricando, la proposta ritrova le scelte.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
  await expect(week(page, "2026-11-02").locator(".nx-when")).toContainText("Carico 2, Bici");
  await expect(week(page, "2026-10-26").locator(".nx-when")).toContainText("Carico 1, Corsa");
});

test("con una settimana tipo sola non c'è niente da scegliere", async ({ page }) => {
  const s = await open(page);
  await expect(page.getByRole("group", { name: /^Settimana tipo/ })).toHaveCount(0);
  await main(page).click();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
  expect(String(request(s).user_prompt)).not.toContain("ettimane tipo");
});

test("scelte: le sedute tenute restano, e contano nella richiesta", async ({ page }) => {
  const s = await open(page);
  await page.getByRole("button", { name: "Sedute", exact: true }).click();
  await openWeek(page, "2026-10-19");
  await page.locator(".nx-row.check").filter({ hasText: "Soglia 4 × 8'" }).click();
  await expect(page.locator(".nx-plan-tools")).toContainText("1 da tenere");
  await main(page).click();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
  const kept = s.tables.workouts.find((w) => w.planned_date === "2026-10-20")!;
  expect(request(s).kept_workout_ids).toEqual([kept.id]);
  await openWeek(page, "2026-10-19");
  await expect(row(page, "Soglia 4 × 8'").first()).toContainText("resta");
});

test("proposta: i conti, la qualità per prima, le frecce e «da guardare»", async ({ page }) => {
  await propose(page);
  await expect(page.locator(".nx-plan-sum")).toContainText("27 sedute, 5 tolte");
  await expect(week(page, "2026-10-19").locator(".nx-plan-line")).toContainText("era 9 h 15");
  await openSession(page, "VO2max 3 × 4'");
  await expect(session(page)).toContainText("Qualità 1 di 8");
  await expect(session(page)).toContainText("era Soglia 4 × 8'");
  await page.keyboard.press("ArrowRight");
  await expect(session(page).locator("h2")).toContainText("Soglia 2 × 10'");
  await expect(page).toHaveURL(/voce=n\d+/);
  await page.keyboard.press("ArrowLeft");
  await expect(session(page).locator("h2")).toContainText("VO2max 3 × 4'");
  if (isPhone(page)) {
    // «Indietro» del telefono torna all'elenco, sulla seduta appena letta.
    await page.goBack();
    await expect(row(page, "VO2max 3 × 4'")).toBeFocused();
  }
  await page.getByRole("button", { name: "1 da guardare" }).click();
  await expect(session(page).getByRole("heading")).toHaveText("26 ottobre–1 novembre");
  await expect(session(page)).toContainText("Polarizzato 80/20");
});

test("ritocchi: giorno, durata e nota si ritrovano ricaricando e finiscono nel piano", async ({ page }) => {
  const s = await propose(page);
  await openSession(page, "Corsa facile");
  await session(page).getByRole("radio", { name: "ven 23" }).check({ force: true });
  await expect(session(page)).toContainText("Venerdì 23 ottobre");
  const before = await session(page).getByRole("group", { name: "Durata" }).getByRole("status").textContent();
  await session(page).getByRole("button", { name: "Accorcia" }).click();
  await expect(session(page).getByRole("group", { name: "Durata" }).getByRole("status")).not.toHaveText(before!);
  await session(page).getByLabel("Nota per l'atleta").fill("Piano piano.");
  await savedEdits(s).toMatchObject({ sessions: { 4: { date: "2026-10-23", notes: "Piano piano." } } });
  await page.reload();
  await expect(session(page).getByLabel("Nota per l'atleta")).toHaveValue("Piano piano.");
  await expect(session(page)).toContainText("Venerdì 23 ottobre");
  // Fuori dal periodo non si sposta: lunedì 19 sì, perché è il primo giorno.
  await expect(session(page).getByRole("radio", { name: "lun 19" })).toBeEnabled();
  await page.getByRole("button", { name: "Applica senza inviare" }).click();
  await expect(page).toHaveURL(/settimana=2026-10-19$/);
  const [p] = applied(s);
  expect(p.insert.find((w) => w.planned_date === "2026-10-23" && w.title === "Corsa facile")).toMatchObject({ notes_for_athlete: "Piano piano." });
  expect(s.applyCalls).toEqual([]);
});

test("ritocchi: «Rimetti quella di Claude» toglie tutto, anche una nota appena scritta", async ({ page }) => {
  const s = await propose(page);
  await openSession(page, "Corsa facile");
  await session(page).getByLabel("Nota per l'atleta").fill("Piano.");
  await session(page).getByRole("button", { name: "Allunga" }).click();
  await session(page).getByRole("button", { name: "Rimetti quella di Claude" }).click();
  await expect(session(page).getByLabel("Nota per l'atleta")).toHaveValue("");
  await expect(session(page).getByRole("button", { name: "Rimetti quella di Claude" })).toHaveCount(0);
  await savedEdits(s).toBeNull();
});

test("tenere quella di ora, escludere una nuova, tenere una tolta: e tornare indietro", async ({ page }) => {
  const s = await propose(page);
  await openSession(page, "VO2max 3 × 4'");
  await session(page).getByRole("button", { name: "Tieni quella di ora" }).click();
  await expect(session(page).locator("h2")).toContainText("Soglia 4 × 8'");
  await session(page).getByRole("button", { name: "Rimetti quella nuova" }).click();
  await expect(session(page).locator("h2")).toContainText("VO2max 3 × 4'");
  await session(page).getByRole("button", { name: "Tieni quella di ora" }).click();
  await openSession(page, "Forza: gambe e core");
  await session(page).getByRole("button", { name: "Escludi" }).click();
  await expect(session(page)).toContainText("esclusa");
  await openSession(page, "Tecnica in vasca");
  await session(page).getByRole("button", { name: "Tieni quella di ora" }).click();
  await expect(session(page).getByRole("button", { name: "Toglila" })).toBeVisible();
  await openWeek(page, "2026-10-19");
  await expect(page.locator(".nx-plan-sum")).toContainText("27 sedute, 4 tolte, 2 come ora");
  await page.getByRole("button", { name: "Applica senza inviare" }).click();
  await expect(page).toHaveURL(/settimana=2026-10-19$/);
  const [p] = applied(s);
  const titleOf = (x: { id: string }) => s.tables.workouts.find((w) => w.id === x.id)!.title;
  expect(p.keep.map(titleOf).sort()).toEqual(["Soglia 4 × 8'", "Tecnica in vasca"]);
  expect(p.insert.filter((w) => String(w.planned_date) < "2026-10-26").map((w) => w.title)).not.toContain("Forza: gambe e core");
});

test("i minuti di una settimana si ritoccano senza chiedere di nuovo a Claude", async ({ page }) => {
  const s = await propose(page);
  await openWeek(page, "2026-10-26");
  await page.getByRole("button", { name: "Cambia i minuti della settimana" }).click();
  const run = session(page).getByRole("group", { name: "Corsa, minuti della settimana" });
  await expect(run.getByRole("status")).toHaveText("4 h 25");
  await run.getByRole("button", { name: "Corsa, 10 minuti in meno" }).click();
  await run.getByRole("button", { name: "Corsa, 10 minuti in meno" }).click();
  await expect(run.getByRole("status")).toHaveText("4 h 05");
  await expect.poll(() => (request(s).targets as unknown as { own: { running?: Record<string, { total: number }> } }).own.running?.["2026-10-26"]?.total).toBe(245);
  await session(page).getByRole("button", { name: "Rimetti i minuti calcolati" }).click();
  await expect(run.getByRole("status")).toHaveText("4 h 25");
  expect(s.tables.plan_generations).toHaveLength(1);
});

test("«Scarta»: il motivo resta scritto e va nella nota della richiesta dopo", async ({ page }) => {
  const s = await propose(page);
  await page.getByRole("button", { name: "Scarta" }).click();
  await dialog(page).getByRole("button", { name: "Tienila" }).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(request(s).status).toBe("proposed");
  await page.getByRole("button", { name: "Scarta" }).click();
  await dialog(page).getByRole("radio", { name: "Troppo carico" }).check({ force: true });
  await dialog(page).getByRole("button", { name: "Scarta" }).click();
  await expect(page.getByRole("heading", { name: "Ripianifica" })).toBeVisible();
  await expect(page.getByLabel("Che cosa è cambiato")).toHaveValue("Proposta di prima scartata: troppo carico. ");
  expect(request(s)).toMatchObject({ status: "discarded", error: "troppo carico" });
  expect(applied(s)).toEqual([]);
  await main(page).click();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
  expect(String(request(s).user_prompt)).toContain("Proposta di prima scartata: troppo carico.");
});

test("in preparazione: si può andare altrove, e Squadra dice quando è pronta", async ({ page }) => {
  const s = planState();
  for (const r of s.tables.weekly_reviews) r.status = "approved";
  let answer = () => {};
  s.claudeGate = new Promise((r) => { answer = r; });
  await open(page, s);
  await main(page).click();
  await expect(page.getByRole("heading", { name: "In preparazione" })).toBeFocused();
  await page.getByRole("link", { name: "Torna alla squadra" }).click();
  // Prima vengono le sedute da inviare: la proposta in arrivo è fra le altre cose, e il pulsante non la propone.
  await page.getByRole("button", { name: /tutte le cose da fare/ }).click();
  await expect(page.locator(".nx-pop:popover-open")).toContainText("Proposta in preparazione");
  await page.keyboard.press("Escape");
  await expect(page.locator(".nx-top")).not.toContainText("proposta");
  answer();
  await expect(page.getByText("Proposta da leggere", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Giulia Ferri" }).click();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
  expect(s.tables.plan_generations).toHaveLength(1);
});

test("ricaricando durante l'attesa si aspetta la stessa richiesta", async ({ page }) => {
  const s = planState();
  let answer = () => {};
  s.claudeGate = new Promise((r) => { answer = r; });
  await open(page, s);
  await main(page).click();
  await expect(page.getByRole("heading", { name: "In preparazione" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "In preparazione" })).toBeVisible();
  answer();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible({ timeout: 15_000 });
  expect(s.tables.plan_generations).toHaveLength(1);
});

test("una seduta bloccata mentre Claude scrive resta, e la pagina lo dice", async ({ page }) => {
  const s = planState();
  let answer = () => {};
  s.claudeGate = new Promise((r) => { answer = r; });
  await open(page, s);
  await main(page).click();
  await expect(page.getByRole("heading", { name: "In preparazione" })).toBeVisible();
  await page.getByRole("link", { name: "Torna alla squadra" }).click();
  // Da un'altra pagina il coach blocca la corsa di giovedì 22.
  const mine = s.tables.workouts.find((w) => w.planned_date === "2026-10-22")!;
  mine.locked = true;
  s.tables.workout_events.push({ id: "bloccata", workout_id: mine.id, athlete_id: ATHLETE_ID, type: "locked", before: null, after: null, at: "2099-01-01T00:00:00Z" });
  await page.goto(PLAN + "?dialogo=ripianifica");
  await expect(page.getByRole("heading", { name: "In preparazione" })).toBeVisible();
  answer();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".nx-plan")).toContainText("Una seduta bloccata, aggiunta o spostata dopo la richiesta: resta");
  await page.getByRole("button", { name: "Applica senza inviare" }).click();
  await expect(page).toHaveURL(/settimana=2026-10-19$/);
  expect(applied(s)[0].keep.map((k) => k.id)).toContain(mine.id);
  expect(applied(s)[0].supersede.map((k) => k.id)).not.toContain(mine.id);
});

test("uscendo subito dopo «Genera la proposta» la richiesta parte lo stesso", async ({ page }) => {
  const s = await open(page);
  let go = () => {};
  const gate = new Promise<void>((r) => { go = r; });
  await page.route(/weekly_reviews/, async (route) => { await gate; await route.fallback(); });
  await main(page).click();
  await expect(main(page)).toHaveText("Preparo la richiesta");
  await page.goto("./#/");
  go();
  await expect.poll(() => s.tables.plan_generations.length).toBe(1);
  await expect.poll(() => request(s).raw_response ?? null).not.toBeNull();
});

test("annullando l'attesa si torna alle scelte, e la risposta che arriva dopo non riapre nulla", async ({ page }) => {
  const s = planState();
  let answer = () => {};
  s.claudeGate = new Promise((r) => { answer = r; });
  await open(page, s);
  await page.getByLabel("Che cosa è cambiato").fill("Meno bici.");
  await main(page).click();
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByLabel("Che cosa è cambiato")).toHaveValue("Meno bici.");
  answer();
  await expect.poll(() => request(s).status).not.toBe("proposed");
  await expect(page.getByRole("heading", { name: "Ripianifica" })).toBeVisible();
});

test("Claude non risponde: le scelte restano, e la proposta di prima è ancora lì", async ({ page }) => {
  const s = await propose(page);
  await page.getByRole("button", { name: "Cambia le scelte" }).click();
  await expect(page.getByText("C'è una proposta da leggere")).toBeVisible();
  s.claudeError = "overloaded";
  await page.getByLabel("Che cosa è cambiato").fill("Più corsa.");
  await main(page).click();
  await expect(page.getByRole("alert")).toContainText("il piano non è cambiato");
  await expect(page.getByLabel("Che cosa è cambiato")).toHaveValue("Più corsa.");
  await page.getByRole("button", { name: "Torna alla proposta" }).click();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
  expect(s.tables.plan_generations.map((g) => g.status)).toEqual(["proposed", "failed"]);
});

test("Claude a mano: si copia la richiesta e si incolla la risposta", async ({ page }) => {
  const s = await open(page);
  await page.getByText("Altre scelte").click();
  await page.getByRole("button", { name: "Usa Claude a mano" }).click();
  const box = dialog(page).getByLabel("Risposta di Claude");
  await box.fill("non è una risposta");
  await dialog(page).getByRole("button", { name: "Leggi la risposta" }).click();
  await expect(dialog(page).getByRole("alert")).toBeVisible();
  await expect(box).toHaveValue("non è una risposta");
  // Esc chiede, e la risposta incollata si ritrova anche tornando da un'altra pagina.
  await page.keyboard.press("Escape");
  const question = page.getByRole("alertdialog");
  await expect(question).toBeVisible();
  // Un altro Esc chiude la domanda, e non la riapre.
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await page.waitForTimeout(200);
  await expect(question).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Continua", exact: true }).click();
  await expect(box).toHaveValue("non è una risposta");
  await page.goto("./#/");
  await expect(page.locator(".nx-squad")).toBeVisible();
  await page.goto(PLAN + "?dialogo=ripianifica");
  await expect(box).toHaveValue("non è una risposta");
  await box.fill(JSON.stringify(s.claudeResponse));
  await dialog(page).getByRole("button", { name: "Leggi la risposta" }).click();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
  expect(request(s)).toMatchObject({ status: "proposed", model: null });
});

test("«Applica e invia»: prima il riepilogo, poi l'esito; senza conferma non cambia nulla", async ({ page }) => {
  const s = await propose(page);
  await main(page).click();
  await expect(dialog(page).getByRole("heading")).toHaveText("Nuovo piano per Giulia");
  await expect(dialog(page).locator(".nx-numbers li")).toHaveText([/27\s*sedute nuove/, /5\s*tolte/]);
  await dialog(page).getByRole("button", { name: "Annulla" }).click();
  expect(applied(s)).toEqual([]);
  await main(page).click();
  await dialog(page).getByRole("button", { name: "Conferma e invia" }).click();
  await expect(page.getByRole("heading", { name: "Piano applicato" })).toBeVisible();
  expect(s.applyCalls.filter((c) => c.op === "create")).toHaveLength(27);
  await page.getByRole("button", { name: "Vai alla settimana" }).click();
  await expect(page).toHaveURL(/settimana=2026-10-19$/);
  await expect(page.locator(".nx-week .nx-row").first()).toBeVisible();
});

test("se zone e soglie non si leggono si vede prima di applicare, e il piano si può applicare lo stesso", async ({ page }) => {
  const s = await propose(page);
  s.settingsUnread = true;
  await main(page).click();
  await expect(dialog(page).getByRole("alert")).toContainText("Zone e soglie su Intervals.icu non lette");
  await expect(dialog(page).getByRole("button", { name: "Conferma e invia" })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Applica senza inviare" }).click();
  await expect(page).toHaveURL(/settimana=2026-10-19$/);
  expect([applied(s).length, s.applyCalls.length]).toEqual([1, 0]);
});

test("una soglia diversa si vede prima di applicare: si aggiorna Intervals.icu e parte tutto (ADR 0096)", async ({ page }) => {
  const s = await propose(page);
  s.icuSportSettings[1].threshold_pace = 1000 / 250;
  await main(page).click();
  await expect(dialog(page).locator(".nx-fixes")).toContainText("Corsa, passo di soglia 4:10/km");
  await expect(dialog(page).getByRole("button", { name: "Invia il resto" })).toBeVisible();
  await dialog(page).getByRole("button", { name: "Aggiorna Intervals.icu e invia" }).click();
  await expect(page.getByRole("heading", { name: "Piano applicato" })).toBeVisible();
  expect(s.sportApplyCalls).toEqual([expect.objectContaining({ discipline: "running", values: ["threshold"] })]);
  expect(s.applyCalls.filter((c) => c.op === "create").length).toBeGreaterThan(0);
});

test("una seduta da verificare non parte: la vecchia resta sul calendario, oppure «Toglila»", async ({ page }) => {
  const s = planState();
  // Giovedì 22 si può al massimo mezz'ora, e la corsa di prima è già sul calendario dell'atleta.
  const data = s.tables.athletes[0].data as { constraints: { days_available: Record<string, unknown>[] } };
  Object.assign(data.constraints.days_available.find((d) => d.day === "giovedi")!, { max_duration_minutes: 30 });
  const old = s.tables.workouts.find((w) => w.planned_date === "2026-10-22")!;
  s.tables.workout_sync.push({ ...s.tables.workout_sync[0], workout_id: old.id, remote_event_id: 9001, external_id: `pcoach:${old.id}`, synced_revision: 1, synced_date: "2026-10-22" });
  s.remoteEvents.set(9001, "t1");
  await propose(page, s);
  await openSession(page, "Corsa facile");
  await expect(session(page).locator(".nx-reason")).toBeVisible();
  await main(page).click();
  await expect(dialog(page).locator(".nx-numbers")).toContainText("da verificare");
  await expect(dialog(page).locator(".nx-old li")).toContainText("Resta la vecchia: Corsa facile, gio 22");
  await dialog(page).getByRole("button", { name: "Toglila" }).click();
  await dialog(page).getByRole("button", { name: "Conferma e invia" }).click();
  await expect(page.getByRole("heading", { name: "Piano applicato" })).toBeVisible();
  expect(s.applyCalls).toContainEqual({ workout_id: old.id, op: "delete" });
});

test("dopo aver applicato con una seduta aperta, «indietro» non riporta alla proposta", async ({ page }) => {
  const s = planState();
  await installMockBackend(page, s);
  await onMonday(page);
  await page.goto(PLAN);
  await expect(page.locator(".nx-week .nx-row").first()).toBeVisible();
  await page.goto(PLAN + "?dialogo=ripianifica");
  await main(page).click();
  await openSession(page, "Corsa facile");
  await page.getByRole("button", { name: "Applica senza inviare" }).click();
  await expect(page).toHaveURL(/settimana=2026-10-19$/);
  await page.goBack();
  await expect(page).not.toHaveURL(/dialogo=/);
  expect(applied(s)).toHaveLength(1);
});

test("dalla settimana di una proposta si scrivono i minuti, e il livello di tutte", async ({ page }) => {
  const s = await propose(page);
  await openWeek(page, "2026-10-26");
  await week(page, "2026-10-26").getByRole("button", { name: "Cambia i minuti della settimana" }).click();
  await session(page).getByRole("button", { name: /^Corsa, scrivi i minuti/ }).click();
  await dialog(page).getByLabel("Minuti", { exact: true }).fill("185");
  await dialog(page).getByRole("button", { name: "Fissa" }).click();
  await expect(session(page).getByRole("group", { name: "Corsa, minuti della settimana" })).toContainText("3 h 05");
  await expect.poll(() => (request(s).targets as unknown as { own: Record<string, Record<string, { total: number }>> } | null)?.own.running?.["2026-10-26"]?.total).toBe(185);
  await session(page).getByRole("button", { name: /^Corsa, scrivi i minuti/ }).click();
  await dialog(page).getByRole("button", { name: "Sedute, lungo e settimana di carico" }).click();
  await expect(dialog(page).getByRole("heading")).toContainText("una settimana di carico");
  await expect(dialog(page).getByLabel("Giorno del lungo")).toBeVisible();
});

test("«Solo i minuti»: nessuna richiesta a Claude, e una seduta può restare com'è", async ({ page }) => {
  const s = planState();
  s.tables.workouts = s.tables.workouts.filter((w) => w.planned_date !== "2026-10-25");
  await open(page, s);
  await page.getByRole("radio", { name: "Solo i minuti" }).check({ force: true });
  await main(page).click();
  await expect(page.getByRole("heading", { name: "Modifiche", exact: true })).toBeVisible();
  await expect(page.locator(".nx-plan-sum")).toContainText("13 sedute cambiano, 14 come ora");
  await openSession(page, "Corsa facile");
  await session(page).getByRole("button", { name: "Tieni quella di ora" }).click();
  await expect(session(page).getByRole("button", { name: "Rimetti quella nuova" })).toBeVisible();
  await openWeek(page, "2026-10-19");
  await expect(row(page, "Corsa facile")).toContainText("resta");
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByRole("heading", { name: "Ripianifica" })).toBeVisible();
  expect([s.tables.plan_generations.length, applied(s).length]).toEqual([0, 0]);
});

test("«Solo la qualità»: si leggono le sedute riscritte e se ne può lasciare una", async ({ page }) => {
  const s = planState();
  s.claudeResponse = { workouts: [{ n: 1, title: "Soglia 5 × 6'", objective: "Alza la soglia.", notes: "Costante", steps: [
    { kind: "step", role: "warmup", duration_sec: 900, zone: "Z2" }, { kind: "repeat", count: 5, steps: [{ kind: "step", role: "work", duration_sec: 360, zone: "Z4" }, { kind: "step", role: "recovery", duration_sec: 120, zone: "Z1" }] }, { kind: "step", role: "cooldown", duration_sec: 600, zone: "Z1" }] }] };
  await open(page, s);
  await page.getByRole("radio", { name: "Solo la qualità" }).check({ force: true });
  await expect(page.locator(".nx-plan-tools")).toContainText("8 sedute di qualità da riscrivere");
  await main(page).click();
  await expect(page.locator(".nx-plan-sum")).toContainText("1 seduta cambia");
  await openSession(page, "Soglia 5 × 6'");
  await session(page).getByRole("button", { name: "Tieni quella di ora" }).click();
  await expect(session(page).locator("h2")).toContainText("Soglia 4 × 8'");
  await expect(page.locator("#shell-actions button").first()).toBeDisabled();
  await session(page).getByRole("button", { name: "Rimetti quella nuova" }).click();
  await page.getByRole("button", { name: "Applica senza inviare" }).click();
  await expect(page).toHaveURL(/settimana=2026-10-19$/);
  expect(s.tables.workouts.find((w) => w.planned_date === "2026-10-20")).toMatchObject({ title: "Soglia 5 × 6'", discipline: "running" });
  expect(s.applyCalls).toEqual([]);
});

test("«Tieni quella di ora» scelto in «Solo la qualità» non passa a «Solo i minuti»", async ({ page }) => {
  const s = planState();
  s.tables.workouts = s.tables.workouts.filter((w) => w.planned_date !== "2026-10-25");
  s.claudeResponse = { workouts: [{ n: 2, title: "Bici 5 × 6'", objective: "Alza la soglia.", notes: "Costante", steps: [
    { kind: "step", role: "warmup", duration_sec: 900, zone: "Z2" }, { kind: "repeat", count: 5, steps: [{ kind: "step", role: "work", duration_sec: 360, zone: "Z4" }, { kind: "step", role: "recovery", duration_sec: 120, zone: "Z1" }] }, { kind: "step", role: "cooldown", duration_sec: 600, zone: "Z1" }] }] };
  await open(page, s);
  await page.getByRole("radio", { name: "Solo la qualità" }).check({ force: true });
  await main(page).click();
  await openSession(page, "Bici 5 × 6'");
  await session(page).getByRole("button", { name: "Tieni quella di ora" }).click();
  await openWeek(page, "2026-10-19");
  const ride = row(page, "Bici con salite medie");
  await expect(ride).toContainText("resta quella di ora");
  await page.getByRole("button", { name: "Cambia le scelte" }).click();
  await page.getByRole("radio", { name: "Solo i minuti" }).check({ force: true });
  await main(page).click();
  await openWeek(page, "2026-10-19");
  await expect(ride).toContainText("era 2 h 15");
  await expect(ride).not.toContainText("resta");
});

test("senza un piano si genera: dalla pagina vuota alle scelte, e «indietro» torna lì", async ({ page }) => {
  const s = planState();
  Object.assign(s.tables, { workouts: [], training_plans: [], workout_sync: [] });
  await open(page, s, "?dialogo=genera");
  await expect(page.getByRole("heading", { name: "Genera il piano" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sedute", exact: true })).toHaveCount(0);
  await expect(page.locator(".nx-levels")).toContainText("decide Claude");
  await main(page).click();
  await expect(page.locator(".nx-plan-sum")).toContainText("sedute");
  await expect(page.locator(".nx-plan-sum")).not.toContainText("tolte");
});

test("senza rete i dati non si leggono: si riprova da lì", async ({ page }) => {
  const s = planState();
  await installMockBackend(page, s);
  let broken = true;
  await page.route("**/rest/v1/plan_generations**", (route) => (broken ? route.fulfill({ status: 500, body: "{}" }) : route.fallback()));
  await onMonday(page);
  await page.goto(`${PLAN}?dialogo=ripianifica`);
  await expect(page.getByText("Non riesco a leggere la proposta")).toBeVisible();
  await expect(main(page)).toHaveCount(0);
  broken = false;
  await page.getByRole("button", { name: "Riprova" }).first().click();
  await expect(page.getByRole("heading", { name: "Ripianifica" })).toBeVisible();
});
