// Audit UI/UX completo di ottobre 2026 (docs/audit/2026-10-ux-ui-completo): comportamenti verificati
// dopo le correzioni.
import { expect, test } from "@playwright/test";
import { ATHLETE_ID, TODAY, appReady, createState, installMockBackend, onCalendar } from "./mockBackend";
import { openSection } from "./helpers";

test("a 320 px la scheda non scorre in orizzontale, anche con il numero delle anomalie (UX-03)", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const state = createState();
  // Una seduta da verificare: la tab «Anomalie» mostra il numero.
  (state.tables.workouts[0] as Record<string, unknown>).needs_review = "Durata oltre il massimo del giorno.";
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/panoramica`);
  await expect(page.getByRole("tab", { name: /Anomalie/ })).toContainText("1");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

// Testo ingrandito su Android: un telefono da 412 px diventa largo ~280 px. Una riga che sporge fa
// rimpicciolire al browser tutta la pagina, che sembra quella del PC.
test("a 280 px Piano e Feedback non scorrono in orizzontale (testo ingrandito sul telefono)", async ({ page }) => {
  await page.setViewportSize({ width: 280, height: 640 });
  await installMockBackend(page, createState());
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);
  await expect(page.getByRole("button", { name: "Settimana successiva" })).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.goto(`./#/atleta/${ATHLETE_ID}/feedback`);
  await expect(page.locator(".feedback-head").first()).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
});

test("a 280 px le settimane del dialogo di generazione stanno nel riquadro, etichette comprese (ADR 0070)", async ({ page }) => {
  await page.setViewportSize({ width: 280, height: 640 });
  const state = createState();
  // Quattro settimane svolte, un raccordo e tre settimane: il caso con piu' colonne.
  state.tables.training_plans[0].end_date = "2026-11-06";
  const review = state.tables.weekly_reviews[0];
  for (const [i, start, end] of [[1, "2026-09-28", "2026-10-04"], [2, "2026-09-21", "2026-09-27"], [3, "2026-09-14", "2026-09-20"]] as const)
    state.tables.weekly_reviews.push({ ...review, id: `review-w${i}`, period_start: start, period_end: end });
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano?dialogo=prosegui`);
  const outlook = page.locator(".weeks-outlook");
  await expect(outlook.locator(".outlook-past li")).toHaveCount(4);
  await expect(outlook.locator(".outlook-next li")).toHaveCount(4);
  expect(await page.locator(".dialog-body").evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  const outside = await outlook.locator("li strong").evaluateAll((els) => els.filter((e) => {
    const col = e.closest("li")!.getBoundingClientRect(); const r = document.createRange(); r.selectNodeContents(e);
    const t = r.getBoundingClientRect();
    return t.width > col.width + 0.5 || t.top < col.top - 0.5;
  }).map((e) => e.textContent));
  expect(outside).toEqual([]);
});

test("un piano dal nome lungo si taglia con i puntini e non allarga la pagina sul telefono", async ({ page }, info) => {
  if (info.project.name === "desktop") await page.setViewportSize({ width: 412, height: 800 });
  const state = createState();
  const plan = (state.tables.training_plans as Record<string, any>[])[0];
  plan.name = "Preparazione SiRun 10K + Build Misano Run";
  plan.weeks_meta = [{ week_start: "2026-10-12", label: "Settimana 8 - Recovery Post-Gara", is_deload: true }];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);
  await page.getByRole("button", { name: "Settimana successiva" }).click();
  await expect(page.locator(".week-summary .week-meta")).toContainText("Preparazione SiRun 10K");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("una seduta di oggi in Panoramica apre il suo pannello, e «indietro» torna alla Panoramica (UX-12, ADR 0046)", async ({ page }) => {
  const state = createState();
  // La Panoramica mostra solo le sedute di oggi (TODAY nel backend finto).
  (state.tables.workouts[0] as Record<string, unknown>).planned_date = TODAY;
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/panoramica`);
  await page.getByRole("button", { name: /^Apri Corsa rigenerativa/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  // Si apre in visualizzazione: il pannello prende il nome della seduta (ADR 0047).
  await expect(page.getByRole("dialog")).toHaveAccessibleName("Corsa rigenerativa");
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Panoramica" })).toHaveAttribute("aria-selected", "true");
});

test("righe delle sedute con i soli stati da sistemare; storico filtrato da un selettore (D-03)", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);
  await page.getByRole("button", { name: "Settimana successiva" }).click();
  // «Lungo» è approvata e su Intervals.icu: nella riga nessun badge, nel pannello entrambi.
  const row = page.getByRole("button", { name: /^Apri Lungo/ });
  await expect(row).not.toContainText("Approvata");
  await expect(row).not.toContainText("Su Intervals.icu");
  await expect(page.getByRole("button", { name: /^Apri VO2max/ })).toContainText("Bozza");
  await row.click();
  await expect(page.getByRole("dialog")).toContainText("Approvata");
  await expect(page.getByRole("dialog")).toContainText("Su Intervals.icu");
  // Alla prima versione il numero non si mostra (ADR 0049).
  await expect(page.getByRole("dialog")).not.toContainText("Versione");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Storico" }).click();
  await expect(page.locator(".chip")).toHaveCount(0);
  await page.getByLabel("Sedute").selectOption("review");
  await expect(page.locator(".w-row-open")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Apri VO2max/ })).toBeVisible();
});

test("Profilo: sezioni chiuse con il riepilogo, guida dall'icona Info chiusa da «indietro» senza perdere le modifiche (D-02, D-04)", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);
  const identity = page.getByRole("button", { name: /^Identità/ });
  await expect(identity).toHaveAttribute("aria-expanded", "false");
  await expect(identity).toHaveAccessibleDescription("Giulia Ferri, 36 anni, senza email");
  // Nessun testo d'aiuto sotto i campi: la spiegazione e' nella guida.
  await expect(page.getByText("Come lo usa PCoach")).toHaveCount(0);
  await openSection(page, "Vincoli e disponibilità");
  await page.getByLabel("Sessioni a settimana (obiettivo)").fill("4");
  await page.getByRole("button", { name: "Guida: Vincoli e disponibilità" }).click();
  const guide = page.getByRole("dialog", { name: "Guida: Vincoli e disponibilità" });
  await expect(guide).toContainText("Disponibilità e durata massima sono vincoli");
  await page.goBack();
  await expect(guide).toHaveCount(0);
  await expect(page.getByLabel("Sessioni a settimana (obiettivo)")).toHaveValue("4");
  await expect(page.getByRole("button", { name: "Salva", exact: true })).toBeEnabled();
  await identity.click();
  await expect(page.getByLabel("Peso (kg)")).toBeVisible();
});

