// «I tuoi dati» (ADR 0104): cio' che l'atleta scrive da solo, cio' che propone e che decide il coach, e «Il tuo carico».
import { expect, test, type Page } from "@playwright/test";
import { createState, installMockBackend, type MockState } from "./mockBackend";
import { ownCardState, ownState } from "./ownState";

test.describe.configure({ mode: "parallel" });
async function open(page: Page, url = "./#/tu", base = ownState, change?: (s: MockState) => void) {
  const s = createState();
  base(s);
  change?.(s);
  await installMockBackend(page, s);
  await page.goto(url);
  return s;
}
type Row = Record<string, any>;
const card = (s: MockState) => s.tables.athletes[0].data as Row;
const asked = (s: MockState) => (s.tables.athlete_proposals ?? []) as Row[];
const fact = (page: Page, name: string) => page.locator(".nx-fact").filter({ has: page.getByRole("button", { name, exact: true }) });
const touch = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const dialog = (page: Page) => page.getByRole("dialog");
const send = (page: Page) => dialog(page).getByRole("button", { name: "Invia al coach" }).click();

test("nome, età e peso li scrive da solo, e il nome cambia anche in testa", async ({ page }) => {
  const s = await open(page);
  await touch(page, "Nome");
  await dialog(page).getByLabel("Nome", { exact: true }).fill(" ");
  await dialog(page).getByRole("button", { name: "Salva" }).click();
  await expect(dialog(page).getByText("Serve il nome.")).toBeVisible();
  await expect(dialog(page).getByLabel("Nome", { exact: true })).toBeFocused();
  await dialog(page).getByLabel("Nome", { exact: true }).fill("Giulietta");
  await dialog(page).getByRole("button", { name: "Salva" }).click();
  await expect(page.getByText("Salvato.", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Giulietta" })).toBeAttached();
  await touch(page, "Peso");
  await dialog(page).getByLabel("Peso").fill("12");
  await dialog(page).getByRole("button", { name: "Salva" }).click();
  await expect(dialog(page).getByText("Da 25 a 200.")).toBeVisible();
  await dialog(page).getByLabel("Peso").fill("60,5");
  await dialog(page).getByRole("button", { name: "Salva" }).click();
  await expect(fact(page, "Peso")).toContainText("60,5 kg");
  await touch(page, "Età e sesso");
  await dialog(page).getByLabel("Anno di nascita").fill("1988");
  await dialog(page).getByLabel("Donna").check({ force: true });
  await dialog(page).getByRole("button", { name: "Salva" }).click();
  await expect(fact(page, "Età e sesso")).toContainText("del 1988, donna");
  expect(card(s).identity).toMatchObject({ nome: "Giulietta", cognome: "Ferri", birth_year: 1988, weight_kg: 60.5, biological_sex: "female" });
  expect(asked(s)).toEqual([]);
});

test("l'email è quella con cui entra: se la usa un altro non cambia niente", async ({ page }) => {
  const s = await open(page, "./#/tu", ownState, (x) => { x.tables.athlete_access.push({ athlete_id: "ALTRO", email: "presa@example.com" }); });
  await touch(page, "Email");
  await dialog(page).getByLabel("Email").fill("presa@example.com");
  await dialog(page).getByRole("button", { name: "Salva" }).click();
  await expect(dialog(page).getByText("La usa già qualcun altro in PCoach.")).toBeVisible();
  await dialog(page).getByLabel("Email").fill("nuova@example.com");
  await dialog(page).getByRole("button", { name: "Salva" }).click();
  await expect(fact(page, "Email")).toContainText("nuova@example.com");
  await expect(page.getByText("entri ancora con")).toHaveCount(0);
  expect([s.tables.athlete_access[0].email, card(s).identity.email]).toEqual(["nuova@example.com", "nuova@example.com"]);
});

test("sotto i 18 anni serve un genitore, e il nome ha solo lettere", async ({ page }) => {
  const s = await open(page);
  await touch(page, "Età e sesso");
  await dialog(page).getByLabel("Anno di nascita").fill("2012");
  await dialog(page).getByRole("button", { name: "Salva" }).click();
  await expect(dialog(page).getByText("Sotto i 18 anni serve il sì di un genitore: scrivi al tuo coach.")).toBeVisible();
  await dialog(page).getByRole("button", { name: "Chiudi" }).click();
  await touch(page, "Nome");
  await dialog(page).getByLabel("Cognome").fill("Ferri <b>");
  await dialog(page).getByRole("button", { name: "Salva" }).click();
  await expect(dialog(page).getByText("Solo lettere.")).toBeVisible();
  await expect(dialog(page).getByLabel("Cognome")).toBeFocused();
  expect([card(s).identity.birth_year ?? null, card(s).identity.cognome]).not.toContain(2012);
});

test("senza rete, nome e poi cognome: arrivano tutti e due", async ({ page }) => {
  const s = await open(page);
  await expect(fact(page, "Nome")).toContainText("Giulia");
  s.ownDown = true;
  for (const [field, text] of [["Nome", "Giulietta"], ["Cognome", "Ferri Conti"]]) {
    await touch(page, "Nome");
    await dialog(page).getByLabel(field, { exact: true }).fill(text);
    await dialog(page).getByRole("button", { name: "Salva" }).click();
    await expect(dialog(page)).toHaveCount(0);
  }
  await expect(fact(page, "Nome")).toContainText("Giulietta Ferri Conti");
  s.ownDown = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText("aspetta la rete")).toHaveCount(0);
  expect(card(s).identity).toMatchObject({ nome: "Giulietta", cognome: "Ferri Conti" });
  // Il nome in testa si aggiorna anche cosi'.
  await expect(page.getByRole("link", { name: "Giulietta" })).toBeAttached();
});

test("giorni: ciò che il coach ha cambiato intanto non si tocca; ritirata dopo la risposta, lo si legge", async ({ page }) => {
  const s = await open(page, "./#/tu", ownCardState, (x) => { x.tables.athlete_proposals = []; });
  await touch(page, "Giorni");
  card(s).constraints.days_available.find((d: Row) => d.day === "martedi").max_duration_minutes = 120;
  await dialog(page).getByLabel("Venerdì", { exact: true }).uncheck({ force: true });
  await send(page);
  const box = page.locator(".nx-own-report");
  await expect(box.getByRole("listitem")).toHaveText([/Venerdì.*fino a 1 h.*riposo/]);
  expect(asked(s)[0].value.find((d: Row) => d.day === "martedi").minutes).toBe(120);
  asked(s)[0].state = "refused";
  await box.getByRole("button", { name: "Ritira" }).click();
  await expect(page.getByText("Il tuo coach ha già risposto.")).toBeVisible();
  await expect(box).toHaveCount(0);
  await page.getByRole("link", { name: "Oggi", exact: true }).click();
  await expect(page.getByText("I tuoi giorni restano com'erano.")).toBeVisible();
});

test("giorni: si propongono, si ritirano, e fino alla risposta valgono quelli di prima", async ({ page }) => {
  const s = await open(page, "./#/tu", ownCardState, (x) => { x.tables.athlete_proposals = []; });
  const before = JSON.stringify(card(s).constraints);
  await expect(fact(page, "Giorni")).toContainText("tutti tranne lunedì");
  await touch(page, "Giorni");
  await expect(dialog(page).getByText("nuoto con la squadra, 19:30")).toBeVisible();
  await send(page);
  await expect(page.getByText("È già così.")).toBeVisible();
  await touch(page, "Giorni");
  await dialog(page).getByLabel("Venerdì", { exact: true }).uncheck({ force: true });
  await expect(dialog(page).getByLabel("Venerdì, quanto tempo")).toBeDisabled();
  await dialog(page).getByLabel("Mercoledì, quanto tempo").selectOption({ label: "senza limite" });
  await send(page);
  await expect(page.getByText("Inviato al coach.")).toBeVisible();
  const box = page.locator(".nx-own-report");
  await expect(box).toContainText("Decide il tuo coach.");
  await expect(box.getByRole("listitem")).toHaveText([/Mercoledì.*fino a 1 h 30.*senza limite/, /Venerdì.*fino a 1 h.*riposo/]);
  await expect(fact(page, "Giorni")).toContainText("tutti tranne lunedì");
  expect(JSON.stringify(card(s).constraints)).toBe(before);
  // Riaprendo si riparte da cio' che ha chiesto: rimesso com'era, la richiesta cade.
  await touch(page, "Giorni");
  await expect(dialog(page).getByLabel("Venerdì", { exact: true })).not.toBeChecked();
  await dialog(page).getByLabel("Venerdì", { exact: true }).check({ force: true });
  await dialog(page).getByLabel("Mercoledì, quanto tempo").selectOption({ label: "fino a 1 h 30" });
  await send(page);
  await expect(page.getByText("Ritirata: resta com'è.")).toBeVisible();
  await expect(box).toHaveCount(0);
  expect(asked(s).map((p) => p.state)).toEqual(["withdrawn"]);
});

test("gare: una nuova con gli errori al loro posto, una che non fa più, e si ritira", async ({ page }) => {
  const s = await open(page);
  await touch(page, "Aggiungi una gara");
  await send(page);
  await expect(dialog(page).getByText("Serve il nome.")).toBeVisible();
  await dialog(page).getByLabel("Nome").fill("Mezza del lago");
  await dialog(page).getByLabel("Data").fill("2026-10-01");
  await send(page);
  await expect(dialog(page).getByText("È già passata.")).toBeVisible();
  await dialog(page).getByLabel("Data").fill("2026-12-13");
  await send(page);
  await expect(dialog(page).getByText("Scegli quanto conta.")).toBeVisible();
  await dialog(page).getByLabel("Un allenamento").check({ force: true });
  await send(page);
  await expect(page.getByText("Hai chiesto di aggiungerla")).toBeVisible();
  await expect(fact(page, "Mezza del lago")).toContainText("13 dic 2026");
  await touch(page, "Granfondo di primavera");
  await dialog(page).getByRole("button", { name: "Non la faccio più" }).click();
  const gone = page.locator(".nx-own-report").filter({ hasText: "Hai chiesto di toglierla" });
  await expect(gone).toBeVisible();
  await expect(fact(page, "Granfondo di primavera")).toBeVisible();
  await gone.getByRole("button", { name: "Ritira" }).click();
  await expect(gone).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "I tuoi allenamenti" })).toBeFocused();
  expect(asked(s).map((p) => [p.kind, p.race_id === "g2", p.value?.priority ?? null, p.state])).toEqual([["race", false, "C", "open"], ["race", true, null, "withdrawn"]]);
  expect(card(s).goals.target_events).toHaveLength(3);
});

