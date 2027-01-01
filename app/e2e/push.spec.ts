// Notifiche sul dispositivo (ADR 0098): si accendono dalle Impostazioni, arrivano con PCoach chiuso e aprono la pagina giusta.
// Il servizio del browser non c'e' nelle prove: l'indirizzo di consegna e' finto, il resto (permesso, file delle notifiche,
// notifica mostrata) e' quello vero di Chromium.
import { expect, test, type Page } from "@playwright/test";
import { ATHLETE_ID, createState, installMockBackend, type MockState } from "./mockBackend";
import { ownState } from "./ownState";

test.describe.configure({ mode: "parallel" });
type Any = Record<string, any>;
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/prova";
const PAGE = "./#/impostazioni?parte=notifiche";
const devices = (s: MockState) => s.tables.push_subscriptions ?? [];

async function start(page: Page, o: { permission?: "granted" | "denied" | "closed" | "ios" | "none"; on?: boolean; of?: string; change?: (s: MockState) => void } = {}) {
  const s = createState();
  o.change?.(s);
  await installMockBackend(page, s);
  const permission = o.permission ?? "granted";
  // Chi le ha accese qui la volta prima.
  if (o.of) await page.addInitScript((of) => { if (!sessionStorage.getItem("gia-di")) { localStorage.setItem("pcoach-notifiche-di", of); sessionStorage.setItem("gia-di", "1"); } }, o.of);
  await page.addInitScript(({ permission, endpoint, on }) => {
    if (permission === "ios" || permission === "none") {
      Reflect.deleteProperty(window, "PushManager");
      if (permission === "ios") Object.defineProperty(navigator, "standalone", { value: false });
      return;
    }
    Object.defineProperty(Notification, "permission", { get: () => (permission === "granted" ? "granted" : permission === "denied" && sessionStorage.getItem("chiesto") ? "denied" : "default") });
    Notification.requestPermission = async () => { sessionStorage.setItem("chiesto", "1"); return permission === "closed" ? "default" : permission as NotificationPermission; };
    const KEY = "prova-push";
    if (on && !sessionStorage.getItem("gia")) { localStorage.setItem(KEY, "1"); sessionStorage.setItem("gia", "1"); }
    const sub = () => ({ endpoint, options: { applicationServerKey: null }, toJSON: () => ({ endpoint, keys: { p256dh: "chiave", auth: "segreto" } }), unsubscribe: async () => { localStorage.removeItem(KEY); return true; } });
    // Accese la volta prima: il file delle notifiche c'e' gia'.
    if (on) navigator.serviceWorker.getRegistration = async () => ({ pushManager: { getSubscription: async () => (localStorage.getItem(KEY) ? sub() : null) } }) as never;
    PushManager.prototype.getSubscription = async () => (localStorage.getItem(KEY) ? sub() : null) as never;
    PushManager.prototype.subscribe = async () => { localStorage.setItem(KEY, "1"); return sub() as never; };
  }, { permission, endpoint: ENDPOINT, on: !!o.on });
  return s;
}
const box = (page: Page) => page.getByRole("switch", { name: /^Su questo (telefono|computer)$/ });

test("si accendono e si spengono subito, e il server conosce il dispositivo", async ({ page }) => {
  const s = await start(page);
  await page.goto(PAGE);
  await expect(box(page)).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Manda una prova" })).toHaveCount(0);
  await box(page).check({ force: true });
  await expect(box(page)).toBeChecked();
  await expect.poll(() => devices(s).map((d) => [d.endpoint, d.p256dh, d.auth])).toEqual([[ENDPOINT, "chiave", "segreto"]]);
  await page.getByRole("button", { name: "Manda una prova" }).click();
  await expect(page.getByText("Mandata: arriva fra pochi secondi.")).toBeVisible();
  // Qui non c'è niente da salvare.
  await expect(page.getByRole("button", { name: "Salva", exact: true })).toHaveCount(0);
  await box(page).uncheck({ force: true });
  await expect(box(page)).not.toBeChecked();
  await expect.poll(() => devices(s).length).toBe(0);
});

