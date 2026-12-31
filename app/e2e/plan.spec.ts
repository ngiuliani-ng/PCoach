// Flussi principali della tab Piano (ADR 0017), su backend finto: modifica e approvazione,
// rigenerazione con anteprima, sincronizzazione con errore parziale e nuovo tentativo.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, onCalendar, type MockState } from "./mockBackend";
import { openPeriod, planAction } from "./helpers";
import { QUALITY_RESPONSE, withoutRpe } from "./screens";

async function openPlan(page: Page, state: MockState) {
  await installMockBackend(page, state);
  await page.goto("./");
  const menu = page.getByRole("button", { name: "Apri la barra laterale" });
  if (await menu.isVisible().catch(() => false)) await menu.click();
  await page.getByRole("button", { name: /Giulia Ferri/ }).first().click();
  await page.getByRole("tab", { name: "Piano" }).click();
  // Settimana successiva a quella di oggi (10 ottobre): 12-18 ottobre.
  await page.getByRole("button", { name: "Settimana successiva" }).click();
  await expect(page.getByText("12 ott – 18 ott")).toBeVisible();
}

test("la seduta si apre in visualizzazione, con le zone tradotte in watt e passo (ADR 0047)", async ({ page }) => {
  const state = createState();
  // Una rilevazione successiva alla seduta (13 ottobre) non ne cambia i watt: vale quella del giorno.
  const bike = (state.tables.athletes[0].data as Record<string, any>).physiological_thresholds.cycling;
  bike.thresholds_log.push({ date: "2026-10-20", source: "manual", ftp_watts: 260 });
  await openPlan(page, state);

  // Bici, FTP 230 e Coggan 7: Z2 è 55-75%, Z5 105-120%.
  await page.getByRole("button", { name: /Apri VO2max/ }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toHaveAccessibleName("VO2max 5 × 4'");
  await expect(drawer.getByRole("textbox")).toHaveCount(0);
  await expect(drawer).toContainText("Target in potenza: FTP 230 W, rilevazione del 1 set 2026");
  const steps = drawer.locator(".wv-step");
  await expect(steps.nth(0)).toContainText("Riscaldamento");
  await expect(steps.nth(0)).toContainText("127–173 W");
  await expect(steps.nth(1)).toContainText("242–276 W");

  // In modifica il valore resta accanto alla zona e segue il selettore.
  await drawer.getByRole("button", { name: "Modifica" }).click();
  const first = drawer.locator(".step-row").first();
  await expect(first.locator(".step-hint")).toHaveText("127–173 W");
  await first.getByRole("combobox", { name: "Zona", exact: true }).selectOption("4");
  await expect(first.locator(".step-hint")).toHaveText("207–242 W");

  // «Scarta modifiche» chiede conferma e torna alla visualizzazione com'era.
  await drawer.getByRole("button", { name: "Scarta modifiche" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Scarta modifiche" }).click();
  await expect(drawer.getByRole("button", { name: "Modifica" })).toBeVisible();
  await expect(steps.nth(0)).toContainText("127–173 W");
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();

  // Corsa, soglia 4:46/km e Friel 7: Z2 è 77,5-87,7% della velocità di soglia.
  await page.getByRole("button", { name: /Apri Corsa rigenerativa/ }).click();
  await expect(drawer.locator(".wv-step").first()).toContainText("6:09–5:26 /km");
});

test("vista della seduta: cifre, tempo per zona, frecce della settimana, cronologia chiusa (ADR 0049)", async ({ page }) => {
  const state = createState();
  await openPlan(page, state);

  await page.getByRole("button", { name: /Apri VO2max/ }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toContainText("Martedì 13 ottobre 2026, bici");
  const figures = drawer.locator(".wv-figures");
  await expect(figures).toContainText("Durata");
  // Bici a tempo: nessuna distanza da stimare; l'intensità alta dice da quale zona conta (ADR 0050, 0051).
  await expect(figures).not.toContainText("Distanza");
  await expect(figures).toContainText("Intensità alta20 min, 31%Z5 e oltre");
  await expect(drawer.getByRole("heading", { name: "Tempo per zona" })).toBeVisible();
  // Il testo per Intervals.icu si vede solo in modifica; la cronologia è chiusa con il riepilogo.
  await expect(drawer.getByText("Testo inviato a Intervals.icu")).toHaveCount(0);
  const history = drawer.locator("details.detail", { hasText: "Cronologia" });
  await expect(history).not.toHaveAttribute("open", "");
  await expect(history.locator(".detail-sum")).toContainText(/eventi?|Nessun evento/);

  // Frecce e tasti ← → passano alle altre sedute attive della settimana (l'annullata non conta).
  await drawer.getByRole("button", { name: "Seduta successiva: Tempo" }).click();
  await expect(drawer).toHaveAccessibleName("Tempo");
  await page.keyboard.press("ArrowLeft");
  await expect(drawer).toHaveAccessibleName("VO2max 5 × 4'");
  await page.keyboard.press("ArrowLeft");
  await expect(drawer).toHaveAccessibleName("Corsa rigenerativa");
  await expect(drawer.getByRole("button", { name: "Nessuna seduta precedente in questa settimana" })).toBeDisabled();
  // «indietro» chiude il pannello: le frecce non aggiungono voci alla cronologia del browser.
  await page.goBack();
  await expect(drawer).toBeHidden();
});

test("cifre della seduta spiegate: distanza totale stimata e parte stimata della durata, uguali nella riga (ADR 0051)", async ({ page }) => {
  const state = createState();
  const base = state.tables.workouts.find((w) => w.title === "Corsa rigenerativa")!;
  // 2 km di riscaldamento in Z2, poi 30 minuti in Z2: soglia 4:46/km, Z2 di Friel all'82,6% della velocità di soglia.
  state.tables.workouts.push({ ...base, id: "00000000-0000-4000-8000-000000000997", planned_date: "2026-10-17", title: "Fondo misto",
    structure: { version: 2, steps: [
      { kind: "step", role: "warmup", duration: { type: "distance", meters: 2000 }, target: { zone: 2 } },
      { kind: "step", role: "steady", duration: { type: "time", seconds: 1800 }, target: { zone: 2 } }
    ] } });
  await openPlan(page, state);
  const row = page.getByRole("button", { name: /^Apri Fondo misto/ });
  await expect(row).toContainText("circa 7,2 km");
  await row.click();
  const figures = page.getByRole("dialog").locator(".wv-figures");
  // «di cui»: i 12 minuti sono una parte della durata, non la durata (ADR 0058).
  await expect(figures).toContainText("Durata42 mindi cui 12 min stimati dai 2 km");
  // «circa» basta a dire che la distanza è stimata.
  await expect(figures.locator("div", { hasText: "Distanza" })).toHaveText("Distanzacirca 7,2 km");
  // Anche con una sola zona c'è «Tempo per zona» (ADR 0062).
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Tempo per zona" })).toBeVisible();
});

test("«Segna come svolta» chiede l'RPE obbligatorio, registra l'attività su Intervals.icu e «non svolta» la toglie (ADR 0049, 0054)", async ({ page }) => {
  const state = createState();
  const base = state.tables.workouts.find((w) => w.title === "Corsa rigenerativa")!;
  state.tables.workouts.push({ ...base, id: "00000000-0000-4000-8000-000000000999", planned_date: "2026-10-09", title: "Corsa facile" });
  onCalendar(state, "00000000-0000-4000-8000-000000000999", 799);
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);

  await page.getByRole("button", { name: /Apri Corsa facile/ }).click();
  const drawer = page.getByRole("dialog", { name: "Corsa facile" });
  await expect(drawer.getByRole("heading", { name: "Esecuzione" })).toBeVisible();
  await expect(drawer).toContainText("Non risulta svolta su Intervals.icu.");
  await drawer.getByRole("button", { name: "Segna come svolta" }).click();

  // Nessun RPE preselezionato e nessun «Senza RPE»: la conferma resta disabilitata finché non si sceglie.
  const ask = page.getByRole("dialog", { name: "Segnare «Corsa facile» come svolta?" });
  const slider = ask.getByRole("slider", { name: "Fatica percepita dall'atleta (RPE)" });
  await expect(slider).toBeFocused();
  // La spiegazione sta dietro l'icona Info (ADR 0058).
  await expect(ask.getByText(/stima il carico/)).toBeHidden();
  await expect(ask.getByRole("button", { name: "Informazioni: Fatica percepita" })).toBeVisible();
  await expect(ask.getByRole("button", { name: "Senza RPE" })).toHaveCount(0);
  await expect(ask.getByRole("button", { name: "Segna come svolta" })).toBeDisabled();
  await slider.fill("7");
  // Le parole di Garmin e che cosa si sente (ADR 0087).
  await expect(ask).toContainText("7 Molto difficile");
  await expect(ask).toContainText("«una parola alla volta, volevi che finisse»");
  await expect(slider).toHaveAttribute("aria-valuetext", "7, Molto difficile: una parola alla volta, volevi che finisse");
  await ask.getByRole("button", { name: "Segna come svolta" }).click();
  await expect(ask).toBeHidden();

  await expect(page.getByText("Seduta segnata come svolta e registrata su Intervals.icu.")).toBeVisible();
  await expect(drawer).toContainText("Segnata come svolta a mano, RPE 7.");
  await expect(drawer).toContainText("Registrata su Intervals.icu, carico");
  const saved = state.tables.workouts.find((w) => w.title === "Corsa facile")!;
  expect(saved.completion_source).toBe("manual");
  expect(saved.activity_rpe).toBe(7);
  expect(state.manualActivityCalls).toEqual([{ workout_id: saved.id, op: "create" }]);

  await drawer.getByRole("button", { name: "Segna come non svolta" }).click();
  await expect(drawer.getByRole("button", { name: "Segna come svolta" })).toBeVisible();
  expect(state.manualActivityCalls.at(-1)).toEqual({ workout_id: saved.id, op: "delete" });
  const after = state.tables.workouts.find((w) => w.title === "Corsa facile")!;
  expect(after.activity_rpe).toBeNull();
  expect(after.completed_activity_id).toBeNull();
});

test("«Aggiungi RPE» su una seduta riconosciuta: va su Intervals.icu; un errore si può riprovare (ADR 0086)", async ({ page }) => {
  const state = createState();
  const id = withoutRpe(state);
  state.rpeError = "RPE non salvato: Intervals.icu ha risposto 503.";
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-05&seduta=${id}`);
  const drawer = page.getByRole("dialog", { name: "Corsa facile", exact: true });
  await expect(drawer).toContainText("RPE mancante.");
  const add = drawer.getByRole("button", { name: "Aggiungi RPE a Corsa facile" });
  const ask = page.getByRole("dialog", { name: "RPE di «Corsa facile»" });
  // Esc chiude solo il cursore, non il pannello (da «Annulla»: a orologio fermo Vue salta il secondo ascoltatore del cursore).
  await add.click();
  await expect(ask.getByRole("button", { name: "Salva su Intervals.icu" })).toBeDisabled();
  await ask.getByRole("button", { name: "Annulla" }).press("Escape");
  await expect(ask).toBeHidden();
  await expect(add).toBeFocused();

  await add.click();
  await ask.getByRole("slider").fill("4");
  await ask.getByRole("button", { name: "Salva su Intervals.icu" }).click();
  await expect(page.getByText("RPE non salvato: Intervals.icu ha risposto 503.")).toBeVisible();
  await expect(add).toBeEnabled();

  state.rpeError = null;
  await add.click();
  await ask.getByRole("slider").fill("4");
  await ask.getByRole("button", { name: "Salva su Intervals.icu" }).click();
  await expect(page.getByText("RPE 4 salvato su Intervals.icu.")).toBeVisible();
  await expect(drawer).toContainText("102% del prescritto, RPE 4.");
  await expect(add).toHaveCount(0);
  await expect(drawer.getByRole("heading", { name: "Corsa facile" })).toBeFocused();
  expect(state.rpeCalls).toEqual([{ workout_id: id, rpe: 4 }, { workout_id: id, rpe: 4 }]);
});

test("«Copia la spiegazione per l'atleta» copia la spiegazione della scala e non sceglie un valore (ADR 0087)", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const state = createState();
  const id = withoutRpe(state);
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-05&seduta=${id}`);
  await page.getByRole("button", { name: "Aggiungi RPE a Corsa facile" }).click();
  const ask = page.getByRole("dialog", { name: "RPE di «Corsa facile»" });
  await ask.getByRole("button", { name: "Copia la spiegazione per l'atleta" }).click();
  await expect(ask.getByRole("status")).toHaveText("Copiato");
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain("5-6 Difficile: poche parole alla volta, dovevi concentrarti");
  expect(text).toContain("Vota sull'orologio appena finisci, prima di salvare");
  await expect(ask.getByRole("button", { name: "Salva su Intervals.icu" })).toBeDisabled();
  expect(state.rpeCalls).toEqual([]);
});

test("se Intervals.icu non registra l'attività la seduta resta svolta e si può riprovare (ADR 0054)", async ({ page }) => {
  const state = createState();
  const base = state.tables.workouts.find((w) => w.title === "Corsa rigenerativa")!;
  state.tables.workouts.push({ ...base, id: "00000000-0000-4000-8000-000000000998", planned_date: "2026-10-09", title: "Corsa facile" });
  state.manualActivityError = "Intervals.icu ha risposto 503.";
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);

  await page.getByRole("button", { name: /Apri Corsa facile/ }).click();
  const drawer = page.getByRole("dialog", { name: "Corsa facile" });
  await drawer.getByRole("button", { name: "Segna come svolta" }).click();
  const ask = page.getByRole("dialog", { name: "Segnare «Corsa facile» come svolta?" });
  await ask.getByRole("slider").fill("5");
  await ask.getByRole("button", { name: "Segna come svolta" }).click();

  await expect(page.getByText("Seduta segnata come svolta, ma non registrata su Intervals.icu: Intervals.icu ha risposto 503.")).toBeVisible();
  await expect(drawer).toContainText("Non registrata su Intervals.icu: il grafico del carico non la conta.");

  state.manualActivityError = null;
  await drawer.getByRole("button", { name: "Registra su Intervals.icu" }).click();
  const retry = page.getByRole("dialog", { name: "Registrare «Corsa facile» su Intervals.icu?" });
  await expect(retry.getByRole("slider")).toHaveAttribute("aria-valuetext", "5, Difficile: poche parole alla volta, dovevi concentrarti");
  await retry.getByRole("button", { name: "Registra su Intervals.icu" }).click();
  await expect(page.getByText("Seduta registrata su Intervals.icu.")).toBeVisible();
  await expect(drawer).toContainText("Registrata su Intervals.icu, carico");
});

test("modifica una bozza e la approva: la revisione sale e lo stato cambia", async ({ page }) => {
  const state = createState();
  await openPlan(page, state);

  await page.getByRole("button", { name: /Apri VO2max/ }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByText("Bozza", { exact: true })).toBeVisible();
  await expect(drawer.getByText("5 × Serie principale")).toBeVisible();

  await drawer.getByRole("button", { name: "Modifica" }).click();
  await drawer.getByLabel("Ripetizioni").fill("6");
  await drawer.getByLabel("Obiettivo della seduta").fill("Potenza aerobica massima");
  await drawer.getByRole("button", { name: "Salva e approva" }).click();

  await expect(page.getByText("Seduta approvata.")).toBeVisible();
  const saved = state.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!;
  expect(saved.status).toBe("approved");
  expect(saved.revision).toBe(2);
  expect((saved.structure as { steps: { count?: number }[] }).steps[1].count).toBe(6);
});

test("ripianifica da una data: anteprima delle differenze e applicazione in bozza", async ({ page }) => {
  const state = createState();
  state.claudeResponse = {
    plan_name: "Ripresa graduale",
    weeks: [{ week_start: "2026-10-12", label: "Ripresa", is_deload: true }],
    workouts: [
      { date: "2026-10-14", discipline: "running", title: "Corsa facile", objective: "Riattivare", steps: [{ kind: "step", role: "steady", duration_sec: 2100, zone: "Z2" }] },
      { date: "2026-10-15", discipline: "cycling", title: "Bici aerobica", steps: [{ kind: "step", role: "steady", duration_sec: 3600, zone: "Z2" }] }
    ]
  };
  // Una seduta dopo il periodo: resta com'è, con la sua settimana e la fine del piano (ADR 0073).
  const later = { ...state.tables.workouts[0], id: "dopo-il-periodo", planned_date: "2026-10-21", title: "Medio della settimana dopo" };
  state.tables.workouts.push(later);
  (state.tables.training_plans[0].weeks_meta as unknown[]).push({ week_start: "2026-10-19", label: "Settimana dopo", is_deload: false });
  await openPlan(page, state);

  await planAction(page, /Ripianifica da/);
  const dialog = page.getByRole("dialog");
  // Dal lunedì prossimo alla fine del piano (8 novembre), al massimo 4 settimane.
  await expect(dialog.getByText("4 settimane, dal 12 ott all'8 nov")).toBeVisible();
  await openPeriod(dialog);
  await expect(dialog.getByLabel("Ripianifica da")).toHaveValue("2026-10-12");
  await expect(dialog.getByRole("group", { name: "Settimane da generare" }).getByRole("button", { name: "4" })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByLabel("Ripianifica da").fill("2026-10-14");
  await dialog.getByLabel("Ripianifica da").dispatchEvent("change");
  // La seduta già su Intervals.icu dice solo questo; la nota sulla rimozione è una sola, sopra l'elenco (ADR 0058).
  await expect(dialog.locator(".keep-list label", { hasText: "Tempo" }).locator(".why")).toHaveText("Su Intervals.icu");
  await expect(dialog.getByText(/si toglie quando parte quella nuova/)).toHaveCount(1);
  await dialog.getByRole("group", { name: "Settimane da generare" }).getByRole("button", { name: "1", exact: true }).click();
  await dialog.getByLabel("Cosa è cambiato").fill("Affaticamento: ridurre l'intensità");
  await expect(dialog.getByRole("heading", { name: /Sedute dal 14 ott al 18 ott/ })).toBeVisible();
  await expect(dialog.locator(".keep-list label", { hasText: "Medio della settimana dopo" })).toHaveCount(0);
  // La seduta del 18 la mantengo.
  await dialog.getByRole("checkbox", { name: /Lungo/ }).check();
  await dialog.getByRole("button", { name: "Genera la proposta" }).click();

  await expect(dialog.getByText("1 mantenute, 1 sostituite, 1 aggiunte, 0 tolte")).toBeVisible();
  await expect(dialog.getByText(/sostituita o tolta è già su Intervals.icu/)).toBeVisible();
  await expect(dialog.getByText("La seduta dopo il 18 ott resta com'è.")).toBeVisible();
  await dialog.getByRole("button", { name: "Applica senza inviare" }).click();

  await expect(page.getByText(/Nuova programmazione applicata: 2 sedute/)).toBeVisible();
  const call = state.rpcCalls.find((c) => c.name === "apply_plan_generation")!;
  const p = (call.body as { p: { keep: { id: string }[]; supersede: unknown[]; insert: { primary_target: string; title: string }[] } }).p;
  expect(p.keep).toHaveLength(2);
  expect(p.keep.map((k) => k.id)).toContain("dopo-il-periodo");
  expect(later.status).toBe("approved");
  const plan = state.tables.training_plans.at(-1)!;
  expect(plan.end_date).toBe("2026-11-08");
  expect((plan.weeks_meta as { week_start: string }[]).map((m) => m.week_start)).toEqual(["2026-10-12", "2026-10-19"]);
  expect(state.tables.plan_generations[0].user_prompt).not.toContain("Medio della settimana dopo");
  expect(p.supersede).toHaveLength(1);
  expect(p.insert.find((i) => i.title === "Bici aerobica")?.primary_target).toBe("power"); // FTP presente
  await expect(page.getByRole("button", { name: /Apri Corsa facile/ })).toBeVisible();
  await expect(page.getByText(/Ripresa graduale/)).toBeVisible();

  // La sostituita («Tempo», già su Intervals.icu), come l'annullata, non è nella settimana, ma resta da rimuovere con «Sincronizza».
  await expect(page.getByRole("button", { name: /Apri Tempo/ })).toHaveCount(0);
  await expect(page.locator(".week-figures")).toContainText("da sincronizzare");
  await expect(page.getByRole("button", { name: "Sincronizza settimana" })).toBeEnabled();
  // Nello storico c'è, con «Sostituita».
  await page.getByRole("button", { name: "Storico" }).click();
  await page.getByLabel("Sedute").selectOption("closed");
  await expect(page.getByRole("button", { name: /Apri Tempo/ })).toHaveAccessibleName(/, sostituita$/);
});

test("sincronizza la settimana: anteprima, errore parziale e nuovo tentativo solo sul fallito", async ({ page }) => {
  const state = createState();
  const toCreate = state.tables.workouts.find((w) => w.title === "Corsa rigenerativa")!;
  state.failOnceIds.add(String(toCreate.id));
  await openPlan(page, state);

  await page.getByRole("button", { name: "Sincronizza settimana" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Da creare" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Da aggiornare" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: /Da rimuovere/ })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Non verranno inviate" })).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Rimuovi da Intervals.icu" })).toBeChecked();

  await dialog.getByRole("button", { name: /Sincronizza 3 sedute, di cui 1 da rimuovere/ }).click();
  await expect(dialog.getByText("2 riuscite, 1 non riuscita")).toBeVisible();
  await expect(dialog.getByText(/429/)).toBeVisible();
  expect(state.applyCalls.map((c) => c.op).sort()).toEqual(["create", "delete", "update"]);

  await dialog.getByRole("button", { name: "Riprova la non riuscita" }).click();
  await expect(dialog.getByText("Tutte le 3 operazioni sono riuscite.")).toBeVisible();
  expect(state.applyCalls.filter((c) => c.workout_id === toCreate.id)).toHaveLength(2);
  // La bozza non e' mai stata inviata.
  const draft = state.tables.workouts.find((w) => w.status === "draft")!;
  expect(state.applyCalls.some((c) => c.workout_id === draft.id)).toBe(false);
});