test("Impostazioni: le regole avanzate partono chiuse con il riepilogo; un ripristino senza valori personalizzati non chiede nulla (D-02, UX-42)", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto("./#/impostazioni");
  await expect(page.getByRole("heading", { name: "Avanzate" })).toBeVisible();
  // Le intensità non si impostano a parte: vengono dai Modelli di zone (ADR 0050).
  await expect(page.getByRole("button", { name: /^Intensità per sistema di zone/ })).toHaveCount(0);
  for (const title of ["Classificazione delle sedute"]) {
    const toggle = page.getByRole("button", { name: new RegExp(`^${title}`) });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toHaveAccessibleDescription("Valori predefiniti");
  }
  await expect(page.getByRole("button", { name: /^Modelli di zone/ })).toHaveAccessibleDescription("Modelli predefiniti");
  await page.getByRole("button", { name: /^Classificazione delle sedute/ }).click();
  await page.getByLabel("Seduta svolta da (% della durata)").fill("75");
  await expect(page.getByRole("button", { name: /^Classificazione delle sedute/ })).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: "Ripristina le soglie predefinite" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ripristina i predefiniti" }).click();
  await expect(page.getByLabel("Seduta svolta da (% della durata)")).toHaveValue("80");
  await page.getByRole("button", { name: "Ripristina le soglie predefinite" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
});

test("Impostazioni › Minuti e carico: valori per tutti gli atleti, errori e predefiniti (ADR 0078)", async ({ page }) => {
  const state = createState();
  await installMockBackend(page, state);
  await page.goto("./#/impostazioni");
  await openSection(page, "Minuti e carico");
  const taper = page.getByLabel("Tapering: calo rispetto all'ultima settimana di carico (%)");
  await expect(taper).toHaveValue("45");
  await taper.fill("95");
  await expect(page.getByText("Valore tra 0 e 80.")).toBeVisible();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Correggi i valori di «Minuti e carico» prima di salvare.")).toBeVisible();
  await taper.fill("40");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Impostazioni salvate.")).toBeVisible();
  expect((state.tables.app_settings[0] as Record<string, any>).load_rules).toMatchObject({ taper_pct: 40, race_pct: 55, light_pct: 25 });
  await page.getByRole("button", { name: "Ripristina i valori predefiniti" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ripristina i predefiniti" }).click();
  await expect(taper).toHaveValue("45");
});

/** Solo la bozza in piano: nessuna seduta approvata aspetta l'invio (ADR 0082). */
function onlyDrafts() {
  const state = createState();
  state.tables.workouts = state.tables.workouts.filter((w) => w.status === "draft");
  state.tables.workout_sync = [];
  return state;
}

test("«Da fare»: sedute approvate non inviate, con il link che apre «Sincronizza settimana» (ADR 0082)", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto("./");
  const item = page.locator(".anomaly", { hasText: "Sedute approvate non inviate" });
  await expect(item).toContainText("Su Intervals.icu: 1 mai inviata, 1 da aggiornare, 1 da rimuovere.");
  await item.getByRole("link", { name: "Sincronizza la settimana del 12 ott" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Sincronizza 3 sedute/ }).click();
  await expect(dialog.getByText("Tutte le 3 operazioni sono riuscite.")).toBeVisible();
  await dialog.getByRole("button", { name: "Chiudi" }).last().click();
  await page.goto("./#/");
  await expect(page.locator(".todo-athlete")).toContainText("Una seduta in bozza");
  await expect(item).toHaveCount(0);
});

test("pagina «Da fare»: feedback e bozze di tutti gli atleti, con il numero in sidebar e i link al punto esatto (D-01, UX-10)", async ({ page }) => {
  await installMockBackend(page, onlyDrafts());
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Da fare", level: 1 })).toBeVisible();
  const athlete = page.locator(".todo-athlete", { has: page.getByRole("heading", { name: "Giulia Ferri" }) });
  await expect(athlete).toContainText("Feedback della settimana del 5 ott da approvare");
  await expect(athlete).toContainText("Una seduta in bozza da approvare");
  // Un solo contatore globale, nessun numero accanto agli atleti; grigio: ci sono solo cose da approvare.
  const menu = page.getByRole("button", { name: "Apri la barra laterale" });
  await appReady(page);
  if (await menu.isVisible().catch(() => false)) await menu.click();
  await expect(page.getByRole("button", { name: /^Da fare, 2 in tutto, solo da approvare$/ })).toBeVisible();
  await expect(page.locator(".athlete-list .name .todo-count")).toHaveCount(0);
  if (await page.locator(".sidebar.open").count()) await page.keyboard.press("Escape");
  await athlete.getByRole("link", { name: "Apri il feedback" }).click();
  // Il link porta alla tab Feedback, sulla settimana da approvare (ADR 0046).
  await expect(page).toHaveURL(/feedback\?feedback=review-1/);
  await expect(page.getByRole("tab", { name: /^Feedback/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#feedback-review-1 .feedback-head")).toBeInViewport();
  await page.getByRole("button", { name: "Approva", exact: true }).click();
  await page.goBack();
  await expect(page.locator(".todo-athlete")).not.toContainText("Feedback della settimana del 5 ott da approvare");
});

test("«Da fare»: piano che finisce e gare cambiate aprono il dialogo giusto, senza generare (ADR 0076)", async ({ page }) => {
  const state = createState();
  const plan = state.tables.training_plans[0] as Record<string, unknown>;
  plan.end_date = "2026-10-25";
  plan.weeks_meta = [{ week_start: "2026-10-12", label: "", is_deload: false, phase: "carico 1 di 3" }, { week_start: "2026-10-19", label: "", is_deload: false, phase: "carico 2 di 3" }];
  (state.tables.athletes[0].data as Record<string, any>).goals.target_events = [{ name: "10 km del parco", date: "2026-10-25", discipline: "running", priority: "A" }];
  await installMockBackend(page, state);
  await page.goto("./#/");
  const races = page.locator(".anomaly", { hasText: "Gare cambiate" });
  await expect(races).toContainText("«10 km del parco», 25 ott: la settimana del 12 ott diventa tapering, la settimana del 19 ott diventa di gara.");
  await expect(page.locator(".anomaly", { hasText: "Piano da fare" })).toHaveCount(0);
  await races.getByRole("link", { name: "Ripianifica" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Ripianifica da una data" })).toBeVisible();
  expect(state.tables.plan_generations).toHaveLength(0);

  plan.end_date = "2026-10-11";
  await page.goto("./#/");
  const ending = page.locator(".anomaly", { hasText: "Piano da fare" });
  await expect(ending).toContainText("Il piano finisce domenica 11 ott.");
  await ending.getByRole("link", { name: "Prosegui il piano" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Prosegui il piano" })).toBeVisible();
});

test("la versione non è nella barra laterale: sta in Impostazioni › Informazioni, con build e server, senza novità", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto("./");
  const menu = page.getByRole("button", { name: "Apri la barra laterale" });
  await appReady(page);
  if (await menu.isVisible().catch(() => false)) await menu.click();
  await expect(page.locator(".sidebar")).not.toContainText("Versione");
  await page.getByRole("button", { name: "Impostazioni" }).click();
  await openSection(page, "Informazioni");
  const info = page.locator("#imp-info");
  await expect(info.getByRole("button", { name: /^Informazioni/ })).toHaveAttribute("aria-expanded", "true");
  await expect(info).toContainText("Versione");
  await expect(info).toContainText("Build");
  await expect(info.locator("dd").nth(2)).toHaveText(/^\d+\.\d+\.\d+$/);
  await expect(info).not.toContainText("Novità");
  // Niente «Copia per una segnalazione» (decisione del coach del 13 ottobre 2026).
  await expect(info.getByRole("button", { name: "Copia per una segnalazione" })).toHaveCount(0);
  await expect(info).not.toContainText("e2e-anon-key");
});

test("«Da fare» nella barra laterale riporta alla home; le sezioni del Profilo e delle Impostazioni partono tutte chiuse", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);
  const toggles = page.locator("#panel-profilo .section-toggle");
  await expect(toggles.first()).toBeVisible();
  for (const state of await toggles.evaluateAll((els) => els.map((e) => e.getAttribute("aria-expanded")))) expect(state).toBe("false");
  const menu = page.getByRole("button", { name: "Apri la barra laterale" });
  await appReady(page);
  if (await menu.isVisible().catch(() => false)) await menu.click();
  await page.getByRole("button", { name: /^Da fare/ }).click();
  await expect(page.getByRole("heading", { name: "Da fare", level: 1 })).toBeVisible();
  await page.goto("./#/impostazioni");
  for (const state of await page.locator(".section-toggle").evaluateAll((els) => els.map((e) => e.getAttribute("aria-expanded")))) expect(state).toBe("false");
});

test("il contatore «Da fare» diventa giallo con almeno un'anomalia, in qualunque atleta", async ({ page }) => {
  const state = createState();
  (state.tables.workouts[0] as Record<string, unknown>).needs_review = "Durata oltre il massimo del giorno.";
  await installMockBackend(page, state);
  await page.goto("./");
  const menu = page.getByRole("button", { name: "Apri la barra laterale" });
  await appReady(page);
  if (await menu.isVisible().catch(() => false)) await menu.click();
  const counter = page.locator(".todo-item .todo-count");
  await expect(counter).toHaveText("4");
  await expect(counter).toHaveClass(/has-anomaly/);
  await expect(page.getByRole("button", { name: /^Da fare, 4 in tutto, con anomalie da sistemare$/ })).toBeVisible();
});

test("il contatore «Da fare» è un quadrato della stessa misura, grigio o giallo", async ({ page }) => {
  async function counterBox(withAnomaly: boolean) {
    const state = withAnomaly ? createState() : onlyDrafts();
    if (withAnomaly) (state.tables.workouts[0] as Record<string, unknown>).needs_review = "Durata oltre il massimo del giorno.";
    await installMockBackend(page, state);
    await page.goto("./");
    const menu = page.getByRole("button", { name: "Apri la barra laterale" });
    await appReady(page);
    if (await menu.isVisible().catch(() => false)) await menu.click();
    const counter = page.locator(".todo-item .todo-count");
    await expect(counter).toHaveClass(withAnomaly ? /has-anomaly/ : /^todo-count$/);
    // Misura del layout, non del riquadro a schermo: su telefono la barra laterale entra con una
    // transizione e durante lo scorrimento la larghezza a schermo ha decimali.
    return counter.evaluate((el) => ({
      width: (el as HTMLElement).offsetWidth, height: (el as HTMLElement).offsetHeight, radius: getComputedStyle(el).borderTopLeftRadius
    }));
  }
  const grey = await counterBox(false);
  const yellow = await counterBox(true);
  expect(grey.width).toBe(grey.height);
  expect(yellow).toEqual(grey);
  expect(parseFloat(grey.radius)).toBeLessThan(grey.height / 3);
});

test("la home mostra l'esito dell'ultimo controllo su Intervals.icu: zone diverse, senza l'ora del controllo (ADR 0037)", async ({ page }) => {
  const state = createState();
  state.tables.athlete_checks = [{
    athlete_id: ATHLETE_ID, checked_at: "2026-10-10T07:50:00Z", key_status: "valid",
    zone_problems: ["Corsa (passo): 5 zone in PCoach, 7 su Intervals.icu"], threshold_problems: []
  }];
  await installMockBackend(page, state);
  await page.goto("./");
  const athlete = page.locator(".todo-athlete", { has: page.getByRole("heading", { name: "Giulia Ferri" }) });
  await expect(athlete).toContainText("Zone diverse da Intervals.icu");
  await expect(athlete).toContainText("Corsa (passo): 5 zone in PCoach, 7 su Intervals.icu");
  // Nessuna riga sull'ora del controllo: il coach vede solo cosa c'è da fare.
  await expect(page.locator(".todo-page")).not.toContainText("controllate su Intervals.icu");
  await athlete.getByRole("link", { name: "Sistemale nelle Anomalie" }).click();
  await expect(page.getByRole("tab", { name: /Anomalie/ })).toHaveAttribute("aria-selected", "true");
  const menu = page.getByRole("button", { name: "Apri la barra laterale" });
  await appReady(page);
  if (await menu.isVisible().catch(() => false)) await menu.click();
  await expect(page.locator(".todo-item .todo-count")).toHaveClass(/has-anomaly/);
});

/** Selettori visibili il cui valore scelto non entra nel campo: testo + margini interni + freccia. */
async function clippedSelects(page: import("@playwright/test").Page, scope: string) {
  return page.locator(`${scope} select`).evaluateAll((selects) => {
    const ctx = document.createElement("canvas").getContext("2d")!;
    return (selects as HTMLSelectElement[])
      .filter((s) => s.offsetParent !== null && s.selectedIndex >= 0)
      .flatMap((s) => {
        const cs = getComputedStyle(s);
        ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const text = s.options[s.selectedIndex].text;
        const need = ctx.measureText(text).width + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 20;
        return need > s.clientWidth ? [`${text} (${Math.round(need)} > ${s.clientWidth})`] : [];
      });
  });
}

test("rilevazioni delle soglie: nessun valore tagliato nei selettori, a 1440 e su telefono (UX-35)", async ({ page }, info) => {
  if (info.project.name === "desktop") await page.setViewportSize({ width: 1440, height: 900 });
  const state = createState();
  const athlete = state.tables.athletes[0] as { data: { physiological_thresholds: { running: { thresholds_log: Record<string, unknown>[] } } } };
  athlete.data.physiological_thresholds.running.thresholds_log = [
    { date: "2026-09-01", source: "intervals_icu_sync", threshold_pace_per_km: "4:46", test_type: "campo_time_trial" },
    { date: "2026-08-01", source: "manual", test_type: "nessun_test" }
  ];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);
  await openSection(page, "Soglie e zone");
  await expect(page.locator("#sec-soglie select").first()).toBeVisible();
  // L'origine della soglia è fra gli «Altri dati», aperti perché hanno un valore (ADR 0060).
  await expect(page.locator("#sec-soglie details.metric-more").first()).toHaveAttribute("open", "");
  expect(await clippedSelects(page, "#sec-soglie")).toEqual([]);
});

test("profilo compatto: disponibilità in tabella, sport scelto aggiungendo la disciplina, «Altri dati» delle soglie (ADR 0060)", async ({ page }, info) => {
  const state = createState();
  const athlete = state.tables.athletes[0] as { data: { physiological_thresholds: { running: { thresholds_log: Record<string, unknown>[] } } } };
  athlete.data.physiological_thresholds.running.thresholds_log = [{ date: "2026-09-01", source: "manual", threshold_pace_per_km: "4:46" }];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);

  await openSection(page, "Vincoli e disponibilità");
  const table = page.locator(".avail-table");
  await expect(table.getByRole("row")).toHaveCount(8);
  await page.getByLabel("Lunedì: durata massima (min)").fill("60");
  await expect(page.getByLabel("Martedì: attività prevista")).toBeVisible();
  await expect(page.getByLabel("Durata massima (min)", { exact: true })).toHaveCount(0);
  if (info.project.name === "mobile") {
    // Sul telefono ogni giorno è un blocco, con l'etichetta sopra il campo.
    const label = await page.locator('.avail-table td[data-label="Attività prevista"]').first().evaluate((el) => getComputedStyle(el, "::before").content);
    expect(label).toContain("Attività prevista");
  }

  await openSection(page, "Discipline");
  await expect(page.locator("#sec-discipline").getByRole("combobox", { name: "Sport" })).toHaveCount(0);
  const add = page.getByRole("button", { name: "Aggiungi disciplina" });
  await add.click();
  // Solo gli sport non ancora presenti.
  await expect(page.locator("#sec-discipline .disclosure-panel").getByRole("button")).toHaveText(["Nuoto", "Palestra"]);
  await page.getByRole("button", { name: "Nuoto", exact: true }).click();
  await expect(page.locator("#sec-discipline .unit-title")).toHaveText(["Corsa", "Bici", "Nuoto"]);

  await openSection(page, "Soglie e zone");
  const more = page.locator("#sec-soglie details.metric-more").first();
  await expect(more).not.toHaveAttribute("open", "");
  await expect(page.locator("#sec-soglie").getByLabel("LTHR (bpm)")).toBeHidden();
  await more.locator("summary").click();
  await expect(page.locator("#sec-soglie").getByLabel("LTHR (bpm)")).toBeVisible();
});

test("intestazione della scheda: sotto il nome le discipline, su telefono nessuna riga e le tab in alto; la nuvola del salvataggio sempre, in ogni tab e stato (UX-05)", async ({ page }, info) => {
  const state = createState();
  const profile = (state.tables.athletes[0] as { data: { goals: Record<string, unknown> } }).data;
  profile.goals.target_events = [{ name: "Mezza di Bergamo", date: "2026-11-15", discipline: "running", distance_or_duration: "21 km", priority: "A", target_result: "" }];
  await installMockBackend(page, state);
  if (info.project.name === "mobile") await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`./#/atleta/${ATHLETE_ID}/panoramica`);
  const sub = page.locator(".page-sub");
  // Solo le discipline: il prossimo evento e' una cifra della Panoramica (ADR 0062). Su telefono la riga non c'e'.
  if (info.project.name === "mobile") await expect(sub).toBeHidden();
  else await expect(sub).toHaveText("Corsa, Bici");
  await expect(page.locator(".overview-figures > div").last()).toHaveText(/Giorni alla gara\s*36\s*Mezza di Bergamo, 15 nov$/);
  await expect(page.getByText(/^Aggiornata il/)).toHaveCount(0);
  const status = page.locator(".page-header .save-status");
  // Salvata: nuvola con la spunta in ogni tab, senza testo visibile (la frase e' per i lettori di schermo).
  for (const tab of ["Panoramica", "Piano", "Profilo", "Anomalie"]) {
    await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
    await expect(status.locator(".save-icon")).toBeVisible();
    await expect(status).toHaveClass(/\bsaved\b/);
    await expect(status).toContainText("Scheda salvata");
  }
  // Modifiche non salvate: la nuvola resta, con l'avviso.
  await page.getByRole("tab", { name: "Profilo" }).click();
  await openSection(page, "Vincoli e disponibilità");
  await page.getByLabel("Sessioni a settimana (obiettivo)").fill("4");
  await expect(status).toHaveClass(/unsaved/);
  await expect(status.locator(".save-icon")).toBeVisible();
  await expect(status).toContainText("Modifiche non salvate");
  if (info.project.name === "mobile") {
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await expect(status).toHaveClass(/\bsaved\b/);
    const tabs = (await page.getByRole("tablist", { name: "Sezioni della scheda" }).boundingBox())!;
    expect(tabs.y).toBeLessThanOrEqual(200);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }
});

test("Panoramica: in cima la forma, le sedute e il tempo svolti nella settimana (ADR 0057, 0088)", async ({ page }) => {
  const state = createState();
  const data = state.tables.athletes[0].data as Record<string, any>;
  data.training_status.load_metrics_log = [
    { date: "2026-10-07", ctl: 50, atl: 48, tsb: 2 },
    { date: "2026-10-08", ctl: 51, atl: 55, tsb: -4 }
  ];
  const base = state.tables.workouts.find((w) => w.title === "Corsa rigenerativa")!;
  state.tables.workouts.push(
    { ...base, id: "00000000-0000-4000-8000-000000000995", planned_date: "2026-10-06", title: "Corsa svolta", completed_at: "2026-10-06T18:00:00Z", completion_source: "intervals", activity_minutes: 46 },
    { ...base, id: "00000000-0000-4000-8000-000000000996", planned_date: "2026-10-09", title: "Corsa saltata" },
    // Domenica: non ancora dovuta, non conta (come «Svolte» nel Piano, ADR 0062).
    { ...base, id: "00000000-0000-4000-8000-000000000997", planned_date: "2026-10-11", title: "Corsa di domenica" }
  );
  onCalendar(state, "00000000-0000-4000-8000-000000000996", 796);
  data.goals.target_events = [{ name: "Mezza di Bergamo", date: "2026-11-15", discipline: "running", priority: "A" }];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/panoramica`);
  const figures = page.locator(".overview-figures");
  await expect(figures.locator("> div").nth(0)).toHaveText(/Forma \(TSB\)\s*−4\s*dati al 8 ott/);
  await expect(figures.locator("> div").nth(1)).toHaveText(/Svolte questa settimana\s*1 di 2\s*1 senza attività$/);
  await expect(figures.locator("> div").nth(2)).toHaveText(/Tempo svolto\s*46 min\s*su 1 h 30 min$/);
  await expect(figures.locator("> div")).toHaveCount(4);
  if (test.info().project.name === "mobile") {
    // Sul telefono una griglia 2 × 2 a colonne uguali.
    const b = await Promise.all([0, 1, 2, 3].map(async (i) => (await figures.locator("> div").nth(i).boundingBox())!));
    expect(Math.round(b[0].y)).toBe(Math.round(b[1].y));
    expect(Math.round(b[2].y)).toBe(Math.round(b[3].y));
    expect(Math.round(b[0].x)).toBe(Math.round(b[2].x));
    expect(Math.round(b[1].x)).toBe(Math.round(b[3].x));
    expect(Math.round(b[0].width)).toBe(Math.round(b[1].width));
  }
  // Le cifre stanno sopra il grafico.
  const chart = (await page.getByRole("heading", { name: "Carico e forma" }).boundingBox())!;
  expect((await figures.boundingBox())!.y).toBeLessThan(chart.y);
  // La sidebar usa la stessa forma.
  const menu = page.getByRole("button", { name: "Apri la barra laterale" });
  await appReady(page);
  if (await menu.isVisible().catch(() => false)) await menu.click();
  await expect(page.locator(".athlete-list")).toContainText("TSB −4");
});

test("Panoramica senza carico né sedute nella settimana: nessuna cifra (ADR 0057)", async ({ page }) => {
  const state = createState();
  state.tables.workouts = state.tables.workouts.filter((w) => String(w.planned_date) > "2026-10-11");
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/panoramica`);
  await expect(page.getByRole("heading", { name: "Carico e forma" })).toBeVisible();
  await expect(page.locator(".overview-figures")).toHaveCount(0);
});

test("una bozza mai salvata mostra la nuvola barrata", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto("./#/atleta/nuovo");
  const status = page.locator(".page-header .save-status");
  await expect(status.locator(".save-icon")).toBeVisible();
  await expect(status).toHaveClass(/draft/);
  await expect(status).toContainText("Bozza non ancora salvata");
  await openSection(page, "Identità");
  await page.getByLabel("Nome", { exact: true }).fill("Luca");
  await expect(status).toHaveClass(/unsaved/);
  await expect(status.locator(".save-icon")).toBeVisible();
});

test("editor della struttura: etichette visibili dei campi e intervallo di zone solo su richiesta (UX-25)", async ({ page }, info) => {
  const state = createState();
  const run = state.tables.workouts.find((w) => w.title === "Corsa rigenerativa") as Record<string, unknown>;
  run.structure = { version: 2, steps: [
    { kind: "step", role: "warmup", duration: { type: "time", seconds: 600 }, target: { zone: 1 } },
    { kind: "step", role: "steady", duration: { type: "time", seconds: 1200 }, target: { zone: 2, zone_to: 3 } }
  ] };
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano?seduta=${run.id}`);
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("button", { name: "Modifica" }).click();
  const rows = drawer.locator(".step-row");
  await expect(rows).toHaveCount(2);
  // Etichette sul primo step; sugli altri solo su telefono.
  for (const label of ["Tipo", "Durata", "Zona", "Indicazione"]) await expect(rows.nth(0).locator(".step-label", { hasText: label })).toBeVisible();
  if (info.project.name === "mobile") await expect(rows.nth(1).locator(".step-label", { hasText: "Tipo" })).toBeVisible();
  else await expect(rows.nth(1).locator(".step-label", { hasText: "Tipo" })).toBeHidden();
  // L'intervallo si vede solo dove c'e': «Z2 fino a Z3».
  await expect(rows.nth(0).getByRole("combobox", { name: "Fino alla zona" })).toHaveCount(0);
  await expect(rows.nth(1).getByRole("combobox", { name: "Fino alla zona" })).toHaveValue("3");
  await expect(rows.nth(1)).toContainText("fino a");
  // «Intervallo» aggiunge il limite superiore alla zona successiva; «nessun intervallo» lo toglie.
  await rows.nth(0).getByRole("button", { name: /^Intervallo di zone/ }).click();
  const to = rows.nth(0).getByRole("combobox", { name: "Fino alla zona" });
  await expect(to).toHaveValue("2");
  await to.selectOption({ label: "nessun intervallo" });
  await expect(rows.nth(0).getByRole("combobox", { name: "Fino alla zona" })).toHaveCount(0);
  await expect(rows.nth(0).getByRole("button", { name: /^Intervallo di zone/ })).toBeVisible();
});

test("Impostazioni: solo la nuvola del salvataggio, colorata per stato, salvata o con modifiche", async ({ page }, info) => {
  await installMockBackend(page, createState());
  if (info.project.name === "mobile") await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("./#/impostazioni");
  const status = page.locator(".page-header .save-status");
  await expect(status.locator(".save-icon")).toBeVisible();
  await expect(status).toHaveClass(/\bsaved\b/);
  await expect(status).toContainText("Impostazioni salvate");
  // Solo la nuvola: nessun testo visibile, il colore cambia con lo stato.
  expect((await status.boundingBox())!.width).toBeLessThanOrEqual(24);
  const colour = () => status.evaluate((el) => getComputedStyle(el).color);
  const savedColour = await colour();
  await openSection(page, "Feedback settimanale");
  await page.getByLabel("Tono del feedback").fill("Tono asciutto.");
  await expect(status).toHaveClass(/unsaved/);
  await expect(status.locator(".save-icon")).toBeVisible();
  expect(await colour()).not.toBe(savedColour);
  await expect(status).toContainText("Modifiche non salvate");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("toast informativo: resta con il puntatore o il focus sopra e si chiude anche da tastiera (A-08, D-02)", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto(`./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-12`);
  const toast = page.locator(".toast");
  await page.locator(".w-row", { hasText: "VO2max" }).getByRole("button", { name: "Approva" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Seduta approvata." })).toBeVisible();

  // Con il puntatore sopra il toast non sparisce, oltre la sua durata (4 s + 60 ms per carattere).
  await toast.hover();
  await page.waitForTimeout(6500);
  await expect(toast).toHaveClass(/show/);
  // Tolto il puntatore riparte il tempo che restava (almeno 2 s), poi sparisce.
  await page.mouse.move(5, 5);
  await expect(toast).toHaveClass(/show/);
  await expect(toast).not.toHaveClass(/show/, { timeout: 7000 });

  // Il pulsante di chiusura c'e' anche per i messaggi informativi; con il focus sopra il toast resta.
  await page.getByRole("button", { name: /Apri Corsa rigenerativa/ }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("button", { name: "Modifica" }).click();
  await drawer.getByLabel("Obiettivo della seduta").fill("Recupero attivo");
  await drawer.getByRole("button", { name: "Salva modifiche" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Modifiche salvate" })).toBeVisible();
  const close = toast.getByRole("button", { name: "Chiudi messaggio" });
  await close.focus();
  await page.waitForTimeout(7000);
  await expect(toast).toHaveClass(/show/);
  await page.keyboard.press("Enter");
  await expect(toast).not.toHaveClass(/show/);
});

test("il focus da tastiera non finisce sotto l'intestazione fissa (A-03, WCAG 2.4.11)", async ({ page }) => {
  await installMockBackend(page, createState());
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 640, height: 400 }]) {
    await page.setViewportSize(size);
    await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);
    await page.locator(".section-toggle").first().waitFor();
    await page.evaluate(() => document.querySelectorAll<HTMLButtonElement>(".section-toggle[aria-expanded=false]").forEach((b) => b.click()));
    await expect(page.locator(".section-toggle[aria-expanded=false]")).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.locator("textarea[aria-label='Note libere']").focus();
    const covered: string[] = [];
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press("Shift+Tab");
      const hit = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        const header = document.querySelector(".page-header");
        if (!el || !header || el.closest(".page-header") || el.closest("#athlete-sidebar")) return null;
        const r = el.getBoundingClientRect();
        return r.top < header.getBoundingClientRect().bottom - 1 ? `${el.tagName} ${Math.round(r.top)}` : null;
      });
      if (hit) covered.push(hit);
    }
    expect(covered, `${size.width}×${size.height}`).toEqual([]);
  }
});

test("segnaposto «predefinito: N» leggibile e controlli nativi nel tema della pagina (A-05)", async ({ browser }) => {
  for (const scheme of ["light", "dark"] as const) {
    const context = await browser.newContext({ colorScheme: scheme, baseURL: "http://localhost:5181/PCoach/", locale: "it-IT" });
    const page = await context.newPage();
    await installMockBackend(page, createState());
    await page.goto(`./#/atleta/${ATHLETE_ID}/profilo?sezione=sec-metodologia`);
    const input = page.locator("input[placeholder^='predefinito']").first();
    await expect(input).toBeVisible();
    const r = await input.evaluate((el) => {
      const rgb = (c: string) => (c.match(/[\d.]+/g) || []).map(Number);
      const lum = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
      const ph = getComputedStyle(el, "::placeholder");
      const fg = rgb(ph.color), bg = rgb(getComputedStyle(el).backgroundColor);
      const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
      return { ratio: (a + 0.05) / (b + 0.05), opacity: ph.opacity, scheme: getComputedStyle(document.documentElement).colorScheme };
    });
    expect(r.ratio, `segnaposto, tema ${scheme}`).toBeGreaterThanOrEqual(4.5);
    expect(r.opacity).toBe("1");
    expect(r.scheme).toBe(scheme);
    await context.close();
  }
});

