// Zone e Sweet Spot fra PCoach e Intervals.icu (ADR 0029, 0063, 0096): il passaggio da 7 a 5 zone e viceversa fino all'invio,
// la riga «Da sistemare» che porta dove si sistema, i limiti nelle Impostazioni. Soglie e rulli stanno in thresholds.spec.ts.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, type MockState } from "./mockBackend";

test.describe.configure({ mode: "parallel" });
type Any = Record<string, any>;
const A = `./#/atleta/${ATHLETE_ID}`;
const ZONES = "./#/impostazioni?parte=zone";
const thresholds = (s: MockState) => (s.tables.athletes[0].data as Any).physiological_thresholds;
const fiveZones = (s: MockState) => { thresholds(s).running.zone_system = "5-zone"; };
const models = (s: MockState) => s.tables.app_settings[0].zone_models as Any;
const byTitle = (s: MockState, title: string) => s.tables.workouts.find((w) => w.title === title)! as Any;
const reasons = (s: MockState) => Object.fromEntries(s.tables.workouts.filter((w) => w.needs_review).map((w) => [w.title, w.needs_review]));
const changed = (from: number, to: number) => `Il sistema di zone della corsa è passato da ${from} a ${to} zone il 10/10/2026: adatta le zone della seduta.`;
const RUNS = ["Corsa rigenerativa", "Tempo", "Lungo"];
async function start(page: Page, url: string, change?: (s: MockState) => void) {
  const s = createState();
  change?.(s);
  await installMockBackend(page, s);
  await page.goto(url);
  return s;
}
const which = (page: Page) => page.locator(".nx-which");
const trouble = (page: Page) => page.getByRole("region", { name: "Da sistemare" });
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;
const confirm = (page: Page) => page.getByRole("alertdialog");
/** Il riepilogo appena aperto ignora un doppio tocco. */
const settle = (page: Page) => page.waitForTimeout(450);
const save = (page: Page) => page.getByRole("button", { name: "Salva", exact: true });
const toast = (page: Page, text: string | RegExp) => expect(page.locator(".toast").getByText(text)).toBeVisible();

test("da 7 a 5 zone: le corse vanno verificate, e Intervals.icu cambia con il primo invio di una verificata", async ({ page }) => {
  const s = await start(page, `${A}/profilo?parte=soglia-running`);
  await page.getByRole("radio", { name: "5 zone" }).check({ force: true });
  await save(page).click();
  await expect(confirm(page)).toContainText("Stai cambiando il sistema di zone. Se procedi, le 3 sedute di corsa (da 7 a 5 zone)");
  // «Non salvare» lascia tutto com'era.
  await confirm(page).getByRole("button", { name: "Non salvare" }).click();
  await expect(confirm(page)).toHaveCount(0);
  expect(thresholds(s).running.zone_system).toBe("7-zone");
  expect(reasons(s)).toEqual({});

  await save(page).click();
  await confirm(page).getByRole("button", { name: "Salva e segna le sedute" }).click();
  await toast(page, /3 sedute sono da verificare/);
  expect(thresholds(s).running.zone_system).toBe("5-zone");
  expect(reasons(s)).toEqual(Object.fromEntries(RUNS.map((t) => [t, changed(7, 5)])));

  const order: string[] = [];
  page.on("request", (r) => {
    if (!r.url().includes("/functions/v1/intervals-sync") || r.method() !== "POST") return;
    const { action } = r.postDataJSON() as Any;
    if (action === "sport_apply" || action === "apply") order.push(action);
  });
  const first = byTitle(s, "Corsa rigenerativa");
  await page.goto(`${A}/piano?seduta=${first.id}`);
  const session = page.locator(".nx-session");
  await expect(session).toContainText(changed(7, 5));
  await session.getByRole("button", { name: "Va bene così" }).click();
  await session.getByRole("button", { name: "Invia solo questa" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".nx-fixes")).toContainText(/Corsa, zone\s*7 zone\s*5 zone/);
  await settle(page);
  await dialog.getByRole("button", { name: "Aggiorna Intervals.icu e invia" }).click();
  await expect(dialog.getByText("1 inviata")).toBeVisible();
  expect(s.sportApplyCalls).toEqual([expect.objectContaining({ discipline: "running", values: ["zones"], seen: { zones: { pcoach: "5 zone", intervals: "7 zone" } } })]);
  expect(s.icuSportSettings[1].pace_zones).toEqual([77.5, 87.7, 94.3, 100, 999]);
  // Prima le zone, poi la seduta; le altre due restano da verificare e non partono.
  expect(order).toEqual(["sport_apply", "apply"]);
  expect(s.applyCalls.map((c) => c.workout_id)).toEqual([first.id]);
  expect(Object.keys(reasons(s)).sort()).toEqual(["Lungo", "Tempo"]);
});