test("riaprendo PCoach restano accese; se il server ha perso il dispositivo, lo ritrova", async ({ page }) => {
  const s = await start(page);
  await page.goto(PAGE);
  await box(page).check({ force: true });
  await expect.poll(() => devices(s).length).toBe(1);
  s.tables.push_subscriptions = [];
  await page.reload();
  await expect.poll(() => devices(s).length).toBe(1);
  await expect(box(page)).toBeChecked();
});

test("«Esci» le spegne: chi usa dopo il dispositivo non le riceve", async ({ page }) => {
  const s = await start(page);
  const outs: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/auth/v1/logout") && r.method() === "POST") outs.push(new URL(r.url()).search); });
  await page.goto(PAGE);
  await box(page).check({ force: true });
  await expect.poll(() => devices(s).length).toBe(1);
  if ((page.viewportSize()?.width ?? 0) < 700) await page.getByRole("button", { name: "Impostazioni" }).first().click();
  await page.getByRole("button", { name: "Esci" }).click();
  await expect(page.getByRole("button", { name: "Accedi" })).toBeVisible();
  expect(devices(s)).toHaveLength(0);
  // Gli altri dispositivi restano dentro (ADR 0107).
  expect(outs).toEqual(["?scope=local"]);
  expect(await page.evaluate(() => localStorage.getItem("prova-push"))).toBeNull();
});

test("permesso negato: lo dice, e non c'è una casella che non fa niente", async ({ page }) => {
  const s = await start(page, { permission: "denied" });
  await page.goto(PAGE);
  await box(page).click({ force: true });
  await expect(page.getByText("Il browser le blocca.", { exact: false })).toBeVisible();
  await expect(box(page)).toHaveCount(0);
  expect(devices(s)).toHaveLength(0);
});

test("domanda chiusa senza scegliere: la casella torna vuota e lo dice", async ({ page }) => {
  const s = await start(page, { permission: "closed" });
  await page.goto(PAGE);
  await box(page).click({ force: true });
  await expect(page.getByText("Manca il permesso: riprova e scegli «Consenti».")).toBeVisible();
  await expect(box(page)).not.toBeChecked();
  expect(devices(s)).toHaveLength(0);
});

test("se il server non risponde la casella torna vuota", async ({ page }) => {
  await start(page);
  await page.route("**/functions/v1/notify", (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await page.goto(PAGE);
  await box(page).click({ force: true });
  await expect(page.locator(".nx-note[role=status]")).not.toBeEmpty();
  await expect(box(page)).not.toBeChecked();
});

test("su iPhone, fuori dalla schermata Home, spiega come averle", async ({ page }) => {
  await start(page, { permission: "ios" });
  await page.goto(PAGE);
  await expect(page.getByText("«Aggiungi alla schermata Home»", { exact: false })).toBeVisible();
  await expect(box(page)).toHaveCount(0);
});

test("arriva una notifica, e toccandola si apre la settimana giusta", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["notifications"], { origin: new URL(baseURL!).origin });
  await start(page);
  await page.goto(PAGE);
  await box(page).check({ force: true });
  await expect(box(page)).toBeChecked();
  await expect.poll(() => context.serviceWorkers().length).toBe(1);
  const worker = context.serviceWorkers()[0];
  // Il browser delle prove non ha dove mostrarle: si guarda che cosa il file chiede di mostrare.
  await worker.evaluate(() => {
    const scope = self as unknown as ServiceWorkerGlobalScope & { shown: Any[] };
    scope.shown = [];
    scope.registration.showNotification = async (title, options) => { scope.shown.push({ title, ...options }); };
  });
  const cdp = await context.newCDPSession(page);
  const id = new Promise<string>((done) => cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => { if (e.registrations[0]) done(e.registrations[0].registrationId); }));
  await cdp.send("ServiceWorker.enable");
  const url = `#/atleta/${ATHLETE_ID}/piano?settimana=2026-10-12`;
  await cdp.send("ServiceWorker.deliverPushMessage", { origin: new URL(baseURL!).origin, registrationId: await id, data: JSON.stringify({ title: "Giulia: seduta di domani non partita", body: "", url, tag: "x" }) });
  const shown = () => worker.evaluate(() => (self as unknown as { shown: Any[] }).shown.map((n) => [n.title, n.data.url, n.tag]));
  await expect.poll(shown).toEqual([["Giulia: seduta di domani non partita", url, "x"]]);
  // Il tocco: un evento creato a mano non puo' usare `waitUntil`, quindi gliene si da' uno.
  await worker.evaluate(async () => {
    const scope = self as unknown as ServiceWorkerGlobalScope & { shown: Any[] };
    const tap = new Event("notificationclick") as Any;
    let work: Promise<unknown> = Promise.resolve();
    tap.notification = { data: scope.shown[0].data, close() {} };
    tap.waitUntil = (p: Promise<unknown>) => { work = p; };
    scope.dispatchEvent(tap);
    await work;
  });
  await expect(page).toHaveURL(new RegExp(`/atleta/${ATHLETE_ID}/piano\\?settimana=2026-10-12`));
});