test("«Da sapere» senza rete aspetta, e parte quando torna", async ({ page }) => {
  const s = await open(page);
  await expect(fact(page, "Peso")).toBeVisible();
  s.ownDown = true;
  await touch(page, "Da sapere");
  await dialog(page).getByLabel("Viaggio spesso").check({ force: true });
  await dialog(page).getByLabel("Due parole").fill("Fuori il giovedì.");
  await send(page);
  await expect(page.getByText("Salvato. Parte quando torna la rete.")).toBeVisible();
  await expect(page.locator(".nx-own-report")).toContainText("Non ancora partita: aspetta la rete.");
  await touch(page, "Peso");
  await dialog(page).getByLabel("Peso").fill("59");
  await dialog(page).getByRole("button", { name: "Salva" }).click();
  await expect(fact(page, "Peso")).toContainText("59 kg");
  await expect(page.getByText("Non ancora partito: aspetta la rete.")).toBeVisible();
  expect(asked(s)).toEqual([]);
  s.ownDown = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(".nx-own-report")).toContainText("Decide il tuo coach.");
  await expect(page.getByText("aspetta la rete")).toHaveCount(0);
  expect(asked(s)).toMatchObject([{ kind: "about", value: { factors: ["viaggia_spesso"], note: "Fuori il giovedì." } }]);
  expect(card(s).identity.weight_kg).toBe(59);
});

