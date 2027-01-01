// Il messaggio del feedback e la settimana che inizia (ADR 0083, 0086, 0093): il testo si salva da solo e non si perde, gli
// altri dati della settimana, «Riduci». Approvare, copiare e i numeri della settimana stanno in path.spec.ts.
import { expect, test, type Page, type Route } from "@playwright/test";
import { ATHLETE_ID, SUPABASE_URL, createState, installMockBackend, workout, type MockState } from "./mockBackend";
import { onMonday, seasonState } from "./seasonState";

test.describe.configure({ mode: "parallel" });
type Any = Record<string, any>;
const FEEDBACK = `./#/atleta/${ATHLETE_ID}/feedback`;
const message = (page: Page) => page.getByLabel("Messaggio per l'atleta");
const box = (page: Page) => page.locator(".nx-message");
const review = (s: MockState) => s.tables.weekly_reviews[0] as Any;
const toast = (page: Page, text: string | RegExp) => expect(page.locator(".toast").getByText(text)).toBeVisible();
async function open(page: Page, change?: (s: MockState) => void) {
  const s = createState();
  change?.(s);
  await installMockBackend(page, s);
  await page.goto(FEEDBACK);
  return s;
}
async function rewrite(page: Page) {
  await box(page).getByRole("button", { name: "Rigenera" }).click();
  await page.getByRole("dialog", { name: "Rigenera il messaggio" }).getByRole("button", { name: "Rigenera" }).click();
}

// ---------- Il testo ----------
test("il testo corretto si salva da solo e resta ricaricando; riscritto com'era, torna quello di Claude", async ({ page }) => {
  const s = await open(page);
  const claude = String(review(s).output_text);
  await expect(message(page)).toHaveValue(claude);
  await message(page).fill("Ciao Giulia, testo corretto dal coach.");
  // Senza uscire dal campo.
  await expect.poll(() => review(s).coach_text).toBe("Ciao Giulia, testo corretto dal coach.");
  await expect(message(page)).toBeFocused();
  expect(review(s)).toMatchObject({ status: "draft", output_text: claude });
  await page.reload();
  await expect(message(page)).toHaveValue("Ciao Giulia, testo corretto dal coach.");
  await message(page).fill(claude);
  await message(page).blur();
  await expect.poll(() => review(s).coach_text).toBeNull();
});

test("testo non salvato: lo dice, chiede prima di uscire, e quando torna la rete si salva senza chiedere", async ({ page }) => {
  let down = true;
  const s = createState();
  await installMockBackend(page, s);
  await page.route(`${SUPABASE_URL}/rest/v1/weekly_reviews*`, (route) => (down && route.request().method() === "PATCH"
    ? route.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, json: { message: "rete non disponibile" } }) : route.fallback()));
  await page.goto(FEEDBACK);
  await message(page).fill("Correzione che non si salva.");
  // Che cosa fare, e niente parole del server.
  await expect(page.getByRole("alert")).toHaveText("Testo del feedback non salvato: riprovo alla prossima modifica. Se il problema resta, controlla la connessione.");
  await page.getByRole("button", { name: "Chiudi messaggio" }).click();
  // Chiuso l'avviso, sotto il testo resta scritto che non è salvato.
  await expect(page.locator(".nx-wrong")).toHaveText("Testo non salvato. Riprova");
  await page.getByRole("link", { name: "Squadra" }).click();
  const ask = page.getByRole("alertdialog");
  await expect(ask).toContainText("Le correzioni al testo del feedback non sono state salvate.");
  await ask.getByRole("button", { name: "Resta" }).click();
  await expect(page).toHaveURL(/\/feedback/);
  await expect(message(page)).toHaveValue("Correzione che non si salva.");
  expect(review(s).coach_text ?? null).toBeNull();
  down = false;
  await page.getByRole("link", { name: "Squadra" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Squadra" })).toBeAttached();
  await expect(ask).toHaveCount(0);
  expect(review(s).coach_text).toBe("Correzione che non si salva.");
});