test.describe("sul telefono dell'atleta (ADR 0104)", () => {
  const ask = (page: Page) => page.getByText("Vuoi un avviso se cambia qualcosa?");
  const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 700;

  test("gliele si propone una volta, e si accendono a suo nome", async ({ page }) => {
    const s = await start(page, { change: ownState });
    await page.goto("./#/");
    await expect(page.getByRole("heading", { name: "VO2max 5 × 4'" })).toBeVisible();
    // Dal computer non si chiede: si accendono da «I tuoi dati».
    if (isPhone(page)) {
      await page.getByRole("button", { name: "Sì, avvisami" }).click();
      await expect(ask(page)).toHaveCount(0);
    } else {
      await expect(ask(page)).toHaveCount(0);
      await page.goto("./#/tu");
      await box(page).check({ force: true });
    }
    await expect.poll(() => devices(s).map((d) => d.athlete_id)).toEqual([ATHLETE_ID]);
    await page.goto("./#/tu");
    await expect(box(page)).toBeChecked();
    await page.getByRole("button", { name: "Esci" }).click();
    await expect(page.getByRole("button", { name: "Accedi" })).toBeVisible();
    expect(devices(s)).toHaveLength(0);
  });

  test("«Non ora» e un no del telefono non si richiedono", async ({ page }) => {
    test.skip(!isPhone(page), "la domanda è solo sul telefono");
    const s = await start(page, { change: ownState });
    await page.goto("./#/");
    await page.getByRole("button", { name: "Non ora" }).click();
    await expect(page.getByRole("heading", { name: "VO2max 5 × 4'" })).toBeFocused();
    await page.reload();
    await expect(page.getByRole("heading", { name: "VO2max 5 × 4'" })).toBeVisible();
    await expect(ask(page)).toHaveCount(0);
    expect(devices(s)).toHaveLength(0);
  });

  test("accese da un'altra persona su questo dispositivo: si spengono appena entra", async ({ page }) => {
    const s = await start(page, { on: true, of: "un-altro", change: (x) => { ownState(x); x.tables.push_subscriptions = [{ endpoint: ENDPOINT, p256dh: "chiave", auth: "segreto", athlete_id: null }]; } });
    await page.goto("./#/");
    await expect.poll(() => page.evaluate(() => localStorage.getItem("prova-push"))).toBeNull();
    expect(devices(s).filter((d) => d.athlete_id === ATHLETE_ID)).toHaveLength(0);
  });

  test("accese da lui, restano accese riaprendo PCoach", async ({ page }) => {
    const s = await start(page, { on: true, of: `user-${ATHLETE_ID}`, change: ownState });
    await page.goto("./#/tu");
    await expect(box(page)).toBeChecked();
    await expect.poll(() => devices(s).map((d) => d.athlete_id)).toEqual([ATHLETE_ID]);
  });

  test("il coach che entra dopo un atleta non riceve le sue; le proprie, accese prima della 1.48.0, restano", async ({ page }) => {
    const s = await start(page, { on: true, of: "un-altro" });
    await page.goto(PAGE);
    await expect.poll(() => page.evaluate(() => localStorage.getItem("prova-push"))).toBeNull();
    await expect(box(page)).not.toBeChecked();
    expect(devices(s)).toHaveLength(0);
    await page.evaluate(() => { localStorage.setItem("prova-push", "1"); localStorage.removeItem("pcoach-notifiche-di"); });
    await page.reload();
    await expect(box(page)).toBeChecked();
  });
});
