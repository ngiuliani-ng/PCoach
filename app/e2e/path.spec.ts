// Feedback, Percorso, Storico e le pagine di un atleta nella testata (ADR 0093).
import { CONSENT_VERSION } from "../../supabase/functions/_shared/access/invite.ts";
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, installMockBackend, type MockState } from "./mockBackend";
import { onMonday, seasonState } from "./seasonState";

test.describe.configure({ mode: "parallel" });

const A = `./#/atleta/${ATHLETE_ID}`;
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;
const pages = (page: Page) => page.locator(isPhone(page) ? ".nx-nav" : ".nx-views");
const main = (page: Page) => page.locator("#shell-actions button");
const message = (page: Page) => page.getByLabel("Messaggio per l'atleta");
const box = (page: Page) => page.locator(".nx-message");
const rowOf = (page: Page, title: string) => page.locator(".nx-past-item").filter({ hasText: title });
const feedback = (s: MockState, id = "fb-5ott") => s.tables.weekly_reviews.find((r) => r.id === id)!;
const clip = (page: Page) => page.evaluate(() => (window as unknown as { copied: string[] }).copied);
const saved = (page: Page) => page.evaluate(() => new Promise((r) => setTimeout(r, 1600)));

async function open(page: Page, url: string, change?: (s: MockState) => void) {
  const s = seasonState();
  change?.(s);
  await page.addInitScript(() => {
    const w = window as unknown as { copied: string[]; copyFails?: boolean };
    w.copied = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => { if (w.copyFails) throw new Error("no"); w.copied.push(t); } } });
  });
  await installMockBackend(page, s);
  await onMonday(page);
  await page.goto(`${A}/${url}`);
  return s;
}

