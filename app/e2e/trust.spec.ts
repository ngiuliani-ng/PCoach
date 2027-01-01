// L'app dice la verità e non perde il lavoro del coach (ADR 0088, 0089): ciò che cambia mentre si aspetta, le letture
// non riuscite, le scelte lasciate a metà. Nel server finto oggi è sabato 10 ottobre 2026.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, onCalendar, SUPABASE_URL, type MockState } from "./mockBackend";
import { planState } from "./planState";
import { onMonday } from "./seasonState";
import { athleteId, squadState } from "./squadState";

test.describe.configure({ mode: "parallel" });

const A = `./#/atleta/${ATHLETE_ID}`;
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;
const idOf = (s: MockState, title: string) => String(s.tables.workouts.find((w) => w.title === title)!.id);
const send = (page: Page) => page.locator("#shell-actions button.solid");
const main = send;
const review = (page: Page) => page.getByRole("dialog");
const heading = (page: Page) => review(page).getByRole("heading", { level: 2 });
const message = (page: Page) => page.getByLabel("Messaggio per l'atleta");
const wait = (page: Page, ms: number) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);

/** Il riepilogo ignora un doppio tocco sul pulsante che lo apre. */
async function confirm(page: Page) {
  await wait(page, 400);
  await review(page).getByRole("button", { name: "Conferma e invia" }).click();
}
async function fromPlanMenu(page: Page, name: string) {
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await page.getByRole("button", { name }).click();
}

// ---------- Invii ----------
test("seduta cambiata dall'atleta durante l'invio: non si sovrascrive, e il coach sceglie quale tenere", async ({ page }) => {
  const s = createState();
  const tempo = idOf(s, "Tempo");
  s.changedOnceIds.add(tempo);
  await installMockBackend(page, s);
  await page.goto(`${A}/piano?settimana=2026-10-12`);
  await send(page).click();
  await expect(review(page).locator(".nx-lines > li")).toHaveCount(4);
  await confirm(page);
  await expect(heading(page)).toHaveText("3 inviate, 1 non partita");
  await expect(review(page).locator(".nx-lines > li").filter({ hasText: "Tempo" })).toContainText("L'atleta l'ha cambiata su Intervals.icu nel frattempo");
  const row = () => s.tables.workout_sync.find((r) => r.workout_id === tempo)!;
  expect(row()).toMatchObject({ synced_revision: 1, state: "synced" });
  expect(s.applyCalls).toHaveLength(4);

  // «Riprova» non la rimanda sopra la sua: chiede, e niente è già scelto.
  await review(page).getByRole("button", { name: "Riprova 1 seduta" }).click();
  const decide = review(page).locator(".nx-decide");
  await expect(decide.locator("fieldset")).toHaveCount(1);
  await expect(decide).toContainText("Giulia l'ha cambiata sul calendario");
  await expect(decide.locator("input:checked")).toHaveCount(0);
  await expect(review(page).getByRole("button", { name: "Conferma e invia" })).toBeDisabled();
  expect(s.applyCalls).toHaveLength(4);
  await decide.getByRole("radio", { name: "Rimetti quella di PCoach" }).check({ force: true });
  await confirm(page);
  await expect(heading(page)).toHaveText("1 inviata");
  expect(s.applyCalls.slice(4)).toEqual([{ workout_id: tempo, op: "overwrite" }]);
  expect(row()).toMatchObject({ synced_revision: 2, state: "synced" });
});

test("tolta dal calendario e poi rimessa: torna fra quelle da inviare, e si crea di nuovo", async ({ page }) => {
  const s = createState();
  const lungo = idOf(s, "Lungo");
  await installMockBackend(page, s);
  const session = `${A}/piano?settimana=2026-10-12&seduta=${lungo}`;
  await page.goto(session);
  await page.getByRole("button", { name: "Togli la seduta" }).click();
  await expect(send(page)).toHaveText("Approva e invia 5 sedute");
  await send(page).click();
  await confirm(page);
  await expect(heading(page)).toHaveText("5 inviate");
  expect(s.applyCalls).toContainEqual({ workout_id: lungo, op: "delete" });
  await review(page).getByRole("button", { name: "Chiudi" }).last().click();
  await expect(send(page)).toHaveCount(0);

  await page.goto(session);
  await page.reload();
  await page.getByRole("button", { name: "Rimetti la seduta" }).click();
  await expect(send(page)).toHaveText("Approva e invia");
  await send(page).click();
  await expect(review(page).locator(".nx-lines > li")).toHaveCount(1);
  await confirm(page);
  await expect(heading(page)).toHaveText("1 inviata");
  expect(s.applyCalls.at(-1)).toEqual({ workout_id: lungo, op: "create" });
  expect(s.tables.workouts.find((w) => w.id === lungo)!.status).toBe("approved");
});

