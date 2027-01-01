// Settimana, seduta e riepilogo prima di ogni invio (ADR 0092).
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, recordVersion, type MockState } from "./mockBackend";
import { CONSENT_VERSION } from "../../supabase/functions/_shared/access/invite.ts";
import { livedWeek } from "./weekState";

test.describe.configure({ mode: "parallel" });

const WEEK = `./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-12`;
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;
const idOf = (s: MockState, title: string) => String(s.tables.workouts.find((w) => w.title === title)!.id);
const row = (page: Page, title: string) => page.locator(".nx-row").filter({ hasText: title });
const send = (page: Page) => page.locator("#shell-actions button.solid");
const review = (page: Page) => page.getByRole("dialog");
const lines = (page: Page) => review(page).locator(".nx-lines > li");

async function open(page: Page, state = createState(), url = WEEK) {
  // Le versioni di partenza stanno gia' nella cronologia, come nel database vero.
  for (const w of state.tables.workouts) recordVersion(state, { ...w, revision: 1 }, "created");
  await installMockBackend(page, state);
  await page.goto(url);
  await expect(page.locator(".nx-week")).toBeVisible();
  return state;
}
async function openSession(page: Page, title: string) {
  await row(page, title).click();
  await expect(page.locator(".nx-session h2")).toContainText(title);
}
/** Il riepilogo ignora un doppio tocco sul pulsante che lo apre. */
async function confirm(page: Page) {
  await page.evaluate(() => new Promise((r) => setTimeout(r, 400)));
  await review(page).getByRole("button", { name: "Conferma e invia" }).click();
}

test("il numero sul pulsante è il numero delle righe; senza conferma non parte nulla", async ({ page }) => {
  const s = await open(page);
  await expect(send(page)).toHaveText("Approva e invia 4 sedute");
  await send(page).click();
  await expect(lines(page)).toHaveCount(4);
  await expect(review(page).getByRole("heading", { level: 2 })).toHaveText("4 sedute per Giulia");
  await review(page).getByRole("button", { name: "Annulla" }).click();
  await expect(review(page)).toHaveCount(0);
  expect(s.applyCalls).toEqual([]);
  expect(s.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!.status).toBe("draft");
});

test("se tocca oggi dice se l'atleta riceve una notifica, e prima delle 7 quando arriva", async ({ page }) => {
  const s = createState();
  const today = s.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!;
  today.planned_date = "2026-10-10";
  s.tables.athlete_access = [{ athlete_id: ATHLETE_ID, email: "g@example.com", entered_at: "2026-10-01T08:00:00Z", consent_at: "2026-10-01T08:00:00Z", consent_version: CONSENT_VERSION }];
  await open(page, s, `./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-05`);
  const note = async () => { await send(page).click(); const text = await review(page).locator(".nx-note").filter({ hasText: "Oggi:" }).innerText(); await review(page).getByRole("button", { name: "Annulla" }).click(); return text; };
  expect(await note()).toBe("Oggi: avvisa Giulia.");
  s.tables.push_subscriptions = [{ endpoint: "https://x", athlete_id: ATHLETE_ID }];
  await page.reload();
  expect(await note()).toBe("Oggi: Giulia riceve una notifica, ma non subito. Se è urgente scrivi tu.");
  await page.clock.setFixedTime(new Date("2026-10-10T06:30:00+02:00"));
  expect(await note()).toBe("Oggi: la notifica a Giulia arriva alle 7. Se serve prima scrivi tu.");
  // Il giro dopo e' gia' di notte, e alle 7 oggi e' passato.
  await page.clock.setFixedTime(new Date("2026-10-10T20:35:00+02:00"));
  expect(await note()).toBe("Oggi: avvisa Giulia.");
  await page.clock.setFixedTime(new Date("2026-10-10T10:00:00+02:00"));
  // Il consenso e' a un testo vecchio: non gli arriva niente.
  s.tables.athlete_access[0].consent_version = "2020-01-01";
  await page.reload();
  expect(await note()).toBe("Oggi: avvisa Giulia.");
});

