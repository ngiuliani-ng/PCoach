// Comportamenti che valgono in tutta l'app: dalla Squadra al punto esatto, Impostazioni avanzate, messaggi a comparsa,
// tastiera, titoli, e il grafico del carico quando i dati sono fermi. Oggi è sabato 10 ottobre 2026.
import { expect, test, type Page } from "@playwright/test";
import { PCOACH_VERSION } from "../../supabase/functions/_shared/version.ts";
import { ATHLETE_ID, createState, installMockBackend, type MockState } from "./mockBackend";

test.describe.configure({ mode: "parallel" });
type Any = Record<string, any>;
const A = `./#/atleta/${ATHLETE_ID}`;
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
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;
const save = (page: Page) => page.getByRole("button", { name: "Salva", exact: true });
const side = (page: Page) => page.locator(".nx-week-side");
const toast = (page: Page, text: string) => page.locator(".toast").getByText(text);
/** La prima cosa da fare di Giulia, nella Squadra. */
const first = (page: Page) => page.locator(".nx-squad tbody tr").filter({ hasText: "Giulia Ferri" }).locator(".nx-first");

// ---------- Dalla Squadra ----------
test("Squadra: il pulsante apre il riepilogo della settimana giusta, e dopo l'invio la cosa da fare sparisce", async ({ page }) => {
  const s = await start(page, "./#/", (x) => { x.tables.weekly_reviews = []; });
  const ids = s.tables.workouts.filter((w) => w.title !== "Lungo").map((w) => w.id).sort();
  await expect(first(page)).toHaveText("3 da inviare");
  await page.getByRole("link", { name: "Giulia: invia le sedute" }).click();
  await expect(page).toHaveURL(/piano\?settimana=2026-10-12&dialogo=sincronizza/);
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".nx-lines > li")).toHaveCount(4);
  expect(s.applyCalls).toEqual([]);
  // Il riepilogo ignora un doppio tocco sul pulsante che lo apre.
  await page.evaluate(() => new Promise((r) => setTimeout(r, 450)));
  await dialog.getByRole("button", { name: "Conferma e invia" }).click();
  await expect(dialog.getByRole("heading", { level: 2 })).toHaveText("4 inviate");
  expect(s.applyCalls.map((c) => c.workout_id).sort()).toEqual(ids);
  await dialog.getByRole("button", { name: "Chiudi" }).last().click();
  await page.getByRole("link", { name: "Squadra", exact: true }).filter({ visible: true }).first().click();
  await expect(page.getByText("Niente da fare")).toBeVisible();
  await expect(first(page)).toHaveCount(0);
});

test("Squadra: gare cambiate e piano finito aprono la pagina giusta, senza chiedere niente a Claude", async ({ page }) => {
  const s = await start(page, "./#/", (x) => {
    x.tables.weekly_reviews = [];
    // Resta solo una seduta già sul calendario: niente da inviare.
    x.tables.workouts = x.tables.workouts.filter((w) => w.title === "Lungo");
    Object.assign(x.tables.training_plans[0], { end_date: "2026-10-25", weeks_meta: [{ week_start: "2026-10-12", label: "", is_deload: false, phase: "carico 1 di 3" }, { week_start: "2026-10-19", label: "", is_deload: false, phase: "carico 2 di 3" }] });
    data(x).goals.target_events = [{ name: "10 km del parco", date: "2026-10-25", discipline: "running", priority: "A" }];
  });
  await expect(first(page)).toHaveText("Gare cambiate");
  await page.getByRole("link", { name: "Giulia: ripianifica" }).click();
  await expect(page).toHaveURL(/dialogo=ripianifica&da=2026-10-12/);
  await expect(page.getByRole("heading", { level: 2, name: "Ripianifica" })).toBeVisible();
  const why = page.locator(".nx-alert").filter({ hasText: "Gare cambiate" });
  await expect(why).toContainText("«10 km del parco», 25 ott: la settimana del 12 ott diventa tapering, la settimana del 19 ott diventa di gara.");

  s.tables.training_plans[0].end_date = "2026-10-09";
  await page.getByRole("link", { name: "Squadra", exact: true }).filter({ visible: true }).first().click();
  await expect(first(page)).toHaveText("Piano da fare");
  await page.getByRole("link", { name: "Giulia: prosegui il piano" }).click();
  await expect(page).toHaveURL(/dialogo=prosegui/);
  await expect(page.getByRole("heading", { level: 2, name: "Prosegui il piano" })).toBeVisible();
  expect(s.tables.plan_generations).toHaveLength(0);
});

