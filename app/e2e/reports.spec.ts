// L'atleta dice, il coach risponde (ADR 0103): come sta, che non riesce, com'e' andata; e dall'altra parte Squadra, la
// seduta con «Rispondi», l'assenza. Le sedute cambiano solo se lo decide il coach.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, type MockState } from "./mockBackend";
import { ownState } from "./ownState";
import { illState, reportRow, reportState, RUN, SWIM } from "./reportState";
import { withNextUi } from "./squadState";

test.describe.configure({ mode: "parallel" });
type Any = Record<string, any>;
const dialog = (page: Page) => page.getByRole("dialog");
const pick = (page: Page, name: string | RegExp) => dialog(page).getByRole("radio", { name }).check({ force: true });
const send = (page: Page) => dialog(page).getByRole("button", { name: "Invia al coach" }).click();
const reports = (s: MockState) => (s.tables.athlete_reports ?? []) as Any[];
const byTitle = (s: MockState, title: string) => (s.tables.workouts as Any[]).find((w) => w.title === title)!;

test.describe("l'atleta", () => {
  async function open(page: Page, url = "./#/", change?: (s: MockState) => void) {
    const s = createState();
    ownState(s);
    change?.(s);
    await installMockBackend(page, s);
    await page.goto(url);
    return s;
  }
  const mood = (page: Page, name = "Come stai?") => page.getByRole("group", { name });

  test("«Bene» è un tocco solo, e si può cambiare", async ({ page }) => {
    const s = await open(page);
    await mood(page).getByRole("button", { name: "Bene" }).click();
    await expect(mood(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^stai bene/ })).toBeVisible();
    expect(s.tables.athlete_moods).toEqual([{ athlete_id: ATHLETE_ID, day: "2026-10-10", mood: "good" }]);
    await page.getByRole("button", { name: /^stai bene/ }).click();
    await expect(mood(page).getByRole("button", { name: "Bene" })).toBeFocused();
    await mood(page).getByRole("button", { name: "Così così" }).click();
    await expect(page.getByRole("button", { name: /^stai così così/ })).toBeVisible();
    expect(reports(s)).toEqual([]);
  });

  test("«Male» chiede che cosa e se riesce ad allenarsi; poi si ritira", async ({ page }) => {
    const s = await open(page);
    await mood(page).getByRole("button", { name: "Male" }).click();
    await send(page);
    await expect(dialog(page).getByText("Scegli che cosa hai.")).toBeVisible();
    await expect(dialog(page).getByText("Scegli sì o no.")).toBeVisible();
    await pick(page, "Una malattia");
    await pick(page, "No");
    await dialog(page).getByLabel("Due parole").fill("  un po' di febbre ");
    await send(page);
    await expect(dialog(page)).toHaveCount(0);
    const box = page.locator(".nx-own-report");
    await expect(box).toContainText("Hai scritto: una malattia, oggi");
    await expect(box).toContainText("«un po' di febbre»");
    expect(reports(s)[0]).toMatchObject({ reason: "ill", from_day: "2026-10-10", can_train: false, from_mood: true, state: "open", words: "un po' di febbre" });
    expect(reports(s)[0].before.map((b: Any) => b.title)).toEqual(["VO2max 5 × 4'", "Forza: gambe e core"]);
    // Le sedute non cambiano: decide il coach.
    expect(byTitle(s, "VO2max 5 × 4'")).toMatchObject({ status: "approved", planned_date: "2026-10-10", completed_at: null });
    await box.getByRole("button", { name: "Ritira" }).click();
    await expect(box).toHaveCount(0);
    expect(reports(s)[0].state).toBe("withdrawn");
  });

  test("chiusa senza rispondere, «Male» non resta segnato", async ({ page }) => {
    const s = await open(page);
    await mood(page).getByRole("button", { name: "Male" }).click();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(mood(page)).toBeVisible();
    expect(s.tables.athlete_moods ?? []).toEqual([]);
  });

  test("il giorno dopo «Male» la domanda è «Va meglio?», e «Bene» chiude", async ({ page }) => {
    const s = await open(page, "./#/", (x) => {
      x.tables.athlete_moods = [{ athlete_id: ATHLETE_ID, day: "2026-10-09", mood: "bad" }];
      x.tables.athlete_reports = [reportRow(x, [], { reason: "pain", from_day: "2026-10-09", to_day: "2026-10-09", from_mood: true, can_train: true })];
    });
    await expect(page.locator(".nx-own-report")).toContainText("un dolore, ieri");
    await mood(page, "Va meglio?").getByRole("button", { name: "Bene" }).click();
    await expect(page.locator(".nx-own-report")).toHaveCount(0);
    expect(reports(s)[0].state).toBe("withdrawn");
  });

  test("«Non riesco» per più giorni e un solo sport, dalla Settimana", async ({ page }) => {
    const s = await open(page, "./#/settimana");
    await page.locator(".nx-week-list").getByRole("link", { name: /Lungo collinare/ }).click();
    await page.getByRole("button", { name: "Non riesco" }).filter({ visible: true }).click();
    await dialog(page).getByLabel("Più giorni").check({ force: true });
    await dialog(page).getByLabel("Fino al").fill("2026-10-11");
    await send(page);
    await expect(dialog(page).getByText("Scegli un giorno dopo.")).toBeVisible();
    await dialog(page).getByLabel("Fino al").fill("2026-10-13");
    await pick(page, "Corsa");
    await send(page);
    await expect(page.locator(".nx-own-report:visible")).toContainText("Hai scritto: non posso, da domani a martedì 13, solo corsa");
    await expect(page.getByRole("button", { name: "Non riesco" }).filter({ visible: true })).toHaveCount(0);
    expect(reports(s)[0]).toMatchObject({ reason: "cannot", from_day: "2026-10-11", to_day: "2026-10-13", discipline: "running" });
  });

  test("«L'ho fatta» senza orologio: svolta, con durata e sforzo; e si cambia idea", async ({ page }) => {
    const s = await open(page);
    await page.getByRole("button", { name: "L'ho fatta" }).click();
    await send(page);
    await expect(dialog(page).getByText("Scegli un numero da 1 a 10.")).toBeVisible();
    await pick(page, /^7,/);
    await expect(dialog(page).locator(".nx-effort-word")).toContainText("Molto difficile");
    await dialog(page).getByLabel("L'ho fatta senza orologio").check({ force: true });
    await dialog(page).getByRole("button", { name: "Meno" }).click();
    await expect(dialog(page).locator("output")).toHaveText("1 h");
    await send(page);
    await expect(page.getByText("4 di 7 fatte questa settimana")).toBeVisible();
    expect(byTitle(s, "VO2max 5 × 4'")).toMatchObject({ completed_by_athlete: true, completion_source: "manual", activity_minutes: 60, activity_rpe: 7 });
    await page.getByRole("button", { name: /VO2max/ }).click();
    await page.getByRole("button", { name: "Non l'ho fatta" }).click();
    await send(page);
    await expect(page.getByText("3 di 7 fatte questa settimana")).toBeVisible();
    expect(byTitle(s, "VO2max 5 × 4'")).toMatchObject({ completed_by_athlete: false, completed_at: null, activity_minutes: null });
  });

  test("seduta registrata: si racconta com'è andata", async ({ page }) => {
    const s = await open(page, "./#/settimana");
    await page.locator(".nx-week-list").getByRole("link", { name: /Forza: gambe e core.*48 min|Forza: gambe e core/ }).first().click();
    await page.getByRole("button", { name: "Racconta com'è andata" }).filter({ visible: true }).click();
    await expect(dialog(page).getByLabel("L'ho fatta senza orologio")).toHaveCount(0);
    await pick(page, /^4,/);
    await dialog(page).getByLabel("Due parole").fill("leggera");
    await send(page);
    await expect(page.getByText("«leggera»").filter({ visible: true })).toBeVisible();
    expect((s.tables.session_reports as Any[])[0]).toMatchObject({ said: "done", rpe: 4, words: "leggera", minutes: null });
  });

  test("senza rete aspetta sul telefono, si vede, e parte quando torna", async ({ page }) => {
    const s = await open(page);
    await expect(mood(page)).toBeVisible();
    await expect.poll(() => s.ownCalls.length).toBe(2);
    s.ownDown = true;
    await page.getByRole("button", { name: "Non riesco" }).click();
    await send(page);
    await expect(page.locator(".nx-own-report")).toContainText("Non ancora partita: aspetta la rete.");
    expect(reports(s)).toEqual([]);
    await page.reload();
    await expect(page.getByText("Riprova").first()).toBeVisible();
    s.ownDown = false;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.locator(".nx-own-report")).toContainText("Decide il tuo coach.");
    expect(reports(s)).toHaveLength(1);
    expect(await page.evaluate(() => localStorage.getItem("pcoach-da-mandare"))).toBeNull();
  });

  test("uscendo con qualcosa di non partito lo si chiede prima", async ({ page }) => {
    const s = await open(page, "./#/tu");
    await expect(page.getByRole("button", { name: "Esci" })).toBeVisible();
    await expect.poll(() => s.ownCalls.length).toBe(2);
    s.ownDown = true;
    await page.goto("./#/");
    await page.getByRole("button", { name: "Non riesco" }).click();
    await send(page);
    await expect(page.locator(".nx-own-report")).toContainText("Non ancora partita");
    await page.goto("./#/tu");
    await page.getByRole("button", { name: "Esci" }).click();
    const ask = page.getByRole("alertdialog");
    await expect(ask).toContainText("Se esci si perde.");
    await ask.getByRole("button", { name: "Annulla" }).click();
    expect(await page.evaluate(() => localStorage.getItem("pcoach-da-mandare"))).toBeTruthy();
    await page.getByRole("button", { name: "Esci" }).click();
    await ask.getByRole("button", { name: "Esci" }).click();
    await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("pcoach-da-mandare"))).toBeNull();
  });

  test("anche se PCoach non riesce ad aprirsi, uscendo lo si chiede", async ({ page }) => {
    const s = await open(page);
    await expect(mood(page)).toBeVisible();
    await expect.poll(() => s.ownCalls.length).toBe(2);
    s.ownDown = true;
    await page.getByRole("button", { name: "Non riesco" }).click();
    await send(page);
    await expect(page.locator(".nx-own-report")).toContainText("Non ancora partita");
    s.roleDown = true;
    await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k !== "pcoach-da-mandare" && !k.startsWith("sb-")) localStorage.removeItem(k); });
    await page.reload();
    await expect(page.getByText("Il server non risponde: controlla la connessione e riprova.")).toBeVisible();
    await page.getByRole("button", { name: "Esci" }).click();
    await expect(page.getByRole("alertdialog")).toContainText("Se esci si perde.");
    await page.getByRole("alertdialog").getByRole("button", { name: "Annulla" }).click();
    expect(await page.evaluate(() => localStorage.getItem("pcoach-da-mandare"))).toBeTruthy();
  });

  test("la sessione finisce da sola: ciò che aspettava resta, e parte rientrando", async ({ page }) => {
    const s = await open(page);
    await expect(mood(page)).toBeVisible();
    await expect.poll(() => s.ownCalls.length).toBe(2);
    s.ownDown = true;
    await page.getByRole("button", { name: "Non riesco" }).click();
    await send(page);
    await expect(page.locator(".nx-own-report")).toContainText("Non ancora partita");
    await page.route(/grant_type=refresh_token/, (r) => r.fulfill({ status: 400, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ code: "refresh_token_not_found", error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" }) }));
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.startsWith("sb-"))!;
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), expires_at: 1 }));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("pcoach-da-mandare"))).toBeTruthy();
    s.ownDown = false;
    const email = String((s.tables.athlete_access as Any[])[0].email);
    s.passwords[email] = "password-di-prova";
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("password-di-prova");
    await page.getByRole("button", { name: "Accedi" }).click();
    await expect(page.locator(".nx-own-report")).toContainText("Decide il tuo coach.");
    expect(reports(s)).toHaveLength(1);
  });

  test("la risposta del coach si legge finché non dice «Ho visto»", async ({ page }) => {
    const s = await open(page, "./#/", (x) => {
      x.tables.athlete_reports = [reportRow(x, [], { from_day: "2026-10-10", to_day: "2026-10-10", state: "answered", answered_at: "2026-10-10T07:30:00Z",
        answer: { absent: false, items: [{ id: "x", title: "VO2max 5 × 4'", day: "2026-10-10", what: "moved", to: "2026-10-13", shorter: true }] } })];
    });
    await expect(page.locator(".nx-own-report")).toContainText("VO2max 5 × 4', oggi: spostata a martedì 13, più corta");
    await page.getByRole("button", { name: "Ho visto" }).click();
    await expect(page.locator(".nx-own-report")).toHaveCount(0);
    expect(reports(s)[0].seen_at).toBeTruthy();
  });
});