test("alla conferma approva le bozze e invia nell'ordine: prima le tolte, poi giorno per giorno", async ({ page }) => {
  const s = await open(page);
  await send(page).click();
  await expect(lines(page)).toHaveCount(4);
  await confirm(page);
  await expect(review(page).getByRole("heading", { level: 2 })).toHaveText("4 inviate");
  expect(s.applyCalls).toEqual(["Forza massima", "Corsa rigenerativa", "VO2max 5 × 4'", "Tempo"].map((t, i) => ({ workout_id: idOf(s, t), op: ["delete", "create", "create", "update"][i] })));
  expect(s.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!.status).toBe("approved");
  await review(page).getByRole("button", { name: "Chiudi" }).last().click();
  await expect(send(page)).toHaveCount(0);
  await expect(row(page, "Forza massima")).toHaveCount(0);
});

test("spostata e accorciata: si salva subito, e il riepilogo dice prima e dopo", async ({ page }) => {
  const s = await open(page);
  await openSession(page, "Lungo");
  await page.getByRole("radio", { name: "sab 17" }).check({ force: true });
  await expect.poll(() => s.tables.workouts.find((w) => w.title === "Lungo")!.planned_date).toBe("2026-10-17");
  await page.getByRole("button", { name: "Accorcia" }).click();
  await page.getByRole("button", { name: "Accorcia" }).click();
  await expect(page.locator(".nx-stepper output")).toHaveText("35 min");
  await page.getByRole("button", { name: "Invia solo questa" }).click();
  await expect(review(page).getByRole("heading", { level: 2 })).toHaveText("Una modifica per Giulia");
  await expect(lines(page)).toHaveCount(1);
  await expect(lines(page)).toContainText(/dom 18.*sab 17.*45 min.*35 min/s);
  expect(s.applyCalls).toEqual([]);
  await confirm(page);
  await expect(review(page).getByRole("heading", { level: 2 })).toHaveText("1 inviata");
  expect(s.applyCalls).toEqual([{ workout_id: idOf(s, "Lungo"), op: "update" }]);
});

test("− toglie una ripetuta quando le parti facili sono al minimo, e + riporta la seduta com'era", async ({ page }) => {
  const s = await open(page);
  const before = JSON.stringify(s.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!.structure);
  await openSession(page, "VO2max 5 × 4'");
  const [less, more] = [page.getByRole("button", { name: "Accorcia" }), page.getByRole("button", { name: "Allunga" })];
  await less.click();
  await less.click();
  await expect(page.locator(".nx-session h2")).toContainText("VO2max 4 × 4'");
  await more.click();
  await more.click();
  await expect(page.locator(".nx-session h2")).toContainText("VO2max 5 × 4'");
  await expect(page.locator(".nx-stepper output")).toHaveText("1 h 05");
  await expect.poll(() => JSON.stringify(s.tables.workouts.find((w) => String(w.title).startsWith("VO2max"))!.structure)).toBe(before);
});

test("tolta e rimessa: torna com'era, senza niente da inviare per lei", async ({ page }) => {
  const s = await open(page);
  await openSession(page, "Lungo");
  await page.getByRole("button", { name: "Togli la seduta" }).click();
  await expect(page.locator(".nx-session-facts").first()).toContainText("tolta, da inviare");
  await expect(send(page)).toHaveText("Approva e invia 5 sedute");
  await page.getByRole("button", { name: "Rimetti la seduta" }).click();
  await expect(send(page)).toHaveText("Approva e invia 4 sedute");
  expect(s.tables.workouts.find((w) => w.title === "Lungo")!.status).toBe("approved");
});

test("se qualcosa cambia prima della conferma non parte nulla: «ricontrolla»", async ({ page }) => {
  const s = await open(page);
  await send(page).click();
  await expect(lines(page)).toHaveCount(4);
  const tempo = s.tables.workouts.find((w) => w.title === "Tempo")!;
  Object.assign(tempo, { title: "Tempo lungo", revision: 3 });
  await confirm(page);
  await expect(review(page).getByRole("alert")).toContainText("È cambiato qualcosa: ricontrolla");
  await expect(lines(page).filter({ hasText: "Tempo lungo" })).toHaveCount(1);
  expect(s.applyCalls).toEqual([]);
  await confirm(page);
  await expect(review(page).getByRole("heading", { level: 2 })).toHaveText("4 inviate");
});