test("forma ferma da settimane: Squadra e pagina dell'atleta dicono di quando è", async ({ page }) => {
  await start(page, "./#/", (x) => {
    data(x).training_status.load_metrics_log = [{ date: "2026-09-19", ctl: 50, atl: 48, tsb: 2 }, { date: "2026-09-20", ctl: 50, atl: 60, tsb: -10 }];
  });
  await expect(page.locator(".nx-squad .c-form.old")).toHaveText(/^\s*−10\s*20 set\s*$/);
  await page.locator(".nx-squad").getByRole("link", { name: "Giulia Ferri" }).first().click();
  await expect(page.locator(".nx-now")).toContainText(/forma −10 al 20 set/);
});

// ---------- Impostazioni ----------
test("Impostazioni, «Svolta o no»: rimettere i predefiniti c'è solo se serve, e da salvati non chiede niente", async ({ page }) => {
  const s = await start(page, `${S}?parte=conti`);
  const from = page.getByLabel("Svolta da");
  const reset = page.getByRole("button", { name: "Rimetti i predefiniti" });
  await expect(from).toHaveValue("80");
  await expect(reset).toHaveCount(0);
  await from.fill("75");
  await expect(side(page).getByText("predefinito 80")).toBeVisible();
  await save(page).click();
  await expect(toast(page, "Impostazioni salvate.")).toBeVisible();
  expect(settings(s).feedback_params.completed_min_pct).toBe(75);

  await reset.click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(from).toHaveValue("80");
  await expect(reset).toHaveCount(0);
  // Rimessi, sono ancora da salvare.
  expect(settings(s).feedback_params.completed_min_pct).toBe(75);
  await save(page).click();
  await expect.poll(() => settings(s).feedback_params.completed_min_pct).toBe(80);
});

test("Impostazioni, «Minuti e carico»: un valore fuori posto non si salva e si vede quale, corretto sì", async ({ page }) => {
  const s = await start(page, `${S}?parte=minuti`);
  const before = JSON.stringify(settings(s));
  const taper = page.getByLabel("Calo nel tapering");
  await expect(taper).toHaveValue("45");
  await taper.fill("95");
  await expect(taper).toHaveAttribute("aria-invalid", "true");
  await expect(side(page).getByText("Valore tra 0 e 80.")).toBeVisible();
  await save(page).click();
  await expect(toast(page, "Correggi i valori di «Minuti e carico» prima di salvare.")).toBeVisible();
  await expect(taper).toBeFocused();
  expect(JSON.stringify(settings(s))).toBe(before);

  await taper.fill("40");
  await expect(taper).toHaveAttribute("aria-invalid", "false");
  await save(page).click();
  await expect(toast(page, "Impostazioni salvate.")).toBeVisible();
  expect(settings(s).load_rules).toMatchObject({ taper_pct: 40, race_pct: 55, light_pct: 25 });
  await page.getByRole("button", { name: "Rimetti i predefiniti" }).click();
  await expect(taper).toHaveValue("45");
});

test("Impostazioni, «Versione»: app, build e server, senza la chiave", async ({ page }) => {
  await start(page, `${S}?parte=versione`);
  const rows = side(page).locator(".nx-older li");
  await expect(rows.filter({ hasText: /^PCoach/ })).toContainText(/\d+\.\d+\.\d+/);
  await expect(rows.filter({ hasText: /^Build/ })).toBeVisible();
  await expect(rows.filter({ hasText: /^Server/ })).toContainText(PCOACH_VERSION);
  await expect(page.locator("body")).not.toContainText("e2e-anon-key");
});