/** Salti di livello fra titoli visibili consecutivi (h1 → h3, h2 → h4…). */
async function headingSkips(page: import("@playwright/test").Page): Promise<string[]> {
  return page.evaluate(() => {
    const levels = [...document.querySelectorAll("h1, h2, h3, h4, h5")]
      .filter((h) => (h as HTMLElement).offsetParent !== null || getComputedStyle(h).position === "fixed")
      .map((h) => ({ level: Number(h.tagName[1]), text: (h.textContent || "").trim().slice(0, 30) }));
    return levels.flatMap((h, i) => (i && h.level > levels[i - 1].level + 1 ? [`h${levels[i - 1].level} → h${h.level} «${h.text}»`] : []));
  });
}

test("titoli senza salti di livello e titolo della pagina che dice dove si è (A-10, A-11)", async ({ page }) => {
  const state = createState();
  await installMockBackend(page, state);
  const seduta = String(state.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!.id);
  const pages: [string, string, (() => Promise<void>)?][] = [
    ["./#/", "Da fare – PCoach"],
    ["./#/impostazioni", "Impostazioni – PCoach", async () => { await page.evaluate(() => document.querySelectorAll<HTMLButtonElement>(".section-toggle[aria-expanded=false]").forEach((b) => b.click())); }],
    [`./#/atleta/${ATHLETE_ID}/panoramica`, "Panoramica – Giulia Ferri – PCoach"],
    [`./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-12`, "Piano – Giulia Ferri – PCoach", async () => { await page.getByRole("button", { name: "Storico" }).click(); }],
    [`./#/atleta/${ATHLETE_ID}/profilo`, "Profilo – Giulia Ferri – PCoach", async () => { await page.evaluate(() => document.querySelectorAll<HTMLButtonElement>(".section-toggle[aria-expanded=false]").forEach((b) => b.click())); }],
    [`./#/atleta/${ATHLETE_ID}/anomalie`, "Anomalie – Giulia Ferri – PCoach"],
    [`./#/atleta/${ATHLETE_ID}/piano?seduta=${seduta}`, "Piano – Giulia Ferri – PCoach"],
    [`./#/atleta/${ATHLETE_ID}/piano?dialogo=ripianifica`, "Piano – Giulia Ferri – PCoach"],
    [`./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-12&dialogo=sincronizza`, "Piano – Giulia Ferri – PCoach"],
    ["./#/atleta/nuovo", "Nuovo atleta – PCoach"]
  ];
  for (const [url, title, prep] of pages) {
    await page.goto(url);
    await expect(page.locator("h1").first()).toBeVisible();
    await page.waitForTimeout(400);
    if (prep) { await prep(); await page.waitForTimeout(200); }
    expect(await headingSkips(page), url).toEqual([]);
    await expect(page, url).toHaveTitle(title);
  }
});

