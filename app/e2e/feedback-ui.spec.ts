// Verifica UI/UX del feedback settimanale (docs/audit/2026-10-feedback-settimanale-ui, ADR 0038):
// testo salvato in automatico, niente correzioni perse, settimane chiuse, preparazione di una settimana.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, appReady, createState, installMockBackend, type MockState } from "./mockBackend";

const LONG = Array.from({ length: 6 }, (_, i) => `Paragrafo ${i + 1}: la settimana è andata bene e il carico è in linea con il piano, continua così senza forzare.`).join("\n\n");

function approved(over: Record<string, unknown>) {
  const base = createState().tables.weekly_reviews[0];
  return { ...base, status: "approved", revision: 1, approved_at: "2026-10-05T08:00:00Z", ...over };
}

function withHistory(): MockState {
  const state = createState();
  state.tables.weekly_reviews.push(
    approved({ id: "r-28set", period_start: "2026-09-28", period_end: "2026-10-04", status: "generation_failed", approved_at: null, error: "Claude: API non raggiungibile" }),
    approved({ id: "r-21set", period_start: "2026-09-21", period_end: "2026-09-27", output_text: "Testo approvato per Giulia." }),
    { ...approved({ id: "r-14set", period_start: "2026-09-14", period_end: "2026-09-20" }), status: "skipped", output: null, output_text: null }
  );
  return state;
}

const cloud = (page: Page) => page.locator(".page-header .save-status");
const draftText = (page: Page) => page.locator("#feedback-review-1 textarea");

test("il testo corretto si salva da solo: nuvola rossa mentre scrivi, verde quando è salvato, e resta dopo un ricaricamento", async ({ page }) => {
  const state = createState();
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  await expect(cloud(page)).toHaveClass(/\bsaved\b/);
  await draftText(page).fill("Ciao Giulia, testo corretto dal coach.");
  await expect(cloud(page)).toHaveClass(/unsaved/);
  await expect(cloud(page)).toHaveClass(/\bsaved\b/);
  expect(state.tables.weekly_reviews[0].coach_text).toBe("Ciao Giulia, testo corretto dal coach.");
  // Nessuna scritta sotto il campo: lo stato lo dice la nuvola (decisione del coach).
  await expect(page.locator("#feedback-review-1")).not.toContainText("Salvato");
  await page.reload();
  await expect(draftText(page)).toHaveValue("Ciao Giulia, testo corretto dal coach.");
  // Tornare al testo di Claude: coach_text torna vuoto.
  await draftText(page).fill(String(state.tables.weekly_reviews[0].output_text));
  await draftText(page).blur();
  await expect.poll(() => state.tables.weekly_reviews[0].coach_text).toBeNull();
});

test("un salvataggio non riuscito: errore, nuvola rossa e domanda uscendo dalla scheda (FB-02)", async ({ page }) => {
  const state = createState();
  await installMockBackend(page, state);
  let fail = true;
  await page.route("http://e2e.supabase.test/rest/v1/weekly_reviews*", async (route) => {
    if (fail && route.request().method() === "PATCH") {
      return route.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ message: "rete non disponibile" }) });
    }
    return route.fallback();
  });
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  await draftText(page).fill("Correzione che non si salva.");
  await expect(page.getByRole("alert")).toHaveText("Testo del feedback non salvato: riprovo alla prossima modifica. Se il problema resta, controlla la connessione.");
  // Nessun dettaglio tecnico del server nel messaggio (audit A-19).
  await expect(page.getByRole("alert")).not.toContainText("rete non disponibile");
  await expect(cloud(page)).toHaveClass(/unsaved/);
  await page.getByRole("button", { name: "Chiudi messaggio" }).click();
  const menu = page.getByRole("button", { name: "Apri la barra laterale" });
  await appReady(page);
  if (await menu.isVisible().catch(() => false)) await menu.click();
  await page.getByRole("button", { name: "Impostazioni" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Le correzioni al testo del feedback non sono state salvate.");
  await dialog.getByRole("button", { name: "Resta" }).click();
  await expect(draftText(page)).toHaveValue("Correzione che non si salva.");
  // La rete torna: uscendo, il testo si salva e non si chiede nulla.
  fail = false;
  if (await page.locator(".sidebar.open").count()) await page.keyboard.press("Escape");
  await appReady(page);
  if (await menu.isVisible().catch(() => false)) await menu.click();
  await page.getByRole("button", { name: "Impostazioni" }).click();
  await expect(page.getByRole("heading", { name: "Impostazioni", level: 1 })).toBeVisible();
  expect(state.tables.weekly_reviews[0].coach_text).toBe("Correzione che non si salva.");
});