// ---------- Scheda e seduta ----------
test("Scheda: si aggiungono solo gli sport che mancano, e gli altri restano com'erano", async ({ page }) => {
  const s = await start(page, `${A}/profilo?parte=discipline`);
  const before = JSON.parse(JSON.stringify(data(s).disciplines));
  const sports = side(page).locator("h3.nx-sport");
  const add = side(page).locator(".nx-command-row .nx-button");
  await expect(sports).toHaveText(["Corsa", "Bici"]);
  await expect(add).toHaveText(["Nuoto", "Palestra"]);
  await add.filter({ hasText: "Nuoto" }).click();
  await expect(sports).toHaveText(["Corsa", "Bici", "Nuoto"]);
  await expect(add).toHaveText(["Palestra"]);
  await save(page).click();
  await expect(toast(page, "Scheda salvata.")).toBeVisible();
  expect(data(s).disciplines).toEqual([...before, expect.objectContaining({ sport: "swimming" })]);
});

test("modifica della seduta: «Più zone» aggiunge la zona dopo, e toglierlo torna a una sola", async ({ page }) => {
  const s = await start(page, A, (x) => {
    x.tables.workouts.find((w) => w.title === "Corsa rigenerativa")!.structure = { version: 2, steps: [
      { kind: "step", role: "warmup", duration: { type: "time", seconds: 600 }, target: { zone: 1 } },
      { kind: "step", role: "steady", duration: { type: "time", seconds: 1200 }, target: { zone: 2, zone_to: 3 } }
    ] };
  });
  const run = s.tables.workouts.find((w) => w.title === "Corsa rigenerativa")!;
  await page.goto(`${A}/piano?settimana=2026-10-12&seduta=${run.id}`);
  await page.getByRole("button", { name: "Modifica la seduta" }).click();
  const pressed = page.getByRole("group", { name: "Zona" }).locator("[aria-pressed=true]");
  const more = page.getByRole("checkbox", { name: "Più zone" });
  // Un intervallo che c'è già si vede; dove non c'è resta una zona sola finché non lo si chiede.
  await page.locator('[data-block="1"]').click();
  await expect(more).toBeChecked();
  await expect(pressed).toHaveText(["Z2", "Z3"]);
  await page.locator('[data-block="0"]').click();
  await expect(more).not.toBeChecked();
  await expect(pressed).toHaveText(["Z1"]);
  await more.check();
  await expect(pressed).toHaveText(["Z1", "Z2"]);
  const targets = () => (run.structure as Any).steps.map((x: Any) => x.target);
  await expect.poll(targets).toEqual([{ zone: 1, zone_to: 2 }, { zone: 2, zone_to: 3 }]);
  await more.uncheck();
  await expect(pressed).toHaveText(["Z1"]);
  await expect.poll(targets).toEqual([{ zone: 1 }, { zone: 2, zone_to: 3 }]);
});

// ---------- Messaggi a comparsa ----------
test("sul tablet un messaggio non copre le voci in basso", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1100 });
  await start(page, `${A}/profilo?parte=dati`);
  await page.getByLabel("Peso").fill("57");
  await save(page).click();
  await expect(page.locator(".toast")).toHaveClass(/show/);
  await page.waitForTimeout(400);
  const [message, nav] = [(await page.locator(".toast").boundingBox())!, (await page.locator(".nx-nav").boundingBox())!];
  expect(message.y + message.height).toBeLessThan(nav.y);
});