test("grafico del carico: nessuna tabella dei valori sotto la legenda (decisione del coach)", async ({ page }) => {
  const state = createState();
  (state.tables.athletes[0].data as { training_status: { load_metrics_log: unknown[] } }).training_status.load_metrics_log = [
    { date: "2026-10-09", ctl: 41, atl: 43, tsb: -2, workouts_count: 0 },
    { date: "2026-10-10", ctl: 42, atl: 40, tsb: 2, workouts_count: 1 }
  ];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/panoramica`);
  await expect(page.locator(".load-chart")).toBeVisible();
  await expect(page.locator(".chart-legend")).toBeVisible();
  await expect(page.getByText("Valori giorno per giorno")).toHaveCount(0);
  await expect(page.locator(".chart-wrap table")).toHaveCount(0);
});

test("grafico del carico: ultimi 90 giorni, asse stretto sui valori, date sotto il grafico (ADR 0055)", async ({ page }) => {
  const state = createState();
  // 200 giorni di log: il grafico mostra solo gli ultimi 90.
  (state.tables.athletes[0].data as { training_status: { load_metrics_log: unknown[] } }).training_status.load_metrics_log =
    Array.from({ length: 200 }, (_, i) => {
      const date = new Date(Date.UTC(2026, 2, 25 + i)).toISOString().slice(0, 10);
      return { date, ctl: 40 + (i % 20), atl: 45 + (i % 15), tsb: -20 + (i % 18), workouts_count: i % 2 };
    });
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/panoramica`);
  const chart = page.locator(".chart-wrap");
  await expect(chart.locator(".load-chart")).toBeVisible();
  await expect(chart.locator(".chart-date").first()).toHaveText("13 lug 2026");
  await expect(chart.locator(".chart-date").last()).toHaveText("10 ott 2026");
  // Valori fra −20 e 59: l'asse va da −20 a 60, non da −50 a 100.
  await expect(chart.locator(".chart-tick")).toHaveText(["-20", "0", "20", "40", "60"]);
  // Le date stanno sotto il grafico, a ogni larghezza: non coprono la striscia degli allenamenti.
  const svg = (await chart.locator(".load-chart").boundingBox())!;
  const dates = (await chart.locator(".chart-dates").boundingBox())!;
  expect(dates.y).toBeGreaterThanOrEqual(svg.y + svg.height - 0.5);
});

