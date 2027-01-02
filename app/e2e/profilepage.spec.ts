// Scheda, nuovo atleta, Impostazioni e Anomalie (ADR 0095): si legge a sinistra, si cambia una parte sola.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, SUPABASE_URL, type MockState } from "./mockBackend";

test.describe.configure({ mode: "parallel" });
type Any = Record<string, any>;
const P = `./#/atleta/${ATHLETE_ID}/profilo`;
const S = "./#/impostazioni";
const data = (s: MockState) => s.tables.athletes[0].data as Any;
const settings = (s: MockState) => s.tables.app_settings[0] as Any;
async function start(page: Page, url: string, change?: (s: MockState) => void) {
  const s = createState();
  change?.(s);
  await installMockBackend(page, s);
  await page.goto(url);
  return s;
}
const save = (page: Page) => page.getByRole("button", { name: "Salva", exact: true });
const side = (page: Page) => page.locator(".nx-week-side");
const title = (page: Page, name: string) => side(page).getByRole("heading", { level: 2, name });

test("una nuova soglia: si aggiunge, quella di prima resta, e vale da oggi", async ({ page }) => {
  const s = await start(page, P);
  await page.getByRole("button", { name: /^Corsa 4:46/ }).click();
  await expect(title(page, "Corsa")).toBeFocused();
  await expect(save(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Nuova rilevazione" }).click();
  const field = page.getByLabel("Passo di soglia");
  await expect(field).toBeFocused();
  await field.fill("4:30");
  await save(page).click();
  await expect(page.locator(".toast").getByText("Scheda salvata.")).toBeVisible();
  await expect(save(page)).toHaveCount(0);
  const log = data(s).physiological_thresholds.running.thresholds_log;
  expect(log.map((r: Any) => [r.date, r.threshold_pace_per_km])).toEqual([["2026-09-01", "4:46"], ["2026-10-10", "4:30"]]);
  await expect(side(page).getByText("4:30", { exact: false }).first()).toBeVisible();
  await expect(side(page).getByRole("button", { name: "Correggi la rilevazione del 1 set 2026" })).toBeVisible();
});

test("Impostazioni: «Salva» c'è sempre, spento finché non cambia niente; «Annulla» solo con modifiche", async ({ page }) => {
  await start(page, `${S}?parte=feedback`);
  await expect(save(page)).toBeDisabled();
  const undo = page.getByRole("button", { name: "Annulla", exact: true });
  await expect(undo).toHaveCount(0);
  const day = side(page).getByRole("combobox").first(), before = await day.inputValue();
  await day.selectOption({ index: before === "3" ? 1 : 3 });
  await expect(save(page)).toBeEnabled();
  await undo.click();
  await expect(save(page)).toBeDisabled();
  await expect(day).toHaveValue(before);
});

test("chiave di Intervals.icu: nascosta, e «Mostra la chiave» compare solo se c'è", async ({ page }) => {
  await start(page, `${P}?parte=intervals`);
  const key = page.getByLabel("Chiave dell'atleta"), show = page.getByRole("switch", { name: "Mostra la chiave" });
  await expect(key).toHaveAttribute("type", "password");
  await show.check();
  await expect(key).toHaveAttribute("type", "text");
  await show.uncheck();
  await expect(key).toHaveAttribute("type", "password");
  await key.fill("");
  await expect(show).toHaveCount(0);
});

test("un valore sbagliato: niente si salva, si apre la sua parte con il campo pronto", async ({ page }) => {
  const s = await start(page, `${P}?parte=dati`);
  await page.getByLabel("Peso").fill("12");
  await page.evaluate((url) => { location.hash = url; }, `${P.slice(3)}?parte=obiettivo`);
  await expect(title(page, "Obiettivo")).toBeVisible();
  await save(page).click();
  await expect(title(page, "Dati personali")).toBeVisible();
  await expect(page.getByLabel("Peso")).toBeFocused();
  await expect(side(page).getByText("Da 25 a 200.")).toBeVisible();
  expect(data(s).identity.weight_kg).toBe(58);
  await page.getByLabel("Peso").fill("57,5");
  await expect(side(page).getByText("Da 25 a 200.")).toHaveCount(0);
  await save(page).click();
  await expect(page.locator(".toast").getByText("Scheda salvata.")).toBeVisible();
  expect(data(s).identity.weight_kg).toBe(57.5);
});

test("«Annulla» rimette tutto com'era, e «Rimetti» ridà le modifiche", async ({ page }) => {
  await start(page, `${P}?parte=sapere`);
  const notes = page.getByLabel("Note libere");
  await notes.fill("Preferisce correre al mattino.");
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(save(page)).toHaveCount(0);
  await expect(notes).toHaveValue("");
  if (test.info().project.name === "mobile") await page.locator(".nx-back").click();
  await page.getByRole("button", { name: "Rimetti" }).click();
  await expect(save(page)).toBeVisible();
  await expect(page.locator(".nx-week-list").getByText("Preferisce correre al mattino.")).toBeVisible();
});

test("una gara: con un altro obiettivo lo dice, e l'obiettivo lo cambia il coach", async ({ page }) => {
  const s = await start(page, P, (x) => { data(x).goals.target_events = [{ name: "Maratona", date: "2027-04-11", discipline: "running", priority: "B" }]; });
  await page.getByRole("button", { name: "Aggiungi una gara" }).click();
  await expect(page.getByLabel("Nome", { exact: true })).toBeFocused();
  await page.getByLabel("Nome", { exact: true }).fill("Mezza dei Colli");
  await page.getByLabel("Data", { exact: true }).fill("2026-11-15");
  await expect(side(page).getByText("L'obiettivo non è una gara")).toBeVisible();
  await page.getByRole("button", { name: "Scegli «Preparazione gara»" }).click();
  await save(page).click();
  await expect(page.locator(".toast").getByText("Scheda salvata.")).toBeVisible();
  // In ordine di data: quella aperta resta aperta, al suo posto nuovo.
  expect(data(s).goals.target_events.map((e: Any) => [e.name, e.priority])).toEqual([["Mezza dei Colli", "A"], ["Maratona", "B"]]);
  expect(data(s).goals.primary_objective).toBe("preparazione_gara");
  await expect(title(page, "Mezza dei Colli")).toBeVisible();
});

test("il dislivello di una gara: si scrive, si legge nell'elenco e nel Percorso, e nel nuoto non c'è", async ({ page }) => {
  const s = await start(page, `${P}?parte=gara-0`, (x) => { data(x).goals.target_events = [{ name: "Granfondo", date: "2027-04-11", discipline: "cycling", priority: "A", distance_or_duration: "102 km" }]; });
  const field = page.getByLabel("Dislivello, m", { exact: true });
  await field.fill("tanto");
  await save(page).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await field.fill("1530");
  await save(page).click();
  await expect(page.locator(".toast").getByText("Scheda salvata.")).toBeVisible();
  expect(data(s).goals.target_events[0].elevation_m).toBe(1530);
  await page.goto(P);
  await expect(page.getByRole("button", { name: /Granfondo/ })).toContainText("102 km, 1.530 m di dislivello");
  await page.goto(`./#/atleta/${ATHLETE_ID}/panoramica`);
  await expect(page.locator(".nx-goal")).toContainText("102 km, 1.530 m di dislivello");
  await page.goto(`${P}?parte=gara-0`);
  await field.fill("");
  await page.getByLabel("Sport", { exact: true }).selectOption("swimming");
  await expect(field).toHaveCount(0);
});

test("una gara passata si legge, e si corregge solo se lo si chiede", async ({ page }) => {
  await start(page, P, (x) => { data(x).goals.target_events = [{ name: "Cross", date: "2026-03-01", discipline: "running", priority: "C", target_result: "19:30" }]; });
  await page.getByRole("button", { name: "1 passata" }).click();
  await page.getByRole("button", { name: /Cross/ }).click();
  await expect(side(page).getByText("19:30")).toBeVisible();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveCount(0);
  await side(page).getByRole("button", { name: "Correggi" }).click();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Cross");
});

test("meno tempo in un giorno: la seduta che non ci sta si vede prima, e dopo è da verificare", async ({ page }) => {
  const s = await start(page, `${P}?parte=giorni`);
  await page.getByLabel("Martedì, minuti al massimo").fill("30");
  await expect(side(page).getByText("Una seduta non ci sta più")).toBeVisible();
  await expect(side(page).getByText("VO2max 5 × 4'")).toBeVisible();
  await save(page).click();
  await expect.poll(() => s.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!.needs_review).toBeTruthy();
});

test("due settimane tipo: si divide «Bici / Corsa», si cambia una alla volta, e si torna a una", async ({ page }) => {
  const s = await start(page, `${P}?parte=giorni`, (s) => {
    const days = data(s).constraints.days_available;
    days[0].fixed_activity = "Bici Easy / Corsa Easy";
    days[1].fixed_activity = "Bici Qualità / Corsa Qualità";
  });
  const c = () => data(s).constraints, of = (i: number) => [c().days_available[i], c().second_week.days_available[i]];
  await expect(side(page).getByRole("group", { name: /^Settimana tipo/ })).toHaveCount(0);
  await side(page).getByRole("button", { name: "Aggiungi una seconda settimana tipo" }).click();
  await expect(side(page).getByRole("radio", { name: "Settimana B" })).toBeChecked();
  await expect(page.getByLabel("Lunedì, di solito fa")).toHaveValue("Corsa Easy");
  await page.getByLabel("Lunedì, minuti al massimo").fill("70");
  await page.getByLabel("Nome", { exact: true }).fill("Turno di notte");
  await side(page).getByRole("radio", { name: "Settimana A" }).check({ force: true });
  await expect(page.getByLabel("Lunedì, di solito fa")).toHaveValue("Bici Easy");
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Lunedì, minuti al massimo")).not.toHaveValue("70");
  await save(page).click();
  await expect(page.locator(".toast").getByText("Scheda salvata.")).toBeVisible();
  expect([c().week_name ?? "", c().second_week.name]).toEqual(["", "Turno di notte"]);
  expect(of(0).map((d: Any) => d.fixed_activity)).toEqual(["Bici Easy", "Corsa Easy"]);
  expect(of(0)[1].max_duration_minutes).toBe(70);
  // Un errore nella seconda si apre lì, anche se si guarda la prima.
  await side(page).getByRole("radio", { name: "Turno di notte" }).check({ force: true });
  await page.getByLabel("Martedì, minuti al massimo").fill("2000");
  await side(page).getByRole("radio", { name: "Settimana A" }).check({ force: true });
  await save(page).click();
  await expect(page.getByLabel("Martedì, minuti al massimo")).toBeFocused();
  await expect(side(page).getByRole("radio", { name: "Turno di notte" })).toBeChecked();
  await side(page).getByRole("button", { name: "Togli «Turno di notte»" }).click();
  await expect(side(page).getByRole("button", { name: "Aggiungi una seconda settimana tipo" })).toBeVisible();
  await save(page).click();
  await expect.poll(() => "second_week" in c()).toBe(false);
  expect(c().days_available[0].fixed_activity).toBe("Bici Easy");
});

test("metodologia: come tutti, o solo sua", async ({ page }) => {
  const s = await start(page, `${P}?parte=metodologia`, (x) => { settings(x).load_rules = { methodology: { intensity_distribution_model: "piramidale", load_deload_pattern: "2:1", load_increase_min_pct: 5, load_increase_max_pct: 10, deload_decrease_pct: 40 } }; });
  const same = page.getByRole("switch", { name: "Come per tutti" });
  await expect(same).toBeChecked();
  await expect(side(page).locator(".nx-pairs > div").first()).toHaveText(/Intensità\s*Piramidale/);
  await expect(side(page).getByRole("link", { name: "Cambia per tutti" })).toBeVisible();
  // Spento, parte dai valori di tutti.
  await same.uncheck({ force: true });
  await expect(page.getByRole("combobox", { name: "Distribuzione dell'intensità" })).toHaveValue("piramidale");
  await page.getByLabel("Calo nello scarico").fill("30");
  await save(page).click();
  await expect(page.locator(".toast").getByText("Scheda salvata.")).toBeVisible();
  expect(data(s).methodology_preferences).toMatchObject({ custom: true, intensity_distribution_model: "piramidale", load_deload_pattern: "2:1", deload_decrease_pct: 30 });
  await same.check({ force: true });
  await expect(side(page).locator(".nx-pairs > div").last()).toHaveText(/Calo nello scarico\s*40%/);
});

test("i link di prima aprono la parte giusta", async ({ page }) => {
  await start(page, `${P}?sezione=sec-intervals`);
  await expect(title(page, "Intervals.icu")).toBeVisible();
  await page.goto(`${P}?sezione=sec-soglie&disciplina=cycling`);
  await expect(title(page, "Bici")).toBeVisible();
});

test("due «Salva» di fila: il secondo aspetta, e scrive ciò che si è aggiunto nel frattempo", async ({ page }) => {
  const s = createState();
  await installMockBackend(page, s);
  let writes = 0;
  let free = () => {};
  const gate = new Promise<void>((r) => { free = r; });
  await page.route(`${SUPABASE_URL}/rest/v1/athletes*`, async (route) => {
    if (route.request().method() === "PATCH" && !(route.request().postData() ?? "").includes("load_metrics_log\":[{")) { writes++; await gate; }
    return route.fallback();
  });
  await page.goto(`${P}?parte=dati`);
  await page.getByLabel("Cognome").fill("Ferri Conti");
  await save(page).click();
  await save(page).click();
  await page.getByLabel("Anno di nascita").fill("1991");
  free();
  await expect.poll(() => data(s).identity.birth_year).toBe(1991);
  expect(data(s).identity.cognome).toBe("Ferri Conti");
  await expect(page.getByLabel("Anno di nascita")).toHaveValue("1991");
  await expect(save(page)).toHaveCount(0);
  expect(writes).toBe(2);
});

test("eliminare dice che cosa si perde e chiede conferma", async ({ page }) => {
  const s = await start(page, `${P}?parte=gestione`);
  await page.getByRole("button", { name: "Elimina l'atleta" }).click();
  const dialog = page.getByRole("dialog").or(page.getByRole("alertdialog"));
  await expect(dialog).toContainText("Giulia Ferri");
  await dialog.getByRole("button", { name: "Annulla" }).click();
  expect(s.tables.athletes).toHaveLength(1);
});

test("nuovo atleta: quattro passi, e alla fine si genera il piano", async ({ page }) => {
  const s = await start(page, "./#/atleta/nuovo");
  const next = page.getByRole("button", { name: "Avanti" });
  await next.click();
  await expect(page.getByText("Serve il nome.")).toBeVisible();
  await page.getByLabel("Nome", { exact: true }).fill("Marta");
  await page.getByLabel("Corsa").check();
  await next.click();
  await page.getByLabel("Corsa, passo di soglia").fill("430");
  await next.click();
  await expect(page.getByLabel("Corsa, passo di soglia")).toBeFocused();
  await page.getByLabel("Corsa, passo di soglia").fill("4:30");
  await next.click();
  await page.getByRole("radio", { name: "Sì" }).check({ force: true });
  await page.getByLabel("Nome della gara").fill("Mezza di primavera");
  await page.getByLabel("Data", { exact: true }).fill("2027-03-14");
  await next.click();
  await page.getByLabel("Lun–ven, fino a").fill("60");
  await page.getByRole("button", { name: "Genera il piano" }).click();
  await expect(page).toHaveURL(/\/piano\?.*dialogo=genera/);
  expect(s.tables.athletes).toHaveLength(2);
  const made = s.tables.athletes[1].data as Any;
  expect(made.identity.nome).toBe("Marta");
  expect(made.goals).toMatchObject({ primary_objective: "preparazione_gara", periodization_model: "race_peak_taper" });
  expect(made.goals.target_events[0]).toMatchObject({ name: "Mezza di primavera", priority: "A" });
  expect(made.physiological_thresholds.running.thresholds_log).toHaveLength(1);
  expect(made.constraints.days_available.map((d: Any) => d.max_duration_minutes)).toEqual([60, 60, 60, 60, 60, undefined, undefined]);
});

test("nuovo atleta: «Solo salva» porta alla sua Scheda", async ({ page }) => {
  const s = await start(page, "./#/atleta/nuovo");
  await page.getByLabel("Nome", { exact: true }).fill("Marta");
  await page.getByLabel("Bici").check();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Avanti" }).click();
  await page.getByRole("button", { name: "Solo salva" }).click();
  await expect(page).toHaveURL(/\/atleta\/[A-Z0-9]{8}\/profilo/);
  expect(s.tables.athletes).toHaveLength(2);
});

test("Impostazioni: un valore cambiato lo dice, si salva e si rimette", async ({ page }) => {
  const s = await start(page, `${S}?parte=minuti`);
  await page.getByLabel("Calo nel tapering").fill("50");
  await expect(side(page).getByText("predefinito 45")).toBeVisible();
  await save(page).click();
  await expect.poll(() => settings(s).load_rules?.taper_pct).toBe(50);
  await expect(save(page)).toBeDisabled();
  await page.getByRole("button", { name: "Rimetti i predefiniti" }).click();
  await expect(page.getByLabel("Calo nel tapering")).toHaveValue("45");
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(page.getByLabel("Calo nel tapering")).toHaveValue("50");
});

test("Impostazioni: le regole dei calcoli stanno insieme, e un indirizzo di prima apre le sue", async ({ page }) => {
  await start(page, `${S}?parte=conti`);
  const fold = (name: string) => side(page).locator("details.nx-rules").filter({ has: page.locator("summary", { hasText: name }) });
  await expect(title(page, "Regole dei calcoli")).toBeVisible();
  await expect(fold("Svolta o no")).toHaveAttribute("open");
  await expect(fold("Minuti e carico")).not.toHaveAttribute("open");
  await fold("Minuti e carico").locator("> summary").click();
  await expect(page.getByLabel("Calo nel tapering")).toBeVisible();
});

test("Impostazioni: un errore apre la sua parte, qualunque sia quella aperta", async ({ page }) => {
  const s = await start(page, `${S}?parte=zone`);
  await page.getByText("Cambia i limiti").click();
  await page.getByLabel("Z2 fino a").fill("40");
  await page.evaluate((url) => { location.hash = url; }, `${S.slice(3)}?parte=versione`);
  await expect(side(page).getByText(/\b\d+\.\d+\.\d+\b/).first()).toBeVisible();
  await save(page).click();
  await expect(title(page, "Zone e rulli")).toBeVisible();
  await expect(side(page).locator('[aria-invalid="true"]').first()).toBeVisible();
  expect(settings(s).zone_models ?? null).toBeNull();
});

test("Impostazioni: la metodologia per tutti arriva agli atleti che non ne hanno una loro", async ({ page }) => {
  const s = await start(page, `${S}?parte=metodologia`);
  await page.getByRole("combobox", { name: "Distribuzione dell'intensità" }).selectOption("piramidale");
  await save(page).click();
  await expect.poll(() => settings(s).load_rules?.methodology?.intensity_distribution_model).toBe("piramidale");
  // Finche' il salvataggio non e' finito, uscire chiede conferma.
  await expect(save(page)).toBeDisabled();
  await page.goto(P);
  await expect(page.locator(".nx-week-list").getByText("Piramidale")).toBeVisible();
});

test("Impostazioni non lette: lo dice, e si riprova", async ({ page }) => {
  const s = createState();
  await installMockBackend(page, s);
  let broken = true;
  await page.route(`${SUPABASE_URL}/rest/v1/app_settings*`, (route) => (broken && route.request().method() === "GET" ? route.fulfill({ status: 503, body: "{}" }) : route.fallback()));
  await page.goto(S);
  const retry = page.getByRole("button", { name: "Riprova" }).first();
  // La libreria riprova da sola per qualche secondo prima di arrendersi.
  await expect(retry).toBeVisible({ timeout: 20000 });
  await expect(save(page)).toHaveCount(0);
  broken = false;
  await retry.click();
  await expect(page.locator(".nx-facts").first()).toBeVisible();
});

test("se Intervals.icu non si legge lo dice in cima alla pagina, e «Riprova» rilegge", async ({ page }) => {
  const s = createState();
  await installMockBackend(page, s);
  let broken = true;
  await page.route(`${SUPABASE_URL}/functions/v1/intervals-sync`, (route) => (broken && (route.request().postData() ?? "").includes("zones_read") ? route.fulfill({ status: 502, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify({ error: "fermo" }) }) : route.fallback()));
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);
  const row = page.getByRole("region", { name: "Da sistemare" });
  await expect(row).toContainText("Zone e soglie non controllate");
  broken = false;
  await page.getByRole("button", { name: "Riprova" }).click();
  await expect(row.filter({ hasText: "non controllate" })).toHaveCount(0);
});

test("sul computer «indietro», la voce «Scheda» e una gara tolta tornano alla prima parte", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "sul telefono si torna all'elenco");
  await start(page, P);
  await expect(title(page, "Corsa")).toBeVisible();
  await page.getByRole("button", { name: "Dati personali", exact: true }).click();
  await expect(title(page, "Dati personali")).toBeVisible();
  await page.goBack();
  await expect(title(page, "Corsa")).toBeVisible();
  await page.getByRole("button", { name: "Obiettivo", exact: true }).click();
  await expect(title(page, "Obiettivo")).toBeVisible();
  await page.getByRole("link", { name: "Scheda", exact: true }).click();
  await expect(title(page, "Corsa")).toBeVisible();
  await page.getByRole("button", { name: "Aggiungi una gara" }).click();
  await expect(title(page, "Gara nuova")).toBeVisible();
  await page.getByRole("button", { name: "Togli la gara" }).click();
  await expect(title(page, "Corsa")).toBeVisible();
  await page.getByRole("button", { name: "Aggiungi una gara" }).click();
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(title(page, "Corsa")).toBeVisible();
  // La pagina risponde ancora.
  await page.getByRole("button", { name: "Discipline", exact: true }).click();
  await expect(title(page, "Discipline")).toBeVisible();
});