test("la risposta del coach si legge in Oggi finché non tocca «Ho visto»; il carico in una riga", async ({ page }) => {
  const s = await open(page, "./#/", ownCardState, (x) => { Object.assign(asked(x)[0], { state: "accepted" }); Object.assign(asked(x)[4], { state: "refused" }); });
  await expect(page.getByText("I tuoi giorni sono aggiornati.")).toBeVisible();
  await expect(page.getByText("Mezza del lago: non aggiunta.")).toBeVisible();
  await page.locator(".nx-own-report").filter({ hasText: "I tuoi giorni" }).getByRole("button", { name: "Ho visto" }).click();
  await expect(page.getByText("I tuoi giorni sono aggiornati.")).toHaveCount(0);
  await expect(page.getByText("Mezza del lago: non aggiunta.")).toBeVisible();
  expect(asked(s)[0].seen_at).toBeTruthy();
  const load = page.locator(".nx-own-load");
  await expect(load.locator("summary")).toContainText("Il tuo carico: più del solito");
  await expect(load.locator("summary")).toContainText("È una settimana di carico, è previsto.");
  await expect(load.getByText("in corso")).toBeHidden();
  await load.locator("summary").click();
  await expect(load.getByRole("listitem")).toHaveCount(8);
});

test("le sue soglie, sport per sport, con le zone in parole; senza dati niente carico", async ({ page }) => {
  await open(page);
  const bike = page.locator("details").filter({ has: page.getByText("275 W") });
  await bike.locator("summary").click();
  await expect(bike.getByRole("listitem")).toHaveCount(7);
  await expect(bike.getByRole("listitem").nth(1)).toContainText("2 facile151–206 W");
  await page.getByRole("link", { name: "Oggi", exact: true }).click();
  await expect(page.getByRole("heading", { name: "VO2max 5 × 4'" })).toBeVisible();
  await expect(page.getByText("Il tuo carico")).toHaveCount(0);
});

test("la copia dei suoi dati non ha niente del coach", async ({ page }) => {
  await open(page, "./#/tu", ownCardState);
  await page.getByText("Che cosa vede il tuo coach").click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Scarica i tuoi dati" }).click();
  const stream = await (await download).createReadStream();
  let text = "";
  for await (const part of stream) text += part;
  expect(JSON.parse(text)).toMatchObject({ scaricato_il: "2026-10-10", dati: { identity: { name: "Giulia" } }, consensi: [{ kind: "given" }] });
  expect(text).not.toMatch(/SEGRETO|livello|methodology/);
});