test("un messaggio resta finché ci si sta sopra, con il puntatore o con il fuoco, e si chiude da tastiera", async ({ page }) => {
  test.setTimeout(60_000);
  await start(page, `${A}/profilo?parte=dati`);
  const box = page.locator(".toast");
  const change = async (weight: string) => {
    await page.getByLabel("Peso").fill(weight);
    await save(page).click();
    await expect(page.getByRole("status").filter({ hasText: "Scheda salvata." })).toBeVisible();
  };
  await change("57");
  // Dura 4 s, più 60 ms per carattere: con il puntatore sopra non sparisce.
  await box.hover();
  await page.waitForTimeout(6500);
  await expect(box).toHaveClass(/show/);
  // Via il puntatore riparte il tempo che restava, poi sparisce.
  await page.mouse.move(5, 5);
  await expect(box).toHaveClass(/show/);
  await expect(box).not.toHaveClass(/show/, { timeout: 7000 });

  await change("56");
  await box.getByRole("button", { name: "Chiudi messaggio" }).focus();
  await page.waitForTimeout(6500);
  await expect(box).toHaveClass(/show/);
  await page.keyboard.press("Enter");
  await expect(box).not.toHaveClass(/show/);
});

// ---------- Tastiera e titoli ----------
/** Scorre la pagina con Tab, in un verso, e dice che cosa finisce sotto ciò che sta fermo: testata, pulsanti in basso, voci. */
async function hiddenByBars(page: Page, key: "Tab" | "Shift+Tab"): Promise<{ hidden: string[]; seen: number }> {
  const hidden: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press(key);
    const at = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || !el.closest("main")) return null;
      const r = el.getBoundingClientRect();
      const fixed = [...document.querySelectorAll<HTMLElement>(".nx-top, .nx-bar, .nx-nav")].filter((b) => b.offsetHeight && ["fixed", "sticky"].includes(getComputedStyle(b).position)).map((b) => b.getBoundingClientRect());
      const top = Math.max(0, ...fixed.filter((b) => b.top < innerHeight / 2).map((b) => b.bottom));
      const bottom = Math.min(innerHeight, ...fixed.filter((b) => b.top >= innerHeight / 2).map((b) => b.top));
      // Un campo più alto dello spazio che resta non può starci tutto.
      const bad = r.top < top - 1 || (r.bottom > bottom + 1 && r.height < bottom - top);
      const name = `${el.tagName} ${el.getAttribute("aria-label") || el.id || el.textContent?.trim().slice(0, 30)}`;
      return { name, bad: bad ? `${name}: ${Math.round(r.top)}–${Math.round(r.bottom)}, liberi ${Math.round(top)}–${Math.round(bottom)}` : "" };
    });
    if (!at) continue;
    seen.add(at.name);
    if (at.bad) hidden.push(at.bad);
  }
  return { hidden, seen: seen.size };
}

test("da tastiera ciò che ha il fuoco non finisce sotto la testata o i pulsanti fissi", async ({ page }) => {
  test.setTimeout(90_000);
  const sizes = isPhone(page) ? [{ width: 390, height: 844 }, { width: 320, height: 568 }] : [{ width: 1440, height: 900 }, { width: 640, height: 400 }, { width: 800, height: 400 }];
  await start(page, `${S}?parte=conti`);
  for (const size of sizes) {
    await page.setViewportSize(size);
    for (const [url, ready] of [[`${S}?parte=conti`, "Svolta da"], [`${A}/profilo?parte=giorni`, "Domenica, minuti al massimo"], [`${A}/piano?settimana=2026-10-12`, ""]]) {
      await page.goto(url);
      await expect(ready ? page.getByLabel(ready) : page.locator(".nx-row").first()).toBeVisible();
      for (const key of ["Tab", "Shift+Tab"] as const) {
        const { hidden, seen } = await hiddenByBars(page, key);
        expect(hidden, `${size.width}×${size.height}, ${url}, ${key}`).toEqual([]);
        expect(seen, `${size.width}×${size.height}, ${url}, ${key}: quanti elementi`).toBeGreaterThan(5);
      }
    }
  }
});