test("sul telefono, chiusa una parte, si riparte dalla sua riga", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "sul computer la parte sta accanto");
  await start(page, P);
  const row = page.getByRole("button", { name: "Metodologia", exact: true });
  await row.click();
  await expect(title(page, "Metodologia")).toBeFocused();
  await side(page).getByRole("button", { name: "Scheda" }).click();
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport();
});

test("si salva da un'altra pagina con un valore sbagliato: si apre la sua parte, pronta", async ({ page }) => {
  const s = await start(page, `${P}?parte=dati`);
  await page.getByLabel("Peso").fill("5");
  await page.getByRole("link", { name: "Settimana", exact: true }).click();
  await page.getByRole("button", { name: "Salva la scheda" }).click();
  await expect(title(page, "Dati personali")).toBeVisible();
  await expect(page.getByLabel("Peso")).toBeFocused();
  await expect(side(page).getByText("Da 25 a 200.")).toBeVisible();
  expect(data(s).identity.weight_kg).not.toBe(5);
});

test("«Salva e continua» uscendo con un valore sbagliato: si resta sul campo, e «indietro» funziona ancora", async ({ page }) => {
  await start(page, "./#/");
  await page.locator(".nx-squad").getByRole("link", { name: "Giulia Ferri" }).first().click();
  await page.getByRole("link", { name: "Scheda", exact: true }).click();
  await page.getByRole("button", { name: "Dati personali", exact: true }).click();
  await page.getByLabel("Peso").fill("5");
  // Fino a uscire dalle pagine dell'atleta: la parte, la Scheda, la Settimana.
  const keep = page.getByRole("button", { name: "Salva e continua" });
  await page.goBack();
  await expect(page.getByLabel("Peso")).toHaveCount(0);
  await page.goBack();
  await expect(page.locator(".nx-facts")).toHaveCount(0);
  await page.goBack();
  await keep.click();
  await expect(page.getByLabel("Peso")).toBeFocused();
  await page.getByLabel("Peso").fill("60");
  await save(page).click();
  await expect(page.locator(".toast").getByText("Scheda salvata.").first()).toBeVisible();
  const before = page.url();
  await page.goBack();
  await expect.poll(() => page.url()).not.toBe(before);
  await expect(page.getByLabel("Peso")).toHaveCount(0);
});

