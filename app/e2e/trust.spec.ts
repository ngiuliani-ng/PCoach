// L'app dice la verita' e non perde il lavoro del coach (ADR 0088): correzioni dell'analisi UI/UX di dicembre 2026.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, SUPABASE_URL, type MockState } from "./mockBackend";
import { openPeriod, openSection } from "./helpers";

const A = `./#/atleta/${ATHLETE_ID}`;
const draftText = (page: Page) => page.locator(".review-text textarea");
const MONDAY = new Date("2026-10-12T08:30:00+02:00");
/** La risposta di weekly-feedback arriva solo quando si chiama la funzione restituita. */
async function holdFeedback(page: Page): Promise<() => void> {
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  await page.route("**/functions/v1/weekly-feedback", async (route) => {
    if (route.request().method() === "POST") await gate;
    await route.fallback();
  });
  return release;
}
const goals = (s: MockState) => (s.tables.athletes[0].data as { goals: { target_events: unknown[] } }).goals;

test("«Rigenera»: la rotella è sul suo pulsante, il campo non si modifica e la pagina resta ferma", async ({ page }) => {
  await installMockBackend(page, createState());
  const release = await holdFeedback(page);
  await page.goto(`${A}/feedback`);
  const regenerate = page.getByRole("button", { name: "Rigenera" });
  await regenerate.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);
  await regenerate.click();
  await expect(regenerate.locator(".spin")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Approva", exact: true }).locator(".spin")).toHaveCount(0);
  await expect(draftText(page)).not.toBeEditable();
  await expect(page.getByText("Claude riscrive il messaggio")).toBeVisible();
  release();
  await expect(draftText(page)).toHaveValue("Testo riscritto da Claude.");
  await expect(draftText(page)).toBeEditable();
  expect(Math.abs((await page.evaluate(() => scrollY)) - before)).toBeLessThan(120);
});

test("«Approva» non riporta la pagina in cima", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto(`${A}/feedback`);
  const approve = page.getByRole("button", { name: "Approva", exact: true });
  await approve.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(300);
  await approve.click();
  await expect(page.getByText("Feedback approvato.", { exact: true })).toBeVisible();
  await expect(page.locator(".feedback-note")).toBeInViewport();
});