test("zone o soglie non allineate: «Sincronizza settimana» blocca creazioni e aggiornamenti, non le rimozioni", async ({ page }) => {
  const state = createState();
  state.previewBlocked = "Non si invia finché zone e soglie non sono allineate con Intervals.icu: soglie diverse (Corsa, passo di soglia: 4:00/km in PCoach, 4:10/km su Intervals.icu). Sistemale dalla tab Anomalie.";
  await openPlan(page, state);
  await page.getByRole("button", { name: "Sincronizza settimana" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Bloccate, da correggere" })).toBeVisible();
  await expect(dialog.getByText(/Non si invia finché zone e soglie non sono allineate/).first()).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Da creare" })).toHaveCount(0);
  await expect(dialog.getByRole("heading", { name: "Da aggiornare" })).toHaveCount(0);
  await dialog.getByRole("button", { name: /Sincronizza 1 seduta/ }).click();
  await expect(dialog.getByText(/Tutte le|riuscita/).first()).toBeVisible();
  expect(state.applyCalls.map((c) => c.op)).toEqual(["delete"]);
});

// ---------- «Applica e invia» (ADR 0082) ----------
/** Una bici nuova nel giorno del «Tempo» già inviato, e una seduta la settimana dopo. */
const SEND_RESPONSE = {
  plan_name: "Ripresa", weeks: [{ week_start: "2026-10-12", label: "Ripresa", is_deload: false }, { week_start: "2026-10-19", label: "Carico", is_deload: false }],
  workouts: [
    { date: "2026-10-15", discipline: "running", title: "Corsa facile", steps: [{ kind: "step", role: "steady", duration_sec: 2100, zone: "Z2" }] },
    { date: "2026-10-21", discipline: "running", title: "Corsa media", steps: [{ kind: "step", role: "steady", duration_sec: 2400, zone: "Z2" }] }
  ]
};
async function proposeFrom15(page: Page) {
  await planAction(page, /Ripianifica da/);
  const dialog = page.getByRole("dialog");
  await openPeriod(dialog);
  await dialog.getByLabel("Ripianifica da").fill("2026-10-15");
  await dialog.getByLabel("Ripianifica da").dispatchEvent("change");
  await dialog.getByRole("group", { name: "Settimane da generare" }).getByRole("button", { name: "2", exact: true }).click();
  await dialog.getByRole("checkbox", { name: /Lungo/ }).check();
  await dialog.getByRole("button", { name: "Genera la proposta" }).click();
  await expect(dialog.getByRole("button", { name: "Applica e invia" })).toBeEnabled();
  return dialog;
}
const opsOf = (state: ReturnType<typeof createState>) => state.applyCalls.map((c) => `${c.op} ${state.tables.workouts.find((w) => w.id === c.workout_id)!.title}`);

test("«Applica e invia»: approva, manda tutte le settimane e toglie la sostituita dopo la sua sostituta (ADR 0082)", async ({ page }) => {
  const state = createState();
  state.claudeResponse = SEND_RESPONSE;
  await openPlan(page, state);
  const dialog = await proposeFrom15(page);
  await expect(dialog.getByText(/approva 2 sedute nuove e manda tutto il periodo/)).toBeVisible();
  await dialog.getByRole("button", { name: "Applica e invia" }).click();

  await expect(dialog.getByText("Fatto: Intervals.icu è allineato con il piano.")).toBeVisible();
  await expect(dialog.getByRole("list", { name: "Settimane" }).getByRole("listitem")).toHaveText([/12 ott – 18 ott\s*1 inviata, 2 tolte/, /19 ott – 25 ott\s*1 inviata/]);
  expect(state.previewCalls).toEqual(["2026-10-12", "2026-10-19"]);
  // «Forza massima» era annullata; la «Corsa rigenerativa» del 12 e la bozza del 13 sono prima del periodo: non si toccano.
  expect(opsOf(state)).toEqual(["create Corsa facile", "delete Tempo", "delete Forza massima", "create Corsa media"]);
  expect(state.tables.workouts.filter((w) => /^Corsa (facile|media)$/.test(String(w.title))).map((w) => w.status)).toEqual(["approved", "approved"]);
  await dialog.getByRole("button", { name: "Chiudi" }).last().click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: /Apri Corsa facile/ })).toBeVisible();
});