test("«Salva e continua» con una gara fuori posto porta dove si voleva", async ({ page }) => {
  const s = await start(page, P);
  await page.getByRole("button", { name: "Aggiungi una gara" }).click();
  await page.getByRole("textbox", { name: "Nome" }).fill("Campestre");
  await page.getByLabel("Data").fill("2026-10-20");
  await page.getByRole("link", { name: "Squadra", exact: true }).filter({ visible: true }).first().click();
  await page.getByRole("button", { name: "Salva e continua" }).click();
  await expect(page.getByRole("heading", { name: "Squadra" }).first()).toBeVisible();
  expect(data(s).goals.target_events.map((e: Any) => e.name)).toContain("Campestre");
});

test("i riquadri che si aprono non si chiudono mentre si scrive", async ({ page }) => {
  await start(page, P);
  await page.getByRole("button", { name: "Aggiungi una gara" }).click();
  await side(page).locator("summary", { hasText: "Tapering" }).click();
  const drop = page.getByLabel("Calo dei minuti");
  await drop.fill("90");
  await save(page).click();
  await expect(side(page).getByText("Da 0 a 80.")).toBeVisible();
  await drop.fill("5");
  await drop.press("End");
  await page.keyboard.type("0");
  await expect(drop).toHaveValue("50");
  await expect(drop).toBeVisible();
  await page.goto(`${S}?parte=conti`);
  await page.getByRole("button", { name: "Esci senza salvare" }).click();
  await side(page).getByText("Quanti dati servono al feedback").click();
  const minutes = page.getByLabel("Minuti in zona, almeno");
  await minutes.fill("");
  await page.keyboard.type("60");
  await expect(minutes).toHaveValue("60");
  await expect(minutes).toBeVisible();
});