test("testo non salvato: «Riprova» lo salva, e l'avviso sotto il testo sparisce", async ({ page }) => {
  let down = true;
  const s = createState();
  await installMockBackend(page, s);
  await page.route(`${SUPABASE_URL}/rest/v1/weekly_reviews*`, (route) => (down && route.request().method() === "PATCH"
    ? route.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, json: { message: "rete non disponibile" } }) : route.fallback()));
  await page.goto(FEEDBACK);
  await message(page).fill("Correzione da riprovare.");
  const again = page.getByRole("button", { name: "Riprova" });
  await expect(again).toBeVisible();
  down = false;
  await again.click();
  await expect(page.locator(".nx-wrong")).toHaveCount(0);
  expect(review(s).coach_text).toBe("Correzione da riprovare.");
});

test("«Rigenera» che non riesce lascia le correzioni del coach, sia rifiutato sia senza risposta", async ({ page }) => {
  const s = await open(page, (x) => { x.regenerateError = "La valutazione è in elaborazione: riprova tra poco."; });
  await message(page).fill("Le mie correzioni.");
  await rewrite(page);
  await expect(page.getByRole("alert")).toContainText("La valutazione è in elaborazione");
  await expect(message(page)).toHaveValue("Le mie correzioni.");
  s.regenerateError = null;
  s.regenerateFails = "Claude non ha risposto.";
  await rewrite(page);
  await expect(box(page).getByText("Non è stato riscritto")).toBeVisible();
  await expect(message(page)).toHaveValue("Le mie correzioni.");
  expect(s.tables.weekly_reviews).toHaveLength(1);
  expect(review(s).coach_text).toBe("Le mie correzioni.");
  await page.reload();
  await expect(message(page)).toHaveValue("Le mie correzioni.");
});

/** Lunedì 12: «Tecnica in vasca» e «Lungo collinare» svolte senza RPE, e «Bici facile sui colli» senza attività. */
async function withoutTwoRpe(page: Page) {
  const s = seasonState();
  const long = s.tables.workouts.find((w) => w.title === "Lungo collinare" && w.planned_date === "2026-10-11")!;
  long.activity_rpe = null;
  for (const x of [...review(s).input.sessions, ...review(s).input.activities]) if (x.workout_id === long.id) x.rpe = null;
  await installMockBackend(page, s);
  await onMonday(page);
  await page.goto(FEEDBACK);
  return s;
}
const addRpe = (page: Page, title: string) => page.getByRole("button", { name: `Aggiungi RPE a ${title}` });
async function giveRpe(page: Page, title: string, rpe: number) {
  await addRpe(page, title).click();
  await page.getByRole("form").getByRole("radio", { name: new RegExp(`^${rpe},`) }).check({ force: true });
  await page.getByRole("form").getByRole("button", { name: "Salva su Intervals.icu" }).click();
}

test("RPE che l'atleta ha già messo: resta il suo", async ({ page }) => {
  const s = await withoutTwoRpe(page);
  s.athleteRpe = 3;
  // Si chiede solo dove il giudizio dipende dall'RPE.
  await expect(page.getByRole("button", { name: /^Aggiungi RPE/ })).toHaveCount(2);
  await giveRpe(page, "Tecnica in vasca", 5);
  await toast(page, "L'atleta aveva già messo il suo RPE, 3: resta quello.");
  await expect(addRpe(page, "Tecnica in vasca")).toHaveCount(0);
  const swim = s.tables.workouts.find((w) => w.title === "Tecnica in vasca" && w.planned_date === "2026-10-09")!;
  expect(s.rpeCalls).toEqual([{ workout_id: swim.id, rpe: 5 }]);
  expect(swim.activity_rpe).toBe(3);
});

test("salvato un RPE il fuoco va al prossimo che manca; finiti, a «Rigenera»", async ({ page }) => {
  await withoutTwoRpe(page);
  await giveRpe(page, "Tecnica in vasca", 3);
  await expect(addRpe(page, "Lungo collinare")).toBeFocused();
  await giveRpe(page, "Lungo collinare", 3);
  await expect(box(page).getByRole("button", { name: "Rigenera" })).toBeFocused();
});