test("«Applica e invia»: con zone o soglie diverse il piano resta applicato e non parte nulla, nemmeno le rimozioni", async ({ page }) => {
  const state = createState();
  state.claudeResponse = SEND_RESPONSE;
  state.previewBlocked = "Non si invia finché zone e soglie non sono allineate con Intervals.icu: zone diverse. Sistemale dalla tab Anomalie.";
  await openPlan(page, state);
  const dialog = await proposeFrom15(page);
  await dialog.getByRole("button", { name: "Applica e invia" }).click();
  await expect(dialog.getByText("Il piano è applicato, ma non è partito nulla.")).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("zone diverse");
  expect(state.applyCalls).toEqual([]);
  expect(state.tables.workouts.find((w) => w.title === "Corsa facile")!.status).toBe("approved");
  // Risolto il problema, «Riprova» riparte da lì.
  state.previewBlocked = null;
  await dialog.getByRole("button", { name: "Riprova" }).click();
  await expect(dialog.getByText("Fatto: Intervals.icu è allineato con il piano.")).toBeVisible();
  expect(state.applyCalls).toHaveLength(4);
});

test("«Applica e invia»: se la sostituta non parte la vecchia resta, e «Riprova» manda solo ciò che manca", async ({ page }) => {
  const state = createState();
  state.claudeResponse = SEND_RESPONSE;
  await openPlan(page, state);
  let failures = 1;
  await page.route("**/functions/v1/intervals-sync", async (route) => {
    const body = route.request().postDataJSON();
    if (body?.op !== "create" || !failures) return route.fallback();
    failures--;
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ error: "Intervals.icu ha risposto 503." }) });
  });
  const dialog = await proposeFrom15(page);
  await dialog.getByRole("button", { name: "Applica e invia" }).click();
  await expect(dialog.getByText("Il piano è applicato, l'invio non è completo.")).toBeVisible();
  await expect(dialog.getByText("Intervals.icu ha risposto 503.")).toBeVisible();
  await expect(dialog.getByRole("heading", { name: /Sedute vecchie che l'atleta vede ancora 1/ })).toBeVisible();
  expect(opsOf(state)).toEqual(["delete Forza massima", "create Corsa media"]);
  await dialog.getByRole("button", { name: "Riprova" }).click();
  await expect(dialog.getByText("Fatto: Intervals.icu è allineato con il piano.")).toBeVisible();
  expect(opsOf(state).slice(2)).toEqual(["create Corsa facile", "delete Tempo"]);
});

test("«Applica e invia»: un evento cambiato a mano su Intervals.icu non si cancella; in «Sincronizza settimana» decide il coach", async ({ page }) => {
  const state = createState();
  state.claudeResponse = SEND_RESPONSE;
  state.remoteEvents.set(501, "cambiato");
  await openPlan(page, state);
  const dialog = await proposeFrom15(page);
  await dialog.getByRole("button", { name: "Applica e invia" }).click();
  await expect(dialog.getByRole("heading", { name: /Cambiate a mano su Intervals.icu 1/ })).toBeVisible();
  expect(opsOf(state)).not.toContain("delete Tempo");
  await dialog.getByRole("button", { name: "Chiudi" }).last().click();
  await page.getByRole("button", { name: "Sincronizza settimana" }).click();
  await expect(dialog.getByText(/se la rimuovi, quella modifica si perde/)).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Rimuovi da Intervals.icu" })).not.toBeChecked();
});

test("«Sincronizza settimana»: la sostituita si toglie dopo la sua sostituta, e resta se quella non può partire (ADR 0082)", async ({ page }) => {
  const state = createState();
  const of = (title: string) => state.tables.workouts.find((w) => w.title === title)!;
  const bike = of("VO2max 5 × 4'");
  Object.assign(of("Tempo"), { status: "superseded", superseded_by: bike.id });
  state.tables.workout_sync.find((s) => s.workout_id === of("Tempo").id)!.pending_delete = true;
  await openPlan(page, state);
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Sincronizza settimana" }).click();
  // La sostituta è una bozza: la rimozione non è preselezionata, l'annullata sì.
  await expect(dialog.getByText(/La sostituta non è ancora su Intervals.icu/)).toBeVisible();
  await expect(dialog.getByRole("listitem").filter({ hasText: "Tempo" }).getByRole("checkbox")).not.toBeChecked();
  await expect(dialog.getByRole("listitem").filter({ hasText: "Forza massima" }).getByRole("checkbox")).toBeChecked();
  await dialog.getByRole("button", { name: "Annulla" }).click();

  // Approvata: parte lei, poi la rimozione. Al primo tentativo fallisce, e la vecchia resta.
  bike.status = "approved";
  state.failOnceIds.add(String(bike.id));
  await page.reload();
  await page.getByRole("button", { name: "Settimana successiva" }).click();
  await page.getByRole("button", { name: "Sincronizza settimana" }).click();
  await dialog.getByRole("button", { name: /di cui 2 da rimuovere/ }).click();
  await expect(dialog.getByText("Resta dov'è: la sostituta non è partita.")).toBeVisible();
  expect(opsOf(state)).not.toContain("delete Tempo");
  await dialog.getByRole("button", { name: "Riprova le 2 non riuscite" }).click();
  await expect(dialog.getByText(/^Tutte le/)).toBeVisible();
  expect(opsOf(state).slice(-2)).toEqual(["create VO2max 5 × 4'", "delete Tempo"]);
});

test("«Applica e invia» con «Solo la qualità»: approva la bozza cambiata e la manda; senza chiave si può solo applicare", async ({ page }) => {
  const state = createState();
  state.claudeResponse = QUALITY_RESPONSE;
  await openPlan(page, state);
  await planAction(page, /Ripianifica da/);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Solo la qualità" }).click();
  await dialog.getByRole("button", { name: "Genera la proposta" }).click();
  await dialog.getByRole("button", { name: "Applica e invia" }).click();
  await expect(dialog.getByText(/^Fatto/)).toBeVisible();
  expect(opsOf(state)).toContain("create Soglia 4 × 5'");
  expect(state.previewCalls).toHaveLength(4);

  const noKey = createState();
  noKey.claudeResponse = QUALITY_RESPONSE;
  (noKey.tables.athletes[0].data as { integrations: { intervals_icu_api_key: string } }).integrations.intervals_icu_api_key = "";
  const other = await page.context().newPage();
  await openPlan(other, noKey);
  await planAction(other, /Ripianifica da/);
  const second = other.getByRole("dialog");
  await second.getByRole("button", { name: "Solo la qualità" }).click();
  await second.getByRole("button", { name: "Genera la proposta" }).click();
  await expect(second.getByRole("button", { name: "Applica senza inviare" })).toBeEnabled();
  await expect(second.getByRole("button", { name: "Applica e invia" })).toHaveCount(0);
  await expect(second.getByText(/serve la chiave Intervals.icu/)).toBeVisible();
});

// ---------- Audit A-01: dialoghi di generazione aperti prima che le sedute siano caricate ----------
// Lo stato nell'URL riapre il dialogo dopo un ricaricamento (ADR 0023): i valori iniziali devono essere
// gli stessi dell'apertura dal pulsante, e niente si genera o si applica su sedute non lette.

/** Trattiene le letture della tabella workouts finché il test non chiama il rilascio. */
async function holdWorkouts(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route("http://e2e.supabase.test/rest/v1/workouts?**", async (route) => {
    if (route.request().method() === "GET") await gate;
    await route.fallback();
  });
  return release;
}

test("Prosegui il piano: stessa partenza dal pulsante e dopo un ricaricamento (A-01)", async ({ page }) => {
  await openPlan(page, createState());
  await planAction(page, "Prosegui il piano");
  const dialog = page.getByRole("dialog");
  // Il piano attivo finisce l'8 novembre: si prosegue dal 9, senza toccare sedute esistenti.
  await expect(dialog.getByLabel("Primo giorno")).toHaveValue("2026-11-09");
  await expect(dialog.locator(".keep-list label")).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("dialog").getByLabel("Primo giorno")).toHaveValue("2026-11-09");
  await expect(page.getByRole("dialog").locator(".keep-list label")).toHaveCount(0);
});