// ---------- Messaggio per l'atleta ----------
/** La risposta di «Rigenera» arriva solo quando si chiama la funzione restituita. */
async function holdFeedback(page: Page): Promise<() => void> {
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  await page.route("**/functions/v1/weekly-feedback", async (route) => {
    if (route.request().method() === "POST") await gate;
    await route.fallback();
  });
  return release;
}
async function rewrite(page: Page) {
  await page.getByRole("button", { name: "Rigenera" }).click();
  await review(page).getByRole("button", { name: "Rigenera", exact: true }).click();
}
const rewriting = (page: Page) => page.getByText("Claude riscrive il messaggio. Puoi andare altrove.");

test("cambiando atleta mentre Claude riscrive, il messaggio dell'altro atleta non cambia", async ({ page }) => {
  const s = createState();
  const other = "ATL00002";
  const first = s.tables.athletes[0];
  const data = structuredClone(first.data) as { meta: { athlete_id: string }; identity: { nome: string; cognome: string } };
  Object.assign(data.identity, { nome: "Bruno", cognome: "Neri" });
  data.meta.athlete_id = other;
  s.tables.athletes.push({ ...first, id: other, data });
  s.tables.weekly_reviews.push({ ...s.tables.weekly_reviews[0], id: "review-b", athlete_id: other, output_text: "Ciao Bruno." });
  // La settimana che inizia di Giulia è ridotta: la frase che lo dice è solo per lei.
  s.tables.training_plans[0].weeks_meta = [{ week_start: "2026-10-12", label: "Carico", is_deload: false, reduced: { on: "2026-10-10", kept_quality: false } }];
  await installMockBackend(page, s);
  await onMonday(page);
  const release = await holdFeedback(page);
  await page.goto(`${A}/feedback`);
  await rewrite(page);
  await expect(rewriting(page)).toBeVisible();
  await page.getByRole("button", { name: "Giulia Ferri, cambia atleta" }).click();
  await page.getByRole("link", { name: "Bruno Neri", exact: true }).click();
  await expect(message(page)).toHaveValue("Ciao Bruno.");
  release();
  await expect(page.getByText("Feedback pronto da approvare.")).toBeVisible();
  await wait(page, 1600); // il testo si salva da solo dopo un secondo
  await expect(message(page)).toHaveValue("Ciao Bruno.");
  const bruno = s.tables.weekly_reviews.filter((r) => r.athlete_id === other);
  expect(bruno).toHaveLength(1);
  expect(bruno[0]).toMatchObject({ id: "review-b", status: "draft", output_text: "Ciao Bruno." });
  expect(bruno[0].coach_text ?? null).toBeNull();
  const giulia = s.tables.weekly_reviews.find((r) => r.athlete_id === ATHLETE_ID && r.status === "draft")!;
  expect(giulia.output_text).toBe("Testo riscritto da Claude.");
});

test("mentre Claude riscrive il messaggio non si modifica e non si approva; la pagina resta dov'è", async ({ page }) => {
  const s = createState();
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => {} } }));
  await installMockBackend(page, s);
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 480 });
  const release = await holdFeedback(page);
  await page.goto(`${A}/feedback`);
  await page.getByText("Altri dati").click();
  await page.evaluate(() => scrollTo(0, 200));
  await page.getByRole("button", { name: "Rigenera" }).scrollIntoViewIfNeeded();
  const scroll = () => page.evaluate(() => scrollY);
  const before = await scroll();
  expect(before).toBeGreaterThan(100);
  await rewrite(page);
  await expect(rewriting(page)).toBeVisible();
  await expect(message(page)).not.toBeEditable();
  await expect(main(page)).toBeDisabled();
  release();
  await expect(message(page)).toHaveValue("Testo riscritto da Claude.");
  await expect(message(page)).toBeEditable();
  expect(Math.abs((await scroll()) - before)).toBeLessThan(120);
  // `click` di Playwright scorre da solo fino alla testata: qui si guarda se lo fa la pagina.
  await main(page).evaluate((b: HTMLElement) => b.click());
  await expect(page.locator(".nx-message").getByText("approvato", { exact: true })).toBeVisible();
  expect(Math.abs((await scroll()) - before)).toBeLessThan(120);
  expect(s.tables.weekly_reviews.find((r) => r.status === "approved")).toMatchObject({ output_text: "Testo riscritto da Claude." });
});