test("grafico del carico: oggi, se il log è fermo da giorni, e le gare del periodo (ADR 0055)", async ({ page }) => {
  const state = createState();
  const data = state.tables.athletes[0].data as { training_status: { load_metrics_log: unknown[] }; goals: { target_events: unknown[] } };
  // Log fermo all'8 ottobre (oggi è il 10), una gara passata nel periodo e una futura.
  data.training_status.load_metrics_log = Array.from({ length: 60 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 7, 10 + i)).toISOString().slice(0, 10), ctl: 40, atl: 42, tsb: -2, workouts_count: 1
  }));
  data.goals.target_events = [
    { name: "Mezza di Bergamo", date: "2026-09-20", priority: "B" },
    { name: "Maratona di Firenze", date: "2026-11-29", priority: "A" }
  ];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/panoramica`);
  const chart = page.locator(".chart-wrap");
  await expect(chart.locator(".load-chart")).toBeVisible();
  await expect(chart.locator(".chart-today")).toHaveCount(1);
  await expect(chart.locator(".chart-race")).toHaveCount(1);
  await expect(chart.locator(".chart-date").last()).toHaveText("10 ott 2026");
  await expect(chart.locator(".chart-legend")).toContainText("Gara");
  await expect(chart.locator(".chart-legend")).toContainText("Oggi");
  await expect(chart.locator(".load-chart")).toHaveAttribute("aria-label", /Nessun dato dopo l?\S* 8 ott 2026\. Gare: Mezza di Bergamo il 20 set 2026\./);
  // La gara è al suo giorno: 41 giorni dopo l'inizio, su 61 di periodo.
  const svg = (await chart.locator(".load-chart").boundingBox())!;
  const race = (await chart.locator(".chart-race").boundingBox())!;
  const ratio = (race.x + race.width / 2 - svg.x) / svg.width;
  expect(ratio).toBeCloseTo((34 + (41 / 61) * 558) / 600, 2);
});

test("grafico del carico: con il log aggiornato non c'è la linea di oggi", async ({ page }) => {
  const state = createState();
  (state.tables.athletes[0].data as { training_status: { load_metrics_log: unknown[] } }).training_status.load_metrics_log = [
    { date: "2026-10-09", ctl: 41, atl: 43, tsb: -2, workouts_count: 0 },
    { date: "2026-10-10", ctl: 42, atl: 40, tsb: 2, workouts_count: 1 }
  ];
  await installMockBackend(page, state);
  await page.goto(`./#/atleta/${ATHLETE_ID}/panoramica`);
  await expect(page.locator(".load-chart")).toBeVisible();
  await expect(page.locator(".chart-today")).toHaveCount(0);
  await expect(page.locator(".chart-race")).toHaveCount(0);
  await expect(page.locator(".chart-legend")).not.toContainText("Oggi");
});

