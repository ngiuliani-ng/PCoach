// Ciò che si vede è ciò che si usa davvero: a Claude va una richiesta sola, con la scheda salvata; le zone dell'atleta
// valgono anche nell'editor; un valore salvato che non si capisce si dice, e si corregge lì.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, type MockState } from "./mockBackend";
import { planState } from "./planState";
import { onMonday } from "./seasonState";

test.describe.configure({ mode: "parallel" });

const A = `./#/atleta/${ATHLETE_ID}`;
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;
const pages = (page: Page) => page.locator(isPhone(page) ? ".nx-nav" : ".nx-views");
const main = (page: Page) => page.locator("#shell-actions button.solid");
const save = (page: Page) => page.getByRole("button", { name: /^Salva( la scheda)?$/ });
const profileOf = (s: MockState) => s.tables.athletes[0].data as Record<string, any>;

/** Le richieste arrivate a Claude. */
async function captureClaude(page: Page) {
  const calls: { system: string; prompt: string }[] = [];
  await page.route("**/functions/v1/claude-proxy", (route) => {
    calls.push(route.request().postDataJSON());
    return route.fallback();
  });
  return calls;
}
async function open(page: Page, s: MockState, url: string) {
  await installMockBackend(page, s);
  await onMonday(page);
  await page.goto(url);
}

test("un doppio clic su «Genera la proposta» fa una richiesta sola", async ({ page }) => {
  const s = planState();
  await installMockBackend(page, s);
  await onMonday(page);
  const calls = await captureClaude(page);
  // Prima di chiedere a Claude si rilegge il carico, e ci vuole un po'.
  await page.route("https://intervals.icu/**", async (route) => {
    await new Promise((r) => setTimeout(r, 700));
    await route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" });
  });
  await page.goto(`${A}/piano?dialogo=ripianifica`);
  await expect(main(page)).toHaveText("Genera la proposta");
  await expect(main(page)).toBeEnabled();
  const before = s.tables.plan_generations.length;
  await main(page).evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
  await expect(main(page)).toHaveText("Preparo la richiesta");
  await expect(main(page)).toBeDisabled();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
  expect(s.tables.plan_generations).toHaveLength(before + 1);
  expect(calls).toHaveLength(1);
});

