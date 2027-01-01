// Ciò che succede quando qualcosa va storto a metà (ADR 0107): una risposta che si perde, una pagina rimasta aperta, dati
// non riletti. Il coach lo sa, non perde ciò che aveva davanti e niente parte due volte.
import { expect, test, type Page, type Route } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, onCalendar, SUPABASE_URL, type MockState } from "./mockBackend";
import { ownState } from "./ownState";
import { planState } from "./planState";
import { onMonday } from "./seasonState";
import { livedWeek } from "./weekState";

test.describe.configure({ mode: "parallel" });
type Any = Record<string, any>;
const A = `./#/atleta/${ATHLETE_ID}`;
const profileOf = (s: MockState) => s.tables.athletes[0].data as Any;
const byTitle = (s: MockState, title: string) => s.tables.workouts.find((w) => w.title === title)! as Any;
const row = (page: Page, title: string) => page.locator(".nx-row").filter({ hasText: title });
const send = (page: Page) => page.locator("#shell-actions button.solid");
const dialog = (page: Page) => page.getByRole("dialog");
const reducing = (page: Page) => page.getByRole("region", { name: "Riduci la settimana" });
const question = (page: Page) => page.getByRole("alertdialog");
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const toast = (page: Page, text: string | RegExp) => expect(page.locator(".toast").getByText(text)).toBeVisible();
async function start(page: Page, url: string, state = createState()) {
  await installMockBackend(page, state);
  await page.goto(url);
  return state;
}
/** Il server non ce la fa. La rete che manca invece si riprova da sola per qualche secondo. */
const broken = (route: Route) => route.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "{}" });
/** La pagina torna in vista in un altro momento. */
async function later(page: Page, at: string) {
  await page.clock.setFixedTime(new Date(at));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
}