test("«Rigenera» con il testo corretto chiede conferma e, se non riesce, le correzioni restano (FB-01)", async ({ page }) => {
  const state = createState();
  state.regenerateError = "La valutazione è in elaborazione: riprova tra poco.";
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  await draftText(page).fill("Le mie correzioni.");
  const item = page.locator("#feedback-review-1");
  await item.getByRole("button", { name: "Rigenera" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("perdi le tue correzioni");
  await dialog.getByRole("button", { name: "Annulla" }).click();
  await expect(draftText(page)).toHaveValue("Le mie correzioni.");
  await item.getByRole("button", { name: "Rigenera" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Rigenera e perdi le correzioni" }).click();
  await expect(page.getByRole("alert")).toContainText("in elaborazione");
  await expect(draftText(page)).toHaveValue("Le mie correzioni.");
  // Riesce: la nuova versione ha il testo di Claude.
  state.regenerateError = null;
  await item.getByRole("button", { name: "Rigenera" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Rigenera e perdi le correzioni" }).click();
  await expect(page.locator(".feedback-item textarea").first()).toHaveValue("Testo riscritto da Claude.");
  await expect(cloud(page)).toHaveClass(/\bsaved\b/);
});

test("il campo del testo cresce con il contenuto; nessuna casella d'invio prima di «Approva» (FB-05, ADR 0052)", async ({ page }) => {
  const state = withHistory();
  Object.assign(state.tables.weekly_reviews[0], { revision: 2, output_text: LONG });
  state.tables.weekly_reviews.push(approved({ id: "r-5ott-1", period_start: "2026-10-05", period_end: "2026-10-11", status: "superseded" }));
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  const ta = draftText(page);
  await expect(ta).toHaveValue(LONG);
  const sizes = await ta.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
  expect(sizes.scroll).toBeLessThanOrEqual(sizes.client + 1);
  const item = page.locator("#feedback-review-1");
  await expect(item.locator(".checkbox-line")).toHaveCount(0);
  await expect(item.getByRole("button", { name: "Approva", exact: true })).toBeVisible();
});

test("le settimane chiuse sono una riga che si apre con un clic; l'errore resta visibile (FB-04, FB-07, FB-09)", async ({ page }) => {
  await installMockBackend(page, withHistory());
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  const done = page.locator("#feedback-r-21set");
  const toggle = done.getByRole("button", { name: /21 set – 27 set 2026/ });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  // Da chiusa dice com'è andata, senza il badge «Approvato», che è lo stato normale (ADR 0059).
  await expect(done.locator(".fh-adherence")).toHaveText("Aderenza 75%");
  await expect(done.locator(".fh-done")).toHaveText("3 su 4 svolte");
  await expect(done.locator(".feedback-head .w-badge")).toHaveCount(0);
  await expect(done).not.toContainText("approvato il");
  await expect(done.getByText("Testo approvato per Giulia.")).toBeHidden();
  await toggle.click();
  await expect(done.getByText("Testo approvato per Giulia.")).toBeVisible();
  // Valutazione non riuscita: motivo e «Riprova» con la riga chiusa.
  const failed = page.locator("#feedback-r-28set");
  await expect(failed.getByRole("button", { name: /28 set – 4 ott 2026/ })).toHaveAttribute("aria-expanded", "false");
  await expect(failed).toContainText("Claude non ha risposto: riprova fra qualche minuto.");
  await expect(failed.getByRole("button", { name: "Riprova" })).toBeVisible();
  // Settimana senza sedute: solo lo stato, una volta.
  const skipped = page.locator("#feedback-r-14set");
  await expect(skipped).toContainText("Nessuna seduta da valutare");
  await expect(skipped).not.toContainText("Aderenza");
  await expect(skipped).not.toContainText("non c'erano sedute");
  // Colonne fisse (ADR 0062): aderenza, svolte e stato stanno alla stessa x in ogni settimana.
  const xs = async (sel: string) => Promise.all([done, failed, skipped].map(async (w) => Math.round((await w.locator(sel).boundingBox())!.x)));
  for (const sel of [".fh-adherence", ".fh-done", ".fh-tail"]) expect(new Set(await xs(sel)).size).toBe(1);
  // La bozza resta aperta, con le etichette chiare.
  const draft = page.locator("#feedback-review-1");
  // Nessuna frase dei conteggi in alto: aderenza e conteggi stanno nella sintesi per il coach (ADR 0045).
  await expect(draft).not.toContainText("sedute assegnate");
  const coach = draft.locator(".review-card-coach");
  // Numeri chiave come testo, con didascalie brevi (ADR 0046, 0059): aderenza sempre presente, sedute svolte, volume.
  const kpi = coach.locator(".fw-figures > div");
  await expect(kpi.nth(0)).toHaveText("Aderenza75%su 4 valutabili");
  await expect(kpi.nth(1)).toHaveText("Sedute svolte3 su 41 senza attività, 1 extra");
  await expect(kpi.nth(2)).toHaveText("Volume+9%273 contro 250 min");
  await expect(coach.locator(".kpi, .stat-tile")).toHaveCount(0);
  // Messaggio per l'atleta in un oggetto separato dalla sintesi.
  await expect(draft.locator(".review-card-athlete").getByLabel("Messaggio per l'atleta")).toBeVisible();
  await expect(coach.getByLabel("Messaggio per l'atleta")).toHaveCount(0);
  await expect(draft).not.toContainText("(modificabile)");
  // Il titolo lo calcola PCoach, e le sedute sono sempre in vista (ADR 0083).
  await expect(coach.getByRole("heading", { level: 3 })).toHaveText("3 sedute su 4, una facile troppo dura");
  await expect(coach.locator(".fw-minutes")).toHaveText(/Corsa141 su 135 min\s*Bici92 su 210 min/);
  await expect(coach).not.toContainText("Tre sedute su quattro svolte");
  await expect(coach.getByRole("table", { name: "Sedute della settimana" })).toBeVisible();
  // Dettagli richiudibili, chiusi all'arrivo, ognuno con il riepilogo da chiuso (ADR 0046).
  await expect(draft.locator(".detail-title")).toHaveText(["Volume e intensità", "Benessere e carico", "Limiti dei dati"]);
  await expect(draft.locator("details.detail[open]")).toHaveCount(0);
  const limits = draft.locator("details.review-limits");
  await expect(limits.locator(".detail-sum")).toHaveText("1 limite");
  await expect(limits).not.toHaveAttribute("open", "");
  await limits.locator("summary").click();
  await expect(limits).toHaveAttribute("open", "");
  await expect(limits.locator("li").first()).toBeVisible();
});

test("il feedback lo prepara solo il server: nessun comando per prepararlo a mano", async ({ page }) => {
  const state = withHistory();
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  await expect(page.locator("#feedback-r-21set")).toBeVisible();
  await expect(page.getByRole("button", { name: "Prepara il feedback" })).toHaveCount(0);
  await expect(page.getByText("Prepara il feedback di un'altra settimana")).toHaveCount(0);
});

test("«Volume e intensità»: l'intestazione è la disciplina, i domini sono nella guida (ADR 0050, 0059)", async ({ page }) => {
  const state = createState();
  const review = state.tables.weekly_reviews.find((r) => r.id === "review-1")!;
  const intensity = ((review.input as Record<string, any>).metrics.intensity) as Record<string, any>;
  intensity.cycling = {
    metric: "power", domains: "Bici, potenza, 7 zone: bassa Z1-Z2, media Z3-Z4, alta Z5-Z7",
    bands: { model: "Bici, potenza", zones: 7, low_max: 2, moderate_max: 4 },
    planned: [0.7, 0.2, 0.1], observed: [0.6, 0.3, 0.1], basis_min: 132, reportable: true
  };
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  const draft = page.locator("#feedback-review-1");
  const volume = draft.locator("details.detail", { hasText: "Volume e intensità" });
  await volume.locator("summary").click();
  const names = volume.locator(".int-name");
  await expect(names).toHaveText(["Corsa", "Bici"]);
  await expect(volume.locator(".int-text").first()).toHaveText("bassa 80%, media 10%, alta 10%");
  await expect(volume).not.toContainText("·");
});

test("benessere in tabella, carico come testo, sedute con il giudizio dal loro scopo (ADR 0059, 0083)", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  const draft = page.locator("#feedback-review-1");
  await expect(draft.getByText("Dettagli", { exact: true })).toHaveCount(0);
  const wellness = draft.locator("details.detail", { hasText: "Benessere e carico" });
  await wellness.locator("summary").click();
  const table = wellness.getByRole("table", { name: "Benessere e RPE" });
  await expect(table.getByRole("columnheader")).toHaveText(["Metrica", "Settimana", "Media 28 gg", "Variazione"]);
  await expect(table.getByRole("row", { name: /HRV/ })).toHaveText(/HRV\s*62 ms\s*60 ms\s*\+3%/);
  await expect(wellness.locator(".stat-tile")).toHaveCount(0);
  await expect(wellness).not.toContainText("media del carico a 42 giorni");
  const sessions = draft.getByRole("table", { name: "Sedute della settimana" });
  await expect(sessions.locator("tbody tr").first()).toHaveText(/lun 6 ott\s*Corsa facile\s*46 \/ 45 min\s*Più dura del previsto, RPE 6, 12 minuti oltre la Z2/);
  await expect(sessions.locator("tbody tr").nth(2)).toContainText("Riuscita, 17 minuti in zona su 18");
  await expect(sessions.locator("tbody tr").nth(3)).toContainText("Nessuna attività registrata");
  await expect(sessions).not.toContainText("·");
  // Le attività fuori dal piano sono righe della tabella, in ordine di giorno (ADR 0062).
  await expect(sessions.locator("tbody tr td:first-child")).toHaveText(["lun 6 ott", "mar 7 ott", "mer 8 ott", "gio 9 ott"]);
  await expect(sessions.locator("tr.extra-row")).toHaveText(/mar 7 ott\s*Bici\s*40 min\s*Extra/);
  // Sotto l'andamento nessuna didascalia.
  await expect(page.getByText(/un clic su una settimana la apre qui sotto/)).toHaveCount(0);
});

test("settimane precedenti: chiuse sotto l'ultima, con l'andamento; aperte se una aspetta il coach o da un link (ADR 0083)", async ({ page }) => {
  const state = withHistory();
  state.tables.weekly_reviews = state.tables.weekly_reviews.filter((r) => r.id !== "r-28set");
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  const history = page.locator(".feedback-history");
  await expect(history).not.toHaveAttribute("open", "");
  await expect(page.getByRole("heading", { name: "Aderenza delle ultime settimane" })).toBeHidden();
  await history.getByText("Settimane precedenti").click();
  await page.getByRole("button", { name: /Settimana 21 set – 27 set 2026: Aderenza 75%/ }).click();
  await expect(page.getByText("Testo approvato per Giulia.")).toBeVisible();
  // Un link a una settimana vecchia la apre subito.
  await page.goto("./#/");
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback?feedback=r-21set`);
  await expect(page.getByText("Testo approvato per Giulia.")).toBeVisible();
});

// ---------- «Riduci la settimana» (ADR 0083) ----------
const NOTE = "Questa settimana è più leggera: le sedute sono più corte e tutte facili. Segui quelle aggiornate sul calendario.";
const minutesOf = (state: MockState, title: string) => {
  const w = state.tables.workouts.find((x) => x.title === title) as Record<string, any>;
  return w.structure.steps.reduce((t: number, s: any) => t + (s.kind === "repeat" ? s.count * s.steps.reduce((u: number, x: any) => u + x.duration.seconds, 0) : s.duration.seconds), 0) / 60;
};

test("riduci e invia: prima e dopo, sedute più corte e in Z2, invio e frase nel messaggio", async ({ page }) => {
  const state = createState();
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  const next = page.getByRole("region", { name: "La settimana che inizia" });
  await expect(next).toContainText("12 ott – 18 ott, Carico. 4 sedute: Corsa 2 h 15 min, Bici 1 h 05 min.");
  await expect(next.getByRole("listitem")).toHaveText(["1 seduta senza attività", "Una facile più dura del previsto", "Sonno +4% sulla media di 28 giorni", "HRV +3% sulla media di 28 giorni"]);
  await expect(next.getByRole("button", { name: "Ripianifica" })).toHaveCount(0);
  await next.getByRole("button", { name: "Riduci la settimana", exact: true }).click();

  const dialog = page.getByRole("dialog", { name: "Riduci la settimana" });
  await expect(dialog.getByText("Corsa, bici e nuoto: da 3 h 20 min a 2 h 35 min")).toBeVisible();
  await expect(dialog.locator(".diff-item", { hasText: "VO2max" })).toContainText("Bici facile, 1 h 05 min");
  // Tenendo la qualità le ripetute restano.
  await dialog.getByLabel(/Tieni la qualità/).check();
  await expect(dialog.locator(".diff-item", { hasText: "VO2max" })).toContainText("5x(4' Z5, 4' Z1)");
  await dialog.getByLabel(/Tieni la qualità/).uncheck();
  expect(state.rpcCalls.filter((c) => c.name === "update_workouts")).toHaveLength(0);
  await dialog.getByRole("button", { name: "Riduci e invia" }).click();
  await expect(dialog.getByText(/^Fatto/)).toBeVisible();
  await dialog.getByRole("button", { name: "Chiudi" }).last().click();

  expect([minutesOf(state, "Corsa rigenerativa"), minutesOf(state, "Bici facile"), minutesOf(state, "Lungo")]).toEqual([35, 50, 35]);
  expect(state.tables.workouts.find((w) => w.title === "Bici facile")!.status).toBe("approved");
  expect(state.previewCalls).toEqual(["2026-10-12"]);
  const meta = (state.tables.training_plans[0].weeks_meta as Record<string, any>[])[0];
  expect(meta).toMatchObject({ reduced: { on: "2026-10-10", kept_quality: false }, minutes: { running: { total: 105, long: 35, kind: "ridotta", full: { total: 135, long: 45 } } } });
  await expect(next).toContainText("Ridotta il 10 ott");
  await expect(next.getByRole("button", { name: "Riduci la settimana", exact: true })).toHaveCount(0);
  await expect(draftText(page)).toHaveValue(new RegExp(NOTE));
  await expect.poll(() => state.tables.weekly_reviews[0].coach_text).toContain(NOTE);
  // «Rigenera» non chiede conferma per la sola frase, e la rimette.
  await page.locator("#feedback-review-1").getByRole("button", { name: "Rigenera" }).click();
  await expect(page.locator(".feedback-item textarea").first()).toHaveValue(`Testo riscritto da Claude.\n\n${NOTE}`);
});

test("riduci senza inviare con il messaggio già approvato: la frase si copia a parte; nel Piano la settimana è «Ridotta»", async ({ page }) => {
  const state = createState();
  Object.assign(state.tables.weekly_reviews[0], { status: "approved", approved_at: "2026-10-12T08:00:00Z" });
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  // L'ultima settimana arriva aperta anche se è approvata.
  await page.getByRole("button", { name: "Riduci la settimana", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Riduci senza inviare" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(state.applyCalls).toEqual([]);
  await expect(page.locator(".fw-note")).toContainText(NOTE);
  await expect(page.locator(".fw-note").getByRole("button", { name: "Copia" })).toBeVisible();
  expect(state.tables.weekly_reviews[0].coach_text ?? null).toBeNull();
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-12`);
  await expect(page.locator(".week-meta")).toContainText("Ridotta");
});

test("«Riduci» non c'è in una settimana leggera; con poche sedute svolte compare «Ripianifica»", async ({ page }) => {
  const state = createState();
  const plan = state.tables.training_plans[0] as Record<string, any>;
  plan.weeks_meta = [{ week_start: "2026-10-12", label: "Scarico", is_deload: true, phase: "scarico" }];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  const next = page.getByRole("region", { name: "La settimana che inizia" });
  await expect(next).toContainText("È già una settimana di scarico: non si riduce.");
  await expect(next.getByRole("button")).toHaveCount(0);

  plan.weeks_meta = [{ week_start: "2026-10-12", label: "Carico", is_deload: false }, { week_start: "2026-10-19", label: "Scarico", is_deload: true, phase: "scarico" }];
  const sessions = (state.tables.weekly_reviews[0].input as Record<string, any>).metrics.sessions;
  Object.assign(sessions, { completed: 1, not_recorded: 3 });
  await page.reload();
  await expect(next).toContainText("La settimana dopo è di scarico: riducendo questa sarebbero due leggere di fila.");
  await next.getByRole("button", { name: "Ripianifica" }).click();
  await expect(page.getByRole("dialog")).toContainText("Ripianifica da una data");
});
