// Accesso degli atleti (ADR 0101): il coach copia un collegamento, l'atleta sceglie la password e accetta, poi vede solo i
// suoi dati. Con chi ha ritirato il consenso si ferma tutto.
import { CONSENT_VERSION } from "../../supabase/functions/_shared/access/invite.ts";
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, type MockState, TODAY } from "./mockBackend";

test.describe.configure({ mode: "parallel" });
const CARD = `./#/atleta/${ATHLETE_ID}/profilo?parte=accesso`;
const TOKEN = "t".repeat(43);
const EMAIL = "giulia@example.com";
type Access = Record<string, unknown>;
const access = (over: Access = {}): Access => ({ athlete_id: ATHLETE_ID, email: EMAIL, invited_at: null, invite_expires_at: null, entered_at: null, closed_at: null, consent_at: null, consent_version: null, consent_withdrawn_at: null, guardian_ok_at: null, ...over });
const INSIDE = { entered_at: "2026-10-05T09:00:00Z", consent_at: "2026-10-05T09:05:00Z", consent_version: CONSENT_VERSION };
const identity = (s: MockState) => (s.tables.athletes[0].data as { identity: Access }).identity;

/** Una scheda con l'email, e nome e contatto gia' scritti nelle Impostazioni. */
async function start(page: Page, o: { who?: MockState["who"]; row?: Access; change?: (s: MockState) => void } = {}) {
  const s = createState();
  identity(s).email = EMAIL;
  Object.assign(s.tables.app_settings[0], { privacy_name: "Marco Testa", privacy_contact: "marco@example.com" });
  if (o.row) s.tables.athlete_access = [access(o.row)];
  s.who = o.who ?? "coach";
  o.change?.(s);
  await installMockBackend(page, s);
  return s;
}
const athlete = { athlete: ATHLETE_ID };
const side = (page: Page) => page.locator(".nx-week-side");
/** Le chiamate alle tabelle e alle funzioni del coach: un atleta non ne fa. */
function coachCalls(page: Page) {
  const calls: string[] = [];
  page.on("request", (r) => { if (/rest\/v1\/(?!rpc\/my_)|functions\/v1\/(?!athlete-a)|intervals\.icu/.test(r.url()) && r.method() !== "OPTIONS") calls.push(r.url()); });
  return calls;
}