// ---------- Feedback ----------
test("feedback: prima ciò che non è andato, poi il resto; i numeri sono gli stessi di Squadra", async ({ page }) => {
  await open(page, "feedback");
  await expect(page.locator(".nx-week-head h2")).toContainText("5–11 ottobre");
  await expect(page.locator(".nx-week-sum")).toContainText("4 di 7 svolte, 2 in parte, 1 senza attività");
  await expect(page.locator(".nx-week-sum")).toContainText("4 h 49 di 6 h 55");
  await expect(page.locator(".nx-past").first().locator(".nx-row-title")).toHaveText([/Soglia 4 × 8'/, /Bici facile sui colli/, /Corsa facile/, /Tecnica in vasca/, /Bici$/, /Bici con salite/]);
  await expect(rowOf(page, "Corsa facile")).toContainText("più dura del previsto");
  await expect(page.getByText("Lungo collinare")).toBeHidden();
  await page.getByText("2 come previsto").click();
  await expect(page.getByText("Lungo collinare")).toBeVisible();
  // La riga in testa non ripete i conti di questa settimana; nelle altre pagine ci sono.
  await expect(page.locator(".nx-now")).toHaveText(/^\s*forma \+3\s*sonno −15%\s*gara A fra 48 giorni/);
  await pages(page).getByRole("link", { name: "Percorso" }).click();
  await expect(page.locator(".nx-now")).toContainText("5–11 ottobre 4 svolte, 2 in parte, 1 senza attività");
  await expect(page.locator(".nx-now")).toContainText("1 facile più dura");
  await page.getByRole("link", { name: "Squadra" }).click();
  await expect(page.locator(".nx-squad tbody tr").getByRole("cell").nth(0)).toHaveText("4");
});

test("«Approva e copia» fa le due cose; corretto dopo, torna «da ricopiare» finché non si salva", async ({ page }) => {
  const s = await open(page, "feedback");
  await message(page).fill("Ciao Giulia, brava.");
  await main(page).click();
  await expect(box(page).getByText("approvato", { exact: true })).toBeVisible();
  expect(await clip(page)).toEqual(["Ciao Giulia, brava."]);
  expect(feedback(s)).toMatchObject({ status: "approved", output_text: "Ciao Giulia, brava." });
  await expect(main(page)).toHaveCount(0);
  await box(page).getByRole("button", { name: "Copia", exact: true }).click();
  expect(await clip(page)).toHaveLength(2);
  // L'orologio delle prove e' fermo: la correzione viene comunque dopo l'approvazione.
  await message(page).fill("Ciao Giulia, bravissima.");
  await expect(box(page).getByText("da ricopiare")).toBeVisible();
  await saved(page);
  expect(feedback(s)).toMatchObject({ status: "approved", output_text: "Ciao Giulia, brava.", coach_text: "Ciao Giulia, bravissima." });
  await page.reload();
  await expect(message(page)).toHaveValue("Ciao Giulia, bravissima.");
  await expect(box(page).getByText("da ricopiare")).toBeVisible();
  await main(page).click();
  await expect(box(page).getByText("approvato", { exact: true })).toBeVisible();
  expect(await clip(page)).toEqual(["Ciao Giulia, bravissima."]);
  expect(feedback(s)).toMatchObject({ output_text: "Ciao Giulia, bravissima.", coach_text: null });
});

test("chi entra in PCoach lo legge lì: approvare basta, e la copia resta a parte (ADR 0102)", async ({ page }) => {
  const s = await open(page, "feedback", (s) => {
    s.tables.athlete_access = [{ athlete_id: ATHLETE_ID, email: "giulia@example.com", entered_at: "2026-10-05T09:00:00Z", consent_at: "2026-10-05T09:05:00Z", consent_version: CONSENT_VERSION, closed_at: null, consent_withdrawn_at: null }];
  });
  await expect(main(page)).toHaveText("Approva");
  await expect(box(page).getByText("Quando lo approvi, Giulia lo legge in PCoach.")).toBeVisible();
  await message(page).fill("Ciao Giulia, brava.");
  await main(page).click();
  await expect(box(page).getByText("Giulia lo legge in PCoach.", { exact: true })).toBeVisible();
  expect(await clip(page)).toEqual([]);
  await message(page).fill("Ciao Giulia, bravissima.");
  await expect(box(page).getByText("correzione da approvare")).toBeVisible();
  await expect(box(page).getByText("Giulia ha ancora quello approvato prima.")).toBeVisible();
  await main(page).click();
  await expect(box(page).getByText("approvato", { exact: true })).toBeVisible();
  expect(feedback(s)).toMatchObject({ output_text: "Ciao Giulia, bravissima.", coach_text: null });
  await box(page).getByRole("button", { name: "Copia", exact: true }).click();
  expect(await clip(page)).toEqual(["Ciao Giulia, bravissima."]);
});

test("se il browser non copia lo dice, e il testo resta selezionato", async ({ page }) => {
  const s = await open(page, "feedback");
  await expect(message(page)).toBeVisible();
  await page.evaluate(() => { (window as unknown as { copyFails: boolean }).copyFails = true; });
  await main(page).click();
  await expect(box(page).getByRole("alert")).toContainText("Non copiato");
  expect(feedback(s).status).toBe("approved");
  expect(await message(page).evaluate((el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart)).toBeGreaterThan(100);
});

test("«Rigenera» prende che cosa correggere; il testo di prima si riprende e si lascia", async ({ page }) => {
  const s = await open(page, "feedback");
  await message(page).fill("Il mio testo.");
  await box(page).getByRole("button", { name: "Rigenera" }).click();
  const dialog = page.getByRole("dialog", { name: "Rigenera il messaggio" });
  await expect(dialog.getByLabel("Che cosa correggere")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(s.regenerateNotes).toEqual([]);
  await box(page).getByRole("button", { name: "Rigenera" }).click();
  await dialog.getByLabel("Che cosa correggere").fill("Più breve, parla del lungo.");
  await dialog.getByRole("button", { name: "Rigenera" }).click();
  await expect(message(page)).toHaveValue("Testo riscritto da Claude.");
  expect(s.regenerateNotes).toEqual(["Più breve, parla del lungo."]);
  await expect(box(page).getByText("versione 2")).toBeVisible();
  await box(page).getByRole("button", { name: "Riprendi il testo di prima" }).click();
  await expect(message(page)).toHaveValue("Il mio testo.");
  await box(page).getByRole("button", { name: "Torna al testo nuovo" }).click();
  await expect(message(page)).toHaveValue("Testo riscritto da Claude.");
  // Una correzione a mano non si perde senza chiederlo.
  await message(page).fill("Testo riscritto da Claude, corretto.");
  await box(page).getByRole("button", { name: "Riprendi il testo di prima" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Annulla" }).click();
  await expect(message(page)).toHaveValue("Testo riscritto da Claude, corretto.");
});

test("rigenerato dopo l'approvazione: l'atleta ha ancora quello approvato, e se Claude non risponde resta tutto", async ({ page }) => {
  const s = await open(page, "feedback", (st) => { Object.assign(st.tables.weekly_reviews[0], { status: "approved", approved_at: "2026-10-12T06:20:00Z" }); st.regenerateFails = "Claude non ha risposto."; });
  await expect(box(page).getByText("approvato", { exact: true })).toBeVisible();
  const ask = async () => {
    await box(page).getByRole("button", { name: "Rigenera" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Rigenera" }).click();
  };
  await ask();
  await expect(box(page).getByRole("note")).toContainText("Non è stato riscritto");
  await expect(message(page)).toHaveValue(/settimana a metà/);
  s.regenerateFails = null;
  await ask();
  await expect(message(page)).toHaveValue("Testo riscritto da Claude.");
  await expect(box(page).getByText("Giulia ha ancora quello approvato prima.")).toBeVisible();
  await expect(main(page)).toHaveText("Approva e copia");
});

test("RPE aggiunto e seduta segnata dalla riga: i numeri cambiano e il messaggio dice che non lo sa", async ({ page }) => {
  const s = await open(page, "feedback");
  await rowOf(page, "Tecnica in vasca").getByRole("button", { name: /Aggiungi RPE/ }).click();
  const ask = page.getByRole("form");
  await ask.getByRole("radio", { name: /^3,/ }).check({ force: true });
  await ask.getByRole("button", { name: "Salva su Intervals.icu" }).click();
  await expect(ask).toHaveCount(0);
  expect(s.rpeCalls).toHaveLength(1);
  await expect(box(page).getByRole("note")).toContainText("Una seduta è cambiata dopo il messaggio");
  await expect(page.getByText("3 come previsto")).toBeVisible();
  await rowOf(page, "Bici facile sui colli").getByRole("button", { name: /Segna come svolta/ }).click();
  await ask.getByRole("radio", { name: /^4,/ }).check({ force: true });
  await ask.getByRole("button", { name: "Segna come svolta" }).click();
  await expect(page.locator(".nx-week-sum")).toContainText("5 di 7 svolte, 2 in parte");
});

test("l'RPE si dà nella pagina: Esc lo chiude e riporta al comando, e un errore non copre «Rigenera»", async ({ page }) => {
  await open(page, "feedback");
  const add = rowOf(page, "Tecnica in vasca").getByRole("button", { name: /Aggiungi RPE/ });
  await add.click();
  const ask = page.getByRole("form", { name: /^Aggiungi RPE: Tecnica in vasca$/ });
  await expect(ask.getByRole("heading")).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(ask.getByRole("button", { name: "Salva su Intervals.icu" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);
  await expect(add).toBeFocused();
});

test("le gare stanno nel loro giorno sul grafico del Percorso; una settimana senza piano è tratteggiata", async ({ page }) => {
  test.skip(isPhone(page), "sul telefono le settimane sono righe");
  await open(page, "panoramica");
  const marks = page.locator(".nx-marks > span");
  await expect(marks).toHaveCount(2);
  await expect(marks.first()).toContainText("Dieci km del Parco");
  // Domenica 29 novembre è l'ultimo giorno dell'ultima settimana: la linea sta in fondo.
  const at = (await marks.evaluateAll((l) => l.map((e) => parseFloat((e as HTMLElement).style.left))));
  expect(at[0]).toBeLessThan(at[1]);
  expect(at[1]).toBeGreaterThan(97);
  await expect(page.locator(".nx-col .planned.open")).toHaveCount(2);
});

test("le frecce passano da un feedback all'altro; dalla riga si apre la seduta e «indietro» riporta qui", async ({ page }) => {
  await open(page, "feedback");
  const title = page.locator(".nx-week-head h2");
  await expect(page.getByRole("button", { name: "Feedback dopo" })).toBeDisabled();
  await page.getByRole("button", { name: "Feedback prima" }).click();
  await expect(title).toContainText("28 set–4 ott");
  await expect(page).toHaveURL(/feedback=fb-2026-09-28/);
  await expect(box(page).getByText("approvato", { exact: true })).toBeVisible();
  // Di una settimana vecchia non si riduce quella dopo.
  await expect(box(page).getByRole("button", { name: /Riduci/ })).toHaveCount(0);
  await rowOf(page, "Bici facile sui colli").getByRole("link").click();
  await expect(page).toHaveURL(/piano\?seduta=/);
  await expect(page.locator(".nx-session h2")).toContainText("Bici facile sui colli");
  await page.goBack();
  await expect(title).toContainText("28 set–4 ott");
});

test("«Riduci» dal feedback aggiunge la frase, anche se il messaggio è già approvato", async ({ page }) => {
  const s = await open(page, "feedback", (st) => { Object.assign(st.tables.weekly_reviews[0], { status: "approved", approved_at: "2026-10-12T06:20:00Z" }); });
  await expect(page.getByRole("link", { name: "Carico 1, 7 sedute, 8 h 45" })).toBeVisible();
  await box(page).getByRole("button", { name: "Riduci la settimana che inizia" }).click();
  await page.getByRole("button", { name: "Riduci senza inviare" }).click();
  await expect(message(page)).toHaveValue(/Questa settimana è più leggera/);
  await expect(box(page).getByText("da ricopiare")).toBeVisible();
  await expect(box(page)).toContainText("La settimana che inizia è già ridotta: l'hai fatto il 12 ott.");
  await expect(page.getByRole("link", { name: /^Carico 1, ridotta, 7 sedute/ })).toBeVisible();
  // Tolta la frase, la pagina lo ricorda.
  await message(page).fill("Ciao.");
  await box(page).getByRole("button", { name: "Aggiungi la frase" }).click();
  await expect(message(page)).toHaveValue(/^Ciao\.\n\nQuesta settimana è più leggera/);
  expect(feedback(s).output_text).toMatch(/settimana a metà/);
});

test("poche sedute svolte: si ripianifica da qui; il lunedì con una seduta già fatta parte da martedì", async ({ page }) => {
  await open(page, "feedback", (st) => {
    for (const w of st.tables.workouts) if (String(w.planned_date) >= "2026-10-08" && String(w.planned_date) <= "2026-10-11") Object.assign(w, { completed_at: null, completed_activity_id: null, completion_outcome: null, activity_minutes: null });
    Object.assign(st.tables.workouts.find((w) => w.planned_date === "2026-10-12")!, { completed_at: "2026-10-12T05:00:00Z", completed_activity_id: "z", completion_source: "intervals", completion_outcome: "completed", activity_minutes: 45 });
  });
  await box(page).getByRole("button", { name: "Ripianifica" }).click();
  await expect(page.getByRole("heading", { name: "Ripianifica" })).toBeVisible();
  await expect(page.getByLabel("Dal", { exact: true })).toHaveValue("2026-10-13");
});

test("in preparazione, non riuscito, senza chiave e senza sedute: ognuno dice che cosa fare", async ({ page }) => {
  const s = await open(page, "feedback", (st) => { Object.assign(st.tables.weekly_reviews[0], { status: "pending", output_text: null, input: null }); });
  await expect(box(page)).toContainText("In preparazione");
  await box(page).getByRole("button", { name: "Aggiorna ora" }).click();
  await expect(page.getByText("Non è ancora pronto.")).toBeVisible();
  Object.assign(feedback(s), { status: "generation_failed", error: "Claude non ha risposto." });
  await box(page).getByRole("button", { name: "Aggiorna ora" }).click();
  await expect(box(page)).toContainText("Non è stato scritto");
  await expect(main(page)).toHaveText("Riprova");
  (s.tables.athletes[0].data as { integrations: Record<string, string> }).integrations.intervals_icu_api_key = "";
  await page.reload();
  await expect(main(page)).toHaveText("Aggiungi la chiave");
  Object.assign(feedback(s), { status: "skipped", error: null });
  await page.reload();
  await expect(box(page)).toContainText("Nessuna seduta da valutare");
  await box(page).getByRole("button", { name: "Controlla di nuovo" }).click();
  await expect(message(page)).toHaveValue("Testo riscritto da Claude.");
});

test("il testo che non si salva resta nel campo e lo dice", async ({ page }) => {
  await open(page, "feedback");
  await expect(message(page)).toBeVisible();
  await page.route("**/rest/v1/weekly_reviews*", (route) => (route.request().method() === "PATCH" ? route.abort() : route.fallback()));
  await message(page).fill("Testo senza rete.");
  await box(page).getByRole("button", { name: "Rigenera" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Rigenera" }).click();
  await expect(page.getByText(/Il testo di adesso non è salvato/).first()).toBeVisible();
  await expect(message(page)).toHaveValue("Testo senza rete.");
});

test("dalla Settimana al Feedback il pulsante c'è, anche sul telefono; la finestra sta sopra la testata", async ({ page }) => {
  await open(page, "piano?settimana=2026-10-05");
  await page.locator(".nx-week-head").getByRole("link", { name: "Feedback" }).click();
  await expect(main(page)).toHaveText("Approva e copia");
  await expect(main(page)).toBeVisible();
  await expect(main(page)).toBeInViewport();
  await box(page).getByRole("button", { name: "Rigenera" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const covered = await main(page).evaluate((el) => { const r = el.getBoundingClientRect(); return !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest(".nx-veil"); });
  expect(covered).toBe(true);
});

test("«Rigenera» non riuscito: che cosa correggere resta scritto", async ({ page }) => {
  const s = await open(page, "feedback", (x) => { x.regenerateFails = "Claude è sovraccarico."; });
  const ask = async () => { await box(page).getByRole("button", { name: "Rigenera" }).click(); return page.getByRole("dialog"); };
  let dialog = await ask();
  await dialog.getByLabel("Che cosa correggere").fill("Più corto.");
  await dialog.getByRole("button", { name: "Rigenera" }).click();
  await expect(box(page)).toContainText("Non è stato riscritto");
  dialog = await ask();
  await expect(dialog.getByLabel("Che cosa correggere")).toHaveValue("Più corto.");
  s.regenerateFails = undefined as never;
  await dialog.getByRole("button", { name: "Rigenera" }).click();
  await expect(message(page)).toHaveValue("Testo riscritto da Claude.");
  expect(s.regenerateNotes).toEqual(["Più corto."]);
  dialog = await ask();
  await expect(dialog.getByLabel("Che cosa correggere")).toHaveValue("");
});

test("approvato intanto da un altro dispositivo: non si sovrascrive, e si vede quello", async ({ page }) => {
  const s = await open(page, "feedback");
  await expect(message(page)).toHaveValue(/^Ciao Giulia,/);
  Object.assign(feedback(s), { status: "approved", output_text: "Corretto dal telefono.", approved_at: "2026-10-12T06:20:00Z" });
  await main(page).click();
  await expect(page.getByText(/già stato approvato/).first()).toBeVisible();
  await expect(message(page)).toHaveValue("Corretto dal telefono.");
  expect(feedback(s).output_text).toBe("Corretto dal telefono.");
});

test("un salvataggio lento non svuota il messaggio appena approvato", async ({ page }) => {
  const s = await open(page, "feedback");
  await expect(message(page)).toBeVisible();
  await page.route("**/rest/v1/weekly_reviews*", async (route) => {
    if (route.request().method() === "PATCH") await new Promise((r) => setTimeout(r, 1500));
    await route.fallback();
  });
  await message(page).fill("Ciao Giulia, brava.");
  await message(page).blur();
  await main(page).click();
  await expect(box(page).getByText("approvato", { exact: true })).toBeVisible();
  await saved(page);
  await expect(message(page)).toHaveValue("Ciao Giulia, brava.");
  expect(feedback(s)).toMatchObject({ status: "approved", output_text: "Ciao Giulia, brava.", coach_text: null });
});

test("abbinata senza certezza, tolta e più lunga senza RPE: Feedback, Settimana e Squadra dicono gli stessi numeri", async ({ page }) => {
  const s = await open(page, "feedback", (x) => {
    const at = (title: string) => x.tables.workouts.find((w) => String(w.planned_date) >= "2026-10-05" && String(w.planned_date) <= "2026-10-11" && w.title === title)!;
    const judged = (id: unknown) => (feedback(x).input as { sessions: Record<string, unknown>[] }).sessions.find((j) => j.workout_id === id)!;
    // Il lungo e' in due file: il feedback lo riconosce, sulla seduta non c'e' scritto nulla.
    const long = at("Lungo collinare");
    Object.assign(judged(long.id), { confidence: "medium", method: "split" });
    Object.assign(long, { completed_at: null, completion_source: null, completed_activity_id: null, completion_outcome: null, activity_minutes: null, activity_rpe: null });
    // La bici mancata il coach l'ha tolta dopo.
    at("Bici facile sui colli").status = "cancelled";
    const swim = at("Tecnica in vasca");
    Object.assign(swim, { completion_outcome: "over", activity_minutes: 70 });
    Object.assign(judged(swim.id), { outcome: "over", done_minutes: 70, verdict: { kind: "no_rpe", text: "RPE mancante" } });
  });
  await expect(page.locator(".nx-week-sum")).toContainText("4 di 6 svolte, 2 in parte");
  await expect(box(page)).toContainText("Una seduta è cambiata dopo il messaggio");
  await expect(box(page)).toContainText("Bici facile sui colli: ora tolta");
  await expect(rowOf(page, "Tecnica in vasca")).toContainText("più lunga del previsto");
  await expect(rowOf(page, "Tecnica in vasca").getByRole("button", { name: "Aggiungi RPE" })).toBeVisible();
  await page.getByRole("link", { name: "Apri la settimana" }).click();
  await expect(page.locator(".nx-week-sum")).toContainText("4 di 6 svolte, 2 in parte");
  await expect(page.locator(".nx-row").filter({ hasText: "Lungo collinare" })).not.toContainText("senza attività");
  await page.locator(".nx-row").filter({ hasText: "Lungo collinare" }).click();
  await expect(page.locator(".nx-session")).toContainText("non con certezza");
  await page.goto(`${A}/panoramica?vista=storico&settimana=2026-10-05`);
  await expect(page.locator(".nx-week-side").getByText("Bici facile sui colli")).toHaveCount(1);
  await page.goto("./#/");
  const cells = page.locator(".nx-squad tbody tr").getByRole("cell");
  await expect(cells.nth(0)).toHaveText("4");
  await expect(cells.nth(1)).toHaveText("2");
  await expect(cells.nth(2)).toHaveText("");
  expect(feedback(s).status).toBe("draft");
});

// ---------- Percorso ----------
test("percorso: la gara in testa, le settimane fin là e quella scelta spiegata", async ({ page }) => {
  await open(page, "panoramica");
  await expect(page.locator(".nx-goal")).toContainText("Maratona dei Colli");
  await expect(page.locator(".nx-goal")).toContainText("Domenica 29 novembre 2026");
  await expect(page.locator(".nx-goal")).toContainText("obiettivo 3 h 40");
  const name = "Settimana 28 settembre–4 ottobre, Carico 3, svolte 4 h 43 di 9 h 05";
  if (isPhone(page)) {
    await expect(page.locator(".nx-path-chart")).toBeHidden();
    // Da tre settimane fa alla gara: undici righe, e le gare fra una e l'altra.
    await expect(page.locator(".nx-path-rows .nx-week-row")).toHaveCount(10);
    await expect(page.locator(".nx-path-goal.line")).toHaveText([/Dieci km del Parco/, /Maratona dei Colli/]);
    await page.locator(".nx-path-rows").getByRole("button", { name }).click();
  } else {
    await expect(page.locator(".nx-col")).toHaveCount(15);
    await expect(page.locator(".nx-path-chart .nx-path-detail")).toContainText("12–18 ottobre");
    await page.locator(".nx-cols").getByRole("button", { name }).click();
  }
  const detail = page.locator(".nx-path-detail:visible");
  await expect(detail).toContainText("4 di 7 svolte, 3 senza attività");
  await detail.getByRole("button", { name: "Che cosa vuol dire questa fase" }).click();
  await expect(page.locator(".nx-pop:popover-open")).toContainText("il tempo sale");
  await page.keyboard.press("Escape");
  await detail.getByRole("link", { name: "Apri la settimana" }).click();
  await expect(page).toHaveURL(/piano\?settimana=2026-09-28/);
});

test("percorso: «Prosegui il piano» e «Ripianifica» aprono la pagina giusta", async ({ page }) => {
  await open(page, "panoramica");
  await page.locator(".nx-goal").getByRole("button", { name: "Prosegui il piano" }).click();
  await expect(page.getByRole("heading", { name: "Prosegui il piano" })).toBeVisible();
  await expect(page).toHaveURL(/piano\?.*dialogo=prosegui/);
  await page.goBack();
  await page.locator(".nx-goal").getByRole("button", { name: "Ripianifica" }).click();
  await expect(page.getByRole("heading", { name: "Ripianifica" })).toBeVisible();
  await expect(page).toHaveURL(/dialogo=ripianifica/);
});

test("percorso di un atleta senza piano, senza gara e senza chiave", async ({ page }) => {
  await open(page, "panoramica", (s) => {
    s.tables.workouts = []; s.tables.training_plans = []; s.tables.weekly_reviews = [];
    const data = s.tables.athletes[0].data as { goals: { target_events: unknown[] }; training_status: { load_metrics_log: unknown[] }; integrations: Record<string, string> };
    data.goals.target_events = []; data.training_status.load_metrics_log = []; data.integrations.intervals_icu_api_key = "";
  });
  await expect(page.locator(".nx-goal h2")).toHaveText("Nessun piano");
  await expect(page.locator(".nx-path")).toHaveCount(0);
  await expect(page.locator(".nx-goal").getByRole("button", { name: "Genera il piano" })).toBeVisible();
  await expect(page.locator(".nx-now")).toHaveCount(0);
  await page.getByRole("button", { name: "aggiungi la chiave nella scheda" }).click();
  await expect(page.getByLabel("Chiave dell'atleta")).toBeVisible();
});

test("il grafico del carico si legge anche da tastiera", async ({ page }) => {
  await open(page, "panoramica");
  const chart = page.getByRole("slider", { name: "Carico giorno per giorno" });
  await chart.focus();
  await expect(chart).toHaveAttribute("aria-valuetext", /^12 ott 2026: fitness 49, fatica 46, forma \+3/);
  await page.keyboard.press("ArrowLeft");
  await expect(chart).toHaveAttribute("aria-valuetext", /^11 ott 2026/);
  await page.keyboard.press("PageUp");
  await expect(chart).toHaveAttribute("aria-valuetext", /^12 ott 2026/);
  await page.keyboard.press("Home");
  await expect(chart).toHaveAttribute("aria-valuetext", /^21 lug 2026/);
});

// ---------- Storico ----------
test("storico: i filtri restano nell'indirizzo, e dalla seduta si torna dove si era", async ({ page }) => {
  await open(page, "panoramica");
  await page.getByRole("link", { name: "Storico" }).click();
  await expect(page).toHaveURL(/vista=storico/);
  const weeks = page.locator(".nx-week-rows .nx-week-row");
  await expect(weeks).toHaveCount(9);
  await expect(weeks.nth(1)).toContainText("2 in parte, 1 senza attività, 1 diversa dal previsto");
  await page.getByLabel("Esito").selectOption({ label: "In parte (4)" });
  await expect(page).toHaveURL(/esito=in-parte/);
  await expect(page.getByText("Solo in parte: 4 sedute")).toBeVisible();
  await expect(weeks).toHaveCount(3);
  await page.getByLabel("Sport").selectOption({ label: "Bici" });
  await expect(weeks).toHaveCount(1);
  await weeks.first().click();
  const side = page.locator(".nx-week-side");
  await expect(side.locator(".nx-past-item").first()).toContainText("Bici con salite");
  await side.getByText("Altre 6 sedute").click();
  await side.locator(".nx-past-item").first().getByRole("link").click();
  await expect(page.locator(".nx-session h2")).toContainText("Bici con salite");
  await page.goBack();
  await expect(page).toHaveURL(/esito=in-parte.*settimana=2026-10-05|settimana=2026-10-05.*esito=in-parte/);
  if (isPhone(page)) await side.getByRole("button", { name: "Storico" }).click();
  await page.getByRole("button", { name: "Mostra tutte" }).click();
  await expect(weeks).toHaveCount(9);
});

test("storico: annullate e sostituite si vedono, si aprono, e il messaggio si ricopia", async ({ page }) => {
  await open(page, "panoramica?vista=storico");
  await page.locator(".nx-week-rows .nx-week-row").filter({ hasText: "21 set" }).click();
  const side = page.locator(".nx-week-side");
  await expect(side).toContainText("7 di 7 svolte");
  await side.getByText("2 annullate o sostituite").click();
  await expect(side.locator(".nx-row.removed")).toHaveCount(2);
  await expect(side.locator(".nx-row.removed").nth(1)).toContainText("sostituita");
  await side.locator("summary").filter({ hasText: "Messaggio" }).click();
  await side.getByRole("button", { name: "Copia" }).click();
  expect((await clip(page))[0]).toContain("sette su sette");
  await side.locator(".nx-row.removed").filter({ hasText: "Corsa in pista" }).click();
  await expect(page.locator(".nx-session h2")).toContainText("Corsa in pista");
});

test("storico: con un esito si vedono anche le settimane che devono venire; con «Annullate» le sedute tolte", async ({ page }) => {
  await open(page, "panoramica?vista=storico&esito=in-programma");
  await expect(page.locator(".nx-week-rows .nx-week-row").first()).toContainText("9 nov");
  await page.getByLabel("Esito").selectOption({ label: "Annullate o sostituite (2)" });
  await expect(page.locator(".nx-week-rows .nx-week-row")).toHaveCount(1);
  if (isPhone(page)) await page.locator(".nx-week-rows .nx-week-row").click();
  await expect(page.locator(".nx-week-side .nx-row.removed")).toHaveCount(2);
});

test("storico lungo: le settimane più vecchie a richiesta", async ({ page }) => {
  await open(page, "panoramica?vista=storico", (s) => {
    const base = s.tables.workouts.find((w) => w.completed_at)!;
    for (let i = 1; i <= 30; i++) {
      const day = new Date(Date.UTC(2026, 7, 17) - i * 7 * 86_400_000).toISOString().slice(0, 10);
      s.tables.workouts.push({ ...base, id: `0000000c-0000-4000-8000-${String(i).padStart(12, "0")}`, planned_date: day, completed_at: `${day}T10:00:00Z` });
    }
  });
  const weeks = page.locator(".nx-week-rows .nx-week-row");
  await expect(weeks).toHaveCount(20);
  await page.getByRole("button", { name: "Altre 19 settimane" }).click();
  await expect(weeks).toHaveCount(39);
});

// ---------- Navigazione ----------
test("le pagine dell'atleta stanno nella testata, e in basso sul telefono", async ({ page }) => {
  await open(page, "piano");
  const nav = pages(page);
  await expect(nav.getByRole("link")).toHaveText([...(isPhone(page) ? [/Squadra/] : []), /Settimana/, /Percorso/, /Scheda/]);
  await expect(nav.getByRole("link", { name: "Settimana" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Percorso" }).click();
  await expect(page).toHaveTitle("Percorso – Giulia Ferri – PCoach");
  await nav.getByRole("link", { name: "Scheda" }).click();
  await expect(page).toHaveTitle("Scheda – Giulia Ferri – PCoach");
  await expect(page.locator(".nx-facts")).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(0);
  // Il feedback e' della settimana: resta accesa «Settimana».
  await page.goto(`${A}/feedback`);
  await expect(nav.getByRole("link", { name: "Settimana" })).toHaveAttribute("aria-current", "page");
  await page.locator(".nx-feedback").getByRole("link", { name: "Apri la settimana" }).click();
  await expect(page.locator(".nx-week-head h2")).toHaveText("5–11 ottobre");
  await page.locator(".nx-week-head").getByRole("link", { name: "Feedback" }).click();
  await expect(page.locator(".nx-feedback")).toBeVisible();
});