// Viste della scheda stabili (ADR 0053): cambiando tab titolo, tab, nuvola e inizio del contenuto restano fermi.
async function measureView(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const box = (el: Element) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width) }; };
    const panel = [...document.querySelectorAll<HTMLElement>('[role="tabpanel"]')].find((p) => p.offsetParent !== null)!;
    const first = [...panel.children].find((c) => (c as HTMLElement).offsetParent !== null)!;
    const cs = getComputedStyle(first);
    return {
      h1: box(document.querySelector(".page-header h1")!),
      tablist: box(document.querySelector('[role="tablist"]')!),
      tabs: [...document.querySelectorAll('[role="tab"]')].map(box),
      cloud: box(document.querySelector(".page-header .save-status")!),
      // Inizio del contenuto: sotto il margine interno del pannello e del suo primo figlio.
      contentTop: Math.round(first.getBoundingClientRect().top + parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth) - panel.getBoundingClientRect().top)
    };
  });
}

test("cambiare tab non sposta titolo, tab, nuvola e inizio della vista (ADR 0053)", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto(`./#/atleta/${ATHLETE_ID}/panoramica`);
  await expect(page.getByRole("heading", { name: "Carico e forma" })).toBeVisible();
  const base = await measureView(page);
  expect(base.contentTop).toBe(24);
  for (const tab of ["Piano", "Feedback", "Profilo", "Anomalie", "Panoramica"]) {
    await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
    await expect(page.getByRole("tab", { name: new RegExp(`^${tab}`) })).toHaveAttribute("aria-selected", "true");
    const now = await measureView(page);
    expect(now.h1, tab).toEqual(base.h1);
    expect(now.tablist, tab).toEqual(base.tablist);
    expect(now.tabs, tab).toEqual(base.tabs);
    expect(now.cloud, tab).toEqual(base.cloud);
    expect(now.contentTop, tab).toBe(24);
  }
  // Con una modifica al Profilo in sospeso «Salva il profilo» compare nelle altre viste, alla sinistra della nuvola, che non si sposta.
  await page.getByRole("tab", { name: "Profilo" }).click();
  await openSection(page, "Note libere");
  await page.locator("#sec-note textarea").fill("Nota di prova");
  const cloud = (await measureView(page)).cloud;
  await page.getByRole("tab", { name: "Panoramica" }).click();
  await expect(page.getByRole("button", { name: "Salva il profilo" })).toBeVisible();
  expect((await measureView(page)).cloud).toEqual(cloud);
});