/** Nella Scheda il lunedì passa da 120 a 150 minuti al massimo, senza salvare. */
async function longerMonday(page: Page) {
  const s = planState();
  profileOf(s).constraints.days_available[0].max_duration_minutes = 120;
  await installMockBackend(page, s);
  await onMonday(page);
  const calls = await captureClaude(page);
  await page.goto(`${A}/profilo?parte=giorni`);
  await expect(monday(page)).toHaveValue("120");
  await monday(page).fill("150");
  const saved = () => profileOf(s).constraints.days_available[0].max_duration_minutes as number;
  return { calls, saved };
}
const monday = (page: Page) => page.getByLabel("Lunedì, minuti al massimo");
const question = (page: Page) => page.getByRole("alertdialog");
async function propose(page: Page) {
  await expect(page.getByRole("heading", { name: "Ripianifica" })).toBeVisible();
  await page.getByRole("button", { name: "Genera la proposta" }).click();
  await expect(page.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
}

test("dal Percorso con la scheda non salvata si chiede; «con i dati salvati» a Claude va quella salvata, e le modifiche restano", async ({ page }) => {
  const { calls, saved } = await longerMonday(page);
  await pages(page).getByRole("link", { name: "Percorso" }).click();
  const replan = page.locator(".nx-goal").getByRole("button", { name: "Ripianifica" });
  await replan.click();
  await expect(question(page)).toContainText("Claude riceve la scheda salvata");
  await question(page).getByRole("button", { name: "Annulla" }).click();
  await expect(question(page)).toHaveCount(0);
  await expect(page).toHaveURL(/panoramica/);

  await replan.click();
  await question(page).getByRole("button", { name: "Genera con i dati salvati" }).click();
  await propose(page);
  expect(calls).toHaveLength(1);
  expect(calls[0].prompt).toContain('"max_duration_minutes": 120');
  expect(calls[0].prompt).not.toContain('"max_duration_minutes": 150');
  expect(saved()).toBe(120);
  // Le modifiche sono ancora lì, da salvare.
  await expect(page.getByRole("button", { name: "Salva la scheda" })).toBeEnabled();
  await page.goto(`${A}/profilo?parte=giorni`);
  await expect(monday(page)).toHaveValue("150");
});

test("dal menu «Piano», «Salva e genera» salva la scheda prima, e a Claude va quella nuova", async ({ page }) => {
  const { calls, saved } = await longerMonday(page);
  await pages(page).getByRole("link", { name: "Settimana" }).click();
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  await page.getByRole("button", { name: "Ripianifica da…" }).click();
  await expect(question(page)).toContainText("Claude riceve la scheda salvata");
  expect(saved()).toBe(120);
  await question(page).getByRole("button", { name: "Salva e genera" }).click();
  await expect(page.getByRole("heading", { name: "Ripianifica" })).toBeVisible();
  expect(saved()).toBe(150);
  await expect(page.getByRole("button", { name: "Salva la scheda" })).toHaveCount(0);
  await propose(page);
  expect(calls).toHaveLength(1);
  expect(calls[0].prompt).toContain('"max_duration_minutes": 150');
  expect(calls[0].prompt).not.toContain('"max_duration_minutes": 120');
});

test("uno schema di carico non riconosciuto si dice prima di generare, e si sceglie nella Scheda", async ({ page }) => {
  const s = planState();
  Object.assign(profileOf(s).methodology_preferences, { custom: true, load_deload_pattern: "tre settimane e una di scarico" });
  await open(page, s, `${A}/piano?dialogo=ripianifica`);
  const alert = page.locator(".nx-alert").filter({ hasText: "Schema di carico non riconosciuto" });
  await expect(alert).toBeVisible();
  await alert.getByRole("button", { name: "Scegli lo schema" }).click();
  await expect(page.getByText("Ciclo non riconosciuto")).toBeVisible();
  await expect(page.getByText("Era scritto «tre settimane e una di scarico»", { exact: false })).toBeVisible();
  // Da uno schema che non si capisce si parte da 3:1.
  const more = page.getByRole("button", { name: "Carico, una settimana in più", exact: true });
  await more.click();
  await expect(page.getByText("Ciclo non riconosciuto")).toHaveCount(0);
  await more.click();
  await save(page).click();
  await expect(page.getByText("Scheda salvata.", { exact: true })).toBeVisible();
  expect(profileOf(s).methodology_preferences).toMatchObject({ custom: true, load_deload_pattern: "4:1" });
  await page.goto(`${A}/piano?dialogo=ripianifica`);
  await expect(page.getByRole("heading", { name: "Ripianifica" })).toBeVisible();
  await expect(alert).toHaveCount(0);
});

test("il fuso si sceglie da un elenco, e uno salvato che non esiste si dice", async ({ page }) => {
  const s = createState();
  s.tables.app_settings[0].weekly_feedback_timezone = "Roma";
  await installMockBackend(page, s);
  await page.goto("./#/impostazioni?parte=feedback");
  const wrong = page.getByText("Fuso non riconosciuto: scegline uno. Intanto vale l'ora di Roma.");
  await expect(wrong).toBeVisible();
  await page.getByLabel("Fuso", { exact: true }).selectOption("Europe/Rome");
  await expect(wrong).toHaveCount(0);
  await save(page).click();
  await expect(page.getByText("Impostazioni salvate.")).toBeVisible();
  expect(s.tables.app_settings[0].weekly_feedback_timezone).toBe("Europe/Rome");
});

test("con 5 zone l'editor propone solo quelle; un blocco oltre si vede, e ferma l'invio finché non si corregge", async ({ page }) => {
  const s = createState();
  profileOf(s).physiological_thresholds.cycling.zone_system = "5-zone";
  const vo2 = s.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")! as { id: string; needs_review: string | null; structure: { steps: { steps: { target: { zone: number } }[] }[] } };
  vo2.structure.steps[1].steps[0].target.zone = 6;
  await installMockBackend(page, s);
  await page.goto(`${A}/piano?settimana=2026-10-12&seduta=${vo2.id}`);
  await page.getByRole("button", { name: "Modifica la seduta" }).click();
  const block = (key: string) => page.locator(`[data-block="${key}"]`);
  const zones = page.getByRole("group", { name: "Zona" }).getByRole("button");
  const problem = page.getByText("Usa la zona Z6, oltre le 5 zone impostate per la bici.");
  await block("1.0").click();
  await expect(zones).toHaveText(["Z1", "Z2", "Z3", "Z4", "Z5", "Z6"]);
  await expect(zones.nth(5)).toBeDisabled();
  await expect(zones.nth(5)).toHaveAttribute("aria-pressed", "true");
  await expect(problem.first()).toBeVisible();

  // Cambiando altro la zona resta da correggere: la seduta è da verificare e non parte.
  await block("0").click();
  await expect(zones).toHaveText(["Z1", "Z2", "Z3", "Z4", "Z5"]);
  await page.getByRole("button", { name: "Allunga il blocco" }).click();
  await expect(page.locator(".nx-saved")).toHaveText("Salvata");
  expect(vo2.needs_review).toBe("Usa la zona Z6, oltre le 5 zone impostate per la bici.");
  const back = page.getByRole("button", { name: "Seduta", exact: true });
  await back.click();
  await expect(main(page)).toHaveText("Invia 3 sedute");

  await page.getByRole("button", { name: "Modifica la seduta" }).click();
  await block("1.0").click();
  await zones.nth(4).click();
  await expect(zones).toHaveText(["Z1", "Z2", "Z3", "Z4", "Z5"]);
  await expect(problem).toHaveCount(0);
  await expect.poll(() => [vo2.needs_review, vo2.structure.steps[1].steps[0].target.zone]).toEqual([null, 5]);
  await back.click();
  await expect(main(page)).toHaveText("Approva e invia 4 sedute");
});

test("bassa, media e alta vengono dai limiti delle zone; le zone sono 5 o 7, e nel nuoto sempre 7", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto("./#/impostazioni?parte=zone");
  // L'ultima zona non ha limite: con 5 zone i limiti sono 4, con 7 sono 6.
  const limits = page.getByLabel(/^Z\d fino a/);
  const many = page.getByRole("group", { name: "Quante zone" });
  await expect(many.getByRole("radio")).toHaveCount(2);
  await many.getByRole("radio", { name: "5 zone" }).check({ force: true });
  await expect(limits).toHaveCount(4);
  await many.getByRole("radio", { name: "7 zone" }).check({ force: true });
  await expect(page.getByText("Intensità: bassa Z1-Z2, media Z3-Z4, alta Z5-Z7")).toBeVisible();
  // Una Z4 che inizia alla soglia è alta: la riga segue i limiti.
  await page.getByText("Cambia i limiti").click();
  await page.getByLabel("Z3 fino a").fill("100");
  await page.getByLabel("Z4 fino a").fill("110");
  await expect(page.getByText("Intensità: bassa Z1-Z2, media Z3, alta Z4-Z7")).toBeVisible();
  await page.getByRole("group", { name: "Misura" }).getByRole("radio", { name: "Nuoto" }).check({ force: true });
  await expect(many).toHaveCount(0);
  await expect(limits).toHaveCount(6);
});

test("nella Scheda le zone sono 5 o 7 per corsa e bici, e il nuoto non si sceglie", async ({ page }) => {
  await open(page, planState(), `${A}/profilo?parte=soglia-cycling`);
  const many = page.getByRole("group", { name: "Quante zone" });
  await expect(many.getByRole("radio")).toHaveCount(2);
  await expect(many.getByRole("radio", { name: "7 zone" })).toBeChecked();
  await expect(many).toContainText(/5 zone\s*7 zone/);
  await page.goto(`${A}/profilo?parte=soglia-running`);
  await expect(page.getByRole("heading", { level: 2, name: "Corsa" })).toBeVisible();
  await expect(many.getByRole("radio")).toHaveCount(2);
  await page.goto(`${A}/profilo?parte=soglia-swimming`);
  await expect(page.getByRole("heading", { level: 2, name: "Nuoto" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: /^Zone/ })).toBeVisible();
  await expect(many).toHaveCount(0);
});