test("zone diverse: si prendono le 7 di Intervals.icu, e là non si scrive niente", async ({ page }) => {
  const s = await start(page, `${A}/piano`, fiveZones);
  await trouble(page).getByRole("link", { name: "Zone diverse da Intervals.icu" }).click();
  await expect(page).toHaveURL(/parte=soglia-running/);
  await which(page).getByRole("radio", { name: /^7 zone/ }).check({ force: true });
  await which(page).getByRole("button", { name: "Usa 7 zone" }).click();
  await expect(confirm(page)).toContainText("le 3 sedute di corsa (da 5 a 7 zone) da oggi in poi tornano «Da verificare»");
  expect(thresholds(s).running.zone_system).toBe("5-zone");
  await confirm(page).getByRole("button", { name: "Usa 7 zone in PCoach" }).click();
  await toast(page, /3 sedute sono da verificare/);
  // Le zone sono a posto: adesso ferma l'invio ciò che resta da verificare.
  await expect(which(page)).toHaveCount(0);
  await page.goto(`${A}/piano`);
  await expect(trouble(page)).toContainText("3 sedute da verificare");
  expect(thresholds(s).running.zone_system).toBe("7-zone");
  expect(reasons(s)).toEqual(Object.fromEntries(RUNS.map((t) => [t, changed(5, 7)])));
  expect(s.sportApplyCalls).toEqual([]);
});

test("zone diverse: «Aggiorna Intervals.icu» dice i limiti nuovi e li scrive", async ({ page }) => {
  const s = await start(page, `${A}/profilo?parte=soglia-running`, fiveZones);
  await expect(which(page)).toContainText("Su Intervals.icu i limiti diventano, in % della velocità di soglia: Z1 fino a 77,5, Z2 fino a 87,7, Z3 fino a 94,3, Z4 fino a 100.");
  await which(page).getByRole("button", { name: "Aggiorna Intervals.icu" }).click();
  await toast(page, "Intervals.icu aggiornato.");
  await expect(which(page)).toHaveCount(0);
  expect(s.sportApplyCalls).toEqual([expect.objectContaining({ discipline: "running", values: ["zones"], seen: { zones: { pcoach: "5 zone", intervals: "7 zone" } } })]);
  expect(s.icuSportSettings[1].pace_zones).toEqual([77.5, 87.7, 94.3, 100, 999]);
  expect(thresholds(s).running.zone_system).toBe("5-zone");
  expect(reasons(s)).toEqual({});
});

test("con la scheda modificata «Quale vale?» aspetta, e dice perché", async ({ page }) => {
  const s = await start(page, `${A}/profilo?parte=dati`, fiveZones);
  await page.getByLabel("Peso").fill("61");
  if (isPhone(page)) await page.locator(".nx-back").filter({ visible: true }).first().click();
  await trouble(page).getByRole("link", { name: "Zone diverse da Intervals.icu" }).click();
  await expect(page.getByText("Salva o annulla le modifiche, poi scegli quale vale.")).toBeVisible();
  await expect(which(page)).toHaveCount(0);
  expect(thresholds(s).running.zone_system).toBe("5-zone");
  expect(reasons(s)).toEqual({});
  expect(s.sportApplyCalls).toEqual([]);
  await save(page).click();
  await toast(page, "Scheda salvata.");
  await expect(which(page)).toBeVisible();
});

test("uno sport senza soglia: dalla riga in cima si arriva alla sua parte della scheda", async ({ page }) => {
  await start(page, `${A}/piano`, (x) => { (x.tables.athletes[0].data as Any).disciplines.push({ sport: "swimming", priority: "secondary" }); });
  await trouble(page).getByRole("link", { name: "Manca la CSS del nuoto" }).click();
  await expect(page).toHaveURL(/\/profilo\?/);
  await expect(page.locator(".nx-week-side").getByRole("heading", { level: 2, name: "Nuoto" })).toBeVisible();
  await expect(page.getByText("Senza, le sedute di questo sport non partono e non si giudicano.")).toBeVisible();
});

test("dalla riga in cima si apre la seduta da verificare; «Va bene così», e la riga se ne va", async ({ page }) => {
  const WHY = "Il giovedì l'atleta ha al massimo 60 minuti: le sedute del giorno ne fanno 67.";
  const s = await start(page, `${A}/profilo`, (x) => { byTitle(x, "Tempo").needs_review = WHY; });
  await trouble(page).getByRole("link", { name: "Una seduta da verificare" }).click();
  await expect(page.locator(".nx-session h2")).toContainText("Tempo");
  await page.getByRole("button", { name: "Va bene così" }).click();
  await expect(page.getByRole("button", { name: "Va bene così" })).toHaveCount(0);
  await page.goBack();
  await expect(page.locator(".nx-facts")).toBeVisible();
  await expect(trouble(page)).toHaveCount(0);
  expect(byTitle(s, "Tempo").needs_review).toBeNull();
});

