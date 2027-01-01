// Uscire da una pagina con modifiche non salvate, salvataggi che il server rifiuta, bozza di un atleta nuovo, ingresso.
// Ciò che si è scritto non si perde mai in silenzio, e niente risulta salvato se non lo è.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, SUPABASE_URL, type MockState } from "./mockBackend";

test.describe.configure({ mode: "parallel" });
type Any = Record<string, any>;
const SECOND_ID = "ATL00002";
const DATA = `./#/atleta/${ATHLETE_ID}/profilo?parte=dati`;

function twoAthletes(s: MockState) {
  const second = JSON.parse(JSON.stringify(s.tables.athletes[0].data)) as Any;
  second.meta.athlete_id = SECOND_ID;
  second.identity = { ...second.identity, nome: "Marco", cognome: "Bianchi" };
  s.tables.athletes.push({ id: SECOND_ID, data: second, updated_at: "2026-10-01T10:00:00Z" });
}
async function start(page: Page, url: string, change?: (s: MockState) => void) {
  const s = createState();
  change?.(s);
  await installMockBackend(page, s);
  await page.goto(url);
  return s;
}
const identity = (s: MockState, id = ATHLETE_ID) => (s.tables.athletes.find((a) => a.id === id)!.data as Any).identity;
const save = (page: Page) => page.getByRole("button", { name: "Salva", exact: true });
const weight = (page: Page) => page.getByLabel("Peso");
const ask = (page: Page) => page.getByRole("alertdialog");
const answer = (page: Page, name: string) => ask(page).getByRole("button", { name }).click();
const toast = (page: Page, text: string | RegExp) => page.locator(".toast").getByText(text);
const h1 = (page: Page) => page.getByRole("heading", { level: 1 });
const squad = (page: Page) => page.getByRole("link", { name: "Squadra", exact: true }).filter({ visible: true }).first();
async function switchTo(page: Page, from: string, to: string) {
  await page.getByRole("button", { name: `${from}, cambia atleta` }).click();
  await page.getByRole("link", { name: to, exact: true }).click();
}
/** Il prossimo salvataggio su quella tabella non riesce. Le scritture del carico, che non portano `updated_at`, passano. */
async function failNext(page: Page, table: string, method: string) {
  let failed = false;
  await page.route(`${SUPABASE_URL}/rest/v1/${table}*`, async (route) => {
    const body = route.request().postData() ?? "";
    if (failed || route.request().method() !== method || (table === "athletes" && !body.includes('"updated_at":"2026-10-10T'))) return route.fallback();
    failed = true;
    return route.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "{}" });
  });
}