test.describe("il coach", () => {
  async function start(page: Page, s: MockState, url = "./#/") {
    await installMockBackend(page, s);
    await withNextUi(page);
    await page.goto(url);
    return s;
  }
  const WEEK = `./#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-05`;
  const box = (page: Page) => page.getByRole("region", { name: "Rispondi a Giulia" });

  test("da Squadra alla seduta: spostata, vale quando è inviata", async ({ page }) => {
    const s = await start(page, reportState());
    await expect(page.locator(".nx-first", { hasText: "Non riesce, domani" })).toBeVisible();
    await page.getByRole("link", { name: /^Giulia/ }).first().click();
    await expect(box(page)).toContainText("Non riesce, domani");
    await expect(box(page)).toContainText("«turno di lavoro»");
    await box(page).getByRole("radio", { name: /sab/ }).check({ force: true });
    await expect(box(page)).toContainText("La risposta vale quando la invii.");
    expect(reports(s)[0].state).toBe("open");
    await page.getByRole("button", { name: /^Invia/ }).first().click();
    await page.waitForTimeout(450);
    await dialog(page).getByRole("button", { name: "Conferma e invia" }).click();
    await dialog(page).locator("footer").getByRole("button", { name: "Chiudi" }).click();
    await expect(box(page)).toHaveCount(0);
    expect(reports(s)[0]).toMatchObject({ state: "answered", answer: { absent: false, items: [{ id: RUN, title: "Progressivo", day: "2026-10-11", what: "moved", to: "2026-10-10" }] } });
  });

  test("arriva con la seduta già aperta: i comandi passano sotto «Rispondi», e tornano al loro posto", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const s = await start(page, reportState((x) => { x.tables.athlete_reports = []; }), `${WEEK}&seduta=${RUN}`);
    const day = page.getByRole("radio", { name: /sab/ });
    await expect(day).toBeAttached();
    await expect(box(page)).toHaveCount(0);
    s.tables.athlete_reports = [reportRow(s, [RUN])];
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(box(page)).toContainText("Non riesce, domani");
    await expect(box(page).getByRole("radio", { name: /sab/ })).toBeAttached();
    await expect(day).toHaveCount(1);
    await box(page).getByRole("button", { name: "Lascia la seduta" }).click();
    await expect(box(page)).toHaveCount(0);
    await expect(day).toHaveCount(1);
    expect(reports(s)[0].state).toBe("answered");
    expect(errors).toEqual([]);
  });

  test("due sedute: si chiude quando ognuna ha la sua risposta", async ({ page }) => {
    const s = await start(page, reportState((x) => { x.tables.athlete_reports = [reportRow(x, [RUN, SWIM])]; }), `${WEEK}&seduta=${RUN}`);
    await box(page).getByRole("button", { name: "Lascia la seduta" }).click();
    await expect(box(page)).toHaveCount(0);
    expect(reports(s)[0].state).toBe("open");
    await page.goto(`${WEEK}&seduta=${SWIM}`);
    await box(page).getByRole("button", { name: "Lascia la seduta" }).click();
    await expect(box(page)).toHaveCount(0);
    expect(reports(s)[0].state).toBe("answered");
    expect(reports(s)[0].answer.items.map((i: Any) => i.what)).toEqual(["kept", "kept"]);
    expect(byTitle(s, "Progressivo").revision).toBe(1);
  });

  test("«Segna assente» ha già giorni e tipo, e chiude la segnalazione", async ({ page }) => {
    const s = await start(page, reportState((x) => { x.tables.athlete_reports = [reportRow(x, [RUN, SWIM], { to_day: "2026-10-13" })]; }), `${WEEK}&seduta=${RUN}`);
    await box(page).getByRole("button", { name: "Segna assente" }).click();
    await expect(dialog(page).getByLabel("Dal")).toHaveValue("2026-10-11");
    await expect(dialog(page).getByLabel("Al", { exact: true })).toHaveValue("2026-10-13");
    await dialog(page).getByRole("button", { name: "Rivedi" }).click();
    await dialog(page).getByRole("button", { name: "Conferma e invia" }).click();
    await dialog(page).locator("footer").getByRole("button", { name: "Chiudi" }).click();
    await expect.poll(() => reports(s)[0].state).toBe("answered");
    expect(reports(s)[0].answer).toEqual({ absent: true, items: [] });
    expect((s.tables.athlete_absences as Any[])[0]).toMatchObject({ kind: "away", start_date: "2026-10-11", end_date: "2026-10-13" });
  });

  test("malattia senza sedute: sopra la settimana, e «come sta» lo dice", async ({ page }) => {
    const s = await start(page, illState());
    await expect(page.locator(".nx-first", { hasText: "Malattia, oggi" })).toBeVisible();
    await page.getByRole("link", { name: /^Giulia/ }).first().click();
    await expect(page.getByLabel("Come sta")).toContainText("non sta bene da 3 giorni");
    const note = page.locator(".nx-week-list .nx-answer");
    await expect(note).toContainText("Giulia: malattia, oggi");
    await expect(note).toContainText("Non riesce ad allenarsi. «febbre»");
    await note.getByRole("button", { name: "Segna assente" }).click();
    await expect(dialog(page).getByRole("radio", { name: "Malattia" })).toBeChecked();
    await page.keyboard.press("Escape");
    await note.getByRole("button", { name: "Segna come letta" }).click();
    await expect(note).toHaveCount(0);
    expect(reports(s)[0]).toMatchObject({ state: "answered", answer: { absent: false, items: [] } });
  });

  test("passata senza risposta: la seduta resta com'è, e si legge che l'aveva scritto", async ({ page }) => {
    await start(page, reportState((x) => {
      const w = byTitle(x, "Progressivo");
      w.planned_date = "2026-10-08";
      (x.tables.workout_sync as Any[]).find((r) => r.workout_id === RUN)!.synced_date = "2026-10-08";
      x.tables.athlete_reports = [reportRow(x, [RUN], { from_day: "2026-10-08", to_day: "2026-10-08" })];
      x.tables.session_reports = [{ workout_id: RUN, athlete_id: ATHLETE_ID, said: "not_done", minutes: null, rpe: null, words: "turno doppio", at: "2026-10-09T07:00:00Z" }];
    }), `${WEEK}&seduta=${RUN}`);
    await expect(page.getByText("Aveva scritto: non riesce.")).toBeVisible();
    await expect(page.getByText("Ha scritto che non l'ha fatta: «turno doppio»")).toBeVisible();
    await expect(page.locator(".nx-row", { hasText: "Progressivo" }).getByText("non fatta")).toHaveCount(1);
    await page.getByRole("button", { name: "Segna assente" }).filter({ visible: true }).click();
    await expect(dialog(page).getByLabel("Dal")).toHaveValue("2026-10-08");
  });

  test("feedback: negli altri dati come stava in quei giorni", async ({ page }) => {
    await start(page, reportState((x) => {
      const day = (x.tables.weekly_reviews[0] as Any).period_start as string;
      x.tables.athlete_moods = [{ athlete_id: ATHLETE_ID, day, mood: "so_so" }, { athlete_id: ATHLETE_ID, day: "2026-09-20", mood: "bad" }];
    }), `./#/atleta/${ATHLETE_ID}/feedback`);
    await page.getByText("Altri dati").click();
    await expect(page.getByRole("heading", { name: "Come stava" })).toBeVisible();
    await expect(page.locator(".nx-other li", { hasText: "così così" })).toHaveCount(1);
    await expect(page.locator(".nx-other li", { hasText: ": male" })).toHaveCount(0);
  });

  test("nell'interfaccia di prima non cambia niente", async ({ page }) => {
    await installMockBackend(page, reportState());
    const asked: string[] = [];
    page.on("request", (r) => { if (/athlete_reports|athlete_moods|session_reports/.test(r.url())) asked.push(r.url()); });
    await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);
    await expect(page.getByRole("button", { name: "Sincronizza settimana" })).toBeVisible();
    expect(asked).toEqual([]);
  });
});