test.describe("il coach", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("copia l'invito, lo rivede nella riga, e il nuovo fa scadere quello di prima", async ({ page }) => {
    const s = await start(page);
    await page.goto(CARD);
    await expect(side(page).getByText("nessun invito", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Copia l'invito" }).click();
    await expect(page.getByText(/^Copiato: mandalo tu/)).toBeVisible();
    await expect(page.getByText(/Vale una volta sola, fino a domani alle 10:00/)).toBeVisible();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toMatch(/^Ciao Giulia, da qui entri in PCoach: http:\/\/localhost:\d+\/PCoach\/#\/invito\/[\w-]{43}\r?\n/);
    await expect(page.getByLabel("Messaggio da mandare")).toHaveValue(text.replace(/\r/g, ""));
    await expect(side(page).getByText("invito di oggi, non ancora usato")).toBeVisible();
    await expect(page.locator('.nx-fact:has([data-part="accesso"])')).toContainText("invito di oggi");
    await page.getByRole("button", { name: "Copia un nuovo collegamento" }).click();
    await expect.poll(() => Object.keys(s.invites).length).toBe(1);
    expect(text).not.toContain(Object.keys(s.invites)[0]);
    await page.getByRole("button", { name: "Annulla l'invito" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Annulla l'invito" }).click();
    await expect(side(page).getByText("nessun invito", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Messaggio da mandare")).toHaveCount(0);
  });

  test("senza email, senza nome e contatto, o con un possibile minorenne si dice che cosa manca", async ({ page }) => {
    const s = await start(page, { change: (s) => { identity(s).email = ""; delete identity(s).birth_year; Object.assign(s.tables.app_settings[0], { privacy_name: null, privacy_contact: null }); } });
    await page.goto(CARD);
    await page.getByRole("button", { name: "Scrivi l'email" }).click();
    await expect(page.getByLabel("Email")).toBeFocused();
    await page.getByLabel("Email").fill(EMAIL);
    await page.goto(CARD);
    await page.getByRole("button", { name: "Scrivi l'anno" }).click();
    await expect(page.getByLabel("Anno di nascita")).toBeFocused();
    await page.getByLabel("Anno di nascita").fill("2009");
    await page.goto(CARD);
    await expect(page.getByText("Salva la scheda, poi invita.")).toBeVisible();
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await page.getByRole("link", { name: "Scrivilo in Impostazioni" }).click();
    await page.getByLabel("Nome e cognome").fill("Marco Testa");
    await page.getByLabel("Email o telefono").fill("marco@example.com");
    await page.getByText("Che cosa legge l'atleta").click();
    await expect(page.getByText("Scrivi a Marco Testa: marco@example.com.")).toBeVisible();
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await expect.poll(() => s.tables.app_settings[0].privacy_contact).toBe("marco@example.com");
    await expect(page.getByText("Impostazioni salvate.")).toBeVisible();
    await page.goto(CARD);
    const button = page.getByRole("button", { name: "Copia l'invito" });
    await expect(button).toBeDisabled();
    await page.getByRole("checkbox", { name: /un genitore mi ha dato il consenso/ }).check({ force: true });
    await button.click();
    await expect(page.getByText(/^Copiato: mandalo tu/)).toBeVisible();
    expect(s.accessCalls.at(-1)).toMatchObject({ action: "invite", guardian: true });
    await expect(page.getByText("Consenso di un genitore segnato il 10 ott 2026.")).toBeVisible();
  });

  test("toglie l'accesso, e cambiata l'email sceglie se vale anche per entrare", async ({ page }) => {
    const s = await start(page, { row: { ...INSIDE, email: "vecchia@example.com" } });
    await page.goto(CARD);
    await expect(side(page).locator(".nx-pairs > div")).toHaveText([/Stato\s*entra dal 5 ott/, /Ha accettato la privacy\s*il 5 ott/, /Notifiche\s*spente/]);
    await expect(page.getByText("Entra ancora con vecchia@example.com.")).toBeVisible();
    await page.getByRole("button", { name: `Usa ${EMAIL} anche per entrare` }).click();
    await expect(page.getByText(`Da adesso entra con ${EMAIL}.`)).toBeVisible();
    await expect(page.getByText("Entra ancora con")).toHaveCount(0);
    await page.getByRole("button", { name: "Togli l'accesso" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Lascia così" }).click();
    expect(s.tables.athlete_access[0].closed_at).toBeNull();
    await page.getByRole("button", { name: "Togli l'accesso" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Togli l'accesso" }).click();
    await expect(side(page).getByText("accesso tolto il 10 ott", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Copia l'invito" })).toBeVisible();
  });

  test("email cambiata dopo l'invito: si vede a chi è intestato, e prima di invitare si salva", async ({ page }) => {
    const s = await start(page, { row: { email: "vecchia@example.com", invited_at: "2026-10-10T07:00:00Z", invite_expires_at: "2026-10-11T07:00:00Z" } });
    await page.goto(CARD);
    await expect(page.getByText("L'invito è per vecchia@example.com.")).toBeVisible();
    await page.goto(`./#/atleta/${ATHLETE_ID}/profilo?parte=dati`);
    await page.getByLabel("Email").fill("terza@example.com");
    await page.goto(CARD);
    await expect(page.getByText("Salva la scheda, poi invita.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Copia un nuovo collegamento" })).toHaveCount(0);
    // Togliere si può sempre.
    await expect(page.getByRole("button", { name: "Annulla l'invito" })).toBeVisible();
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await page.getByRole("button", { name: "Copia un nuovo collegamento" }).click();
    await expect(page.getByText("L'invito è per")).toHaveCount(0);
    expect(s.tables.athlete_access[0].email).toBe("terza@example.com");
  });

  test("il server rifiuta: si legge perché, e non c'è nessun messaggio da mandare", async ({ page }) => {
    await start(page, { change: (s) => { s.accessError = { code: "taken", error: "Con questa email entra già un altro atleta." }; } });
    await page.goto(CARD);
    await page.getByRole("button", { name: "Copia l'invito" }).click();
    await expect(page.getByText("Con questa email entra già un altro atleta.")).toBeVisible();
    await expect(page.getByLabel("Messaggio da mandare")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Copia l'invito" })).toBeEnabled();
  });

  test("consenso ritirato: si vede in Squadra, e il browser non legge più Intervals.icu", async ({ page }) => {
    const reads: string[] = [];
    page.on("request", (r) => { if (r.url().startsWith("https://intervals.icu/")) reads.push(r.url()); });
    await start(page, { row: { ...INSIDE, consent_at: null, consent_withdrawn_at: "2026-10-09T08:00:00Z" } });
    await page.goto("./#/");
    await expect(page.getByText("Consenso ritirato").first()).toBeVisible();
    await page.goto(CARD);
    await expect(page.getByText("Ha ritirato il consenso il 9 ott")).toBeVisible();
    await page.goto(`./#/atleta/${ATHLETE_ID}/profilo?parte=intervals`);
    await expect(side(page).getByText("Ferma: l'atleta ha ritirato il consenso")).toBeVisible();
    await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);
    await page.waitForTimeout(500);
    expect(reads).toEqual([]);
  });

  test("consenso ritirato con PCoach già aperto: la scheda non legge; tolto anche l'accesso, il motivo resta", async ({ page }) => {
    const reads: string[] = [];
    page.on("request", (r) => { if (r.url().startsWith("https://intervals.icu/")) reads.push(r.url()); });
    const s = await start(page, { row: INSIDE });
    await page.goto("./#/");
    await expect(page.getByRole("heading", { name: "Squadra" })).toBeAttached();
    await expect(page.getByText("Giulia Ferri").first()).toBeVisible();
    Object.assign(s.tables.athlete_access[0], { consent_at: null, consent_withdrawn_at: "2026-10-10T07:50:00Z" });
    await page.goto(CARD);
    await expect(page.getByText("Ha ritirato il consenso il 10 ott")).toBeVisible();
    await page.waitForTimeout(500);
    expect(reads).toEqual([]);
    await page.getByRole("button", { name: "Togli l'accesso" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Togli l'accesso" }).click();
    await expect(side(page).getByText("accesso tolto il 10 ott", { exact: true })).toBeVisible();
    await expect(page.getByText("Ha ritirato il consenso il 10 ott")).toBeVisible();
  });
});

test.describe("chi ha il collegamento", () => {
  const invited = (s: MockState) => { s.invites[TOKEN] = ATHLETE_ID; };

  test("sceglie la password, legge, accetta e vede i suoi dati; il coach non gli carica niente", async ({ page }) => {
    const calls = coachCalls(page);
    const s = await start(page, { who: "signed-out", row: {}, change: invited });
    await page.goto(`./#/invito/${TOKEN}`);
    await expect(page.getByRole("heading", { name: "Ciao Giulia" })).toBeVisible();
    await expect(page).toHaveTitle("Invito – PCoach");
    await expect(page.getByLabel("Entri con")).toHaveValue(EMAIL);
    // Aprirlo non lo consuma: l'anteprima di WhatsApp non lo brucia.
    expect(Object.keys(s.invites)).toEqual([TOKEN]);
    const password = page.getByLabel(/^Password, almeno 8/);
    await password.fill("corta");
    await page.getByRole("button", { name: "Continua" }).click();
    await expect(page.getByText("Almeno 8 caratteri.")).toBeVisible();
    await expect(password).toBeFocused();
    await page.getByRole("switch", { name: "Mostra la password" }).check({ force: true });
    await expect(password).toHaveAttribute("type", "text");
    await password.fill("salita-lunga");
    await page.getByRole("button", { name: "Continua" }).click();
    await expect(page.getByRole("heading", { name: "Che cosa vede il tuo coach" })).toBeVisible();
    await expect(page.getByText("Marco Testa. Nessun altro atleta")).toBeVisible();
    await page.getByRole("button", { name: "Accetto", exact: true }).click();
    await expect(page.getByText(/Per entrare serve il tuo sì/)).toBeVisible();
    await page.getByRole("checkbox", { name: /dati sulla mia salute/ }).check({ force: true });
    await page.getByRole("button", { name: "Accetto", exact: true }).click();
    // La prima volta guarda che cosa ha scritto il coach; poi non glielo si chiede piu'.
    await expect(page.getByRole("heading", { name: "È tutto giusto?" })).toBeVisible();
    await expect(page.getByText("Giulia Ferri")).toBeVisible();
    await page.getByRole("button", { name: "È tutto giusto", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Sabato 10 ottobre" })).toBeVisible();
    await page.getByRole("link", { name: "Giulia" }).click();
    await expect(page.getByRole("heading", { name: "I tuoi dati" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "È tutto giusto?" })).toHaveCount(0);
    await expect(page.getByText("Giulia Ferri")).toBeVisible();
    await expect(page.getByText("corsa, bici")).toBeVisible();
    expect(s.tables.athlete_access[0]).toMatchObject({ consent_version: CONSENT_VERSION, entered_at: `${TODAY}T08:00:00.000Z` });
    await page.reload();
    await expect(page.getByRole("heading", { name: "I tuoi dati" })).toBeVisible();
    expect(calls).toEqual([]);
    // Un indirizzo del coach non apre niente di piu'.
    await page.goto(`./#/atleta/${ATHLETE_ID}/piano`);
    await expect(page.getByRole("heading", { name: "Sabato 10 ottobre" })).toBeVisible();
    expect(calls).toEqual([]);
  });

  test("non vale più, o il server non risponde: si dice che cosa fare", async ({ page }) => {
    const s = await start(page, { who: "signed-out", row: {} });
    await page.goto(`./#/invito/${TOKEN}`);
    await expect(page.getByRole("heading", { name: "Questo collegamento non vale più" })).toBeVisible();
    s.accessError = { code: "network", error: "Non riesco a leggere l'invito: riprova." };
    s.invites["u".repeat(43)] = ATHLETE_ID;
    await page.goto(`./#/invito/${"u".repeat(43)}`);
    await expect(page.getByText("Non riesco a leggere l'invito: riprova.")).toBeVisible();
    await page.getByRole("button", { name: "Riprova" }).click();
    await expect(page.getByRole("heading", { name: "Ciao Giulia" })).toBeVisible();
  });

  test("la risposta si perde per strada: riprovando entra lo stesso", async ({ page }) => {
    await start(page, { who: "signed-out", row: {}, change: invited });
    await page.goto(`./#/invito/${TOKEN}`);
    await page.getByLabel(/^Password, almeno 8/).fill("salita-lunga");
    let lost = false;
    await page.route("**/functions/v1/athlete-access", async (route) => {
      if (lost || route.request().method() === "OPTIONS") return route.fallback();
      lost = true;
      // Il server la esegue, e la connessione cade prima della risposta.
      await page.evaluate((body) => fetch("http://e2e.supabase.test/functions/v1/athlete-access?di-nascosto", { method: "POST", headers: { "Content-Type": "application/json" }, body }), route.request().postData()!);
      await route.abort();
    });
    await page.getByRole("button", { name: "Continua" }).click();
    await expect(page.getByText(/Non riesco a raggiungere il server/)).toBeVisible();
    await page.getByRole("button", { name: "Continua" }).click();
    await expect(page.getByRole("heading", { name: "Che cosa vede il tuo coach" })).toBeVisible();
  });

  test("password dimenticata: con lo stesso collegamento se ne sceglie una nuova", async ({ page }) => {
    const s = await start(page, { who: "signed-out", row: INSIDE, change: (s) => { invited(s); s.passwords[EMAIL] = "vecchia-password"; } });
    await page.goto(`./#/invito/${TOKEN}`);
    await expect(page.getByText("Scegli una nuova password.")).toBeVisible();
    await page.getByLabel(/^Password, almeno 8/).fill("nuova-password");
    await page.getByRole("button", { name: "Salva ed entra" }).click();
    await expect(page.getByRole("heading", { name: "Sabato 10 ottobre" })).toBeVisible();
    expect(s.passwords[EMAIL]).toBe("nuova-password");
  });

  test("il coach che apre il collegamento non lo consuma e non esce senza volerlo", async ({ page }) => {
    const s = await start(page, { row: {}, change: invited });
    await page.goto(`./#/invito/${TOKEN}`);
    await expect(page.getByRole("heading", { name: "Questo collegamento è per l'atleta" })).toBeVisible();
    expect(s.accessCalls).toEqual([]);
    await page.getByRole("link", { name: "Torna a PCoach" }).click();
    await expect(page.getByRole("heading", { name: "Squadra" })).toBeAttached();
    await page.goBack();
    await page.getByRole("button", { name: "Esci e continua qui" }).click();
    await expect(page.getByRole("heading", { name: "Ciao Giulia" })).toBeVisible();
  });
});

test.describe("l'atleta", () => {
  test("cambia la password solo sapendo quella di adesso", async ({ page }) => {
    const s = await start(page, { who: athlete, row: INSIDE, change: (s) => { s.passwords[EMAIL] = "di-adesso"; } });
    await page.goto("./#/tu");
    await page.getByText("Cambia la password").first().click();
    const [now, next, go] = [page.getByLabel("Password di adesso"), page.getByLabel(/^Password nuova/), page.getByRole("button", { name: "Cambia la password" })];
    await now.fill("sbagliata");
    await next.fill("quella-nuova");
    await go.click();
    await expect(page.getByText("Non è la password di adesso.")).toBeVisible();
    await expect(now).toBeFocused();
    await now.fill("di-adesso");
    await next.fill("di-adesso");
    await go.click();
    await expect(page.getByText("È la stessa di adesso.")).toBeVisible();
    await next.fill("quella-nuova");
    await go.click();
    await expect(page.getByText("Password cambiata.")).toBeVisible();
    expect(s.passwords[EMAIL]).toBe("quella-nuova");
  });

  test("scarica i suoi dati, ritira il consenso e può ripensarci", async ({ page }) => {
    const s = await start(page, { who: athlete, row: INSIDE });
    await page.goto("./#/tu");
    await page.getByText("Che cosa vede il tuo coach").click();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Scarica i tuoi dati" }).click();
    expect((await download).suggestedFilename()).toBe(`pcoach-i-tuoi-dati-${TODAY}.json`);
    await page.getByRole("button", { name: "Ritira il consenso" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Ritira il consenso" }).click();
    await expect(page.getByText("Hai ritirato il consenso", { exact: true })).toBeVisible();
    await expect(page.getByText("Giulia Ferri")).toHaveCount(0);
    expect(s.tables.athlete_access[0].consent_withdrawn_at).toBeTruthy();
    await page.reload();
    await expect(page.getByText("Hai ritirato il consenso", { exact: true })).toBeVisible();
    await page.getByRole("checkbox", { name: /dati sulla mia salute/ }).check({ force: true });
    await page.getByRole("button", { name: "Accetto", exact: true }).click();
    await expect(page.getByRole("heading", { name: "I tuoi dati" })).toBeVisible();
  });

  test("può non accettare, e allora PCoach si ferma; le notifiche del coach su quel telefono si spengono", async ({ page }) => {
    await page.addInitScript(() => {
      const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/coach", toJSON: () => ({}), unsubscribe: async () => { localStorage.setItem("spente", "1"); return true; } };
      navigator.serviceWorker.getRegistration = async () => ({ pushManager: { getSubscription: async () => (localStorage.getItem("spente") ? null : sub) } }) as never;
    });
    const s = await start(page, { who: athlete, row: { entered_at: INSIDE.entered_at } });
    await page.goto("./#/");
    await expect.poll(() => page.evaluate(() => localStorage.getItem("spente"))).toBe("1");
    await page.getByRole("button", { name: "Non accetto" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Torna al testo" }).click();
    expect(s.accessCalls).toEqual([]);
    await page.getByRole("button", { name: "Non accetto" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Non accetto" }).click();
    await expect(page.getByText("Non hai accettato", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Non accetto" })).toHaveCount(0);
    expect(s.accessCalls).toMatchObject([{ action: "withdraw" }]);
  });

  test("testo cambiato: lo rilegge; accesso tolto: lo sa, ed esce", async ({ page }) => {
    const s = await start(page, { who: athlete, row: { ...INSIDE, consent_version: "2026-01" } });
    await page.goto("./#/");
    await expect(page.getByText("Il testo è cambiato: rileggilo prima di continuare.")).toBeVisible();
    s.tables.athlete_access[0].closed_at = "2026-10-10T08:00:00Z";
    await page.reload();
    await expect(page.getByRole("heading", { name: "Non puoi entrare" })).toBeVisible();
    await page.getByRole("button", { name: "Esci" }).click();
    await expect(page.getByRole("button", { name: "Accedi" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: "Accedi" })).toBeVisible();
  });
});

test("dall'ingresso, il coach trova Squadra e l'atleta i suoi dati; se il server tace si riprova", async ({ page }) => {
  const s = await start(page, { who: "signed-out", row: INSIDE, change: (s) => { s.passwords[EMAIL] = "salita-lunga"; s.roleDown = true; } });
  await page.goto("./#/");
  const login = async (email: string, password: string) => {
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Accedi" }).click();
  };
  await login(EMAIL, "salita-lunga");
  await expect(page.getByText("Il server non risponde: controlla la connessione e riprova.")).toBeVisible();
  s.roleDown = false;
  await page.getByRole("button", { name: "Riprova" }).click();
  await expect(page.getByRole("heading", { name: "Sabato 10 ottobre" })).toBeVisible();
  await page.getByRole("link", { name: "Giulia" }).click();
  await page.getByRole("button", { name: "Esci" }).click();
  await login("coach@example.com", "qualunque");
  await expect(page.getByRole("heading", { name: "Squadra" })).toBeAttached();
  // Su un dispositivo gia' del coach PCoach parte anche se il server non dice chi e'.
  s.roleDown = true;
  await page.reload();
  await expect(page.getByRole("heading", { name: "Squadra" })).toBeAttached();
});

/** Da quali dispositivi si esce: `local` solo da questo, `others` da tutti gli altri. */
function logouts(page: Page) {
  const list: (string | null)[] = [];
  page.on("request", (r) => { const url = new URL(r.url()); if (url.pathname === "/auth/v1/logout" && r.method() === "POST") list.push(url.searchParams.get("scope")); });
  return list;
}
test.describe("La password del coach", () => {
  const MINE = "coach@example.com";
  test("si cambia dalle Impostazioni sapendo quella di adesso", async ({ page }) => {
    const s = await start(page, { change: (s) => { s.passwords[MINE] = "di-adesso"; } });
    const outs = logouts(page);
    await page.goto("./#/impostazioni");
    await page.getByRole("button", { name: /^Password/ }).click();
    const box = page.locator("form").filter({ has: page.getByLabel("Password di adesso") });
    const [now, fresh, go] = [box.getByLabel("Password di adesso"), box.getByLabel(/^Password nuova/), box.getByRole("button", { name: "Cambia la password" })];
    await now.fill("sbagliata");
    await fresh.fill("corta");
    await go.click();
    await expect(box.getByText("Almeno 8 caratteri.")).toBeVisible();
    await expect(fresh).toBeFocused();
    await fresh.fill("quella-nuova");
    await go.click();
    await expect(box.getByText("Non è la password di adesso.")).toBeVisible();
    await expect(now).toBeFocused();
    await now.fill("di-adesso");
    await go.click();
    await expect(page.getByText("Password cambiata.")).toBeVisible();
    expect(s.passwords[MINE]).toBe("quella-nuova");
    // «Esci» vale solo per un dispositivo: gli altri si chiudono da qui.
    expect(outs).toEqual(["others"]);
    // Resta dentro, sulla stessa pagina, e niente risulta da salvare.
    await expect(page).toHaveURL(/#\/impostazioni/);
    await expect(page.getByText("Modifiche non salvate")).toHaveCount(0);
  });
});