// ---------- Altri dati ----------
test("aderenza: il numero della settimana aperta, e ogni colonna apre la sua settimana", async ({ page }) => {
  await installMockBackend(page, seasonState());
  await onMonday(page);
  await page.goto(FEEDBACK);
  const other = page.locator(".nx-other"), title = other.getByRole("heading", { name: /^Aderenza/ });
  await other.getByText("Altri dati").click();
  await expect(title).toContainText("Aderenza 57%");
  const weeks = other.getByRole("button", { name: /^Settimana .*Apri il feedback$/ });
  await expect(weeks).toHaveCount(3);
  await expect(weeks.last()).toHaveAttribute("aria-current", "true");
  await weeks.first().click();
  await expect(page.getByRole("heading", { level: 2, name: "21–27 settembre" })).toBeVisible();
  if (!(await title.isVisible())) await other.getByText("Altri dati").click();
  await expect(title).toContainText("Aderenza 100%");
  await expect(weeks.first()).toHaveAttribute("aria-current", "true");
});

test("«Altri dati»: minuti e intensità sport per sport, aderenza, benessere con la media, carico e limiti", async ({ page }) => {
  await open(page, (x) => {
    review(x).input.metrics.intensity.cycling = {
      metric: "power", domains: "Bici, potenza, 7 zone: bassa Z1-Z2, media Z3-Z4, alta Z5-Z7", bands: { model: "Bici, potenza", zones: 7, low_max: 2, moderate_max: 4 },
      planned: [0.7, 0.2, 0.1], observed: [0.6, 0.3, 0.1], basis_min: 132, reportable: true
    };
  });
  const other = page.locator(".nx-other");
  const table = other.getByRole("table", { name: "Minuti per sport" });
  await expect(table).toBeHidden();
  await other.getByText("Altri dati").click();
  await expect(table.getByRole("row")).toHaveText([/^Sport\s*Svolti\s*Previsti$/, /^Corsa\s*2 h 21\s*104%\s*2 h 15$/, /^Bici\s*più 40 min fuori dal piano\s*1 h 32\s*44%\s*3 h 30$/]);
  // In questi dati le sedute di quella settimana non ci sono: niente percentuale inventata.
  await expect(other.getByRole("heading", { name: /^Aderenza non calcolabile/ })).toBeVisible();
  // Nessuna settimana con un numero: niente colonne vuote.
  await expect(other.getByRole("button", { name: /^Settimana .*Apri il feedback$/ })).toHaveCount(0);
  const row = (name: string | RegExp) => other.locator(".nx-data-rows > div").filter({ has: page.locator("dt", { hasText: name }) });
  await expect(row("Rispetto alla settimana prima")).toContainText(/due settimane di carico consecutive\s*\+9%\s*4 h 33 contro 4 h 10, atteso da \+5% a \+10%/);
  await expect(row("Intensità, corsa")).toContainText(/prevista: bassa 80%, media 10%, alta 10%\s*svolta: bassa 72%, media 8%, alta 20%/);
  await expect(row("Intensità, bici")).toContainText(/prevista: bassa 70%, media 20%, alta 10%\s*svolta: bassa 60%, media 30%, alta 10%/);
  await expect(row("HRV")).toContainText(/media di 28 giorni 60 ms\s*62 ms\s*\+3%/);
  await expect(row("Frequenza a riposo")).toContainText(/media di 28 giorni 49 bpm\s*48 bpm\s*−2%/);
  await expect(row("Sonno")).toContainText(/media di 28 giorni 7,1 h\s*7,4 h\s*\+4%/);
  await expect(row("RPE messo")).toContainText("2 attività su 3");
  await expect(row("Fitness")).toContainText("da 41,2 a 43,5");
  await expect(row("Fatica")).toContainText("52,1");
  await expect(row("Limiti dei dati")).toBeVisible();
});

