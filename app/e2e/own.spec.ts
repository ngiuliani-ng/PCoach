// Le pagine dell'atleta (ADR 0102): che cosa fare oggi, la settimana, la gara e i messaggi. Vede solo cio' che il coach ha
// mandato, nella versione e nel giorno in cui gli e' arrivato.
import { expect, test, type Page } from "@playwright/test";
import { createState, installMockBackend, type MockState } from "./mockBackend";
import { ownEmpty, ownState, SECRET } from "./ownState";

test.describe.configure({ mode: "parallel" });
async function open(page: Page, url = "./#/", change?: (s: MockState) => void, base = ownState) {
  const s = createState();
  base(s);
  change?.(s);
  await installMockBackend(page, s);
  await page.goto(url);
  return s;
}
const tab = (page: Page, name: string) => page.getByRole("navigation", { name: "Pagine" }).filter({ visible: true }).getByRole("link", { name });
const row = (page: Page, name: string | RegExp) => page.locator(".nx-week-list").getByRole("link", { name });
const session = (page: Page) => page.locator(".nx-own-session:visible");

test("Oggi: la seduta con i suoi numeri, l'altra a un tocco, e domani", async ({ page }) => {
  const other: string[] = [];
  page.on("request", (r) => { if (/rest\/v1\/(?!rpc\/my_)|functions\/v1\/(?!athlete-a)|intervals\.icu/.test(r.url()) && r.method() !== "OPTIONS") other.push(r.url()); });
  const s = await open(page);
  await expect(page).toHaveTitle("Oggi – PCoach");
  await expect(page.getByText("3 di 7 fatte questa settimana")).toBeVisible();
  await expect(page.getByText("gara fra 50 giorni")).toBeVisible();
  await expect(session(page)).toContainText("289–330 W");
  await expect(session(page)).toContainText("5 volte");
  await expect(session(page)).toContainText("Lavoro, molto forte. Cadenza agile");
  await expect(session(page)).toContainText("Se alla quarta i watt scendono, fermati lì.");
  await page.getByRole("button", { name: "Palestra", exact: true }).click();
  await expect(session(page)).toContainText("Carichi della settimana scorsa.");
  await expect(page.getByRole("heading", { name: "Domani" })).toBeVisible();
  // Prima cio' che si sa, poi le attivita' rilette.
  await expect.poll(() => s.ownCalls).toEqual(["read", "refresh"]);
  expect(other).toEqual([]);
});

test("«Non riesco» sta sempre in vista: oggi, e nella Settimana solo con la seduta aperta", async ({ page, isMobile }) => {
  await open(page);
  const cannot = page.locator("#shell-actions").getByRole("button", { name: "Non riesco" });
  await expect(cannot).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Non riesco" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "L'ho fatta" })).toBeVisible();
  await page.mouse.wheel(0, 3000);
  await expect(cannot).toBeInViewport({ ratio: 1 });
  await page.goto("./#/settimana");
  await expect(page.locator(".nx-days-list")).toBeVisible();
  // Sul computer accanto all'elenco c'è già la prossima seduta; sul telefono no, e il pulsante non saprebbe di quale parla.
  await expect(cannot).toHaveCount(isMobile ? 0 : 1);
  await row(page, /Lungo collinare/).click();
  await expect(cannot).toBeVisible();
});

test("fatta: aprendo PCoach arrivano le attività nuove", async ({ page }) => {
  await open(page, "./#/", (s) => {
    s.ownArrives = (x) => Object.assign(x.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!, { completed_at: "2026-10-10T08:00:00Z", completion_outcome: "completed", activity_minutes: 66, activity_rpe: 8 });
  });
  await expect(page.getByText("4 di 7 fatte questa settimana")).toBeVisible();
  // Resta aperta quella ancora da fare; l'altra dice com'e' andata.
  await page.getByRole("button", { name: /^Bici/ }).click();
  await expect(session(page)).toContainText("Fatta, 1 h 06. Sforzo 8 su 10");
});