test("«Rigenera» su un feedback approvato chiede prima di sostituire il messaggio", async ({ page }) => {
  const state = createState();
  Object.assign(state.tables.weekly_reviews[0], { status: "approved", output_text: "Il mio messaggio.", approved_at: "2026-10-12T08:00:00Z" });
  await installMockBackend(page, state);
  await page.goto(`${A}/feedback`);
  await page.getByRole("button", { name: "Rigenera" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Tieni il messaggio" }).click();
  await expect(page.getByText("Il mio messaggio.")).toBeVisible();
  expect(state.tables.weekly_reviews).toHaveLength(1);
  await page.getByRole("button", { name: "Rigenera" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Sostituisci il messaggio" }).click();
  await expect(draftText(page)).toHaveValue("Testo riscritto da Claude.");
});

test("un'attività arrivata dopo la valutazione: il feedback lo dice; a mano senza attività no", async ({ page }) => {
  const state = createState();
  const id = "00000000-0000-4000-8000-000000000088";
  const w = { ...state.tables.workouts[0], id, planned_date: "2026-10-09", title: "Uscita lunga", completed_at: "2026-10-09T18:00:00Z", completion_source: "intervals", completed_activity_id: "a2" as string | null, completion_outcome: "completed" };
  state.tables.workouts.push(w);
  const input = state.tables.weekly_reviews[0].input as { sessions: { title: string; workout_id: string }[] };
  input.sessions.find((s) => s.title === "Uscita lunga")!.workout_id = id;
  await installMockBackend(page, state);
  await page.goto(`${A}/feedback`);
  await expect(page.getByRole("row", { name: /Uscita lunga/ })).toContainText("Svolta, da valutare");
  await expect(page.getByText("Ora risulta svolta una seduta che mancava: premi «Rigenera» per aggiornare il feedback.")).toBeVisible();
  // Il lungo fatto il lunedì dopo: il server non lo legge, rigenerare non cambierebbe nulla.
  Object.assign(state.tables.workouts.find((x) => x.id === id)!, { completed_at: "2026-10-12T05:00:00Z" });
  await page.reload();
  await expect(page.getByRole("row", { name: /Uscita lunga/ })).toContainText("Nessuna attività registrata");
  await expect(page.getByText("Ora risulta svolta")).toHaveCount(0);
  Object.assign(state.tables.workouts.find((x) => x.id === id)!, { completed_at: "2026-10-09T18:00:00Z", completion_source: "manual", completed_activity_id: null });
  await page.reload();
  await expect(page.getByRole("row", { name: /Uscita lunga/ })).toContainText("Nessuna attività registrata");
  await expect(page.getByText("Ora risulta svolta")).toHaveCount(0);
});

test("«Ripianifica» con scelte fatte non si chiude senza chiedere, in nessun modo", async ({ page, isMobile }) => {
  await installMockBackend(page, createState());
  await page.goto(`${A}/piano`);
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await page.getByRole("button", { name: "Ripianifica da…" }).click();
  const dialog = page.getByRole("dialog", { name: "Ripianifica da una data" });
  const note = dialog.getByLabel("Cosa è cambiato");
  await note.fill("Rientro da un raffreddore");
  const ask = page.getByRole("alertdialog");
  const ways = [
    // Sul telefono il dialogo occupa tutto lo schermo: non c'e' un «fuori» da toccare.
    ...(isMobile ? [] : [() => page.locator(".sheet-backdrop").click({ position: { x: 3, y: 3 } })]),
    () => page.keyboard.press("Escape"),
    () => dialog.getByRole("button", { name: "Chiudi" }).click(),
    () => dialog.getByRole("button", { name: "Annulla" }).click(),
    () => page.goBack()
  ];
  for (const close of ways) {
    await close();
    await ask.getByRole("button", { name: "Continua" }).click();
    await expect(ask).toHaveCount(0);
    await expect(note).toHaveValue("Rientro da un raffreddore");
  }
  await dialog.getByRole("button", { name: "Annulla" }).click();
  await ask.getByRole("button", { name: "Chiudi e perdi le scelte" }).click();
  await expect(dialog).toHaveCount(0);
  // Senza scelte si chiude subito, anche dopo una spunta messa e tolta.
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await page.getByRole("button", { name: "Ripianifica da…" }).click();
  await expect(note).toHaveValue("");
  await dialog.getByRole("checkbox", { name: /Lungo/ }).check();
  await dialog.getByRole("checkbox", { name: /Lungo/ }).uncheck();
  await dialog.getByRole("button", { name: "Annulla" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(ask).toHaveCount(0);
});

test("cambiando la data le sedute da mantenere restano spuntate", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto(`${A}/piano?dialogo=ripianifica`);
  const dialog = page.getByRole("dialog");
  const keep = dialog.getByRole("checkbox", { name: /Lungo/ });
  await keep.check();
  await openPeriod(dialog);
  await dialog.getByLabel("Ripianifica da").fill("2026-10-14");
  await dialog.getByLabel("Ripianifica da").blur();
  await expect(dialog.getByText(/dal 14 ott/).first()).toBeVisible();
  await expect(keep).toBeChecked();
});

test("dal riquadro «La settimana che inizia» si ripianifica quella settimana; dal menu il lunedì dopo", async ({ page }) => {
  const state = createState();
  Object.assign((state.tables.weekly_reviews[0].input as { metrics: { sessions: object } }).metrics.sessions, { completed: 1, not_recorded: 3 });
  await installMockBackend(page, state);
  await page.clock.setFixedTime(MONDAY);
  await page.goto(`${A}/feedback`);
  await page.getByRole("region", { name: "La settimana che inizia" }).getByRole("button", { name: "Ripianifica" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".regen-period summary").first()).toContainText("dal 12 ott");
  await dialog.getByRole("button", { name: "Annulla" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await page.getByRole("button", { name: "Ripianifica da…" }).click();
  await expect(dialog.locator(".regen-period summary").first()).toContainText("dal 19 ott");
});

test("«Gare cambiate» apre «Ripianifica» sulla prima settimana che cambia e dice perché", async ({ page }) => {
  const state = createState();
  goals(state).target_events = [{ name: "Mezza", date: "2026-11-08", discipline: "running", priority: "A" }];
  state.tables.training_plans[0].weeks_meta = ["2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02"].map((week_start, i) => ({ week_start, label: `Carico ${i + 1}`, is_deload: false, phase: `carico ${i + 1} di 3` }));
  await installMockBackend(page, state);
  await page.goto("./#/");
  await page.getByRole("link", { name: "Ripianifica" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".regen-period summary").first()).toContainText("2 settimane, dal 26 ott");
  await expect(dialog.getByRole("note").filter({ hasText: "Gare cambiate" })).toContainText("la settimana del 26 ott diventa tapering");
});

test("sole bozze: il Piano non dice «allineata con Intervals.icu»", async ({ page }) => {
  const state = createState();
  state.tables.workout_sync = [];
  state.tables.workouts = state.tables.workouts.filter((w) => w.title !== "Forza massima").map((w) => ({ ...w, status: "draft" }));
  await installMockBackend(page, state);
  await page.goto(`${A}/piano?settimana=2026-10-12`);
  const sent = page.locator(".week-figures > div").first();
  await expect(sent).toHaveText(/^Sedute\s*4\s*4 in bozza$/);
});

test("una lettura fallita non sembra un elenco vuoto, e «Riprova» rilegge", async ({ page }) => {
  let broken = "weekly_reviews";
  await installMockBackend(page, createState());
  await page.route(`${SUPABASE_URL}/rest/v1/**`, (route) => broken && route.request().method() === "GET" && route.request().url().includes(`/${broken}?`)
    ? route.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: '{"message":"errore"}' }) : route.fallback());
  await page.goto(`${A}/feedback`);
  const alert = page.getByRole("tabpanel", { name: /Feedback/ }).getByRole("alert");
  await expect(alert).toContainText("Non riesco a leggere i feedback");
  await expect(page.getByText("Nessun feedback ancora")).toHaveCount(0);
  broken = "";
  await alert.getByRole("button", { name: "Riprova" }).click();
  await expect(draftText(page)).toBeVisible();

  broken = "athletes";
  await page.goto("./#/");
  await page.reload();
  const list = page.locator(".todo-page").getByRole("alert");
  await expect(list).toContainText("Non riesco a leggere gli atleti");
  await expect(page.getByText("Crea la prima scheda")).toHaveCount(0);
  broken = "";
  await list.getByRole("button", { name: "Riprova" }).click();
  await expect(page.getByRole("heading", { name: "Da fare" })).toBeVisible();
});

test("«Da fare» si rilegge tornando sulla finestra", async ({ page }) => {
  const state = createState();
  await installMockBackend(page, state);
  await page.goto("./#/");
  await expect(page.getByText("Feedback della settimana del 5 ott da approvare")).toBeVisible();
  state.tables.weekly_reviews[0].status = "approved";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("Feedback della settimana del 5 ott da approvare")).toHaveCount(0);
});

test("un carico fermo da giorni ha la data nella barra laterale; l'errore di Claude è in italiano", async ({ page }) => {
  const state = createState();
  (state.tables.athletes[0].data as { training_status: { load_metrics_log: unknown[] } }).training_status.load_metrics_log = [{ date: "2026-09-20", source: "intervals_icu_sync", ctl: 40, atl: 50, tsb: -10 }];
  Object.assign(state.tables.weekly_reviews[0], { status: "generation_failed", error: "Claude: Overloaded", output: null, output_text: null });
  await installMockBackend(page, state);
  await page.goto("./#/");
  await expect(page.getByText("Claude è sovraccarico: riprova fra qualche minuto.")).toBeVisible();
  await expect(page.locator(".athlete-item", { hasText: "Giulia Ferri" })).toContainText("TSB −10, 20 set");
});

test("«Solo i minuti»: anche dall'anteprima i minuti cambiati si perdono solo con una conferma", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto(`${A}/piano?dialogo=ripianifica`);
  const dialog = page.getByRole("dialog", { name: "Ripianifica da una data" });
  await dialog.getByRole("button", { name: "Solo i minuti" }).click();
  const cell = dialog.locator(".minutes-table input:visible").first();
  await cell.fill("200");
  await cell.blur();
  await dialog.getByRole("button", { name: "Mostra le modifiche" }).click();
  await dialog.getByRole("button", { name: "Annulla" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Continua" }).click();
  // Applicando, il lavoro è nel piano: nessuna domanda.
  await dialog.getByRole("button", { name: "Applica senza inviare" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
});

test("«Rigenera» con la rete che cade: la bozza vecchia non si modifica finché non è riletta", async ({ page }) => {
  let down = false;
  const state = createState();
  await installMockBackend(page, state);
  await page.route("**/functions/v1/weekly-feedback", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    // Il server ha già riscritto la bozza, ma la risposta non arriva.
    down = true;
    state.tables.weekly_reviews[0].status = "superseded";
    state.tables.weekly_reviews.unshift({ ...state.tables.weekly_reviews[0], id: "review-2", revision: 2, status: "draft", output_text: "Testo riscritto da Claude." });
    return route.abort();
  });
  await page.route(`${SUPABASE_URL}/rest/v1/weekly_reviews**`, (route) => (down ? route.abort() : route.fallback()));
  await page.goto(`${A}/feedback`);
  await page.getByRole("button", { name: "Rigenera" }).click();
  const error = page.locator(".fw-message").getByRole("alert");
  // supabase-js ritenta da solo una lettura per qualche secondo; intanto il campo resta bloccato.
  await expect(draftText(page)).not.toBeEditable();
  await expect(error).toContainText("Non riesco a leggere i feedback", { timeout: 20_000 });
  await expect(draftText(page)).not.toBeEditable();
  await expect(page.getByRole("button", { name: "Approva", exact: true })).toBeDisabled();
  down = false;
  await error.getByRole("button", { name: "Riprova" }).click();
  await expect(draftText(page)).toHaveValue("Testo riscritto da Claude.");
  await expect(draftText(page)).toBeEditable();
});

test("cambiando atleta mentre Claude rigenera, il messaggio dell'altro atleta non cambia", async ({ page }) => {
  const state = createState();
  const other = "ATL00002";
  const first = state.tables.athletes[0];
  const data = structuredClone(first.data) as { identity: { nome: string; cognome: string } };
  Object.assign(data.identity, { nome: "Bruno", cognome: "Neri" });
  state.tables.athletes.push({ ...first, id: other, data });
  state.tables.weekly_reviews.push({ ...state.tables.weekly_reviews[0], id: "review-b", athlete_id: other, output_text: "Ciao Bruno." });
  state.tables.training_plans[0].weeks_meta = [{ week_start: "2026-10-12", label: "Carico", is_deload: false, reduced: { on: "2026-10-10", kept_quality: false } }];
  await installMockBackend(page, state);
  const release = await holdFeedback(page);
  await page.goto(`${A}/feedback`);
  await page.getByRole("button", { name: "Rigenera" }).click();
  await expect(page.getByText("Claude riscrive il messaggio")).toBeVisible();
  await page.evaluate((id) => { location.hash = `#/atleta/${id}/feedback`; }, other);
  await expect(draftText(page)).toHaveValue("Ciao Bruno.");
  release();
  await expect(page.getByText("Feedback pronto da approvare.")).toBeVisible();
  await expect(draftText(page)).toHaveValue("Ciao Bruno.");
  expect(state.tables.weekly_reviews.find((r) => r.id === "review-b")!.coach_text ?? null).toBeNull();
});

// ---------- Bachi del censimento di dicembre 2026 (ADR 0089) ----------

test("dopo «Salva» la scheda non risulta modificata altrove; se lo è davvero, sì", async ({ page }) => {
  const state = createState();
  await installMockBackend(page, state);
  // L'elenco degli atleti si rilegge ogni 15 secondi: qui ogni secondo.
  await page.addInitScript(() => {
    const every = window.setInterval.bind(window);
    window.setInterval = ((f: TimerHandler, ms?: number, ...a: unknown[]) => every(f, ms === 15000 ? 1000 : ms, ...a)) as typeof window.setInterval;
  });
  await page.goto(`${A}/profilo`);
  await openSection(page, "Identità");
  await page.getByLabel("Cognome", { exact: true }).fill("Rinominato");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Scheda salvata.", { exact: true })).toBeVisible();
  const reread = async () => { for (let i = 0; i < 2; i++) await page.waitForResponse((r) => r.url().includes("/rest/v1/athletes") && r.request().method() === "GET"); };
  await reread();
  await expect(page.getByText("Questa scheda è stata modificata altrove.")).toHaveCount(0);
  state.tables.athletes[0].updated_at = "2026-10-09T09:00:00.123456+00:00";
  await reread();
  await expect(page.getByText("Questa scheda è stata modificata altrove.")).toBeVisible();
});

test("«Rigenera» senza risposta di Claude: il messaggio approvato resta, e la pagina dice che cosa è successo", async ({ page }) => {
  const state = createState();
  Object.assign(state.tables.weekly_reviews[0], { status: "approved", output_text: "Il mio messaggio.", approved_at: "2026-10-12T08:00:00Z" });
  state.regenerateFails = "Claude: nessuna risposta entro 100 s";
  await installMockBackend(page, state);
  await page.goto(`${A}/feedback`);
  await page.getByRole("button", { name: "Rigenera" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Sostituisci il messaggio" }).click();
  await expect(page.getByRole("alert")).toContainText("Resta quello di prima");
  await expect(page.getByText("Il mio messaggio.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Il mio messaggio.")).toBeVisible();
  await expect(page.getByText(/L'ultimo «Rigenera» non è riuscito/)).toBeVisible();
});

test("durata di uno step: svuotando il campo e riscrivendo il numero l'unità non cambia", async ({ page }) => {
  const state = createState();
  const w = state.tables.workouts.find((x) => x.title === "Corsa rigenerativa")!;
  w.planned_date = "2026-10-10";
  w.structure = { version: 2, steps: [
    { kind: "step", role: "warmup", duration: { type: "time", seconds: 45 }, target: { zone: 2 } },
    { kind: "step", role: "steady", duration: { type: "distance", meters: 5000 }, target: { zone: 2 } }
  ] };
  await installMockBackend(page, state);
  await page.goto(`${A}/piano`);
  await page.getByRole("button", { name: /Apri Corsa rigenerativa/ }).click();
  await page.getByRole("button", { name: /^Modifica/ }).first().click();
  for (const [i, unit, value] of [[0, "s", "45"], [1, "km", "5"]] as const) {
    const field = page.getByLabel("Durata", { exact: true }).nth(i);
    await expect(page.getByLabel("Unità").nth(i)).toHaveValue(unit);
    await field.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Delete");
    await expect(page.getByLabel("Unità").nth(i)).toHaveValue(unit);
    await page.keyboard.type(value);
    await expect(page.getByLabel("Unità").nth(i)).toHaveValue(unit);
    await expect(field).toHaveValue(value);
  }
});

test("una seduta tolta da Intervals.icu, ripristinata e riapprovata risulta da sincronizzare", async ({ page }) => {
  const state = createState();
  const sync = state.tables.workout_sync[0];
  const w = state.tables.workouts.find((x) => x.id === sync.workout_id)!;
  Object.assign(w, { status: "approved", completed_at: null, planned_date: "2026-10-10" });
  Object.assign(sync, { state: "removed", remote_event_id: null, pending_delete: false });
  await installMockBackend(page, state);
  await page.goto(`${A}/piano`);
  const row = page.getByRole("button", { name: new RegExp(`Apri ${w.title as string}`) });
  await expect(row).toBeVisible();
  await expect(page.getByText("Rimossa da Intervals.icu")).toHaveCount(0);
  await page.getByRole("button", { name: /Sincronizza/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Conferma|^Sincronizza/ }).click();
  await expect.poll(() => state.applyCalls.filter((c) => c.workout_id === w.id)).toEqual([{ workout_id: w.id, op: "create" }]);
});

test("seduta cambiata dall'atleta durante l'invio: si rilegge la settimana e il coach sceglie quale tenere", async ({ page }) => {
  const state = createState();
  const sync = state.tables.workout_sync[0];
  const w = state.tables.workouts.find((x) => x.id === sync.workout_id)!;
  Object.assign(w, { status: "approved", completed_at: null, planned_date: "2026-10-10", revision: Number(sync.synced_revision) + 1 });
  state.changedOnceIds.add(String(w.id));
  await installMockBackend(page, state);
  await page.goto(`${A}/piano`);
  await page.getByRole("button", { name: /Sincronizza/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /^Conferma|^Sincronizza/ }).click();
  await expect(dialog.getByText(/L'atleta l'ha cambiata su Intervals.icu nel frattempo/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Riprova/ })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Rileggi la settimana" }).click();
  await expect(dialog.getByText("Modificate su Intervals.icu")).toBeVisible();
});