// ---------- Il server non salva ----------
test("atleta nuovo non salvato per un errore: la bozza resta, e si salva una volta sola al nuovo tentativo", async ({ page }) => {
  const s = await start(page, "./#/");
  await page.getByRole("link", { name: "Nuovo atleta" }).click();
  await page.getByLabel("Nome", { exact: true }).fill("Luca");
  await page.getByRole("checkbox", { name: "Corsa" }).check();
  for (const step of ["Quanto vale", "Per che cosa", "Quando"]) {
    await page.getByRole("button", { name: "Avanti" }).click();
    await expect(page.getByRole("heading", { level: 2, name: step })).toBeVisible();
  }
  await failNext(page, "athletes", "POST");
  const only = page.getByRole("button", { name: "Solo salva" });
  await only.click();
  await expect(toast(page, /Scheda non salvata: il server non ha risposto/)).toBeVisible();
  await expect(only).toBeEnabled();
  await expect(page).toHaveURL(/#\/atleta\/nuovo/);
  expect(s.tables.athletes).toHaveLength(1);

  await only.click();
  await expect(toast(page, "Scheda salvata.")).toBeVisible();
  await expect(page).toHaveURL(/#\/atleta\/[A-Z0-9]{8}\/profilo$/);
  expect(s.tables.athletes).toHaveLength(2);
  expect(s.tables.athletes[1].data).toMatchObject({ identity: { nome: "Luca" }, disciplines: [{ sport: "running" }] });
});

test("scheda non salvata per un errore: non risulta salvata, le modifiche restano e «Salva» le scrive", async ({ page }) => {
  const s = await start(page, DATA);
  await weight(page).fill("62");
  await failNext(page, "athletes", "PATCH");
  await save(page).click();
  await expect(toast(page, /Scheda non salvata: il server non ha risposto/)).toBeVisible();
  await expect(save(page)).toBeEnabled();
  await expect(weight(page)).toHaveValue("62");
  await expect(toast(page, "Scheda salvata.")).toHaveCount(0);
  expect(identity(s).weight_kg).toBe(58);

  await save(page).click();
  await expect(toast(page, "Scheda salvata.")).toBeVisible();
  await expect(save(page)).toHaveCount(0);
  expect(identity(s).weight_kg).toBe(62);
});

test("seduta non salvata per un errore: lo dice, il testo resta e «Riprova» lo scrive", async ({ page }) => {
  const s = await start(page, `./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-12`);
  const objective = () => s.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!.objective;
  await page.locator(".nx-row").filter({ hasText: "VO2max 5 × 4'" }).click();
  await page.getByRole("button", { name: "Modifica la seduta" }).click();
  await page.getByText("Data, sport e obiettivo").click();
  const field = page.getByLabel("Obiettivo", { exact: true });
  const before = objective();
  await failNext(page, "workouts", "PATCH");
  await field.fill("Potenza aerobica");
  await expect(page.locator(".nx-saved")).toHaveText("Non salvata");
  await expect(toast(page, /Salvataggio non riuscito/)).toBeVisible();
  await expect(field).toHaveValue("Potenza aerobica");
  expect(objective()).toBe(before);
  const retry = page.getByRole("button", { name: "Riprova" });
  await retry.click();
  await expect.poll(objective).toBe("Potenza aerobica");
  await expect(page.locator(".nx-saved")).toHaveText("Salvata");
  await expect(retry).toHaveCount(0);
});

// ---------- Uscire con modifiche ----------
test("cambiare atleta con modifiche: «Resta» le tiene, «Salva e continua» le scrive e va avanti", async ({ page }) => {
  const s = await start(page, DATA, twoAthletes);
  await weight(page).fill("61");
  await switchTo(page, "Giulia Ferri", "Marco Bianchi");
  await expect(ask(page)).toContainText("Hai modifiche non salvate alla scheda di Giulia Ferri.");
  await answer(page, "Resta");
  await expect(h1(page)).toHaveText("Giulia Ferri");
  await expect(weight(page)).toHaveValue("61");
  expect(identity(s).weight_kg).toBe(58);

  await switchTo(page, "Giulia Ferri", "Marco Bianchi");
  await answer(page, "Salva e continua");
  await expect(h1(page)).toHaveText("Marco Bianchi");
  await expect(page).toHaveURL(new RegExp(`/atleta/${SECOND_ID}/profilo`));
  expect(identity(s).weight_kg).toBe(61);
  expect(identity(s, SECOND_ID)).toMatchObject({ nome: "Marco", weight_kg: 58 });
});

test("«Esci senza salvare» rimette la scheda com'era salvata", async ({ page }) => {
  const s = await start(page, DATA, twoAthletes);
  await weight(page).fill("63");
  await switchTo(page, "Giulia Ferri", "Marco Bianchi");
  await answer(page, "Esci senza salvare");
  await expect(h1(page)).toHaveText("Marco Bianchi");
  await switchTo(page, "Marco Bianchi", "Giulia Ferri");
  await expect(h1(page)).toHaveText("Giulia Ferri");
  await page.evaluate((url) => { location.hash = url; }, DATA.slice(2));
  await expect(weight(page)).toHaveValue("58");
  await expect(save(page)).toHaveCount(0);
  expect(identity(s).weight_kg).toBe(58);
});

test("Impostazioni con modifiche: «Resta» le tiene, «Esci senza salvare» non scrive niente, «Salva e continua» sì", async ({ page }) => {
  const s = await start(page, "./#/impostazioni?parte=feedback");
  const stored = () => s.tables.app_settings[0].weekly_feedback_prompt_template;
  const tone = page.getByLabel("Tono dei messaggi");
  const original = await tone.inputValue();
  await tone.fill("Tono asciutto.");
  await squad(page).click();
  await expect(ask(page)).toContainText("Hai modifiche non salvate nelle Impostazioni.");
  await answer(page, "Resta");
  await expect(tone).toHaveValue("Tono asciutto.");
  await squad(page).click();
  await answer(page, "Esci senza salvare");
  await expect(h1(page)).toHaveText("Squadra");
  expect(stored()).toBeNull();

  await page.evaluate(() => { location.hash = "#/impostazioni?parte=feedback"; });
  await expect(tone).toHaveValue(original);
  await tone.fill("Tono cordiale.");
  await squad(page).click();
  await answer(page, "Salva e continua");
  await expect(h1(page)).toHaveText("Squadra");
  expect(stored()).toBe("Tono cordiale.");
});

// ---------- Bozza di un atleta nuovo ----------
/** Dalla Squadra, una bozza con il solo cognome. */
async function draft(page: Page) {
  const s = await start(page, "./#/");
  await page.getByRole("link", { name: "Nuovo atleta" }).click();
  await page.getByLabel("Cognome").fill("Rossi");
  return s;
}

test("bozza: «Resta», uscendo dal link o con «indietro», la lascia intatta, e poi si completa e si salva", async ({ page }) => {
  const s = await draft(page);
  const surname = page.getByLabel("Cognome");
  await squad(page).click();
  await expect(ask(page)).toContainText("Hai modifiche non salvate alla scheda di Rossi.");
  await answer(page, "Resta");
  await expect(page).toHaveURL(/#\/atleta\/nuovo$/);
  await expect(surname).toHaveValue("Rossi");
  await expect(squad(page)).toBeFocused();

  await page.goBack();
  await answer(page, "Resta");
  await expect(page).toHaveURL(/#\/atleta\/nuovo$/);
  await expect(surname).toHaveValue("Rossi");

  await page.getByLabel("Nome", { exact: true }).fill("Anna");
  await page.getByRole("checkbox", { name: "Corsa" }).check();
  for (const step of ["Quanto vale", "Per che cosa", "Quando"]) {
    await page.getByRole("button", { name: "Avanti" }).click();
    await expect(page.getByRole("heading", { level: 2, name: step })).toBeVisible();
  }
  await page.getByRole("button", { name: "Solo salva" }).click();
  await expect(page).toHaveURL(/#\/atleta\/[A-Z0-9]{8}\/profilo$/);
  await expect(h1(page)).toHaveText("Anna Rossi");
  expect(s.tables.athletes.map((a) => (a.data as Any).identity.cognome)).toEqual(["Ferri", "Rossi"]);
});

test("bozza: «Esci senza salvare» la chiude e la prossima parte vuota; «Salva e continua» la salva e va dove si voleva", async ({ page }) => {
  const s = await draft(page);
  await squad(page).click();
  await answer(page, "Esci senza salvare");
  await expect(h1(page)).toHaveText("Squadra");
  expect(s.tables.athletes).toHaveLength(1);

  await page.getByRole("link", { name: "Nuovo atleta" }).click();
  await expect(page.getByLabel("Cognome")).toHaveValue("");
  await page.getByLabel("Nome", { exact: true }).fill("Anna");
  await page.getByLabel("Cognome").fill("Rossi");
  await squad(page).click();
  await answer(page, "Salva e continua");
  await expect(h1(page)).toHaveText("Squadra");
  await expect(page.getByRole("link", { name: "Anna Rossi" }).first()).toBeVisible();
  expect(s.tables.athletes.map((a) => (a.data as Any).identity.cognome)).toEqual(["Ferri", "Rossi"]);
});

test("bozza senza nome: «Salva e continua» resta, apre il passo giusto sul campo e non perde il resto", async ({ page }) => {
  const s = await start(page, "./#/atleta/nuovo");
  const name = page.getByLabel("Nome", { exact: true });
  const pace = page.getByLabel(/^Corsa, passo di soglia/);
  await name.fill("Anna");
  await page.getByRole("checkbox", { name: "Corsa" }).check();
  await page.getByRole("button", { name: "Avanti" }).click();
  await pace.fill("4:40");
  // Torna al primo passo, toglie il nome e va avanti con il browser.
  await page.goBack();
  await name.fill("");
  await page.goForward();
  await expect(pace).toHaveValue("4:40");

  await squad(page).click();
  await answer(page, "Salva e continua");
  await expect(page).toHaveURL(/#\/atleta\/nuovo$/);
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Serve il nome.")).toBeVisible();
  expect(s.tables.athletes).toHaveLength(1);

  await name.fill("Anna");
  await expect(page.getByText("Serve il nome.")).toHaveCount(0);
  await page.getByRole("button", { name: "Avanti" }).click();
  await expect(pace).toHaveValue("4:40");
});

// ---------- Ingresso ----------
test("ingresso: rete assente e credenziali sbagliate hanno messaggi diversi, e il cursore torna sulla password", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.addInitScript(() => localStorage.clear());
  await page.goto("./");
  await page.route("**/auth/v1/token**", (r) => r.abort("internetdisconnected"));
  await page.getByLabel("Email").fill("coach@example.com");
  await page.getByLabel("Password", { exact: true }).fill("x");
  await page.getByRole("button", { name: "Accedi" }).click();
  await expect(page.getByRole("alert")).toHaveText("Server di accesso non raggiungibile: controlla la connessione e riprova.");
  await expect(page.getByLabel("Password", { exact: true })).toBeFocused();

  await page.unroute("**/auth/v1/token**");
  await page.route("**/auth/v1/token**", (r) => r.fulfill({
    status: 400, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify({ error: "invalid_grant", error_description: "Invalid login credentials" })
  }));
  await page.getByRole("button", { name: "Accedi" }).click();
  await expect(page.getByRole("alert")).toHaveText("Credenziali non valide.");
  await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
});

// ---------- Che cosa non va (ADR 0109) ----------
test("un indirizzo delle Anomalie di prima apre la Settimana, con il problema in cima e dove si sistema", async ({ page }) => {
  await start(page, `./#/atleta/${ATHLETE_ID}/anomalie`, (s) => { (s.tables.athletes[0].data as { physiological_thresholds: { running: { zone_system: string } } }).physiological_thresholds.running.zone_system = "5-zone"; });
  await expect(page).toHaveURL(new RegExp(`/atleta/${ATHLETE_ID}/piano$`));
  const row = page.getByRole("region", { name: "Da sistemare" });
  await expect(row).toContainText("Zone diverse da Intervals.icu");
  await row.getByRole("link").first().click();
  await expect(page.getByRole("group", { name: /Quale vale/ }).or(page.locator(".nx-which")).first()).toBeVisible();
});

test("scrivendo il piano resta accesa la voce «Percorso»", async ({ page }) => {
  await start(page, `./#/atleta/${ATHLETE_ID}/piano?dialogo=ripianifica`);
  const nav = page.getByRole("navigation", { name: "Pagine dell'atleta" }).filter({ visible: true });
  await expect(nav.getByRole("link", { name: "Percorso" })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "Settimana" })).not.toHaveAttribute("aria-current", "page");
});