test("«Rigenera» con la rete che cade: il messaggio vecchio non si modifica e non si approva finché non è riletto", async ({ page }) => {
  let down = false;
  const s = createState();
  await installMockBackend(page, s);
  await page.route("**/functions/v1/weekly-feedback", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    // Il server ha già riscritto il messaggio, ma la risposta non arriva.
    down = true;
    s.tables.weekly_reviews[0].status = "superseded";
    s.tables.weekly_reviews.unshift({ ...s.tables.weekly_reviews[0], id: "review-2", revision: 2, status: "draft", output_text: "Testo riscritto da Claude." });
    return route.abort();
  });
  await page.route(`${SUPABASE_URL}/rest/v1/weekly_reviews**`, (route) => (down ? route.abort() : route.fallback()));
  await page.goto(`${A}/feedback`);
  await rewrite(page);
  const error = page.locator(".nx-message").getByRole("alert");
  // La lettura si ritenta da sola per qualche secondo: intanto il campo resta bloccato.
  await expect(message(page)).not.toBeEditable();
  await expect(error).toContainText("Non riesco a leggere i feedback", { timeout: 20_000 });
  await expect(message(page)).not.toBeEditable();
  await expect(main(page)).toBeDisabled();
  down = false;
  await error.getByRole("button", { name: "Riprova" }).click();
  await expect(message(page)).toHaveValue("Testo riscritto da Claude.");
  await expect(message(page)).toBeEditable();
  await expect(main(page)).toBeEnabled();
});