// ---------- Impostazioni ----------
test("Impostazioni: le zone sono disegnate con le fasce bassa, media e alta", async ({ page }) => {
  await start(page, ZONES);
  const side = page.locator(".nx-week-side");
  await expect(side.locator(".nx-zone-scale > ol:not(.nx-bands) > li")).toHaveCount(7);
  await expect(side.locator(".nx-bands")).toHaveText(/bassa\s*media\s*alta/);
  await expect(side).toContainText("Sweet Spot 84–97");
});

test("Impostazioni: a 5 zone si sceglie un modello, o i limiti tuoi", async ({ page }) => {
  const s = await start(page, ZONES);
  const model = page.getByLabel("Modello", { exact: true });
  const size = (n: number) => page.getByRole("group", { name: "Quante zone" }).getByRole("radio", { name: `${n} zone` }).check({ force: true });
  await size(5);
  await expect(model).toHaveValue("coggan5");
  await page.getByText("Cambia i limiti").click();
  const z1 = page.getByLabel("Z1 fino a");
  await z1.fill("110");
  await expect(page.getByText("I valori devono crescere da una zona alla successiva.")).toBeVisible();
  // Con un limite sbagliato non si salva niente, e non si chiede niente.
  await save(page).click();
  await expect(page.getByRole("alert")).toHaveText("Correggi i modelli di zone prima di salvare.");
  await expect(confirm(page)).toHaveCount(0);
  expect(models(s)).toBeUndefined();
  await z1.fill("50");
  await expect(model).toHaveValue("custom");
  // Un'altra misura, con un modello già pronto.
  await page.getByRole("group", { name: "Misura" }).getByRole("radio", { name: "FC bici" }).check({ force: true });
  await size(5);
  await expect(model).toHaveValue("friel5");
  await model.selectOption("coggan5hr");
  await save(page).click();
  await toast(page, "Impostazioni salvate.");
  expect(models(s).cycling_power[5]).toEqual({ preset: "custom", bounds: [50, 75, 90, 105] });
  expect(models(s).cycling_hr[5]).toEqual({ preset: "coggan5hr", bounds: [68, 83, 94, 105] });
});

test("Impostazioni: i limiti dello Sweet Spot stanno con la potenza, il minimo sotto il massimo", async ({ page }) => {
  const s = await start(page, ZONES);
  await expect(page.getByLabel("Da, %", { exact: true })).toHaveValue("84");
  const max = page.getByLabel("Fino a, %", { exact: true });
  await max.fill("80");
  await expect(page.getByText("Il minimo della SS deve essere più basso del massimo.")).toBeVisible();
  await save(page).click();
  await expect(page.getByRole("alert")).toHaveText("Correggi i modelli di zone prima di salvare.");
  await expect(confirm(page)).toHaveCount(0);
  expect(models(s)).toBeUndefined();
  await max.fill("94");
  await page.getByRole("group", { name: "Misura" }).getByRole("radio", { name: "Corsa", exact: true }).check({ force: true });
  await expect(page.getByRole("heading", { name: /^Sweet Spot/ })).toHaveCount(0);
  await save(page).click();
  await confirm(page).getByRole("button", { name: "Salva solo in PCoach" }).click();
  await toast(page, "Impostazioni salvate.");
  expect(models(s).sweet_spot).toEqual({ min: 84, max: 94 });
  expect(s.sportApplyCalls).toEqual([]);
});

// ---------- Modifica di una seduta ----------
test("lo Sweet Spot si sceglie solo per la bici in potenza, con i watt accanto, e si salva nel blocco", async ({ page }) => {
  const s = await start(page, `${A}/piano`);
  const ride = byTitle(s, "VO2max 5 × 4'");
  const target = () => ride.structure.steps[1].steps[0].target;
  await page.goto(`${A}/piano?seduta=${ride.id}&modifica=1`);
  const editor = page.locator(".nx-editor");
  const sweet = editor.getByRole("checkbox", { name: "Sweet Spot" });
  await sweet.check();
  // FTP 230 W, dall'84 al 97%.
  await expect(editor.getByText("193–223 W")).toBeVisible();
  await expect(editor.getByText("Salvata", { exact: true })).toBeVisible();
  await expect.poll(target).toEqual({ zone: 3, zone_to: 4, sweet_spot: true });
  // A battiti non vale: lo dice, e quel che è scritto non si tocca.
  await editor.getByText("Data, sport e obiettivo").click();
  await editor.getByRole("combobox", { name: "Zone in" }).selectOption("hr");
  await expect(editor.getByText("La SS vale solo per la bici con i target in potenza: scegli una zona.")).toBeVisible();
  await expect(editor.getByText("Da correggere: non è salvata")).toBeVisible();
  await page.waitForTimeout(1500);
  expect(ride.primary_target).toBe("power");
  await editor.getByRole("group", { name: "Zona" }).getByRole("button", { name: "Z4" }).click();
  await expect(editor.getByText("Salvata", { exact: true })).toBeVisible();
  await expect(sweet).toHaveCount(0);
  await expect.poll(() => [ride.primary_target, target()]).toEqual(["hr", { zone: 4 }]);
});