test("«Salva» solo con modifiche, anche nel Profilo e nelle Impostazioni; icone della guida piccole (ADR 0060)", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);
  await expect(page.getByRole("heading", { name: "Giulia Ferri", level: 1 })).toBeVisible();
  const save = page.locator(".page-header").getByRole("button", { name: "Salva", exact: true });
  await expect(save).toHaveCount(0);
  const header = (await page.locator(".page-header").boundingBox())!;
  await openSection(page, "Note libere");
  await page.locator("#sec-note textarea").fill("Nota di prova");
  await expect(save).toBeVisible();
  // L'intestazione non cambia altezza quando «Salva» compare.
  expect((await page.locator(".page-header").boundingBox())!.height).toBeCloseTo(header.height, 0);
  // Le icone della guida sono a 16px.
  const icon = page.getByRole("button", { name: "Guida: Note libere" }).locator("svg");
  expect((await icon.boundingBox())!.width).toBeLessThanOrEqual(16);

  await page.goto("./#/impostazioni");
  await page.getByRole("alertdialog").getByRole("button", { name: /Esci senza salvare/ }).click().catch(() => undefined);
  await expect(page.getByRole("heading", { name: "Impostazioni", level: 1 })).toBeVisible();
  await expect(page.locator(".page-header").getByRole("button", { name: "Salva", exact: true })).toHaveCount(0);
});