// ---------- Salvataggi ----------
/** La prossima scrittura arriva, ma da li' in poi la rete non c'e' piu', finche' non si chiama cio' che restituisce. */
async function loseAnswer(page: Page, s: MockState) {
  let down = false;
  await page.route(`${SUPABASE_URL}/rest/v1/athletes**`, (r) => {
    if (down) return broken(r);
    if (r.request().method() !== "POST") return r.fallback();
    down = true;
    s.tables.athletes.push(r.request().postDataJSON());
    return broken(r);
  });
  return () => { down = false; };
}
test("atleta nuovo scritto senza risposta, e poi cade anche il secondo «Salva»: i passi restano, e si salva una volta sola", async ({ page }) => {
  const s = await start(page, "./#/atleta/nuovo");
  await page.getByLabel("Nome", { exact: true }).fill("Luca");
  await page.getByRole("checkbox", { name: "Corsa" }).check();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Avanti" }).click();
  const back = await loseAnswer(page, s);
  const only = page.getByRole("button", { name: "Solo salva" });
  await only.click();
  await toast(page, /il server non ha risposto/);
  expect(s.tables.athletes).toHaveLength(2);
  // Si cambia ancora qualcosa; la rete torna per la lettura, e cade di nuovo mentre scrive.
  await page.getByLabel("Sab e dom, fino a").fill("150");
  // Ogni «Salva» ha la sua ora.
  await page.clock.setFixedTime(new Date("2026-10-10T10:01:00+02:00"));
  back();
  let fell = false;
  await page.route(`${SUPABASE_URL}/rest/v1/athletes**`, (r) => (!fell && r.request().method() === "PATCH" ? ((fell = true), broken(r)) : r.fallback()));
  await only.click();
  await expect.poll(() => fell).toBe(true);
  await expect(only).toBeEnabled();
  await expect(page).toHaveURL(/atleta\/nuovo/);
  await page.clock.setFixedTime(new Date("2026-10-10T10:02:00+02:00"));
  await only.click();
  await expect(page).toHaveURL(/#\/atleta\/[A-Z0-9]{8}\/profilo$/);
  expect(s.tables.athletes).toHaveLength(2);
  expect((s.tables.athletes[1].data as Any).constraints.days_available.find((d: Any) => d.day === "sabato").max_duration_minutes).toBe(150);
});

// ---------- Invio e sedute svolte ----------
test("la rete cade durante l'invio: l'atleta non si libera, e «Riprova» aspetta l'invio di prima", async ({ page }) => {
  const s = await start(page, `${A}/piano?settimana=2026-10-12`);
  let lost = false;
  await page.route("**/functions/v1/intervals-sync", (route: Route) => {
    if (lost || route.request().postDataJSON()?.action !== "apply") return route.fallback();
    lost = true;
    return route.abort();
  });
  await send(page).click();
  await expect(dialog(page).locator(".nx-lines > li")).toHaveCount(4);
  await page.waitForTimeout(450);
  await dialog(page).getByRole("button", { name: "Conferma e invia" }).click();
  await expect(dialog(page).getByRole("heading", { level: 2 })).toHaveText("3 inviate, 1 non partita");
  expect(s.sendDone).toEqual([]);
  await dialog(page).getByRole("button", { name: "Riprova" }).click();
  await expect(dialog(page).getByRole("button", { name: "Aspetto l'invio di prima" })).toBeVisible();
  expect(s.applyCalls).toHaveLength(3);
});

test("togliere una seduta segnata a mano toglie anche l'attività registrata", async ({ page }) => {
  const s = await start(page, `${A}/piano?settimana=2026-10-05`, livedWeek());
  await row(page, "Tecnica in vasca").click();
  await page.getByRole("button", { name: "Registrala su Intervals.icu" }).click();
  await page.getByRole("form").getByRole("button", { name: "Registra", exact: true }).click();
  await expect.poll(() => s.manualActivityCalls.map((c) => c.op)).toEqual(["create"]);
  s.manualActivityError = "Intervals.icu non risponde.";
  await page.getByRole("button", { name: "Togli la seduta" }).click();
  await expect(question(page)).toContainText("tolgo anche l'attività da Intervals.icu");
  await question(page).getByRole("button", { name: "Togli la seduta" }).click();
  // Se là non si toglie resta com'è: tolta solo qui, il carico la conterebbe per sempre.
  await toast(page, "Intervals.icu non risponde.");
  expect(byTitle(s, "Tecnica in vasca")).toMatchObject({ status: "approved", completion_source: "manual" });
  s.manualActivityError = null;
  await page.getByRole("button", { name: "Togli la seduta" }).click();
  await question(page).getByRole("button", { name: "Togli la seduta" }).click();
  await toast(page, "Seduta tolta.");
  expect(s.manualActivityCalls.map((c) => c.op)).toEqual(["create", "delete", "delete"]);
  expect(byTitle(s, "Tecnica in vasca")).toMatchObject({ status: "cancelled", completed_activity_id: null });
});

test("svolta prima, ma ancora domenica sul calendario: la seduta lo dice e porta alla scelta", async ({ page }) => {
  const s = createState();
  const id = "00000000-0000-4000-9000-000000000099";
  s.tables.workouts.push({ ...byTitle(s, "Lungo"), id, title: "Anticipata", planned_date: "2026-10-09", completed_at: "2026-10-09T16:00:00Z", completion_source: "intervals", completed_activity_id: "i1", completion_outcome: "completed", activity_minutes: 45 });
  onCalendar(s, id, 701, "2026-10-11");
  await start(page, `${A}/piano?settimana=2026-10-05&seduta=${id}`, s);
  await expect(page.locator(".nx-session")).toContainText("Sul calendario dell'atleta è ancora dom 11.");
  await page.getByRole("button", { name: "Decidi se toglierla" }).click();
  await expect(dialog(page).getByRole("group", { name: "Anticipata" })).toContainText("Sul calendario è ancora dom 11");
  // Gia' abbinata all'attivita' su Intervals.icu: non c'e' niente da decidere.
  s.pairedEvents.add(701);
  const read = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"preview"'));
  await page.goto(`${A}/piano?settimana=2026-10-05&seduta=${id}`);
  await page.reload();
  await read;
  await expect(page.locator(".nx-session")).toContainText("Anticipata");
  await expect(page.getByRole("button", { name: "Decidi se toglierla" })).toHaveCount(0);
});

test("senza una soglia il pulsante conta solo ciò che parte; se è tutto fermo lo dice e spiega perché", async ({ page }) => {
  const s = createState();
  profileOf(s).physiological_thresholds.running.thresholds_log = [];
  await start(page, `${A}/piano?settimana=2026-10-12`, s);
  await expect(send(page)).toBeVisible();
  const n = Number((await send(page).textContent())!.match(/\d+/)?.[0] ?? 1);
  await send(page).click();
  await expect(dialog(page).locator(".nx-lines > li")).toHaveCount(n);
  expect(n).toBeLessThan(4);
  await dialog(page).getByRole("button", { name: "Chiudi" }).last().click();
  s.tables.workouts = s.tables.workouts.filter((w) => w.discipline === "running");
  await page.reload();
  await expect(send(page)).toHaveText(/ferm[ae]$/);
  await send(page).click();
  await expect(dialog(page)).toContainText("Manca il passo di soglia della corsa nella scheda.");
});

// ---------- Finestre ----------
test("Esc chiude la spiegazione aperta, non la pagina sotto", async ({ page }) => {
  await start(page, `${A}/feedback`);
  await page.getByRole("button", { name: "Riduci la settimana che inizia" }).click();
  await reducing(page).getByRole("button", { name: "Che cosa cambia" }).click();
  await expect(page.locator(".nx-pop:popover-open")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".nx-pop:popover-open")).toHaveCount(0);
  await expect(reducing(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(reducing(page)).toHaveCount(0);
});

test("«Riduci» resta aperta anche se intanto la settimana che inizia è un'altra", async ({ page }) => {
  await start(page, `${A}/feedback`);
  await page.getByRole("button", { name: "Riduci la settimana che inizia" }).click();
  await expect(reducing(page)).toBeVisible();
  await later(page, "2026-10-26T10:00:00+02:00");
  await expect(page.getByRole("button", { name: "Riduci la settimana che inizia", includeHidden: true })).toHaveCount(0);
  await expect(reducing(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(reducing(page)).toHaveCount(0);
});

test("con «Riduci» aperta arriva un feedback nuovo: la settimana resta quella", async ({ page }) => {
  const s = await start(page, `${A}/piano`);
  await expect(page.locator(".nx-week")).toBeVisible();
  let free = () => {};
  const held = new Promise<void>((r) => { free = r; });
  await page.route(`${SUPABASE_URL}/rest/v1/weekly_reviews**`, async (r) => { if (r.request().method() === "GET") await held; return r.fallback(); });
  // Da un link senza la settimana vale l'ultima, che adesso cambia.
  await page.goto(`${A}/feedback`);
  await page.getByRole("button", { name: "Riduci la settimana che inizia" }).click();
  const before = await reducing(page).innerText();
  const last = s.tables.weekly_reviews[0] as Any;
  s.tables.weekly_reviews.unshift({ ...last, id: "00000000-0000-4000-9000-0000000000aa", period_start: addDays(last.period_start, 7), period_end: addDays(last.period_end, 7) });
  const answer = page.waitForResponse((r) => r.url().includes("weekly_reviews"));
  free();
  await answer;
  await page.waitForTimeout(300);
  expect(await reducing(page).innerText()).toBe(before);
  await page.keyboard.press("Escape");
  await expect(reducing(page)).toHaveCount(0);
});

test("dal rientro al piano: con la scheda da salvare prima si chiede, e «Annulla» non conferma niente", async ({ page }) => {
  const s = planState();
  const id = "a0000000-0000-4000-8000-000000000001";
  (s.tables as Any).athlete_absences = [{
    id, athlete_id: ATHLETE_ID, kind: "illness", start_date: "2026-10-01", end_date: "2026-10-12", max_minutes: null,
    remote_event_id: null, remote_hash: null, sync_state: "pending", last_error: null, adopted: false, pending_delete: false, return_checked_at: null
  }];
  for (const w of s.tables.workouts) if (String(w.planned_date) < "2026-10-12") Object.assign(w, { completed_at: null, completion_source: null });
  await installMockBackend(page, s);
  await onMonday(page);
  await page.goto(`${A}/profilo?parte=dati`);
  await page.getByLabel("Peso").fill("59");
  await page.goto(`${A}/piano?dialogo=rientro&assenza=${id}`);
  await dialog(page).getByRole("button", { name: "Ripianifica più piano" }).click();
  await expect(question(page)).toContainText("La scheda dell'atleta ha modifiche non salvate");
  await page.keyboard.press("Escape");
  await expect(question(page)).toHaveCount(0);
  await expect(dialog(page)).toBeVisible();
  expect((s.tables as Any).athlete_absences[0].return_checked_at).toBeNull();
  await dialog(page).getByRole("button", { name: "Ripianifica più piano" }).click();
  await question(page).getByRole("button", { name: "Salva e genera" }).click();
  await expect(page).toHaveURL(/dialogo=ripianifica/);
  expect(profileOf(s).identity.weight_kg).toBe(59);
});

// ---------- Dati non riletti ----------
test("Feedback: aprendo la pagina si rilegge; se non riesce lo dice e si riprova", async ({ page }) => {
  const s = await start(page, `${A}/piano`);
  await expect(page.locator(".nx-week")).toBeVisible();
  const tab = page.getByRole("link", { name: "Feedback", exact: true }).filter({ visible: true }).first();
  s.tables.weekly_reviews[0].output_text = "Scritto mentre la scheda era già aperta.";
  await tab.click();
  await expect(page.getByLabel("Messaggio per l'atleta")).toHaveValue("Scritto mentre la scheda era già aperta.");
  await page.goto(`${A}/piano`);
  await expect(page.locator(".nx-week")).toBeVisible();
  let down = true;
  await page.route(`${SUPABASE_URL}/rest/v1/weekly_reviews**`, (r) => (down && r.request().method() === "GET" ? broken(r) : r.fallback()));
  await tab.click();
  const stale = page.getByText("Feedback non aggiornati: vedi gli ultimi letti.");
  await expect(stale).toBeVisible();
  await expect(page.getByLabel("Messaggio per l'atleta")).toBeVisible();
  down = false;
  await page.getByRole("button", { name: "Riprova" }).click();
  await expect(stale).toHaveCount(0);
});

test("zone di Intervals.icu con le sedute non lette: non cambia niente, e si riprova", async ({ page }) => {
  const s = createState();
  profileOf(s).physiological_thresholds.running.zone_system = "5-zone";
  await installMockBackend(page, s);
  let down = true;
  await page.route(`${SUPABASE_URL}/rest/v1/workouts?**`, (r) => (down && r.request().method() === "GET" ? broken(r) : r.fallback()));
  await page.goto(`${A}/profilo?parte=soglia-running`);
  const which = page.locator(".nx-which");
  await which.getByRole("radio", { name: /^7 zone/ }).check({ force: true });
  await which.getByRole("button", { name: "Usa 7 zone" }).click();
  await toast(page, /non riesco a leggere le sedute/);
  expect(profileOf(s).physiological_thresholds.running.zone_system).toBe("5-zone");
  down = false;
  await which.getByRole("button", { name: "Usa 7 zone" }).click();
  await expect(question(page)).toContainText("tornano «Da verificare»");
});

test("la proposta di prima non si chiude: il coach lo sa", async ({ page }) => {
  const s = planState();
  await installMockBackend(page, s);
  await onMonday(page);
  await page.route(`${SUPABASE_URL}/rest/v1/plan_generations?**`, (r) => (r.request().method() === "PATCH" && /id=neq/.test(r.request().url()) ? broken(r) : r.fallback()));
  await page.goto(`${A}/piano?dialogo=ripianifica`);
  await expect(page.locator(".nx-plan h2").first()).toBeVisible();
  await send(page).click();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
  await toast(page, /Non sono riuscito a chiudere la proposta di prima/);
});

test("modifica: l'unità scelta segue il suo blocco quando si sposta o si duplica", async ({ page }) => {
  await start(page, `${A}/piano?settimana=2026-10-12`);
  await row(page, "VO2max 5 × 4'").click();
  await page.getByRole("button", { name: "Modifica la seduta" }).click();
  const unit = page.getByLabel("Unità");
  await page.locator('[data-block="0"]').click();
  await unit.selectOption("s");
  await page.getByRole("button", { name: "Sposta dopo il blocco" }).click();
  await expect(page.locator('[data-block="1"]')).toHaveAttribute("aria-pressed", "true");
  await expect(unit).toHaveValue("s");
  await page.getByRole("button", { name: "Duplica il blocco" }).click();
  await expect(page.locator('[data-block="2"]')).toHaveAttribute("aria-pressed", "true");
  await expect(unit).toHaveValue("s");
});

// ---------- L'atleta ----------
test("PCoach aperto a mezzanotte passa al giorno nuovo, e ciò che non si era letto arriva con la rete", async ({ page }) => {
  const s = createState();
  ownState(s);
  await installMockBackend(page, s);
  await page.clock.install({ time: new Date("2026-10-10T23:58:00+02:00") });
  await page.goto("./#/");
  await expect(page.getByRole("heading", { name: "Sabato 10 ottobre" })).toBeVisible();
  s.ownToday = "2026-10-11";
  s.ownDown = true;
  await page.clock.runFor(3 * 60_000);
  await expect(page.getByText("Non aggiornato: vedi gli ultimi dati letti.")).toBeVisible();
  s.ownDown = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByRole("heading", { name: "Domenica 11 ottobre" })).toBeVisible();
});
