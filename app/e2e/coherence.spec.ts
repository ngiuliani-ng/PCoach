// Interfaccia coerente con il comportamento (audit UX di ottobre 2026, fase 2): cio' che la UI mostra
// o promette e' cio' che il sistema usa davvero.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, type MockState } from "./mockBackend";
import { openSection } from "./helpers";

const profileOf = (state: MockState) => state.tables.athletes[0].data as Record<string, any>;

/** Corpo dell'ultima richiesta a claude-proxy. */
async function captureClaude(page: Page) {
  const calls: { system: string; prompt: string }[] = [];
  await page.route("http://e2e.supabase.test/functions/v1/claude-proxy", async (route) => {
    calls.push(route.request().postDataJSON());
    return route.fallback();
  });
  return calls;
}

test("un doppio clic su «Genera la proposta» crea una sola generazione", async ({ page }) => {
  const state = createState();
  state.claudeResponse = { plan_name: "x", weeks: [], workouts: [] };
  await installMockBackend(page, state);
  const calls = await captureClaude(page);
  // La sincronizzazione del carico che precede la chiamata richiede tempo.
  await page.route("https://intervals.icu/**", async (route) => {
    await new Promise((r) => setTimeout(r, 700));
    return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
  });
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);
  await page.getByRole("button", { name: /Prosegui il piano/ }).click();
  const generate = page.getByRole("dialog").getByRole("button", { name: "Genera la proposta" });
  await generate.click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Preparo la richiesta…" })).toBeDisabled();
  await page.waitForTimeout(2000);
  expect(state.tables.plan_generations).toHaveLength(1);
  expect(calls).toHaveLength(1);
});