// ---------- Scelte del piano ----------
const PLAN = `${A}/piano`;
const from = (page: Page) => page.getByLabel("Dal", { exact: true });
const note = (page: Page) => page.getByLabel("Che cosa è cambiato");
const keep = (page: Page) => page.getByRole("checkbox", { name: /Soglia 4 × 8'/ });
/** Le sedute di adesso, con quelle da tenere. Sul telefono le settimane sono chiuse. */
async function openKept(page: Page) {
  await page.getByRole("button", { name: "Sedute", exact: true }).click();
  const line = page.locator('.nx-plan-weeks > li[data-week="2026-10-19"] .nx-plan-line');
  if ((await line.getAttribute("aria-expanded")) !== "true") await line.click();
}
async function openPlan(page: Page, s: MockState, query = "?dialogo=ripianifica") {
  await installMockBackend(page, s);
  await onMonday(page);
  await page.goto(PLAN + query);
}

test("«Ripianifica»: le scelte restano cambiando la data, andando altrove e ricaricando, e arrivano a Claude", async ({ page }) => {
  const s = planState();
  await openPlan(page, s);
  await expect(from(page)).toHaveValue("2026-10-19");
  await note(page).fill("Rientro da una trasferta");
  await openKept(page);
  await keep(page).click();
  // Una data nuova non toglie la spunta.
  await from(page).fill("2026-10-20");
  await from(page).blur();
  await expect(from(page)).toHaveValue("2026-10-20");
  await expect(keep(page)).toBeChecked();

  const same = async () => {
    await expect(from(page)).toHaveValue("2026-10-20");
    await expect(note(page)).toHaveValue("Rientro da una trasferta");
    await openKept(page);
    await expect(keep(page)).toBeChecked();
  };
  await page.getByRole("link", { name: "Squadra" }).click();
  await expect(page.locator(".nx-squad")).toBeVisible();
  await page.goBack();
  await same();
  await page.reload();
  await same();
  await main(page).click();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
  const kept = s.tables.workouts.find((w) => w.planned_date === "2026-10-20")!;
  expect(s.tables.plan_generations.at(-1)).toMatchObject({ from_date: "2026-10-20", reason: "Rientro da una trasferta", kept_workout_ids: [kept.id] });
  expect(String(s.tables.plan_generations.at(-1)!.user_prompt)).toContain("Rientro da una trasferta");
});

test("«Ricomincia da capo» toglie le scelte solo dopo averlo confermato", async ({ page }) => {
  await openPlan(page, planState());
  await note(page).fill("Rientro da una trasferta");
  await from(page).fill("2026-10-26");
  await from(page).blur();
  const again = page.getByRole("button", { name: "Ricomincia da capo" });
  await page.getByText("Altre scelte").click();
  await again.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Continua così" }).click();
  await expect(note(page)).toHaveValue("Rientro da una trasferta");
  await expect(from(page)).toHaveValue("2026-10-26");
  await again.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ricomincia" }).click();
  await expect(note(page)).toHaveValue("");
  await expect(from(page)).toHaveValue("2026-10-19");
  await page.reload();
  await expect(from(page)).toHaveValue("2026-10-19");
  await expect(note(page)).toHaveValue("");
});

test("«Solo i minuti»: i minuti fissati restano tornando dalle modifiche alle scelte; applicati, si riparte da capo", async ({ page }) => {
  const s = planState();
  // Il giorno della gara B c'è una seduta: con i soli minuti non si può togliere.
  s.tables.workouts = s.tables.workouts.filter((w) => w.planned_date !== "2026-10-25");
  await openPlan(page, s);
  await page.getByRole("radio", { name: "Solo i minuti" }).check({ force: true });
  const cell = page.getByRole("button", { name: /^Corsa, settimana del 26 ott/ });
  await cell.click();
  await page.getByRole("dialog").getByLabel("Minuti", { exact: true }).fill("200");
  await page.getByRole("dialog").getByRole("button", { name: "Fissa" }).click();
  await expect(cell).toHaveAccessibleName(/3 h 20, fissati da te/);
  await main(page).click();
  await expect(page.getByRole("heading", { name: "Modifiche" })).toBeVisible();
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ripianifica" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Solo i minuti" })).toBeChecked();
  await expect(cell).toHaveAccessibleName(/3 h 20, fissati da te/);
  expect(s.rpcCalls.map((c) => c.name)).not.toContain("update_workouts");

  await main(page).click();
  await page.getByRole("button", { name: "Applica senza inviare" }).click();
  // Il lavoro è nel piano: nessuna domanda, e la settimana che si apre è la prima cambiata.
  await expect(page).toHaveURL(/settimana=2026-10-19/);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(s.rpcCalls.map((c) => c.name)).toContain("update_workouts");
  expect(s.applyCalls).toEqual([]);
  await fromPlanMenu(page, "Ripianifica da…");
  await expect(page.getByRole("radio", { name: "Tutto" })).toBeChecked();
  await expect(cell).not.toHaveAccessibleName(/fissati da te/);
});

test("di lunedì, dal menu «Piano», si ripianifica dal lunedì dopo", async ({ page }) => {
  await openPlan(page, planState(), "");
  await fromPlanMenu(page, "Ripianifica da…");
  await expect(from(page)).toHaveValue("2026-10-19");
});

/** Solo il piano ha qualcosa da fare: messaggio approvato, sedute approvate e già sul calendario. */
function onlyPlan() {
  const s = createState();
  s.tables.weekly_reviews[0].status = "approved";
  s.tables.workouts = s.tables.workouts.filter((w) => w.status !== "cancelled").map((w) => ({ ...w, status: "approved", revision: 1 }));
  s.tables.workout_sync = [];
  s.remoteEvents.clear();
  s.tables.workouts.forEach((w, i) => onCalendar(s, String(w.id), 801 + i));
  return s;
}

test("«Gare cambiate» in Squadra apre «Ripianifica» dalla prima settimana che cambia e dice perché, senza chiedere niente a Claude", async ({ page }) => {
  const s = onlyPlan();
  (s.tables.athletes[0].data as { goals: { target_events: unknown[] } }).goals.target_events = [{ name: "Mezza", date: "2026-11-08", discipline: "running", priority: "A" }];
  s.tables.training_plans[0].weeks_meta = ["2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02"].map((week_start, i) => ({ week_start, label: `Carico ${i + 1}`, is_deload: false, phase: `carico ${i + 1} di 3` }));
  await installMockBackend(page, s);
  await page.goto("./#/");
  await expect(page.locator(".nx-first")).toHaveText("Gare cambiate");
  await page.getByRole("link", { name: "Giulia: ripianifica" }).click();
  await expect(page.getByRole("heading", { name: "Ripianifica" })).toBeVisible();
  await expect(from(page)).toHaveValue("2026-10-26");
  await expect(page.locator(".nx-alert").filter({ hasText: "Gare cambiate" })).toContainText("la settimana del 26 ott diventa tapering");
  expect(s.tables.plan_generations).toHaveLength(0);
});