// ---------- «Riduci la settimana» ----------
const NOTE = "Questa settimana è più leggera: le sedute sono più corte e tutte facili. Segui quelle aggiornate sul calendario.";
const KEPT = "Questa settimana le sedute sono un po' più corte, ma le parti intense restano: segui quelle aggiornate sul calendario.";
const blocks = (w: Any) => (w.structure.steps as Any[]).flatMap((b) => (b.kind === "repeat" ? Array.from({ length: b.count }, () => b.steps as Any[]).flat() : [b]));
const minutes = (w: Any) => blocks(w).reduce((t, b) => t + b.duration.seconds, 0) / 60;
const byTitle = (s: MockState, title: string) => s.tables.workouts.find((w) => w.title === title) as Any;
const weekMeta = (s: MockState) => (s.tables.training_plans[0].weeks_meta as Any[])[0];
const reduce = (page: Page) => box(page).getByRole("button", { name: "Riduci la settimana che inizia" });
/** Sta nella pagina, al posto del feedback; i due pulsanti principali sono nella testata. */
const reducing = (page: Page) => page.getByRole("region", { name: "Riduci la settimana" });

test("«Riduci e invia» accorcia e manda solo quella settimana, e la frase resta anche dopo «Rigenera»", async ({ page }) => {
  // La settimana dopo ha una seduta approvata e mai inviata: non deve cambiare né partire.
  const later = workout({ planned_date: "2026-10-20", title: "Progressivo" });
  const before = JSON.stringify(later);
  const s = await open(page, (x) => { x.tables.workouts.push(later); });
  const text = String(review(s).output_text);
  await reduce(page).click();
  await expect(reducing(page).locator(".nx-total")).toHaveText(/3 h 20\s*2 h 35\s*di corsa, bici e nuoto/);
  const ride = reducing(page).locator(".nx-lines > li").filter({ hasText: "VO2max" });
  await expect(ride).toContainText("Bici facile");
  // Tenendo la qualità le ripetute restano; finché non si conferma non cambia niente.
  const keep = reducing(page).getByRole("switch", { name: "Tieni la qualità" });
  await keep.check();
  await expect(ride).not.toContainText("Bici facile");
  await keep.uncheck();
  await expect(ride).toContainText("Bici facile");
  expect(s.rpcCalls.filter((c) => c.name === "update_workouts")).toHaveLength(0);
  await page.getByRole("button", { name: "Riduci e invia" }).click();
  await expect(reducing(page).getByText("Fatto: Intervals.icu è allineato con il piano.")).toBeVisible();
  await page.getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(reducing(page)).toHaveCount(0);

  const week = ["Corsa rigenerativa", "Bici facile", "Tempo", "Lungo"].map((t) => byTitle(s, t));
  expect(week.map(minutes)).toEqual([35, 50, 35, 35]);
  expect(week.map((w) => w.status)).toEqual(["approved", "approved", "approved", "approved"]);
  expect(week.flatMap((w) => blocks(w).map((b) => b.target.zone))).toEqual([2, 2, 2, 2]);
  const name = (id: string) => s.tables.workouts.find((w) => w.id === id)!.title;
  expect(s.applyCalls.map((c) => `${name(c.workout_id)}, ${c.op}`).sort()).toEqual(["Bici facile, create", "Corsa rigenerativa, create", "Forza massima, delete", "Lungo, update", "Tempo, update"]);
  expect(s.previewCalls).toEqual(["2026-10-12"]);
  expect(JSON.stringify(byTitle(s, "Progressivo"))).toBe(before);
  expect(weekMeta(s)).toMatchObject({ reduced: { on: "2026-10-10", kept_quality: false }, minutes: { running: { total: 105, long: 35, kind: "ridotta", full: { total: 135, long: 45 } } } });

  await expect(reduce(page)).toHaveCount(0);
  await expect(message(page)).toHaveValue(`${text}\n\n${NOTE}`);
  await expect.poll(() => review(s).coach_text).toBe(`${text}\n\n${NOTE}`);
  await rewrite(page);
  await expect(message(page)).toHaveValue(`Testo riscritto da Claude.\n\n${NOTE}`);
  await expect.poll(() => review(s).coach_text).toBe(`Testo riscritto da Claude.\n\n${NOTE}`);
});