/** Salti di livello fra titoli visibili consecutivi (h1 → h3, h2 → h4…). */
const headingSkips = (page: Page) => page.evaluate(() => {
  const levels = [...document.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5")]
    .filter((h) => h.offsetParent !== null || getComputedStyle(h).position === "fixed")
    .map((h) => ({ level: Number(h.tagName[1]), text: (h.textContent || "").trim().slice(0, 30) }));
  return [...(levels[0]?.level === 1 ? [] : ["il primo titolo non è un h1"]), ...levels.flatMap((h, i) => (i && h.level > levels[i - 1].level + 1 ? [`h${levels[i - 1].level} → h${h.level} «${h.text}»`] : []))];
});

test("ogni pagina dice dove si è, e i titoli non saltano un livello", async ({ page }) => {
  test.setTimeout(90_000);
  const s = await start(page, "./#/");
  const vo2 = s.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!.id;
  const giulia = (name: string) => `${name} – Giulia Ferri – PCoach`;
  // Indirizzo, titolo della finestra, e che cosa si aspetta prima di guardare i titoli.
  const pages: [string, string, string][] = [
    ["./#/", "Squadra – PCoach", ".nx-squad tbody tr"],
    [S, "Impostazioni – PCoach", ".nx-facts"],
    ...["claude", "feedback", "metodologia", "notifiche", "privacy", "minuti", "conti", "zone", "guida", "versione", "password"].map((p): [string, string, string] => [`${S}?parte=${p}`, "Impostazioni – PCoach", ".nx-week-side h2"]),
    [`${A}/panoramica`, giulia("Percorso"), ".nx-goal h2"],
    [`${A}/panoramica?vista=storico`, giulia("Storico"), ".nx-search h2"],
    [`${A}/feedback`, giulia("Feedback"), "#message-title"],
    [`${A}/piano?settimana=2026-10-12`, giulia("Settimana"), ".nx-row"],
    [`${A}/piano?settimana=2026-10-12&seduta=${vo2}`, giulia("Settimana"), ".nx-session h2"],
    [`${A}/piano?settimana=2026-10-12&seduta=${vo2}&modifica=1`, giulia("Settimana"), ".nx-editor h3"],
    [`${A}/piano?settimana=2026-10-12&dialogo=sincronizza`, giulia("Settimana"), "#review-title"],
    [`${A}/piano?dialogo=ripianifica`, giulia("Piano"), ".nx-plan h2"],
    [`${A}/piano?dialogo=prosegui`, giulia("Piano"), ".nx-plan h2"],
    ...["soglia-running", "soglia-cycling", "obiettivo", "giorni", "assenze", "sapere", "discipline", "metodologia", "dati", "intervals", "accesso", "gestione"].map((p): [string, string, string] => [`${A}/profilo?parte=${p}`, giulia("Scheda"), ".nx-week-side h2"]),
    ["./#/atleta/nuovo", "Nuovo atleta – PCoach", ".nx-week-side h2"],
    ["./#/atleta/nuovo?passo=4", "Nuovo atleta – PCoach", ".nx-week-side h2"]
  ];
  const wrong: Record<string, string[]> = {};
  for (const [url, title, ready] of pages) {
    await page.goto(url);
    await expect(page, url).toHaveTitle(title);
    await expect(page.locator(ready).first(), url).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 }), url).toHaveCount(1);
    const skips = await headingSkips(page);
    if (skips.length) wrong[url] = skips;
  }
  expect(wrong).toEqual({});
});