test("dopo tre errori di fila si ferma; «Riprova» manda solo ciò che manca", async ({ page }) => {
  const s = createState();
  for (const t of ["Forza massima", "Corsa rigenerativa", "VO2max 5 × 4'"]) s.failOnceIds.add(idOf(s, t));
  await open(page, s);
  await send(page).click();
  await expect(lines(page)).toHaveCount(4);
  await confirm(page);
  await expect(review(page)).toContainText("Mi sono fermato dopo 3 errori di fila");
  expect(s.applyCalls).toHaveLength(3);
  await review(page).getByRole("button", { name: "Riprova 4 sedute" }).click();
  await expect(review(page).getByRole("heading", { level: 2 })).toHaveText("4 inviate");
  expect(s.applyCalls).toHaveLength(7);
});

test("cambiata dall'atleta: nessuna scelta già fatta, le altre partono lo stesso", async ({ page }) => {
  const s = createState();
  s.remoteEvents.set(503, "cambiato");
  await open(page, s);
  await send(page).click();
  const decide = review(page).locator(".nx-decide");
  await expect(decide).toContainText("Giulia l'ha cambiata sul calendario");
  await expect(decide.locator("input:checked")).toHaveCount(0);
  await confirm(page);
  await expect(review(page).getByRole("heading", { level: 2 })).toHaveText("4 inviate");
  expect(s.applyCalls.map((c) => c.workout_id)).not.toContain(idOf(s, "Lungo"));
});

test("ciò che è da verificare non parte, e il motivo si legge", async ({ page }) => {
  const s = createState();
  s.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!.needs_review = "Supera i 60 minuti del martedì.";
  await open(page, s);
  await expect(row(page, "VO2max")).toContainText("da verificare");
  await expect(send(page)).toHaveText("Invia 3 sedute");
  await send(page).click();
  await review(page).getByText("Non partono: 1").click();
  await expect(review(page)).toContainText("Supera i 60 minuti del martedì.");
});