test("«Riduci senza inviare» non manda niente; tenendo la qualità le ripetute restano, e la frase lo dice", async ({ page }) => {
  const s = await open(page);
  const reps = JSON.stringify(byTitle(s, "VO2max 5 × 4'").structure.steps[1]);
  await reduce(page).click();
  await reducing(page).getByRole("switch", { name: "Tieni la qualità" }).check();
  await reducing(page).getByRole("button", { name: "Riduci senza inviare" }).click();
  await toast(page, "Settimana ridotta. Le sedute si inviano dalla Settimana.");
  await expect(reducing(page)).toHaveCount(0);
  await expect(message(page)).toHaveValue(new RegExp(KEPT));
  const ride = byTitle(s, "VO2max 5 × 4'");
  expect(JSON.stringify(ride.structure.steps[1])).toBe(reps);
  expect(minutes(ride)).toBeLessThan(65);
  expect(ride.status).toBe("draft");
  expect(minutes(byTitle(s, "Lungo"))).toBe(35);
  expect(weekMeta(s).reduced).toEqual({ on: "2026-10-10", kept_quality: true });
  // Il tempo di un invio partito per sbaglio.
  await page.waitForTimeout(800);
  expect(s.applyCalls).toEqual([]);
  expect(s.previewCalls).toEqual([]);
});

test("riduzione non salvata: l'errore si legge, e si riprova o si annulla", async ({ page }) => {
  const s = await open(page);
  const before = JSON.stringify(s.tables.workouts);
  await reduce(page).click();
  const broken = (route: Route) => route.abort();
  await page.route("**/rpc/update_workouts", broken);
  await reducing(page).getByRole("button", { name: "Riduci senza inviare" }).click();
  const error = page.locator(".toast.show.error");
  await expect(error).toBeVisible();
  // Niente lo copre.
  await expect.poll(() => error.evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })).toBe(true);
  await expect(reducing(page)).toBeVisible();
  expect(JSON.stringify(s.tables.workouts)).toBe(before);
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(reducing(page)).toHaveCount(0);
  await page.unroute("**/rpc/update_workouts", broken);
  await reduce(page).click();
  await reducing(page).getByRole("button", { name: "Riduci senza inviare" }).click();
  await expect(reducing(page)).toHaveCount(0);
  expect(minutes(byTitle(s, "Lungo"))).toBe(35);
});

test("una settimana di scarico non si riduce; se è leggera quella dopo, lo dice prima", async ({ page }) => {
  const s = await open(page, (x) => { x.tables.training_plans[0].weeks_meta = [{ week_start: "2026-10-12", label: "Scarico", is_deload: true, phase: "scarico" }]; });
  await expect(box(page)).toContainText("La settimana che inizia è già di scarico.");
  await expect(reduce(page)).toHaveCount(0);
  const WARNING = "La settimana dopo è già leggera: riducendo questa sarebbero due di fila.";
  const plan = (after: Any) => { s.tables.training_plans[0].weeks_meta = [{ week_start: "2026-10-12", label: "Carico", is_deload: false }, { week_start: "2026-10-19", ...after }]; };
  plan({ label: "Scarico", is_deload: true, phase: "scarico" });
  await page.reload();
  await reduce(page).click();
  await expect(reducing(page).getByText(WARNING)).toBeVisible();
  plan({ label: "Carico", is_deload: false });
  await page.goto(FEEDBACK);
  await page.reload();
  await reduce(page).click();
  await expect(reducing(page).locator(".nx-total")).toBeVisible();
  await expect(reducing(page).getByText(WARNING)).toHaveCount(0);
});