test("ogni parte ha la sua spiegazione per intero", async ({ page }) => {
  await start(page, `${P}?parte=metodologia`);
  const how = side(page).getByRole("button", { name: "Come funziona" });
  await how.click();
  const text = page.locator(".nx-pop:popover-open");
  await expect(text).toContainText("Il ciclo prosegue da dove era arrivato il piano precedente.");
  await page.goto(`${S}?parte=zone`);
  await how.click();
  await expect(text).toContainText("L'ultima non ha limite.");
});

test("Impostazioni: il limite sbagliato è quello segnato, e rimettere i predefiniti chiede se ci sono modifiche", async ({ page }) => {
  const s = await start(page, `${S}?parte=zone`);
  await side(page).getByText("Cambia i limiti").click();
  await page.getByLabel("Z5 fino a").fill("50");
  await expect(page.getByLabel("Z5 fino a")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Z1 fino a")).toHaveAttribute("aria-invalid", "false");
  await page.getByRole("button", { name: /^Rimetti i predefiniti/ }).click();
  await page.getByRole("button", { name: "Resta" }).click();
  await expect(page.getByLabel("Z5 fino a")).toHaveValue("50");
  await page.getByRole("button", { name: /^Rimetti i predefiniti/ }).click();
  await page.getByRole("button", { name: "Rimetti i predefiniti", exact: true }).click();
  await expect(save(page)).toBeDisabled();
  expect(settings(s).zone_models).toBeUndefined();
});

test("senza la chiave lo dice in cima alla pagina, e porta dove si aggiunge", async ({ page }) => {
  await start(page, `./#/atleta/${ATHLETE_ID}/piano`, (s) => { delete data(s).integrations.intervals_icu_api_key; });
  await page.getByRole("region", { name: "Da sistemare" }).getByRole("link", { name: "Chiave Intervals.icu mancante" }).click();
  await expect(title(page, "Intervals.icu")).toBeVisible();
});

test("«Rimetti» dopo una modifica fatta altrove: torna l'avviso, e non si scrive sopra", async ({ page }) => {
  const s = await start(page, `${P}?parte=dati`);
  await page.getByLabel("Cognome").fill("Ferri Conti");
  // Un altro dispositivo del coach: le note non le scrive l'atleta.
  Object.assign(data(s), { notes_free_text: "scritta altrove" });
  data(s).identity.weight_kg = 61;
  s.tables.athletes[0].updated_at = "2026-10-12T10:00:00+00:00";
  const elsewhere = page.getByText("Questa scheda è stata modificata altrove.");
  // L'elenco si rilegge ogni 15 secondi.
  await expect(elsewhere).toBeVisible({ timeout: 25000 });
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(elsewhere).toHaveCount(0);
  await expect(page.getByLabel("Peso")).toHaveValue("61");
  await page.getByRole("button", { name: "Rimetti", exact: true }).locator("visible=true").click();
  await expect(elsewhere).toBeVisible();
  await save(page).click();
  await expect(page.locator(".toast").getByText("è stata modificata altrove", { exact: false }).first()).toBeVisible();
  expect([data(s).identity.weight_kg, data(s).notes_free_text]).toEqual([61, "scritta altrove"]);
});

test("«Annulla», intanto l'atleta cambia il peso, «Rimetti»: salvando non si copre ciò che ha scritto", async ({ page }) => {
  const s = await start(page, `${P}?parte=dati`);
  const elsewhere = page.getByText("Questa scheda è stata modificata altrove.");
  await page.getByLabel("Cognome").fill("Ferri Conti");
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  data(s).identity.weight_kg = 61;
  s.tables.athletes[0].updated_at = "2026-10-12T10:00:00+00:00";
  // Il peso nuovo arriva da solo, senza avvisi.
  await expect(page.getByLabel("Peso")).toHaveValue("61", { timeout: 25000 });
  await expect(elsewhere).toHaveCount(0);
  await page.getByRole("button", { name: "Rimetti", exact: true }).locator("visible=true").click();
  await expect(elsewhere).toBeVisible();
  await save(page).click();
  await expect(page.locator(".toast").getByText("è stata modificata altrove", { exact: false }).first()).toBeVisible();
  expect([data(s).identity.weight_kg, data(s).identity.cognome]).toEqual([61, "Ferri"]);
});