test("Ripianifica: la seduta bloccata resta da mantenere anche dopo un ricaricamento (A-01)", async ({ page }) => {
  const state = createState();
  state.tables.workouts.find((w) => w.title === "Tempo")!.locked = true;
  await openPlan(page, state);
  await planAction(page, /Ripianifica da/);
  const locked = () => page.getByRole("dialog").locator(".keep-list label", { hasText: "Tempo" }).getByRole("checkbox");
  await expect(locked()).toBeChecked();

  await page.reload();
  await expect(locked()).toBeChecked();
});

test("dialogo aperto dall'URL: niente parametri né generazione finché le sedute non sono caricate (A-01)", async ({ page }) => {
  await installMockBackend(page, createState());
  const release = await holdWorkouts(page);
  await page.goto("./#/atleta/ATL00001/piano?dialogo=prosegui");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Carico le sedute dell'atleta…")).toBeVisible();
  await expect(dialog.getByLabel("Primo giorno")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Genera la proposta" })).toBeDisabled();

  release();
  await expect(dialog.getByLabel("Primo giorno")).toHaveValue("2026-11-09");
  await expect(dialog.getByRole("button", { name: "Genera la proposta" })).toBeEnabled();
});

test("sedute non lette: errore, generazione bloccata e «Riprova» (A-01)", async ({ page }) => {
  await installMockBackend(page, createState());
  let fail = true;
  await page.route("http://e2e.supabase.test/rest/v1/workouts?**", async (route) => {
    if (fail && route.request().method() === "GET" && route.request().url().includes("athlete_id=eq.")) {
      return route.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ message: "errore" }) });
    }
    await route.fallback();
  });
  await page.goto("./#/atleta/ATL00001/piano?dialogo=prosegui");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("Non riesco a leggere le sedute");
  await expect(dialog.getByRole("button", { name: "Genera la proposta" })).toBeDisabled();

  fail = false;
  await dialog.getByRole("button", { name: "Riprova" }).click();
  await expect(dialog.getByLabel("Primo giorno")).toHaveValue("2026-11-09");
  await expect(dialog.getByRole("button", { name: "Genera la proposta" })).toBeEnabled();
});

test("proposta in sospeso ripresa dopo un ricaricamento: confronto e applicazione solo a sedute caricate (A-01)", async ({ page }) => {
  const state = createState();
  const tempo = state.tables.workouts.find((w) => w.title === "Tempo")!;
  tempo.locked = true;
  state.tables.plan_generations.push({
    id: "gen-pending", athlete_id: "ATL00001", kind: "regenerate", from_date: "2026-10-14", weeks: 1, reason: "", status: "proposed",
    kept_workout_ids: [tempo.id], created_at: "2026-10-10T08:00:00Z",
    proposal: {
      plan_name: "Ripresa", weeks: [{ week_start: "2026-10-12", label: "Ripresa", is_deload: false }],
      workouts: [{ date: "2026-10-17", discipline: "running", title: "Corsa facile", steps: [{ kind: "step", role: "steady", duration_sec: 2400, zone: "Z2" }] }]
    }
  });
  await installMockBackend(page, state);
  const release = await holdWorkouts(page);
  await page.goto("./#/atleta/ATL00001/piano?dialogo=ripianifica");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Carico le sedute dell'atleta…")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Applica senza inviare" })).toHaveCount(0);

  release();
  // La seduta bloccata e scelta nella proposta resta: nell'anteprima è «Mantenuta».
  await expect(dialog.locator(".diff-item", { hasText: "Tempo" })).toContainText("Mantenuta");
  await expect(dialog.getByRole("button", { name: "Applica senza inviare" })).toBeEnabled();
});

test("proposta ripresa: le sedute bloccate, aggiunte o spostate dopo la richiesta restano e sono segnalate (ADR 0073)", async ({ page }) => {
  const state = createState();
  const byTitle = (title: string) => state.tables.workouts.find((w) => w.title === title)!;
  Object.assign(byTitle("Tempo"), { locked: true });
  byTitle("Lungo").planned_date = "2026-10-17";
  state.tables.workouts.push({ ...state.tables.workouts[0], id: "aggiunta", planned_date: "2026-10-16", title: "Aggiunta dal coach" });
  const event = (w: Record<string, unknown>, type: string, at = "2026-10-10T09:00:00Z") => ({ id: `e-${type}-${w.id}`, workout_id: w.id, athlete_id: ATHLETE_ID, at, type, before: { planned_date: "2026-10-18" }, after: { planned_date: w.planned_date } });
  state.tables.workout_events.push(
    event(byTitle("Tempo"), "locked"), event(byTitle("Lungo"), "moved"), event(byTitle("Aggiunta dal coach"), "created"),
    // Prima della richiesta: non conta, la seduta si sostituisce.
    event(byTitle("Corsa rigenerativa"), "created", "2026-10-09T09:00:00Z")
  );
  state.tables.plan_generations.push({
    id: "gen-pending", athlete_id: ATHLETE_ID, kind: "regenerate", from_date: "2026-10-12", weeks: 1, reason: "", status: "proposed", kept_workout_ids: [], created_at: "2026-10-10T08:00:00Z",
    proposal: { plan_name: "Ripresa", weeks: [], workouts: [{ date: "2026-10-12", discipline: "running", title: "Corsa nuova", steps: [{ kind: "step", role: "steady", duration_sec: 2400, zone: "Z2" }] }] }
  });
  await installMockBackend(page, state);
  // Cronologia non letta: la proposta non si riprende alla cieca.
  let fail = true;
  await page.route("http://e2e.supabase.test/rest/v1/workout_events?**", (route) => fail
    ? route.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ message: "errore" }) })
    : route.fallback());
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano?dialogo=ripianifica`);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("Non riesco a leggere le modifiche alle sedute");
  await expect(dialog.getByRole("button", { name: "Applica senza inviare" })).toHaveCount(0);
  fail = false;
  await dialog.getByRole("button", { name: "Riprova" }).click();

  const note = dialog.getByRole("note").filter({ hasText: "dopo la richiesta" });
  await expect(note).toContainText("3 sedute bloccate, aggiunte o spostate dopo la richiesta");
  await expect(note.getByRole("listitem")).toHaveText(["Tempo, giovedì 15 ott", "Aggiunta dal coach, venerdì 16 ott", "Lungo, sabato 17 ott"]);
  for (const title of ["Tempo", "Aggiunta dal coach", "Lungo"]) await expect(dialog.locator(".diff-item", { hasText: title })).toContainText("Mantenuta");
  await expect(dialog.locator(".diff-item", { hasText: "Corsa nuova" })).toContainText("Sostituita");
  await dialog.getByRole("button", { name: "Applica senza inviare" }).click();
  await expect(dialog).toBeHidden();
  expect(["Tempo", "Lungo", "Aggiunta dal coach"].map((t) => byTitle(t).status)).toEqual(["approved", "approved", "approved"]);
});

test("Ripianifica: dopo «Prosegui» lo scarico in corso resta scarico; «Riparti da carico 1» avvisa sulle settimane dopo (ADR 0073)", async ({ page }) => {
  const state = createState();
  const [old] = state.tables.training_plans;
  Object.assign(old, { status: "ended", end_date: "2026-10-18", weeks_meta: [{ week_start: "2026-10-05", label: "", is_deload: false, cycle_week: 3 }, { week_start: "2026-10-12", label: "", is_deload: true, cycle_week: 4 }] });
  state.tables.training_plans.push({ ...old, id: "plan-2", name: "Prosecuzione", status: "active", start_date: "2026-10-19", end_date: "2026-10-25", created_at: "2026-10-08T10:00:00Z", weeks_meta: [{ week_start: "2026-10-19", label: "", is_deload: false, cycle_week: 1 }] });
  state.tables.workouts.push({ ...state.tables.workouts[0], id: "futura", plan_id: "plan-2", planned_date: "2026-10-20", title: "Futura" });
  await openPlan(page, state);
  await planAction(page, /Ripianifica da/);
  const dialog = page.getByRole("dialog");
  const phases = dialog.getByRole("list", { name: "Fasi delle settimane" }).getByRole("listitem");
  await expect(phases).toHaveText([/12 ott – 18 ott: Scarico/, /19 ott – 25 ott: Carico 1 di 3/]);
  const warning = dialog.getByText(/restano con le fasi di prima/);
  await openPeriod(dialog);
  await dialog.getByRole("button", { name: "Riparti da carico 1" }).click();
  await expect(warning).toHaveCount(0); // il periodo arriva alla fine del piano
  await dialog.getByRole("group", { name: "Settimane da generare" }).getByRole("button", { name: "1", exact: true }).click();
  await expect(warning).toContainText("Le settimane dopo il 18 ott");
});

test("Ripianifica: se dopo domenica il piano è finito, il dialogo propone «Prosegui» (ADR 0073)", async ({ page }) => {
  const state = createState();
  state.tables.training_plans[0].end_date = "2026-10-11";
  state.tables.workouts = [{ ...state.tables.workouts[0], planned_date: "2026-10-11" }];
  state.tables.workout_sync = [];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano?dialogo=ripianifica`);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Ripianifica da")).toHaveValue("2026-10-11");
  await expect(dialog.getByText(/Dopo domenica il piano non ha altre settimane/)).toBeVisible();
  await dialog.getByRole("button", { name: "Prosegui il piano" }).click();
  await expect(dialog.getByRole("heading", { name: "Prosegui il piano" })).toBeVisible();
  await expect(dialog.getByLabel("Primo giorno")).toHaveValue("2026-10-12");
  await expect(dialog.getByText(/Dopo domenica il piano/)).toHaveCount(0);
});