test("un piano finito in Squadra apre «Prosegui il piano», senza chiedere niente a Claude", async ({ page }) => {
  const s = onlyPlan();
  s.tables.workouts = [];
  s.tables.workout_sync = [];
  s.tables.training_plans[0].end_date = "2026-10-09";
  await installMockBackend(page, s);
  await page.goto("./#/");
  await expect(page.locator(".nx-first")).toHaveText("Piano da fare");
  await page.getByRole("link", { name: "Giulia: prosegui il piano" }).click();
  await expect(page.getByRole("heading", { name: "Prosegui il piano" })).toBeVisible();
  await expect(page.getByLabel("Primo giorno")).toBeVisible();
  expect(s.tables.plan_generations).toHaveLength(0);
});

// ---------- Letture ----------
test("una lettura non riuscita non sembra un elenco vuoto, e «Riprova» rilegge", async ({ page }) => {
  test.slow(); // ogni lettura si ritenta da sola per qualche secondo
  let broken = "weekly_reviews";
  await installMockBackend(page, createState());
  await page.route(`${SUPABASE_URL}/rest/v1/**`, (route) => broken && route.request().method() === "GET" && route.request().url().includes(`/${broken}?`)
    ? route.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: '{"message":"errore"}' }) : route.fallback());
  await page.goto(`${A}/feedback`);
  const unread = page.locator(".nx-unread");
  await expect(unread).toContainText("Non riesco a leggere i feedback", { timeout: 20_000 });
  await expect(page.getByText("Nessun feedback")).toHaveCount(0);
  broken = "";
  await unread.getByRole("button", { name: "Riprova" }).click();
  await expect(message(page)).toBeVisible();

  broken = "athletes";
  await page.goto("./#/");
  await page.reload();
  await expect(page.getByText("Dati non letti")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("alert")).toContainText("Non riesco a leggere gli atleti");
  await expect(page.getByText("Nessun atleta")).toHaveCount(0);
  broken = "";
  await page.getByRole("button", { name: "Riprova" }).click();
  await expect(page.locator(".nx-squad tbody tr")).toContainText("Giulia Ferri");
});

test("Squadra si rilegge tornando sulla finestra", async ({ page }) => {
  const s = squadState();
  await installMockBackend(page, s);
  await page.goto("./#/");
  const marco = page.locator(".nx-squad tbody tr").filter({ hasText: "Marco Testa" }).locator(".nx-first");
  await expect(marco).toHaveText("Feedback");
  s.tables.weekly_reviews.find((r) => r.athlete_id === athleteId(5))!.status = "approved";
  // Al massimo una lettura ogni 30 secondi.
  await page.clock.setFixedTime(new Date("2026-10-10T10:01:00+02:00"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(marco).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Leggi i 2 feedback" })).toBeVisible();
});

test("una forma vecchia di giorni ha la sua data, in Squadra e nella pagina dell'atleta", async ({ page }) => {
  const s = createState();
  const status = (s.tables.athletes[0].data as { training_status: { load_metrics_log: unknown[] } }).training_status;
  status.load_metrics_log = [{ date: "2026-09-20", source: "intervals_icu_sync", ctl: 40, atl: 50, tsb: -10 }];
  await installMockBackend(page, s);
  await page.goto("./#/");
  const form = page.locator(".nx-squad tbody .c-form");
  await expect(form).toHaveText(/^\s*−10\s*20 set\s*$/);
  // Sul telefono in Squadra è solo più chiara: la data si legge aprendo l'atleta.
  if (!isPhone(page)) await expect(form.getByText("20 set")).toBeVisible();
  await page.goto(`${A}/panoramica`);
  await expect(page.locator(".nx-now")).toContainText("forma −10 al 20 set");
  await expect(page.locator(".nx-now").getByText("al 20 set")).toBeVisible();
});