test("cambiare tab in fondo a una vista lunga riporta le tab sotto l'intestazione (ADR 0053)", async ({ page }) => {
  await installMockBackend(page, createState());
  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);
  for (const title of ["Identità", "Discipline", "Soglie e zone", "Obiettivi", "Vincoli e disponibilità", "Metodologia"]) await openSection(page, title);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
  // Il Piano e' piu' lungo della finestra: senza il ritorno le tab resterebbero sopra, fuori vista.
  await page.getByRole("tab", { name: "Piano" }).click();
  await expect(page.locator(".plan-toolbar")).toBeVisible();
  const header = (await page.locator(".page-header").boundingBox())!;
  const tabs = (await page.getByRole("tablist", { name: "Sezioni della scheda" }).boundingBox())!;
  // Le tab sono visibili, sotto l'intestazione sticky e dentro la finestra.
  expect(tabs.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
  expect(tabs.y + tabs.height).toBeLessThanOrEqual(page.viewportSize()!.height);
});

test("icone Info: a destra, a filo della colonna e centrate sul titolo; il riepilogo apre la sezione, guida a punti (ADR 0064, 0065)", async ({ page }) => {
  await installMockBackend(page, createState());
  const offsets = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("button[aria-label^='Guida: ']")].filter((b) => b.offsetParent).map((b) => {
    const icon = b.querySelector("svg")!.getBoundingClientRect();
    const head = b.closest(".section-head")!;
    const title = (head.querySelector(".section-name") ?? head.querySelector("h2"))!.getBoundingClientRect();
    return { dy: Math.abs(icon.top + icon.height / 2 - (title.top + title.height / 2)), right: Math.abs(head.getBoundingClientRect().right - icon.right) };
  }));
  for (const [url, n] of [[`./#/atleta/${ATHLETE_ID}/profilo`, 9], ["./#/impostazioni", 5], [`./#/atleta/${ATHLETE_ID}/feedback`, 1]] as const) {
    await page.goto(url);
    await expect.poll(async () => (await offsets()).length).toBe(n);
    for (const o of await offsets()) {
      expect(o.dy).toBeLessThanOrEqual(1);
      expect(o.right).toBeLessThanOrEqual(2);
    }
  }
  await page.goto(`./#/atleta/${ATHLETE_ID}/profilo`);
  const toggle = page.locator("#sec-obiettivi .section-toggle");
  const summary = (await page.locator("#sec-obiettivi .section-summary").boundingBox())!;
  await page.mouse.click(summary.x + 40, summary.y + summary.height / 2);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  // L'icona apre la guida, non chiude la sezione.
  await page.getByRole("button", { name: "Guida: Obiettivi" }).click();
  const guide = page.getByRole("dialog", { name: "Guida: Obiettivi" });
  await expect(guide.getByRole("heading", { level: 3 })).toHaveText(["Periodizzazione", "Eventi target e tapering"]);
  await expect(guide.getByRole("listitem").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
});