test("storico inviato a Claude: da Intervals.icu, o dai feedback se non risponde (ADR 0074)", async ({ page }) => {
  const state = createState();
  state.activities = [
    { id: "a1", type: "Ride", source: "GARMIN_CONNECT", start_date_local: "2026-09-30T18:00:00", start_date: "2026-09-30T16:00:00Z", moving_time: 5400, distance: 45000 },
    { id: "a2", type: "Run", source: "MANUAL", start_date_local: "2026-09-29T12:00:00", start_date: "2026-09-29T10:00:00Z", moving_time: 3000, distance: 10000 }
  ];
  state.claudeResponse = { plan_name: "x", weeks: [], workouts: [{ date: "2026-11-10", discipline: "running", title: "Corsa", steps: [{ kind: "step", role: "steady", duration_sec: 2400, zone: "Z2" }] }] };
  await openPlan(page, state);
  const dialog = page.getByRole("dialog");
  const generate = async () => {
    await planAction(page, "Prosegui il piano");
    await dialog.getByRole("button", { name: "Genera la proposta" }).click();
    await expect(dialog.getByRole("button", { name: "Applica senza inviare" })).toBeVisible();
    await dialog.getByRole("button", { name: "Scarta la proposta" }).click();
    return String(state.tables.plan_generations.at(-1)!.user_prompt);
  };
  const first = await generate();
  expect(first).toContain('"fonte": "attività di Intervals.icu"');
  expect(first).toMatch(/"settimana": "2026-09-28",\s+"running": \{\s+"minuti": 50,\s+"seduta_piu_lunga_min": 50,\s+"km": 10\s+\},\s+"cycling": \{\s+"minuti": 90,\s+"seduta_piu_lunga_min": 90,\s+"km": 45/);
  expect(first).not.toContain("current_weekly_volume");
  state.tables.weekly_reviews[0].period_end = "2026-10-09"; // conclusa rispetto a oggi
  await page.unroute("https://intervals.icu/**");
  await page.route("https://intervals.icu/**", (route) => route.abort());
  expect(await generate()).toContain('"fonte": "attività salvate con i feedback settimanali"');
});

test("tabella dei minuti: il coach decide, PCoach calcola e ci porta le sedute; ripresa e piano salvato (ADR 0077)", async ({ page }) => {
  const state = createState();
  (state.tables.app_settings[0] as Record<string, unknown>).load_rules = { taper_pct: 45, race_pct: 55, light_pct: 20, comeback_growth_pct: 10, warmup_max_running: 30, warmup_max_cycling: 40 };
  const run = (date: string, title: string, sec: number) => ({ date, discipline: "running", title, steps: [{ kind: "step", role: "steady", duration_sec: sec, zone: "Z2" }] });
  state.claudeResponse = { plan_name: "Minuti", weeks: [], workouts: [run("2026-10-13", "Facile", 2400), run("2026-10-15", "Media", 2700), run("2026-10-18", "Lungo nuovo", 3000)] };
  await openPlan(page, state);
  await planAction(page, /Ripianifica da/);
  const dialog = page.getByRole("dialog");
  // Proposti dai minuti già in piano: tre corse da 45' e una bici da 65'.
  const level = dialog.getByLabel("Una settimana di carico, corsa (min)", { exact: true });
  await expect(level).toHaveValue("135");
  await expect(dialog.getByText("Corsa e bici: i minuti già in piano.")).toBeVisible();
  await openPeriod(dialog);
  await dialog.getByRole("group", { name: "Settimane da generare" }).getByRole("button", { name: "2", exact: true }).click();
  // Sul telefono si vede una disciplina alla volta: la corsa è la prima.
  await level.fill("160");
  await level.blur();
  await dialog.getByLabel("Una settimana di carico, lungo corsa (min)").fill("70");
  await dialog.getByLabel("Una settimana di carico, lungo corsa (min)").blur();
  const second = dialog.getByLabel("19 ott, corsa (min)", { exact: true });
  await expect(second).toHaveValue("170"); // 160 + 7,5%
  await second.fill("150");
  await second.blur();
  await expect(second).toHaveClass(/own/);
  await expect(dialog.getByRole("list", { name: "Fasi delle settimane" }).getByRole("listitem").first()).toHaveText(/12 ott – 18 ott: Carico 1 di 3, 3 h 45 min/); // 160' di corsa e 65' di bici
  await dialog.getByRole("button", { name: "Genera la proposta" }).click();

  // 40 + 45 + 50 minuti diventano 45 + 45 + 70; la bici manca e lo dice.
  await expect(dialog.getByText("PCoach ha adattato 2 sedute ai tuoi minuti.")).toBeVisible();
  await expect(dialog.locator(".diff-item", { hasText: "Lungo nuovo" })).toContainText("1 h 10 min");
  await expect(dialog.locator(".diff-item", { hasText: "Lungo nuovo" }).locator("s")).toHaveText("50 min");
  await expect(dialog.getByText("Settimana del 12 ott, bici: 0' invece di 65': nessuna seduta in settimana.")).toBeVisible();
  await expect(dialog.getByText(/^Intensità del periodo: bassa 100%/)).toBeVisible();
  const generation = state.tables.plan_generations[0] as Record<string, any>;
  expect(generation.user_prompt).toContain('"running":{"minuti":160,"lungo_min":70,"sedute":3}');
  expect(generation.system_prompt).toContain("I minuti li ha già decisi il coach");
  expect(generation.targets.own.running["2026-10-19"]).toEqual({ total: 150 });

  // Cambiare i minuti nell'anteprima aggiorna le sedute senza Claude, e si ritrova dopo un ricaricamento.
  await dialog.getByText("Modifica i minuti").click();
  await level.fill("180");
  await level.blur();
  await expect.poll(() => generation.targets.level.running.total).toBe(180);
  expect(state.tables.plan_generations).toHaveLength(1);
  await page.reload();
  await expect(dialog.getByRole("button", { name: "Applica senza inviare" })).toBeVisible();
  await dialog.getByText("Modifica i minuti").click();
  await expect(level).toHaveValue("180");
  await expect(second).toHaveValue("150");
  await dialog.getByRole("button", { name: "Applica senza inviare" }).click();
  await expect(dialog).toBeHidden();
  const [first, next] = (state.tables.training_plans.at(-1)! as Record<string, any>).weeks_meta;
  expect(first.minutes.running).toEqual({ total: 180, long: 70, kind: "carico" });
  expect(next.minutes.running.total).toBe(150);
  const applied = state.tables.workouts.filter((w) => w.status === "draft" && w.discipline === "running") as Record<string, any>[];
  expect(applied.reduce((t, w) => t + w.structure.steps[0].duration.seconds, 0)).toBe(180 * 60);
});

test("Ripianifica, solo i minuti: le stesse sedute, senza Claude, con le settimane del piano (ADR 0081)", async ({ page }) => {
  const state = createState();
  await openPlan(page, state);
  const of = (title: string) => state.tables.workouts.find((w) => w.title === title) as Record<string, any>;
  const synced = of("Tempo").revision;
  await planAction(page, /Ripianifica da/);
  const dialog = page.getByRole("dialog");
  await openPeriod(dialog);
  await dialog.getByRole("button", { name: "Solo i minuti" }).click();
  await dialog.getByRole("group", { name: "Settimane da cambiare" }).getByRole("button", { name: "1", exact: true }).click();
  await expect(dialog.getByLabel("Cosa è cambiato")).toHaveCount(0);
  await expect(dialog.locator(".keep-list")).toHaveCount(0);
  // Il conto dietro la prima riga e il motivo di ogni settimana.
  await dialog.getByText("Da dove vengono questi minuti").click();
  await expect(dialog.getByText("Corsa: 45 + 45 + 45 = 135, le sedute in piano nella settimana del 12 ott.")).toBeVisible();
  const level = dialog.getByLabel("Una settimana di carico, corsa (min)", { exact: true });
  const long = dialog.getByLabel("Una settimana di carico, lungo corsa (min)");
  await level.fill("190");
  await level.blur();
  await long.fill("75");
  await long.blur();
  await dialog.getByRole("button", { name: "Mostra le modifiche" }).click();

  await expect(dialog.getByText("3 sedute cambiano, 1 resta com'è")).toBeVisible();
  await expect(dialog.locator(".diff-item", { hasText: "Lungo" })).toContainText("1 h 15 min");
  await expect(dialog.locator(".diff-item", { hasText: "Lungo" }).locator("s")).toHaveText("45 min");
  // La tabella si cambia anche qui, e le sedute seguono.
  await dialog.getByText("Modifica i minuti").click();
  await long.fill("80");
  await long.blur();
  await expect(dialog.locator(".diff-item", { hasText: "Lungo" })).toContainText("1 h 20 min");
  await dialog.getByRole("button", { name: "Applica senza inviare" }).click();
  await expect(page.getByText(/3 sedute aggiornate/)).toBeVisible();
  await expect(dialog).toBeHidden();

  expect(state.tables.plan_generations).toHaveLength(0);
  expect(state.tables.workouts).toHaveLength(5);
  expect(of("Lungo").structure.steps[0].duration.seconds).toBe(80 * 60);
  expect(of("Tempo")).toMatchObject({ status: "approved", revision: synced + 1, planned_date: "2026-10-15" });
  expect(state.tables.training_plans).toHaveLength(1);
  const [week] = (state.tables.training_plans[0] as Record<string, any>).weeks_meta;
  expect(week).toMatchObject({ week_start: "2026-10-12", minutes: { running: { total: 190, long: 80, kind: "carico" } } });
});

test("Ripianifica, solo la qualità: Claude riscrive le stesse sedute; ripresa e seduta cambiata nel frattempo (ADR 0081)", async ({ page }) => {
  const state = createState();
  state.claudeResponse = QUALITY_RESPONSE;
  await openPlan(page, state);
  const bike = state.tables.workouts.find((w) => w.discipline === "cycling") as Record<string, any>;
  await planAction(page, /Ripianifica da/);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Solo la qualità" }).click();
  await expect(dialog.getByRole("heading", { name: /Sedute che Claude riscrive 1/ })).toBeVisible();
  await expect(dialog.locator(".minutes-table")).toHaveCount(0);
  await dialog.getByLabel("Cosa è cambiato").fill("Più soglia");
  await dialog.getByRole("button", { name: "Genera la proposta" }).click();

  await expect(dialog.getByText("Una seduta cambia, 3 restano come sono")).toBeVisible();
  // 10' di riscaldamento scritti da Claude: in bici il minimo è 30'.
  await expect(dialog.locator(".diff-structure")).toContainText("30' Z2 + 4x(5' Z4, 2' Z1) + 5' Z1");
  await expect(dialog.locator(".diff-structure")).toContainText("15' Z2 + 5x(4' Z5, 4' Z1) + 10' Z1");
  const generation = state.tables.plan_generations[0] as Record<string, any>;
  expect(generation.targets).toMatchObject({ scope: "quality", items: [{ id: bike.id, revision: 1 }] });
  expect(generation.user_prompt).toContain('"n":1,"data":"2026-10-13"');
  expect(generation.user_prompt).toContain("Più soglia");
  expect(generation.system_prompt).toContain("riscrivi solo le sedute di qualità");

  // Dopo un ricaricamento la proposta si ritrova; se intanto la seduta è cambiata resta com'è.
  await page.reload();
  await expect(dialog.getByText("Una seduta cambia, 3 restano come sono")).toBeVisible();
  bike.revision = 2;
  await page.reload();
  await expect(dialog.getByText(/è cambiata dopo la richiesta: resta com'è/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Applica senza inviare" })).toBeDisabled();
  bike.revision = 1;
  await page.reload();
  // Il coach può lasciare fuori una seduta: resta com'era, anche dopo un ricaricamento, e i minuti da Z4 in su tornano quelli di prima.
  await expect(dialog.locator(".hard-weeks dl > div").first()).toHaveText(/12 ott/);
  const pick = dialog.getByRole("checkbox", { name: /Applica «Soglia 4 × 5'»/ });
  await expect(pick).toBeChecked();
  await pick.uncheck();
  await expect(dialog.getByText("0 sedute cambiano, 4 restano come sono")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Applica senza inviare" })).toBeDisabled();
  await expect.poll(() => generation.targets.skipped).toEqual([bike.id]);
  await page.reload();
  await expect(pick).not.toBeChecked();
  await pick.check();
  await dialog.getByRole("button", { name: "Applica senza inviare" }).click();
  await expect(page.getByText(/Una seduta aggiornata/)).toBeVisible();
  expect(bike).toMatchObject({ title: "Soglia 4 × 5'", planned_date: "2026-10-13", status: "draft", revision: 2, primary_target: "power" });
  expect(generation.status).toBe("applied");
  expect(state.tables.workouts).toHaveLength(5);
});

test("Ripianifica, solo i minuti: una seduta nel giorno di una gara chiede di rifare tutto; senza qualità non si riscrive nulla (ADR 0081)", async ({ page }) => {
  const state = createState();
  const profile = state.tables.athletes[0].data as { goals: { target_events: unknown[] } };
  profile.goals.target_events = [{ name: "Dieci", date: "2026-10-18", discipline: "running", priority: "B", distance_or_duration: "10Km", target_result: "45m" }];
  state.tables.workouts = state.tables.workouts.filter((w) => w.discipline !== "cycling");
  await openPlan(page, state);
  await planAction(page, /Ripianifica da/);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Solo la qualità" }).click();
  await expect(dialog.getByText(/non ci sono sedute di qualità da svolgere/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Genera la proposta" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Solo i minuti" }).click();
  await expect(dialog.getByText(/«Lungo» del 18 ott: quel giorno c'è una gara/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Mostra le modifiche" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Rifai tutto" }).click();
  await dialog.getByRole("button", { name: "Genera la proposta" }).click();
  await expect.poll(() => state.tables.plan_generations.length).toBe(1);
  // La gara arriva a Claude con il passo dell'obiettivo rispetto alla soglia di oggi (4:46/km).
  const prompt = String(state.tables.plan_generations[0].user_prompt);
  expect(prompt).toContain('"passo_obiettivo": "4:30/km"');
  expect(prompt).toContain('"passo_obiettivo_rispetto_a_oggi": "6% più veloce della soglia attuale (4:46/km)"');
});

test("minuti: rientro prudente, minuti impossibili e disciplina vuota lasciata a Claude (ADR 0077)", async ({ page }) => {
  const state = createState();
  state.claudeResponse = { plan_name: "x", weeks: [], workouts: [] };
  await openPlan(page, state);
  await planAction(page, "Prosegui il piano");
  const dialog = page.getByRole("dialog");
  const level = dialog.getByLabel("Una settimana di carico, corsa (min)", { exact: true });
  // Nessuno storico: non si propone nulla e i minuti restano a Claude.
  await expect(level).toHaveValue("");
  await expect(dialog.getByText("Corsa e bici: nessun minuto registrato nelle ultime 4 settimane.")).toBeVisible();
  await level.fill("200");
  await level.blur();
  await dialog.getByLabel("Una settimana di carico, lungo corsa (min)").fill("80");
  await dialog.getByLabel("Una settimana di carico, lungo corsa (min)").blur();
  await dialog.getByLabel("Sedute a settimana, corsa").fill("2");
  await dialog.getByLabel("Sedute a settimana, corsa").blur();
  await expect(dialog.getByText(/con 2 sedute e un lungo di 80' si arriva a 160', non a 200'/)).toBeVisible();
  await dialog.getByLabel("Sedute a settimana, corsa").fill("3");
  await dialog.getByLabel("Sedute a settimana, corsa").blur();
  await expect(dialog.getByText(/si arriva a 160'/)).toHaveCount(0);
  await dialog.getByLabel(/Rientro prudente: riparte dal 75%/).check();
  await expect(dialog.getByLabel("9 nov, corsa (min)", { exact: true })).toHaveValue("150");
  await dialog.getByRole("button", { name: "Genera la proposta" }).click();
  await expect(dialog.getByRole("button", { name: "Applica senza inviare" })).toBeVisible();
  const prompt = String(state.tables.plan_generations[0].user_prompt);
  // 60' di lungo superano il 110% delle corse da 45' in programma prima del periodo: il rientro le rispetta.
  expect(prompt).toContain('"senza_qualita":true,"running":{"minuti":150,"lungo_min":49,"sedute":3}');
  expect(prompt).not.toContain('"cycling":{"minuti"');
});

test("una soglia vecchia con ripetute in programma si segnala prima di generare (ADR 0076)", async ({ page }) => {
  const state = createState();
  // Le ripetute in programma sono di bici, ma in bozza: conta solo cio' che l'atleta ha.
  const bike = (state.tables.athletes[0].data as Record<string, any>).physiological_thresholds.cycling.thresholds_log[0];
  bike.date = "2026-04-10";
  await openPlan(page, state);
  await planAction(page, "Prosegui il piano");
  const dialog = page.getByRole("dialog");
  await openPeriod(dialog);
  await expect(dialog.getByLabel("Primo giorno")).toBeVisible();
  await expect(dialog.getByText(/Valuta un test/)).toHaveCount(0);
  state.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!.status = "approved";
  await page.reload();
  await expect(dialog.getByRole("note").filter({ hasText: "Valuta un test" })).toContainText("Soglia di bici di 6 mesi fa");
});

// ---------- Audit A-07 e A-27: proposta che si perde, settimane fuori dai limiti ----------

test("«Modifica i parametri» chiede conferma prima di scartare la proposta di Claude (A-07, D-01)", async ({ page }) => {
  const state = createState();
  state.claudeResponse = {
    plan_name: "Prosecuzione", weeks: [{ week_start: "2026-11-09", label: "Carico", is_deload: false }],
    workouts: [{ date: "2026-11-10", discipline: "running", title: "Corsa facile", steps: [{ kind: "step", role: "steady", duration_sec: 2400, zone: "Z2" }] }]
  };
  await openPlan(page, state);
  await planAction(page, "Prosegui il piano");
  const dialog = page.getByRole("dialog");
  await openPeriod(dialog);
  await dialog.getByRole("group", { name: "Settimane da generare" }).getByRole("button", { name: "1", exact: true }).click();
  await dialog.getByRole("button", { name: "Genera la proposta" }).click();
  await expect(dialog.getByRole("button", { name: "Applica senza inviare" })).toBeVisible();

  await dialog.getByRole("button", { name: "Modifica i parametri" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("perdi la proposta di Claude");
  await confirm.getByRole("button", { name: "Tieni la proposta" }).click();
  await expect(dialog.getByRole("button", { name: "Applica senza inviare" })).toBeVisible();
  expect(state.tables.plan_generations[0].status).toBe("proposed");

  await dialog.getByRole("button", { name: "Modifica i parametri" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Scarta la proposta e modifica i parametri" }).click();
  await expect(dialog.getByRole("button", { name: "Genera la proposta" })).toBeVisible();
  expect(state.tables.plan_generations[0].status).toBe("discarded");
});

test("settimane da generare: un selettore da 1 a 4, il massimo non si supera (ADR 0058, A-27)", async ({ page }) => {
  await openPlan(page, createState());
  await planAction(page, "Prosegui il piano");
  const dialog = page.getByRole("dialog");
  await openPeriod(dialog);
  const weeks = dialog.getByRole("group", { name: "Settimane da generare" });
  await expect(weeks.getByRole("button")).toHaveText(["1", "2", "3", "4"]);
  await expect(weeks.getByRole("button", { name: "4" })).toHaveAttribute("aria-pressed", "true");
  await weeks.getByRole("button", { name: "2" }).click();
  await expect(weeks.getByRole("button", { name: "2" })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("button", { name: "Genera la proposta" })).toBeEnabled();
  // Le due etichette della riga stanno alla stessa altezza, e anche i due controlli (ADR 0062).
  const from = dialog.getByText(/^(Primo giorno|Ripianifica da)$/);
  const label = dialog.getByText("Settimane da generare", { exact: true });
  if (test.info().project.name === "desktop") {
    expect(Math.round((await from.boundingBox())!.y)).toBe(Math.round((await label.boundingBox())!.y));
    const date = (await dialog.locator('input[type="date"]').boundingBox())!;
    const seg = (await weeks.boundingBox())!;
    expect(Math.abs(date.y - seg.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(date.height - seg.height)).toBeLessThanOrEqual(1);
  }
});

test("«Indietro» dal passo manuale: conferma solo con una risposta incollata, e la si può tenere (A-07)", async ({ page }) => {
  const state = createState();
  await installMockBackend(page, state);
  // Senza chiave di Claude la generazione passa dal prompt copiato e dalla risposta incollata.
  await page.route("http://e2e.supabase.test/rest/v1/rpc/claude_key_configured", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "false" }));
  await page.goto("./#/atleta/ATL00001/piano?dialogo=prosegui");
  const dialog = page.getByRole("dialog");
  await openPeriod(dialog);
  await dialog.getByRole("group", { name: "Settimane da generare" }).getByRole("button", { name: "1", exact: true }).click();
  await dialog.getByRole("button", { name: "Genera la proposta" }).click();
  await expect(dialog.getByLabel("Risposta di Claude")).toBeVisible();

  // Niente da perdere: nessuna conferma.
  await dialog.getByRole("button", { name: "Indietro" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Genera la proposta" })).toBeVisible();

  await dialog.getByRole("button", { name: "Genera la proposta" }).click();
  await dialog.getByLabel("Risposta di Claude").fill("{ \"plan_name\": \"x\" }");
  await dialog.getByRole("button", { name: "Indietro" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("perdi la risposta incollata");
  await confirm.getByRole("button", { name: "Tieni la risposta" }).click();
  await expect(dialog.getByLabel("Risposta di Claude")).toHaveValue("{ \"plan_name\": \"x\" }");

  await dialog.getByRole("button", { name: "Indietro" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Scarta la risposta e modifica i parametri" }).click();
  await expect(dialog.getByRole("button", { name: "Genera la proposta" })).toBeVisible();
});

test("la barra della struttura è lunga quanto la seduta, rispetto alla più lunga della settimana (ADR 0055)", async ({ page }) => {
  await openPlan(page, createState());
  const barWidth = async (title: RegExp) =>
    (await page.locator(".w-row", { has: page.getByRole("button", { name: title }) }).locator(".structure-mini").boundingBox())!.width;
  // VO2max (1 h 05, la più lunga, con «Approva» accanto) e Corsa rigenerativa (45 min).
  const vo2 = await barWidth(/Apri VO2max/);
  const easy = await barWidth(/Apri Corsa rigenerativa/);
  expect(easy / vo2).toBeGreaterThan(0.66);
  expect(easy / vo2).toBeLessThan(0.72);
  // La seduta più lunga occupa tutta la barra: 420px, o la colonna se più stretta.
  const column = (await page.locator(".w-row", { has: page.getByRole("button", { name: /Apri VO2max/ }) }).locator(".w-row-main").boundingBox())!.width;
  expect(vo2).toBeCloseTo(Math.min(420, column), 0);
});

test("barra del Piano ferma: Settimana/Storico per primo, «Oggi» e «Sincronizza settimana» sempre presenti (ADR 0056, 0062)", async ({ page }) => {
  await openPlan(page, createState());
  const oggi = page.locator(".week-nav").getByRole("button", { name: "Oggi" });
  const sync = page.getByRole("button", { name: "Sincronizza settimana" });
  const menu = page.getByRole("button", { name: "Piano", exact: true });
  const boxes = async () => Promise.all([page.getByRole("group", { name: "Vista del piano" }), page.locator(".week-nav"), menu, sync].map(async (l) => {
    const b = (await l.boundingBox())!;
    return [Math.round(b.x), Math.round(b.y), Math.round(b.width)];
  }));
  await expect(oggi).toBeEnabled();
  const next = await boxes();
  await oggi.click();
  await expect(page.getByText("5 ott – 11 ott")).toBeVisible();
  await expect(oggi).toBeDisabled();
  expect(await boxes()).toEqual(next);
  // Una settimana senza sedute: «Sincronizza settimana» resta, disattivato; nulla si sposta.
  await page.getByRole("button", { name: "Settimana precedente" }).click();
  await expect(page.getByText("Nessuna seduta in questa settimana.")).toBeVisible();
  await expect(sync).toBeDisabled();
  expect(await boxes()).toEqual(next);
  // Settimana/Storico è il primo elemento della barra, e nello Storico non si sposta.
  const mode = page.getByRole("group", { name: "Vista del piano" });
  const toolbar = (await page.locator(".plan-toolbar").boundingBox())!;
  expect(Math.round((await mode.boundingBox())!.x)).toBe(Math.round(toolbar.x));
  const before = (await mode.boundingBox())!;
  await page.getByRole("button", { name: "Storico" }).click();
  await expect(sync).toHaveCount(0);
  expect((await mode.boundingBox())!).toEqual(before);
});

test("con una sola bozza non c'è l'avviso: basta «Approva» sulla riga (ADR 0056)", async ({ page }) => {
  await openPlan(page, createState());
  await expect(page.locator(".attention")).toHaveCount(0);
  await expect(page.locator(".w-row", { hasText: "VO2max" }).getByRole("button", { name: "Approva" })).toBeVisible();
});

test("con due bozze approvabili l'avviso le approva insieme (ADR 0056)", async ({ page }) => {
  const two = createState();
  (two.tables.workouts.find((w) => w.title === "Lungo") as Record<string, unknown>).status = "draft";
  await openPlan(page, two);
  const note = page.locator(".attention");
  await expect(note).toContainText("2 sedute sono in bozza");
  await note.getByRole("button", { name: "Approva le 2" }).click();
  await expect(page.getByRole("status").filter({ hasText: "2 sedute approvate." })).toBeVisible();
  await expect(note).toHaveCount(0);
});

test("i giorni di riposo stanno su una riga sola, più bassi dei giorni con sedute (ADR 0056)", async ({ page }) => {
  await openPlan(page, createState());
  const rest = page.locator(".week-day.rest-day").first();
  await expect(rest).toContainText(/Mercoledì\s*14 ott\s*Riposo/);
  const label = (await rest.locator(".week-day-label").boundingBox())!;
  const text = (await rest.locator(".rest").boundingBox())!;
  // Giorno e «Riposo» sulla stessa riga, anche sul telefono.
  expect(Math.abs(label.y + label.height / 2 - (text.y + text.height / 2))).toBeLessThan(4);
  const restHeight = (await rest.boundingBox())!.height;
  expect(restHeight).toBeLessThan(44);
});

test("«Prosegui il piano» e «Ripianifica da…» stanno nel menu «Piano»; sul telefono la barra sta su tre righe (ADR 0056, 0062)", async ({ page }, info) => {
  await openPlan(page, createState());
  const menu = page.getByRole("button", { name: "Piano", exact: true });
  const prosegui = page.getByRole("button", { name: "Prosegui il piano" });
  await expect(prosegui).toBeHidden();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  const mode = (await page.getByRole("group", { name: "Vista del piano" }).boundingBox())!;
  const menuBox = (await menu.boundingBox())!;
  const sync = (await page.getByRole("button", { name: "Sincronizza settimana" }).boundingBox())!;
  const nav = (await page.locator(".week-nav").boundingBox())!;
  if (info.project.name === "mobile") {
    // Settimana/Storico con il menu, poi la settimana, poi «Sincronizza settimana».
    expect(Math.abs(menuBox.y - mode.y)).toBeLessThan(4);
    expect(mode.y + mode.height).toBeLessThanOrEqual(nav.y);
    expect(nav.y + nav.height).toBeLessThanOrEqual(sync.y);
  } else {
    // Una riga: Settimana/Storico, la settimana, poi il menu e «Sincronizza settimana» a destra.
    for (const b of [nav, menuBox, sync]) expect(Math.abs(b.y + b.height / 2 - (mode.y + mode.height / 2))).toBeLessThan(4);
    expect(mode.x).toBeLessThan(nav.x);
    expect(nav.x).toBeLessThan(menuBox.x);
    expect(menuBox.x).toBeLessThan(sync.x);
  }

  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await expect(prosegui).toBeVisible();
  await expect(page.getByRole("button", { name: /Ripianifica da/ })).toBeVisible();
  // Esc chiude e riporta il focus al pulsante.
  await page.keyboard.press("Escape");
  await expect(prosegui).toBeHidden();
  await expect(menu).toBeFocused();
  // Un clic fuori chiude; una scelta apre il dialogo e chiude il menu.
  await menu.click();
  await page.locator(".week-title").click();
  await expect(prosegui).toBeHidden();
  await menu.click();
  await prosegui.click();
  await expect(page.getByRole("dialog")).toContainText("Prosegui il piano");
});

test("«Come si fa un piano»: dal menu «Piano» e dalla pagina senza piano; chiusa, il focus torna dov'era (ADR 0085)", async ({ page }) => {
  await openPlan(page, createState());
  const menu = page.getByRole("button", { name: "Piano", exact: true });
  const guide = page.getByRole("dialog", { name: "Guida: Come si fa un piano" });
  await planAction(page, "Come si fa un piano");
  await expect(guide.getByRole("heading", { level: 3 })).toHaveText([/^1\. /, /^2\. /, /^3\. /, /^4\. /, /^5\. /, /^6\. /, /^7\. /]);
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  await expect(menu).toBeFocused();
  // Anche nello Storico, e «indietro» la chiude senza cambiare vista.
  await page.getByRole("button", { name: "Storico" }).click();
  await planAction(page, "Come si fa un piano");
  await expect(guide).toBeVisible();
  await page.goBack();
  await expect(guide).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Storico" })).toHaveAttribute("aria-pressed", "true");
});

test("senza piano: il menu «Piano» c'è lo stesso, con «Genera il piano» e la guida (ADR 0085)", async ({ page }) => {
  const state = createState();
  state.tables.workouts = [];
  state.tables.training_plans = [];
  state.tables.workout_sync = [];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);
  const empty = page.locator(".plan-empty");
  const guide = page.getByRole("dialog", { name: "Guida: Come si fa un piano" });
  await empty.getByRole("button", { name: "Come si fa un piano" }).click();
  await expect(guide).toBeVisible();
  await guide.getByRole("button", { name: "Chiudi la guida" }).click();
  await expect(empty.getByRole("button", { name: "Come si fa un piano" })).toBeFocused();
  await page.getByRole("button", { name: "Piano", exact: true }).click();
  const panel = page.locator(".plan-menu .disclosure-panel");
  await expect(panel.getByRole("button")).toHaveText(["Genera il piano", "Come si fa un piano"]);
  await panel.getByRole("button", { name: "Genera il piano" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Genera il piano" })).toBeVisible();
});

test("le sedute passate dicono l'esito con i minuti e l'RPE; lo storico conta le svolte (ADR 0056)", async ({ page }) => {
  const state = createState();
  const base = state.tables.workouts.find((w) => w.title === "Corsa rigenerativa")!;
  state.tables.workouts.push(
    { ...base, id: "00000000-0000-4000-8000-000000000991", planned_date: "2026-10-07", title: "Corsa svolta",
      completed_at: "2026-10-07T18:00:00Z", completion_source: "intervals", completed_activity_id: "i1", completion_outcome: "completed",
      completion_ratio: 1.02, activity_minutes: 46, activity_meters: 8100, activity_load: 52, activity_rpe: 6 },
    { ...base, id: "00000000-0000-4000-8000-000000000992", planned_date: "2026-10-08", title: "Corsa saltata" }
  );
  onCalendar(state, "00000000-0000-4000-8000-000000000992", 792);
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);

  const row = (title: string) => page.locator(".w-row", { has: page.getByRole("button", { name: new RegExp(`Apri ${title}`) }) });
  const done = row("Corsa svolta").locator(".workout-badges");
  await expect(done).toContainText("Svolta 46/45 min");
  await expect(done.locator(".w-rpe")).toHaveText("RPE 6");
  // Seduta passata: «Non su Intervals.icu» non conta più.
  await expect(done).not.toContainText("Non su Intervals.icu");
  await expect(page.getByRole("button", { name: /Apri Corsa svolta/ })).toHaveAccessibleName(/svolta 46\/45 min, RPE 6, difficile$/);
  await expect(row("Corsa saltata").locator(".workout-badges")).toHaveText("Non registrata");

  // La seduta annullata non è nella settimana, ma resta da rimuovere da Intervals.icu.
  await page.getByRole("button", { name: "Settimana successiva" }).click();
  await expect(page.getByRole("button", { name: /Apri Corsa rigenerativa/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Apri Forza massima/ })).toHaveCount(0);
  await expect(page.locator(".week-figures")).toContainText("da sincronizzare");

  // Nello storico: titolo barrato, «Annullata» e il badge che chiede un'azione (ADR 0062); «annullata» resta nel nome.
  await page.getByRole("button", { name: "Storico" }).click();
  const cancelled = row("Forza massima");
  await expect(cancelled.locator(".w-badge")).toHaveText(["Annullata", "Da rimuovere da Intervals.icu"]);
  await expect(page.getByRole("button", { name: /Apri Forza massima/ })).toHaveAccessibleName(/, annullata$/);
  // Nel pannello restano tutti i badge.
  await page.getByRole("button", { name: /Apri Forza massima/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Annullata");
  await page.keyboard.press("Escape");

  await expect(page.locator(".history-week h2", { hasText: "5 ott – 11 ott" })).toContainText("Svolte 1 di 2");
  await expect(page.locator(".history-week h2", { hasText: "12 ott – 18 ott" })).not.toContainText("Svolte");
});

test("riepilogo della settimana: piano, cifre in colonne fisse, svolte e intensità prevista (ADR 0056, 0062, 0088)", async ({ page }) => {
  const state = createState();
  const base = state.tables.workouts.find((w) => w.title === "Corsa rigenerativa")!;
  state.tables.workouts.push(
    { ...base, id: "00000000-0000-4000-8000-000000000993", planned_date: "2026-10-07", title: "Corsa svolta", completed_at: "2026-10-07T18:00:00Z", completion_source: "manual", activity_rpe: 5 },
    { ...base, id: "00000000-0000-4000-8000-000000000994", planned_date: "2026-10-08", title: "Corsa saltata" },
    { ...base, id: "00000000-0000-4000-8000-000000000995", planned_date: "2026-10-10", title: "Corsa di oggi" }
  );
  onCalendar(state, "00000000-0000-4000-8000-000000000994", 794);
  await openPlan(page, state);
  const summary = page.locator(".week-summary");
  await expect(summary.locator(".week-meta")).toHaveText("Base autunnale, Carico");
  // Settimana futura: «Svolte» senza dato. Corsa 3 × 45 min, bici 1 h 05; la bici ha 20 min in Z5 (alta).
  const fig = summary.locator(".week-figures > div");
  await expect(fig).toHaveCount(4);
  await expect(fig.nth(0)).toHaveText(/^Sedute\s*4\s*3 da sincronizzare, 1 in bozza$/);
  await expect(fig.nth(1)).toHaveText(/^Tempo\s*3 h 20 min$/);
  await expect(fig.nth(2)).toHaveText(/^Svolte\s*—$/);
  await expect(fig.nth(3)).toHaveText(/^Intensità prevista\s*bassa 90%, alta 10%$/);
  const boxes = async () => Promise.all([0, 1, 2, 3].map(async (i) => (await fig.nth(i).boundingBox())!.x));
  const before = await boxes();

  // Settimana di oggi: una svolta, una non registrata e una di oggi ancora da svolgere, detta a parte;
  // le colonne restano dove sono.
  await page.locator(".week-nav").getByRole("button", { name: "Oggi" }).click();
  await expect(fig.nth(2)).toHaveText(/^Svolte\s*1 di 2\s*1 senza attività, oggi: 1 in programma$/);
  await expect(fig.nth(1)).toHaveText(/^Tempo\s*2 h 15 min$/);
  expect(await boxes()).toEqual(before);

  // Settimana vuota: il riepilogo resta, con i dati che mancano.
  await page.getByRole("button", { name: "Settimana precedente" }).click();
  await expect(summary.locator(".week-meta")).toHaveText("Nessun piano in questa settimana");
  await expect(fig.nth(0)).toHaveText(/^Sedute\s*0$/);
  await expect(fig.nth(3)).toHaveText(/^Intensità prevista\s*—$/);
  expect(await boxes()).toEqual(before);
});

test("il badge «Scarico» non sposta il riepilogo della settimana (ADR 0062)", async ({ page }) => {
  const state = createState();
  (state.tables.training_plans[0] as Record<string, unknown>).weeks_meta = [
    { week_start: "2026-10-05", label: "Carico 3", is_deload: false },
    { week_start: "2026-10-12", label: "Scarico", is_deload: true }
  ];
  await openPlan(page, state);
  const figures = page.locator(".week-figures");
  await expect(page.locator(".deload-badge")).toBeVisible();
  const withBadge = (await figures.boundingBox())!.y;
  await page.getByRole("button", { name: "Settimana precedente" }).click();
  await expect(page.locator(".deload-badge")).toHaveCount(0);
  expect((await figures.boundingBox())!.y).toBe(withBadge);
});

test("il pannello della seduta si apre con il focus sul titolo; sul telefono «Annulla seduta» sta in fondo al contenuto (ADR 0058, 0062)", async ({ page }, info) => {
  await openPlan(page, createState());
  await page.getByRole("button", { name: /Apri Tempo/ }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("heading", { name: "Tempo", exact: true, level: 2 })).toBeFocused();
  await expect(drawer.getByRole("button", { name: /Seduta precedente/ })).not.toBeFocused();
  const foot = drawer.locator(".drawer-foot");
  const buttons = foot.getByRole("button");
  const mobile = info.project.name === "mobile";
  // Sul telefono il piede tiene solo Modifica e l'azione principale; «Annulla seduta», con il nome intero,
  // sta in fondo al contenuto. Una sola «Annulla seduta» alla volta.
  await expect(buttons).toHaveText(mobile ? ["Modifica"] : ["Annulla seduta", "Modifica"]);
  await expect(drawer.getByRole("button", { name: "Annulla seduta" })).toHaveCount(1);
  await expect(drawer.locator(".drawer-danger")).toBeVisible({ visible: mobile });
  if (mobile) {
    // A tutta larghezza, con il testo al centro (ADR 0062).
    const danger = drawer.locator(".drawer-danger").getByRole("button", { name: "Annulla seduta" });
    expect(Math.round((await danger.boundingBox())!.width)).toBe(Math.round((await drawer.locator(".drawer-danger").boundingBox())!.width));
    await expect(danger).toHaveCSS("justify-content", "center");
    await danger.click();
    await expect(page.getByRole("alertdialog")).toContainText("Annullare «Tempo»");
  }
});

test("editor della struttura: nella ripetuta righe con filetti, icone al passaggio del mouse (ADR 0058)", async ({ page }, info) => {
  await openPlan(page, createState());
  await page.getByRole("button", { name: /Apri VO2max/ }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("button", { name: "Modifica", exact: true }).click();
  const inner = drawer.locator(".step-repeat .step-row").first();
  // Niente card dentro la card: senza angoli arrotondati né bordo a destra.
  await expect(inner).toHaveCSS("border-top-left-radius", "0px");
  await expect(inner).toHaveCSS("border-right-width", "0px");
  const tools = drawer.locator(".step-editor > .step-row").first().locator(".step-tools");
  if (info.project.name === "mobile") {
    // Al tocco le icone restano visibili.
    await expect(tools).toHaveCSS("opacity", "1");
    return;
  }
  await drawer.getByRole("heading", { name: "Struttura" }).hover();
  await expect(tools).toHaveCSS("opacity", "0");
  await drawer.locator(".step-editor > .step-row").first().hover();
  await expect(tools).toHaveCSS("opacity", "1");
  // Anche dalla tastiera: il focus su un'icona la mostra.
  await drawer.getByRole("heading", { name: "Struttura" }).hover();
  await tools.getByRole("button", { name: "Sposta giù" }).focus();
  await expect(tools).toHaveCSS("opacity", "1");
});

test("«Cambia attività»: il coach sceglie le attività della seduta, le toglie e torna all'automatico (ADR 0066)", async ({ page }) => {
  const state = createState();
  const base = state.tables.workouts.find((w) => w.title === "Corsa rigenerativa")!;
  const id = "00000000-0000-4000-8000-000000000997";
  state.tables.workouts.push({ ...base, id, planned_date: "2026-10-09", title: "Corsa facile" });
  state.tables.workout_sync.push({ ...state.tables.workout_sync[0], workout_id: id, remote_event_id: 777, external_id: `pcoach:${id}`, synced_revision: 1, synced_date: "2026-10-09" });
  const run = (activity: string, time: string, minutes: number, extra = {}) => ({
    id: activity, type: "Run", source: "GARMIN_CONNECT", name: `Corsa ${activity}`, start_date_local: `2026-10-09T${time}:00`, start_date: `2026-10-09T${time}:00Z`,
    moving_time: minutes * 60, distance: minutes * 200, icu_training_load: minutes, icu_rpe: 3, ...extra
  });
  // Un avvio per sbaglio abbinato all'evento su Intervals.icu, poi la corsa vera e il defaticamento.
  state.activities = [run("falsa", "08:00", 4, { paired_event_id: 777 }), run("vera", "09:00", 40, { icu_rpe: 7 }), run("fine", "09:41", 5)];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);
  const saved = () => state.tables.workouts.find((w) => w.id === id)!;

  await expect.poll(() => saved().completed_activity_id).toBe("falsa");
  await page.getByRole("button", { name: /Apri Corsa facile/ }).click();
  const drawer = page.getByRole("dialog", { name: "Corsa facile", exact: true });
  await expect(drawer).toContainText("Svolta in parte su Intervals.icu");

  await drawer.getByRole("button", { name: "Cambia attività" }).click();
  const ask = page.getByRole("dialog", { name: "Attività di «Corsa facile»" });
  await expect(ask.getByRole("checkbox")).toHaveCount(3);
  await expect(ask.getByRole("checkbox", { name: /08:00/ })).toBeChecked();
  await expect(ask.getByRole("button", { name: "Salva" })).toBeDisabled();
  await ask.getByRole("checkbox", { name: /08:00/ }).uncheck();
  await ask.getByRole("checkbox", { name: /09:00/ }).check();
  await ask.getByRole("checkbox", { name: /09:41/ }).check();
  await expect(ask).toContainText("Totale 45 min, 9 km su 45 min previsti.");
  await ask.getByRole("button", { name: "Salva" }).click();
  await expect(ask).toBeHidden();
  await expect(drawer).toContainText("2 attività scelte da te.");
  // La cronologia si aggiorna a pannello aperto (ADR 0069).
  const history = drawer.locator("details.detail", { hasText: "Cronologia" });
  await history.locator("summary").click();
  const events = history.getByRole("listitem");
  await expect(events.first()).toContainText("Attività scelte dal coach: 2 attività, 45 min (prima 4 min)");
  expect(saved()).toMatchObject({ completed_activity_id: "vera", completion_outcome: "completed", activity_minutes: 45, activity_rpe: 7, activity_choice: { included: ["vera", "fine"], excluded: ["falsa"] } });

  // Nessuna attività: la seduta non risulta svolta e, riaprendo la scheda, le escluse non tornano.
  await drawer.getByRole("button", { name: "Cambia attività" }).click();
  await ask.getByRole("checkbox", { name: /09:00/ }).uncheck();
  await ask.getByRole("checkbox", { name: /09:41/ }).uncheck();
  await ask.getByRole("button", { name: "Salva" }).click();
  await expect(drawer).toContainText("Non risulta svolta su Intervals.icu.");
  await expect(events.first()).toContainText("Nessuna attività, scelta dal coach (prima 2 attività, 45 min)");
  const reread = page.waitForResponse((r) => r.url().includes("intervals.icu") && r.url().includes("/activities"));
  await page.reload();
  await reread;
  await expect(drawer).toContainText("Non risulta svolta su Intervals.icu.");
  expect(saved().completed_at).toBeNull();

  await drawer.getByRole("button", { name: "Scegli attività" }).click();
  await ask.getByRole("button", { name: "Torna all'automatico" }).click();
  await expect(drawer).toContainText("Svolta in parte su Intervals.icu");
  expect(saved()).toMatchObject({ completed_activity_id: "falsa", activity_choice: null });
  await expect(history.locator(".detail-sum")).toContainText("Tornata all'abbinamento automatico");
});

test("fasi prima di generare: «Riparti da carico 1» cambia il calendario per Claude, resta dopo un ricaricamento e si salva nel piano (ADR 0067)", async ({ page }) => {
  const state = createState();
  state.tables.training_plans[0].weeks_meta = [{ week_start: "2026-11-02", label: "Carico 3", is_deload: false, cycle_week: 3 }];
  state.claudeResponse = {
    plan_name: "Prosecuzione", weeks: [{ week_start: "2026-11-09", label: "Ripresa", is_deload: false }],
    workouts: [{ date: "2026-11-10", discipline: "running", title: "Corsa facile", steps: [{ kind: "step", role: "steady", duration_sec: 2400, zone: "Z2" }] }]
  };
  await openPlan(page, state);
  await planAction(page, "Prosegui il piano");
  const dialog = page.getByRole("dialog");
  const phases = dialog.getByRole("list", { name: "Fasi delle settimane" }).getByRole("listitem");
  await expect(phases).toHaveText([/9 nov – 15 nov: Scarico/, /Carico 1 di 3/, /Carico 2 di 3/, /Carico 3 di 3/]);
  // Minuti reali della settimana (141 di corsa e 132 di bici, extra comprese), non solo le sedute del piano.
  await expect(dialog.getByRole("list", { name: "Svolto nelle ultime settimane" }).getByRole("listitem")).toHaveText([/5 ott – 11 ott: 4 h 33 min, 3 sedute svolte su 4/]);
  await openPeriod(dialog);
  await dialog.getByRole("button", { name: "Riparti da carico 1" }).click();
  await expect(phases).toHaveText([/9 nov – 15 nov: Carico 1 di 3/, /Carico 2 di 3/, /Carico 3 di 3/, /Scarico/]);
  await dialog.getByRole("button", { name: "Genera la proposta" }).click();
  await expect(dialog.getByRole("button", { name: "Applica senza inviare" })).toBeVisible();
  const generation = state.tables.plan_generations[0];
  expect(generation.cycle_restart).toBe(true);
  expect(generation.user_prompt).toContain('"data":"2026-11-09","giorno":"lunedì","disponibile":true,"durata_massima_min":null,"attivita_prevista":"","settimana":1,"fase":"carico 1 di 3"');

  await page.reload();
  await expect(dialog.getByRole("button", { name: "Applica senza inviare" })).toBeVisible();
  await dialog.getByRole("button", { name: "Applica senza inviare" }).click();
  await expect(dialog).toBeHidden();
  const plan = state.tables.training_plans.at(-1)!;
  expect(plan.weeks_meta.map((m: { cycle_week?: number }) => m.cycle_week)).toEqual([1, 2, 3, 4]);
});