// ---------- Grafico del carico ----------
test("grafico del carico fermo da giorni: oggi e le gare al loro posto, e lo dice a parole", async ({ page }) => {
  await start(page, `${A}/panoramica`, (x) => {
    // Senza la chiave il carico resta quello della scheda: fino all'8 ottobre.
    delete data(x).integrations.intervals_icu_api_key;
    data(x).training_status.load_metrics_log = Array.from({ length: 60 }, (_, i) => ({ date: new Date(Date.UTC(2026, 7, 10 + i)).toISOString().slice(0, 10), ctl: 40, atl: 42, tsb: -2, workouts_count: 1 }));
    data(x).goals.target_events = [
      { name: "Mezza di Bergamo", date: "2026-09-20", discipline: "running", priority: "B" }, { name: "Maratona di Firenze", date: "2026-11-29", discipline: "running", priority: "A" },
      { name: "Corsa di primavera", date: "2027-04-11", discipline: "running", priority: "C" }
    ];
  });
  const load = page.locator(".nx-load"), chart = load.getByRole("slider");
  await expect(load.getByRole("heading")).toHaveText("Carico all'8 ott");
  await expect(load.locator("dl > div")).toHaveText([/^Fitness.*40$/s, /^Fatica.*42$/s, /^Forma.*−2$/s]);
  await expect(load.locator(".race text")).toHaveText(["A", "B"]);
  await expect(chart).toHaveAccessibleDescription("Carico dal 10 ago 2026 all'8 ott 2026. Nessun dato dopo l'8 ott 2026. Gare: Mezza di Bergamo il 20 set 2026, Maratona di Firenze il 29 nov 2026.");
  // Ogni data è al suo giorno: 41 e 61 giorni dopo l'inizio, su 111 fino alla maratona, che è il bordo destro.
  const svg = (await chart.boundingBox())!;
  const at = async (line: string) => { const b = (await load.locator(line).boundingBox())!; return b.x + b.width / 2 - svg.x; };
  const day = (n: number) => 40 + (n / 111) * (svg.width - 56);
  expect(Math.abs((await at(".race:not(.goal) path")) - day(41))).toBeLessThan(1.5);
  expect(Math.abs((await at(".today")) - day(61))).toBeLessThan(1.5);
  expect(Math.abs((await at(".race.goal path")) - day(111))).toBeLessThan(1.5);
});

test("grafico del carico: toccando un giorno cambiano i numeri in alto, e oltre oggi si torna a oggi", async ({ page }) => {
  await start(page, `${A}/panoramica`, (x) => {
    delete data(x).integrations.intervals_icu_api_key;
    data(x).training_status.load_metrics_log = Array.from({ length: 62 }, (_, i) => ({ date: new Date(Date.UTC(2026, 7, 10 + i)).toISOString().slice(0, 10), ctl: 30 + i / 2, atl: 50 - i / 2, tsb: i - 20, workouts_count: i % 3 }));
    data(x).goals.target_events = [{ name: "Mezza di Bergamo", date: "2026-09-20", discipline: "running", priority: "B" }, { name: "Dieci del Parco", date: "2026-10-31", discipline: "running", priority: "A" }];
  });
  const load = page.locator(".nx-load"), chart = load.getByRole("slider"), title = load.getByRole("heading");
  await expect(title).toHaveText("Carico oggi");
  await expect(load.locator("dd")).toHaveText(["61", "20", "+41"]);
  const svg = (await chart.boundingBox())!;
  const top = svg.y - (await load.boundingBox())!.y;
  const tap = (n: number) => chart.click({ position: { x: 40 + (n / 82) * (svg.width - 56), y: 120 } });
  await tap(41);
  await page.mouse.move(0, 0);
  await expect(title).toHaveText("Carico 20 set, Mezza di Bergamo, 2 attività");
  await expect(load.locator("dd")).toHaveText(["51", "30", "+21"]);
  // Il titolo resta su una riga: il disegno non si muove sotto il dito.
  expect((await chart.boundingBox())!.y - (await load.boundingBox())!.y).toBe(top);
  await tap(75);
  await page.mouse.move(0, 0);
  await expect(title).toHaveText("Carico oggi");
});

test("grafico del carico aggiornato e senza gare: finisce oggi, senza altro da dire", async ({ page }) => {
  await start(page, `${A}/panoramica`, (x) => {
    delete data(x).integrations.intervals_icu_api_key;
    data(x).training_status.load_metrics_log = [{ date: "2026-10-09", ctl: 41, atl: 43, tsb: -2, workouts_count: 0 }, { date: "2026-10-10", ctl: 42, atl: 40, tsb: 2, workouts_count: 1 }];
    data(x).goals.target_events = [];
  });
  const load = page.locator(".nx-load");
  await expect(load.getByRole("heading")).toHaveText("Carico oggi");
  await expect(load.locator(".race")).toHaveCount(0);
  await expect(load.locator("text.strong")).toHaveText("oggi");
  await expect(load.getByRole("slider")).toHaveAccessibleDescription("Carico dal 9 ott 2026 al 10 ott 2026.");
});