test("Storico, menu del piano e modifica restano raggiungibili; «indietro» torna alla settimana", async ({ page }) => {
  await open(page);
  await openSession(page, "Tempo");
  await page.getByRole("button", { name: "Modifica la seduta" }).click();
  await expect(page.locator(".nx-editor")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".nx-editor")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Modifica la seduta" })).toBeFocused();
  if (isPhone(page)) {
    await page.locator(".nx-back").click();
    await expect(page.locator(".nx-week-list")).toBeVisible();
  }
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await expect(page.getByRole("button", { name: "Prosegui il piano" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ripianifica da…" })).toBeVisible();
  await page.getByRole("button", { name: "Storico" }).click();
  await expect(page).toHaveURL(/panoramica\?vista=storico/);
  await expect(page.locator(".nx-week-rows")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".nx-week-head h2")).toHaveText("12–18 ottobre");
});

test("senza chiave di Intervals.icu le bozze si approvano lo stesso, e non parte nulla", async ({ page }) => {
  const s = createState();
  (s.tables.athletes[0].data as { integrations: { intervals_icu_api_key: string } }).integrations.intervals_icu_api_key = "";
  await open(page, s);
  await expect(page.getByText("Per inviare serve la chiave Intervals.icu")).toBeVisible();
  await expect(send(page)).toHaveText("Approva la seduta");
  await send(page).click();
  await expect(send(page)).toHaveCount(0);
  expect(s.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!.status).toBe("approved");
  expect(s.applyCalls).toEqual([]);
});

// ---------- Modifica completa ----------
const LIVED = `./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-05`;
const title = (page: Page) => page.getByLabel("Nome della seduta");
const block = (page: Page, key: string) => page.locator(`[data-block="${key}"]`);
const saved = (page: Page) => expect(page.locator(".nx-saved")).toHaveText("Salvata");
async function openEditor(page: Page, name: string, state = createState(), url = WEEK) {
  const s = await open(page, state, url);
  await openSession(page, name);
  await page.getByRole("button", { name: "Modifica la seduta" }).click();
  await expect(page.locator(".nx-editor")).toBeVisible();
  return s;
}

test("modifica: si cambia il blocco toccato, il nome segue la serie e si salva da sola", async ({ page }) => {
  const s = await openEditor(page, "VO2max 5 × 4'");
  const w = () => s.tables.workouts.find((x) => String(x.title).startsWith("VO2max"))! as { title: string; structure: { steps: { count: number; steps: { duration: object; target: object }[] }[] } };
  await page.getByRole("button", { name: "Una volta in più" }).click();
  await page.getByRole("button", { name: "Allunga il blocco" }).click();
  await expect(title(page)).toHaveValue("VO2max 6 × 5'");
  await page.getByRole("group", { name: "Zona" }).getByRole("button", { name: "Z6" }).click();
  await saved(page);
  expect(w().title).toBe("VO2max 6 × 5'");
  expect(w().structure.steps[1]).toMatchObject({ count: 6, steps: [{ duration: { type: "time", seconds: 300 }, target: { zone: 6 } }, { duration: { type: "time", seconds: 240 } }] });
  // Un passo alla volta si torna indietro, e si salva anche quello.
  for (let i = 0; i < 10 && await page.getByRole("button", { name: "Annulla l'ultima modifica" }).isEnabled(); i++) await page.getByRole("button", { name: "Annulla l'ultima modifica" }).click();
  await expect(title(page)).toHaveValue("VO2max 5 × 4'");
  await expect.poll(() => w().title).toBe("VO2max 5 × 4'");
  // Una modifica che cambia nome e ripetute insieme si annulla tutta insieme.
  expect(w().structure.steps[1]).toMatchObject({ count: 5, steps: [{ duration: { seconds: 240 }, target: { zone: 5 } }, {}] });
  expect(s.applyCalls).toEqual([]);
});

test("modifica: un campo svuotato non si salva, uscire lo chiede, e corretto riparte", async ({ page }) => {
  const s = await openEditor(page, "VO2max 5 × 4'");
  await block(page, "0").click();
  const length = page.getByLabel("Durata", { exact: true });
  await length.fill("");
  await expect(page.locator(".nx-editor")).toContainText("Scrivi una durata.");
  await expect(page.locator(".nx-saved")).toHaveText("Da correggere: non è salvata");
  await expect(send(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Seduta", exact: true }).click();
  await page.getByRole("button", { name: "Resta" }).click();
  await length.fill("12,5");
  await expect(length).toHaveValue("12,5");
  await saved(page);
  const w = s.tables.workouts.find((x) => String(x.title).startsWith("VO2max"))! as { structure: { steps: { duration: object }[] } };
  expect(w.structure.steps[0].duration).toEqual({ type: "time", seconds: 750 });
});

test("modifica: aggiungere, spostare e togliere; uscendo subito la modifica e' gia' salva", async ({ page }) => {
  const s = await openEditor(page, "Tempo");
  await page.getByRole("button", { name: "Ripetuta", exact: true }).click();
  await expect(block(page, "1.0")).toBeFocused();
  await page.getByRole("button", { name: "Sposta prima la ripetuta" }).click();
  await expect(block(page, "0.0")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Parti" }).click();
  await page.getByRole("button", { name: "Aggiungi una parte" }).click();
  await expect(block(page, "0.2")).toBeFocused();
  await block(page, "1").click();
  await page.getByRole("button", { name: "Togli il blocco" }).click();
  await page.getByRole("button", { name: "Seduta", exact: true }).click();
  await expect(page.locator(".nx-session h2")).toContainText("Tempo");
  const w = s.tables.workouts.find((x) => x.title === "Tempo")! as { structure: { steps: { kind: string; steps: unknown[] }[] } };
  expect(w.structure.steps.map((b) => [b.kind, b.steps.length])).toEqual([["repeat", 3]]);
});

test("modifica: spostata in un'altra settimana, la pagina la segue", async ({ page }) => {
  await openEditor(page, "Tempo");
  await page.getByText("Data, sport e obiettivo").click();
  await page.getByLabel("Giorno").fill("2026-10-21");
  await saved(page);
  await page.getByRole("button", { name: "Seduta", exact: true }).click();
  if (isPhone(page)) await page.locator(".nx-back").click();
  await expect(page.locator(".nx-week-head h2")).toHaveText("19–25 ottobre");
  await expect(row(page, "Tempo")).toBeVisible();
});

test("modifica: palestra e ritorno tengono i blocchi; la nota arriva nel testo per Intervals.icu", async ({ page }) => {
  await openEditor(page, "VO2max 5 × 4'");
  await page.getByText("Data, sport e obiettivo").click();
  await page.getByLabel("Sport").selectOption("strength");
  await expect(page.getByLabel("Durata in minuti")).toHaveValue("65");
  await page.getByLabel("Sport").selectOption("cycling");
  await expect(block(page, "1.0")).toBeVisible();
  await page.getByLabel("Nota per l'atleta").fill("Tieni la cadenza alta");
  await page.getByText("Testo per Intervals.icu").click();
  await expect(page.locator(".nx-editor pre")).toContainText("Tieni la cadenza alta");
  await saved(page);
});

test("cambiata e riportata com'era: non resta niente da inviare", async ({ page }) => {
  const s = await open(page);
  await openSession(page, "Lungo");
  await page.getByRole("radio", { name: "sab 17" }).check({ force: true });
  await expect(page.locator(".nx-session-facts").first()).toContainText("da inviare");
  await page.getByRole("button", { name: "Torna a quella che ha l'atleta" }).click();
  await expect(page.locator(".nx-session-facts").first()).toContainText("Domenica 18 ottobre");
  await expect(page.locator(".nx-session-facts").first()).not.toContainText("da inviare");
  await expect(send(page)).toHaveText("Approva e invia 4 sedute");
  expect(s.applyCalls).toEqual([]);
});

// ---------- Com'e' andata ----------
test("settimana vissuta: ogni riga dice com'è andata", async ({ page }) => {
  await open(page, livedWeek(), LIVED);
  await expect(page.locator(".nx-week-sum")).toContainText("2 di 4 svolte, 1 in parte, 1 senza attività, 1 mai inviata");
  await expect(row(page, "Soglia")).toContainText("in parte");
  await expect(row(page, "Soglia")).toContainText("41 min");
  await expect(row(page, "Bici con salite")).toContainText("senza attività");
  await expect(row(page, "Forza generale")).toContainText("mai inviata");
  await expect(row(page, "Lungo collinare")).toContainText("da verificare");
});

test("«Va bene così»: la seduta da verificare può partire", async ({ page }) => {
  const s = await open(page, livedWeek(), LIVED);
  await openSession(page, "Lungo collinare");
  await expect(page.locator(".nx-reason")).toHaveText(["Domenica ha al massimo 1 h: sono 1 h 30.", "Intervals.icu ha risposto 503."]);
  await page.getByRole("button", { name: "Va bene così" }).click();
  await expect(page.locator(".nx-session-facts").first()).toContainText("non partita");
  expect(s.tables.workouts.find((w) => w.title === "Lungo collinare")!.needs_review).toBeNull();
});

test("svolta: attività, minuti in zona e cronologia; se non si legge lo dice", async ({ page }) => {
  const s = livedWeek();
  s.activities = [{ id: "i2", start_date_local: "2026-10-06T07:30:00", type: "Run", name: "Corsa del mattino", moving_time: 2460, distance: 8000 }] as never;
  await open(page, s, LIVED);
  await openSession(page, "Soglia");
  await page.getByText("Minuti in zona").click();
  await expect(page.locator(".nx-zone-times li")).toHaveText(["Z1" + "19 min, 30%", "Z2" + "15 min, 23%", "Z4" + "30 min, 47%"]);
  await page.getByRole("button", { name: "Cambia attività" }).click();
  await expect(page.getByRole("dialog")).toContainText("Corsa del mattino");
  await page.getByRole("dialog").getByRole("button", { name: "Annulla" }).click();
  await page.route(/workout_events/, (r) => r.fulfill({ status: 500, json: { message: "no" } }));
  await page.getByText("Cronologia", { exact: true }).click();
  await expect(page.locator(".nx-session")).toContainText("Cronologia non letta.");
});

test("segnata a mano: si registra su Intervals.icu, o si segna non svolta", async ({ page }) => {
  const s = await open(page, livedWeek(), LIVED);
  await openSession(page, "Tecnica in vasca");
  await page.getByRole("button", { name: "Registrala su Intervals.icu" }).click();
  await page.getByRole("form").getByRole("button", { name: "Registra", exact: true }).click();
  await expect.poll(() => s.manualActivityCalls.map((c) => c.op)).toEqual(["create"]);
  await page.getByRole("button", { name: "Non l'ha svolta" }).click();
  await expect(page.getByRole("button", { name: "Segna come svolta" })).toBeVisible();
  expect(s.manualActivityCalls.map((c) => c.op)).toEqual(["create", "delete"]);
});

test("una bozza mai inviata si elimina, e l'indirizzo non resta su di lei", async ({ page }) => {
  const s = await open(page);
  await openSession(page, "VO2max 5 × 4'");
  await page.getByRole("button", { name: "Elimina la bozza" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Elimina la bozza" }).click();
  await expect(row(page, "VO2max")).toHaveCount(0);
  await expect(page).not.toHaveURL(/seduta=/);
  expect(s.tables.workouts.some((w) => w.title === "VO2max 5 × 4'")).toBe(false);
});

// ---------- Reti lente, altri dispositivi, link ----------
/** Ogni salvataggio di una seduta ci mette un po', come su una rete lenta. */
const slow = (page: Page, ms: number) => page.route(/\/rest\/v1\/workouts/, async (r) => {
  if (r.request().method() === "PATCH") await new Promise((done) => setTimeout(done, ms));
  await r.fallback();
});
const find = (s: MockState, name: string) => s.tables.workouts.find((w) => w.title === name)!;
const minutesIn = (s: MockState, name: string) => (find(s, name).structure as { steps: { duration: { seconds: number } }[] }).steps.reduce((t, x) => t + x.duration.seconds, 0) / 60;

test("rete lenta: nessun tocco su + e nessun giorno scelto si perde", async ({ page }) => {
  const s = await open(page);
  await slow(page, 700);
  await openSession(page, "Lungo");
  const more = page.getByRole("button", { name: "Allunga" });
  await more.click();
  await page.evaluate(() => new Promise((r) => setTimeout(r, 900))); // il primo salvataggio e' in viaggio
  await more.click();
  await page.getByRole("radio", { name: "ven 16" }).check({ force: true });
  await page.getByRole("radio", { name: "sab 17" }).check({ force: true });
  await expect.poll(() => [minutesIn(s, "Lungo"), find(s, "Lungo").planned_date]).toEqual([55, "2026-10-17"]);
  await expect(page.locator(".nx-stepper output")).toHaveText("55 min");
  await expect(page.locator(".nx-session-facts").first()).toContainText("Sabato 17 ottobre");
  await expect(page.getByText("modificata altrove")).toHaveCount(0);
});

test("se il giorno non si salva torna quello di prima, e lo dice", async ({ page }) => {
  const s = await open(page);
  await openSession(page, "Lungo");
  await page.route(/\/rest\/v1\/workouts/, (r) => (r.request().method() === "PATCH" ? r.abort() : r.fallback()));
  await page.getByRole("radio", { name: "sab 17" }).check({ force: true }).catch(() => {});
  await expect(page.getByText("Salvataggio non riuscito")).toBeVisible();
  await expect(page.getByRole("radio", { name: "dom 18" })).toBeChecked();
  expect(find(s, "Lungo").planned_date).toBe("2026-10-18");
});

test("un link a una seduta apre la sua settimana, anche se non la dice", async ({ page }) => {
  const s = createState();
  await open(page, s, `./#/atleta/${ATHLETE_ID}/piano?seduta=${idOf(s, "Tempo")}`);
  await expect(page.locator(".nx-session h2")).toContainText("Tempo");
  if (isPhone(page)) await page.locator(".nx-back").click();
  await expect(page.locator(".nx-week-head h2")).toHaveText("12–18 ottobre");
  // Cambiando settimana la seduta dell'altra non resta aperta.
  await page.getByRole("button", { name: "Settimana dopo" }).click();
  await expect(page).not.toHaveURL(/seduta=/);
});

test("sul computer, senza averla scelta, i comandi restano sulla stessa seduta", async ({ page }) => {
  test.skip(isPhone(page), "sul telefono la seduta si apre sempre dall'elenco");
  const s = await open(page);
  const name = (await page.locator(".nx-session h2").innerText()).trim();
  await page.getByRole("radio", { name: "dom 18" }).check({ force: true });
  await expect(page.locator(".nx-session-facts").first()).toContainText("Domenica 18 ottobre");
  await expect(page.locator(".nx-session h2")).toContainText(name);
  await page.getByRole("button", { name: "Togli la seduta" }).click();
  await expect(page.getByRole("button", { name: "Rimetti la seduta" })).toBeVisible();
  await expect(page.locator(".nx-session h2")).toContainText(name);
  expect(find(s, name).status).toBe("cancelled");
  // Le frecce della tastiera passano alle altre.
  await page.locator(".nx-session h2").click();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".nx-session h2")).not.toContainText(name);
});

test("modifica: se la seduta cambia altrove non si sovrascrive, e «Invia» non prosegue", async ({ page }) => {
  const s = await openEditor(page, "VO2max 5 × 4'");
  Object.assign(find(s, "VO2max 5 × 4'"), { objective: "Scritto dal telefono", revision: 7 });
  await page.getByLabel("Nota per l'atleta").fill("Scritta dal computer");
  await send(page).click();
  await expect(page.getByText("modificata altrove")).toBeVisible();
  await expect(page.getByLabel("Obiettivo", { exact: true })).toHaveValue("Scritto dal telefono");
  await expect(review(page)).toHaveCount(0);
  await expect(page.locator(".nx-editor")).toBeVisible();
  expect(find(s, "VO2max 5 × 4'").objective).toBe("Scritto dal telefono");
});

test("modifica: ripetute e minuti scritti a mano; «Annulla tutto» torna a com'era", async ({ page }) => {
  const s = await openEditor(page, "VO2max 5 × 4'");
  await page.getByRole("group", { name: "Ripetizioni" }).getByRole("textbox").fill("8");
  await page.keyboard.press("Enter");
  await page.getByLabel("Durata", { exact: true }).fill("1:30");
  await expect(title(page)).toHaveValue("VO2max 8 × 90\"");
  await page.getByText("Data, sport e obiettivo").click();
  await page.getByLabel("Obiettivo", { exact: true }).fill("Prova");
  await saved(page);
  const w = s.tables.workouts.find((x) => x.objective === "Prova")!;
  expect(w).toMatchObject({ structure: { steps: [{}, { count: 8, steps: [{ duration: { seconds: 90 } }, {}] }, {}] } });
  await page.getByRole("button", { name: "Annulla tutto" }).click();
  await expect(title(page)).toHaveValue("VO2max 5 × 4'");
  await expect.poll(() => [w.title, w.objective === "Prova", (w.structure as { steps: { count: number }[] }).steps[1].count]).toEqual(["VO2max 5 × 4'", false, 5]);
});

test("«Riprova» non manda una seduta cambiata dopo la conferma: si ricontrolla", async ({ page }) => {
  const s = createState();
  s.failOnceIds.add(idOf(s, "Tempo"));
  await open(page, s);
  await send(page).click();
  await expect(lines(page)).toHaveCount(4);
  await confirm(page);
  await expect(review(page).getByRole("heading", { level: 2 })).toHaveText("3 inviate, 1 non partita");
  Object.assign(find(s, "Tempo"), { title: "Tempo lungo", revision: 9 });
  await review(page).getByRole("button", { name: "Riprova 1 seduta" }).click();
  await expect(review(page).getByRole("alert")).toContainText("ricontrolla");
  expect(s.applyCalls).toHaveLength(4);
});

test("una scelta su una seduta cambiata dall'atleta ha il suo esito", async ({ page }) => {
  const s = createState();
  s.remoteEvents.set(503, "cambiato");
  s.failOnceIds.add(idOf(s, "Lungo"));
  await open(page, s);
  await send(page).click();
  await review(page).getByRole("radio", { name: "Rimetti quella di PCoach" }).check();
  await confirm(page);
  await expect(review(page).getByRole("heading", { level: 2 })).toHaveText("4 inviate, 1 non partita");
  await expect(lines(page).filter({ hasText: "Lungo" })).toContainText(/Rimetti quella di PCoach.*503|Rimetti quella di PCoach/s);
  await expect(lines(page).filter({ hasText: "Lungo" }).locator(".nx-outcome.ko")).toBeVisible();
});

test("«Controlla il calendario» si apre anche senza niente da inviare", async ({ page }) => {
  await open(page);
  await send(page).click();
  await expect(lines(page)).toHaveCount(4);
  await confirm(page);
  await review(page).getByRole("button", { name: "Chiudi" }).last().click();
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await page.getByRole("button", { name: "Controlla il calendario" }).click();
  await expect(review(page).getByRole("heading", { level: 2 })).toHaveText("Niente da inviare");
  await expect(review(page)).toContainText(/Già sul calendario, uguali: \d/);
});

test("si approva una bozza sola, senza inviarla", async ({ page }) => {
  const s = await open(page);
  await openSession(page, "VO2max 5 × 4'");
  await page.getByRole("button", { name: "Approva senza inviare" }).click();
  await expect(page.locator(".nx-session-facts").first()).toContainText("da inviare");
  expect(find(s, "VO2max 5 × 4'").status).toBe("approved");
  expect(s.applyCalls).toEqual([]);
});

test("se la rete non risponde si può uscire lo stesso, dopo una domanda", async ({ page }) => {
  await open(page);
  await openSession(page, "Lungo");
  await page.route(/\/rest\/v1\/workouts/, (r) => (r.request().method() === "PATCH" ? undefined : r.fallback()));
  await page.getByRole("button", { name: "Allunga" }).click();
  await page.evaluate(() => { location.hash = "#/"; });
  const ask = page.getByRole("alertdialog");
  await expect(ask).toContainText("La rete non risponde");
  await ask.getByRole("button", { name: "Esci" }).click();
  await expect(page.locator(".nx-week")).toHaveCount(0);
});

test("«Segna come svolta» mentre la durata si sta salvando: valgono tutte e due", async ({ page }) => {
  const s = createState();
  Object.assign(find(s, "Tempo"), { planned_date: "2026-10-10", status: "approved" });
  await open(page, s, LIVED);
  await openSession(page, "Tempo");
  await slow(page, 900);
  const before = minutesIn(s, "Tempo");
  await page.getByRole("button", { name: "Allunga" }).click();
  await page.getByRole("button", { name: "Segna come svolta" }).click();
  await page.getByRole("form").getByRole("radio", { name: /^6,/ }).check({ force: true });
  await page.getByRole("form").getByRole("button", { name: "Segna come svolta" }).click();
  await expect.poll(() => !!find(s, "Tempo").completed_at).toBe(true);
  expect(minutesIn(s, "Tempo")).toBeGreaterThan(before);
  await expect(page.getByText("modificata altrove")).toHaveCount(0);
});

test("un motivo che riguarda il giorno se ne va cambiando giorno, anche se i minuti scritti sono vecchi", async ({ page }) => {
  const s = createState();
  find(s, "Lungo").needs_review = "Il domenica l'atleta ha al massimo 60 minuti: le sedute del giorno ne fanno 100.";
  await open(page, s);
  await openSession(page, "Lungo");
  await page.getByRole("radio", { name: "sab 17" }).check({ force: true });
  await expect.poll(() => find(s, "Lungo").needs_review).toBe(null);
  await expect(page.getByRole("button", { name: "Va bene così" })).toHaveCount(0);
});

test("piano senza più nessuna seduta: la settimana lo dice, non resta vuota", async ({ page }) => {
  const s = createState();
  s.tables.workouts = [];
  await open(page, s);
  await expect(page.getByText("Nessuna seduta in questa settimana.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nessun piano" })).toHaveCount(0);
});

// ---------- La testata sul telefono (ADR 0109) ----------
test("sul telefono «Piano» resta intero accanto alla settimana, anche con «Feedback» e la fase", async ({ page }) => {
  await open(page);
  const menu = page.locator(".nx-week-menu");
  await expect(menu).toBeVisible();
  for (const width of [320, 360, 412]) {
    await page.setViewportSize({ width, height: 800 });
    const box = (await menu.getByRole("button", { name: "Piano" }).boundingBox())!;
    expect(box.width).toBeGreaterThan(60);
    expect(box.height).toBeLessThan(60);
  }
});

test("sul tablet «Piano» sta sulla riga della settimana", async ({ page }) => {
  await open(page);
  await expect(page.locator(".nx-week-menu")).toBeVisible();
  for (const width of [768, 820, 1000, 1100]) {
    await page.setViewportSize({ width, height: 1100 });
    const [title, plan] = [(await page.locator(".nx-week-head h2").first().boundingBox())!, (await page.locator(".nx-week-menu").getByRole("button", { name: "Piano" }).boundingBox())!];
    expect(Math.abs(title.y + title.height / 2 - plan.y - plan.height / 2), `a ${width}px`).toBeLessThan(6);
  }
});

test("sul computer la metà destra è grigia fino al bordo, barra di scorrimento compresa", async ({ page, isMobile }) => {
  test.skip(isMobile, "sul telefono non ci sono due metà");
  await open(page);
  const colors = (token: string) => page.evaluate((name) => {
    const probe = document.body.appendChild(Object.assign(document.createElement("i"), { style: `background: var(${name})` }));
    return [getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(probe).backgroundColor];
  }, token);
  const [root, panel] = await colors("--panel");
  expect(root).toBe(panel);
  // Con una finestra aperta si scurisce anche lei.
  await page.locator(".nx-week-menu").getByRole("button", { name: "Piano" }).click();
  await page.getByRole("button", { name: "Come si fa un piano" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const [under, veiled] = await colors("--panel-veiled");
  expect(under).toBe(veiled);
  expect(under).not.toBe(panel);
});