test("non si vede mai ciò che il coach non ha mandato", async ({ page }) => {
  await open(page, "./#/settimana?settimana=2026-10-12");
  // Cambiata dopo l'invio: nel giorno e con il testo di prima.
  await expect(page.locator(".nx-days-list > li").nth(3)).toContainText("Corsa media");
  for (const url of ["./#/settimana?settimana=2026-10-12", "./#/settimana", "./#/", "./#/gara", "./#/messaggi", "./#/tu"]) {
    await page.goto(url);
    await expect(page.locator(".nx-own-page, .nx-facts").first()).toBeVisible();
    expect(await page.content()).not.toContain(SECRET);
  }
});

test("Settimana: avanti, indietro, e una seduta che si apre e si chiude", async ({ page, isMobile }) => {
  await open(page, "./#/settimana");
  const [before, after] = [page.getByRole("button", { name: "Settimana prima" }), page.getByRole("button", { name: "Settimana dopo" })];
  await expect(page.getByRole("heading", { name: "5–11 ottobre" })).toBeVisible();
  await expect(row(page, /Nuoto continuo/)).toContainText("non arrivata");
  await expect(row(page, /Soglia 3/)).toContainText("in parte");
  await before.click();
  await expect(page.getByText("2 di 2 fatte")).toBeVisible();
  await expect(before).toBeDisabled();
  await after.click();
  await after.click();
  await expect(page.getByRole("heading", { name: "12–18 ottobre" })).toBeVisible();
  await expect(after).toBeDisabled();
  await page.getByRole("button", { name: "Oggi", exact: true }).click();
  await row(page, /Soglia 3/).click();
  await expect(session(page)).toContainText("In parte, 41 min. Sforzo 7 su 10");
  await expect(session(page)).toContainText("martedì 6 ottobre");
  await page.reload();
  await expect(session(page)).toContainText("Soglia 3 × 10'");
  await page.goBack();
  await expect(page).toHaveURL(/#\/settimana$/);
  if (!isMobile) return;
  await row(page, /Soglia 3/).click();
  await page.locator(".nx-back").click();
  await expect(row(page, /Soglia 3/)).toBeVisible();
  await expect(page).toHaveURL(/#\/settimana$/);
});

test("Gara: quanto manca e la strada in ordine", async ({ page }) => {
  await open(page, "./#/gara");
  await expect(page.getByText("Fra 50 giorni")).toBeVisible();
  const names = await page.locator(".nx-own-road b").allTextContents();
  expect(names).toEqual(["Si costruisce", "Si recupera", "Si costruisce", "Dieci chilometri della città vecchia", "Si costruisce", "Si recupera", "Da preparare", "Ironman 70.3 della Costa"]);
  await expect(page.getByText("settimana 1 di 2")).toBeVisible();
  await expect(page.getByText("sotto le 5 h 30").last()).toBeVisible();
  await expect(page.getByText("Granfondo di primavera")).toBeVisible();
});

test("Messaggi: il nuovo si segna finché non lo apre", async ({ page }) => {
  const s = await open(page);
  await expect(tab(page, "Messaggi")).toContainText("1 nuovo");
  await expect(page.getByRole("heading", { name: "Nuovo messaggio" })).toBeVisible();
  await tab(page, "Messaggi").click();
  await expect(page.getByText(/hai completato 8 sedute su 10/)).toBeVisible();
  await expect(tab(page, "Messaggi")).not.toContainText("nuovo");
  await page.getByRole("link", { name: "14–20 settembre" }).click();
  await expect(page.getByText(/il lungo è andato liscio/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/il lungo è andato liscio/)).toBeVisible();
  await expect(tab(page, "Messaggi")).not.toContainText("nuovo");
  // Aperta senza rete, l'app non sa chi è entrato: il segno resta lo stesso.
  s.roleDown = true;
  await page.reload();
  await expect(page.getByRole("button", { name: "Riprova" })).toBeVisible();
  s.roleDown = false;
  await page.getByRole("button", { name: "Riprova" }).click();
  await expect(page.getByText(/il lungo è andato liscio/)).toBeVisible();
  await expect(tab(page, "Messaggi")).not.toContainText("nuovo");
});

test("giorno di riposo, assenza, giorno di gara, e niente di mandato", async ({ page, context }) => {
  const without = (s: MockState) => { s.tables.workouts = s.tables.workouts.filter((w) => w.planned_date !== "2026-10-10"); };
  await open(page, "./#/", without);
  await expect(page.getByRole("heading", { name: "Oggi riposo" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Domani" })).toBeVisible();
  const other = async (change: (s: MockState) => void, base = ownState) => { const p = await context.newPage(); await open(p, "./#/", change, base); return p; };
  const away = await other((s) => { without(s); s.tables.athlete_absences = [{ id: "x", athlete_id: s.tables.athletes[0].id, kind: "illness", start_date: "2026-10-09", end_date: "2026-10-12", max_minutes: null, remote_event_id: 9, remote_hash: '["2026-10-09","2026-10-12",null]', pending_delete: false }]; });
  await expect(away.getByRole("heading", { name: "Assente" })).toBeVisible();
  await expect(away.getByText("Fino a lunedì 12 ottobre.")).toBeVisible();
  const race = await other((s) => { without(s); (s.tables.athletes[0].data as { goals: { target_events: { date: string }[] } }).goals.target_events[0].date = "2026-10-10"; });
  await expect(race.getByRole("heading", { name: "Oggi si gara" })).toBeVisible();
  const empty = await other(() => undefined, ownEmpty);
  await expect(empty.getByText("Le prossime sedute compaiono qui quando il tuo coach le manda.")).toBeVisible();
});

test("senza rete si riprova; con i dati già letti restano, e lo si dice", async ({ page }) => {
  const s = await open(page, "./#/", (s) => { s.ownDown = true; });
  await expect(page.getByText(/Non riesco a raggiungere il server/)).toBeVisible();
  s.ownDown = false;
  await page.getByRole("button", { name: "Riprova" }).click();
  await expect(session(page)).toBeVisible();
  await expect.poll(() => s.ownCalls.length).toBe(2);
  s.ownDown = true;
  await page.clock.setFixedTime(new Date("2026-10-10T10:05:00+02:00"));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByText("Non aggiornato: vedi gli ultimi dati letti.")).toBeVisible();
  await expect(session(page)).toBeVisible();
});

test("lasciata aperta tutta la notte, tornandoci è il giorno nuovo", async ({ page }) => {
  const s = await open(page);
  await expect(page.getByRole("heading", { name: "Sabato 10 ottobre" })).toBeVisible();
  await expect.poll(() => s.ownCalls.length).toBe(2);
  s.ownToday = "2026-10-11";
  await page.clock.setFixedTime(new Date("2026-10-11T07:00:00+02:00"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("heading", { name: "Domenica 11 ottobre" })).toBeVisible();
});

test("accesso tolto con l'app aperta: non resta niente da leggere", async ({ page }) => {
  const s = await open(page);
  await expect(session(page)).toBeVisible();
  await expect.poll(() => s.ownCalls.length).toBe(2);
  s.tables.athlete_access[0].closed_at = "2026-10-10T08:00:00Z";
  await page.clock.setFixedTime(new Date("2026-10-10T10:05:00+02:00"));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("heading", { name: "Non puoi entrare" })).toBeVisible();
  await expect(page.getByText("VO2max")).toHaveCount(0);
});

test("esce dai suoi dati, e sul dispositivo non resta niente", async ({ page }) => {
  await open(page, "./#/messaggi");
  await expect(page.getByText(/hai completato 8 sedute su 10/)).toBeVisible();
  await page.getByRole("link", { name: "Giulia" }).click();
  await page.getByRole("button", { name: "Esci" }).click();
  await expect(page.getByRole("button", { name: "Accedi" })).toBeVisible();
  const left = await page.evaluate(() => JSON.stringify(localStorage));
  expect(left).not.toMatch(/pcoach-letto|VO2max|sedute/);
});

test("le pagine dell'atleta non si aprono al coach, e viceversa", async ({ page, context }) => {
  await open(page, "./#/settimana", (s) => { s.who = "coach"; });
  await expect(page).toHaveURL(/#\/$/);
  await expect(page).toHaveTitle("Squadra – PCoach");
  const next = await context.newPage();
  await open(next, "./#/gara", (s) => { s.who = "coach"; });
  await expect(next.getByRole("heading", { name: "Squadra" })).toBeAttached();
  const mine = await context.newPage();
  await open(mine, "./#/impostazioni");
  await expect(mine).toHaveURL(/#\/$/);
  await expect(mine.getByText("3 di 7 fatte questa settimana")).toBeVisible();
});