test("uno schema di carico non riconosciuto è segnalato nel Profilo e prima di generare", async ({ page }) => {
  const state = createState();
  profileOf(state).methodology_preferences.load_deload_pattern = "tre settimane e una di scarico";
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);
  await page.getByRole("button", { name: /Prosegui il piano/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Lo schema di carico e scarico dell'atleta non è riconosciuto");
  await page.getByRole("dialog").getByRole("button", { name: "Annulla" }).click();

  await page.getByRole("tab", { name: "Profilo" }).click();
  await expect(page.getByText(/Lo schema salvato «tre settimane e una di scarico» non è riconosciuto/)).toBeVisible();
  await page.getByRole("combobox", { name: "Settimane di carico", exact: true }).selectOption("4");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Scheda salvata.")).toBeVisible();
  expect(profileOf(state).methodology_preferences.load_deload_pattern).toBe("4:1");
});

test("con modifiche non salvate la generazione chiede se salvarle; Claude riceve la scheda salvata", async ({ page }) => {
  const state = createState();
  state.claudeResponse = { plan_name: "x", weeks: [], workouts: [] };
  await installMockBackend(page, state);
  const calls = await captureClaude(page);
  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);
  await openSection(page, "Vincoli e disponibilità");
  await page.getByLabel("Sessioni a settimana (obiettivo)").fill("3");
  await page.getByRole("tab", { name: "Piano" }).click();
  await page.getByRole("button", { name: /Prosegui il piano/ }).click();

  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("Claude riceve la scheda salvata");
  await question.getByRole("button", { name: "Genera con i dati salvati" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Genera la proposta" }).click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0].prompt).toContain('"sessions_per_week_target": 5');
  // Le modifiche restano nella scheda, non salvate: fuori dal Profilo l'header offre «Salva il profilo».
  await expect(page.getByRole("button", { name: "Salva il profilo" })).toBeEnabled();
});

test("«Salva e genera» salva la scheda prima di aprire la generazione", async ({ page }) => {
  const state = createState();
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);
  await openSection(page, "Vincoli e disponibilità");
  await page.getByLabel("Sessioni a settimana (obiettivo)").fill("4");
  await page.getByRole("tab", { name: "Piano" }).click();
  await page.getByRole("button", { name: /Prosegui il piano/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Salva e genera" }).click();
  await expect(page.getByRole("dialog")).toContainText("Prosegui il piano");
  expect(profileOf(state).constraints.sessions_per_week_target).toBe(4);
});

test("con l'email attiva un atleta senza indirizzo è un'anomalia; approvando, il feedback resta da inviare (D-05)", async ({ page }) => {
  const state = createState();
  state.tables.app_settings[0].weekly_feedback_email_enabled = true;
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  await expect(page.getByText("L'atleta non ha un indirizzo email: approvando, il feedback non gli arriva")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approva e invia" })).toHaveCount(0);
  await page.getByRole("button", { name: "Approva", exact: true }).click();
  await expect(page.getByText("Approvato, email non inviata")).toBeVisible();
  await page.getByRole("tab", { name: /Anomalie/ }).click();
  await expect(page.getByText("Manca l'email dell'atleta")).toBeVisible();
  // Prima cio' che e' gia' fallito (l'email non partita), poi cio' che va sistemato.
  const titles = await page.locator(".anomaly-title").allTextContents();
  expect(titles[0]).toContain("approvato ma non inviato");
  await page.getByRole("button", { name: "Aggiungila nel Profilo" }).click();
  await expect(page.getByRole("textbox", { name: "Email" })).toBeInViewport();
});

test("con l'invio email disattivato un atleta senza indirizzo non è un'anomalia (D-05)", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto(`./#/atleta/${ATHLETE_ID}/anomalie`);
  await expect(page.getByRole("heading", { name: "Nessuna anomalia" })).toBeVisible();
});

test("il fuso orario si sceglie da un elenco; un valore salvato non valido è segnalato", async ({ page }) => {
  const state = createState();
  state.tables.app_settings[0].weekly_feedback_timezone = "Roma";
  await installMockBackend(page, state);
  await page.goto("./#/impostazioni");
  await expect(page.getByText(/Fuso non riconosciuto/)).toBeVisible();
  await page.getByLabel("Fuso orario").selectOption("Europe/Rome");
  await page.getByRole("button", { name: "Salva impostazioni" }).click();
  await expect(page.getByText("Impostazioni salvate.")).toBeVisible();
  expect(state.tables.app_settings[0].weekly_feedback_timezone).toBe("Europe/Rome");
});

test("una valutazione in preparazione si aggiorna senza ricaricare la pagina", async ({ page }) => {
  const state = createState();
  Object.assign(state.tables.weekly_reviews[0], { status: "pending", output_text: null, output: null });
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  await expect(page.getByText("In preparazione")).toBeVisible();
  Object.assign(state.tables.weekly_reviews[0], { status: "draft", output_text: "Testo pronto.", output: { summary: "Pronto.", limitations: [] } });
  await page.getByRole("button", { name: "Aggiorna ora" }).click();
  await expect(page.getByText("Da approvare", { exact: true })).toBeVisible();
});

test("il sistema di zone dell'atleta limita l'editor e chiede conferma per approvare una seduta oltre", async ({ page }) => {
  const state = createState();
  profileOf(state).physiological_thresholds.cycling.zone_system = "5-zone";
  // Il lavoro della VO2max in Z6: oltre le 5 zone della bici.
  const vo2 = state.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!;
  ((vo2.structure as Record<string, any>).steps[1].steps[0].target as Record<string, number>).zone = 6;
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);
  await page.getByRole("button", { name: "Settimana successiva" }).click();
  await page.getByRole("button", { name: /Apri VO2max/ }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByText(/Usa la zona Z6, oltre le 5 zone impostate per la bici/)).toBeVisible();
  // L'editor propone solo Z1-Z5, piu' la zona gia' presente segnalata.
  await drawer.getByRole("button", { name: "Modifica" }).click();
  const zone = drawer.getByRole("combobox", { name: "Zona", exact: true }).first();
  await expect(zone.locator("option")).toHaveText(["Zona…", "Z1", "Z2", "Z3", "Z4", "Z5"]);
  await drawer.getByRole("button", { name: "Approva" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Usa la zona Z6, oltre le 5 zone impostate per la bici. Approvarla comunque?");
});

test("una seduta già approvata ma da verificare si segna verificata dal pannello", async ({ page }) => {
  const state = createState();
  const tempo = state.tables.workouts.find((w) => w.title === "Tempo")!;
  // Avviso rimasto da un controllo precedente: ricalcolato al salvataggio, il vincolo non c'e' piu'.
  tempo.needs_review = "Il giovedì l'atleta ha al massimo 60 minuti: le sedute del giorno ne fanno 67.";
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);
  await page.getByRole("button", { name: "Settimana successiva" }).click();
  await page.getByRole("button", { name: /Apri Tempo/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Segna verificata" }).click();
  await expect(page.getByText("Seduta verificata.")).toBeVisible();
  expect(tempo.needs_review).toBeNull();
  expect(tempo.status).toBe("approved");
});

test("le intensità vengono dai modelli di zone e non si impostano a parte; solo 5 o 7 zone, il nuoto 7 fisse (ADR 0050)", async ({ page }) => {
  const state = createState();
  await installMockBackend(page, state);
  await page.goto("./#/impostazioni");
  await expect(page.getByRole("button", { name: /Intensità per sistema di zone/ })).toHaveCount(0);
  await openSection(page, "Modelli di zone");
  await page.getByText("Bici, potenza").click();
  const power7 = page.getByRole("group", { name: "Bici, potenza, 7 zone: limiti in percentuale" });
  const line = power7.locator("xpath=..").locator(".zone-domains");
  await expect(line).toHaveText("Intensità: bassa Z1-Z2, media Z3-Z4, alta Z5-Z7");
  // Una Z4 che inizia alla soglia diventa alta: la riga segue i limiti.
  await power7.getByLabel("Z3 fino a").fill("100");
  await power7.getByLabel("Z4 fino a").fill("110");
  await expect(line).toHaveText("Intensità: bassa Z1-Z2, media Z3, alta Z4-Z7");

  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);
  await page.getByRole("alertdialog").getByRole("button", { name: /Esci senza salvare/ }).click().catch(() => undefined);
  await openSection(page, "Soglie e zone");
  await expect(page.getByRole("combobox", { name: "Sistema di zone" }).locator("option")).toHaveText(["5 zone", "7 zone"]);
  await page.getByRole("button", { name: "Nuoto" }).click();
  const swim = page.getByRole("combobox", { name: "Sistema di zone" });
  await expect(swim).toBeDisabled();
  await expect(swim).toHaveValue("7 zone");
});
