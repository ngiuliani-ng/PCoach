// Notifiche su questo dispositivo (ADR 0098). Accese vuol dire due cose insieme: il browser ha un indirizzo a cui consegnare,
// e il server lo conosce. Si accendono e si spengono subito, senza «Salva».
import { readonly, ref } from "vue";
import type { Router } from "vue-router";
import { fromBase64Url, toBase64Url } from "@shared/push/webpush.ts";
import { readPushKey, sendTestPush } from "../services/notify";
import { supabase } from "../services/supabase";

/** `install`: iPhone o iPad, che le danno solo all'app nella schermata Home. `none`: questo browser non le ha. */
export type PushState = "unknown" | "on" | "off" | "denied" | "install" | "none";
const state = ref<PushState>("unknown");
const busy = ref(false);
export const pushState = readonly(state);
export const pushBusy = readonly(busy);

/** Di chi sono quelle accese qui: il browser ne ha una sola per tutti, e chi entra dopo riceverebbe quelle di un altro. */
const OWNER_KEY = "pcoach-notifiche-di";
const ownerOf = (): string => { try { return localStorage.getItem(OWNER_KEY) ?? ""; } catch { return ""; } };
function setOwner(id: string) { try { if (id) localStorage.setItem(OWNER_KEY, id); else localStorage.removeItem(OWNER_KEY); } catch { /* memoria del browser non disponibile */ } }
const me = async (): Promise<string> => (await supabase?.auth.getSession())?.data.session?.user.id ?? "";

const SCRIPT = `${import.meta.env.BASE_URL}push-sw.js`;
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isApple = () => "standalone" in navigator && !(navigator as { standalone?: boolean }).standalone;

async function current(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
  return (await registration?.pushManager.getSubscription()) ?? null;
}
async function store(sub: PushSubscription): Promise<boolean> {
  const { endpoint, keys } = sub.toJSON();
  if (!supabase || !endpoint || !keys?.p256dh || !keys.auth) return false;
  const { error } = await supabase.from("push_subscriptions").upsert({ endpoint, p256dh: keys.p256dh, auth: keys.auth }, { onConflict: "endpoint" });
  const id = await me();
  if (!error && id) setOwner(id);
  return !error;
}

/**
 * Appena si sa chi e' entrato. Accese da un altro su questo dispositivo: si spengono, e chi e' entrato decide se riaccenderle.
 * `known` false: senza il nome di chi le ha accese si spengono lo stesso (fino alla 1.47.0 le aveva solo il coach).
 */
export async function claimPush(known: boolean): Promise<void> {
  const [owner, id] = [ownerOf(), await me()];
  // Sessione finita proprio adesso: non si sa di chi sono.
  if (!id) return;
  if (owner ? owner !== id : !known) await disablePush();
  setOwner(id);
  await readPush();
}

/** Com'e' adesso. Con le notifiche accese controlla che il server conosca ancora il dispositivo: il browser puo' cambiargli indirizzo. */
export async function readPush(): Promise<void> {
  if (!supported()) { state.value = isApple() ? "install" : "none"; return; }
  if (Notification.permission === "denied") { state.value = "denied"; return; }
  try {
    const sub = Notification.permission === "granted" ? await current() : null;
    state.value = sub ? "on" : "off";
    if (sub) await store(sub);
  } catch {
    state.value = "off";
  }
}

/** Il motivo se non riesce; null se e' andata, o se ha detto di no chi doveva dare il permesso (lo dice lo stato). */
export async function enablePush(): Promise<string | null> {
  if (busy.value) return null;
  busy.value = true;
  try {
    // Prima di tutto il permesso: dopo un'attesa il browser non lo collega piu' al tocco.
    const answer = await Notification.requestPermission();
    if (answer !== "granted") { state.value = answer === "denied" ? "denied" : "off"; return null; }
    const key = await readPushKey();
    if (!key.ok) return key.error;
    await navigator.serviceWorker.register(SCRIPT, { updateViaCache: "none" });
    const registration = await navigator.serviceWorker.ready;
    let sub = await registration.pushManager.getSubscription();
    // Nato con un'altra chiave del server: non riceverebbe niente.
    const used = sub?.options.applicationServerKey;
    if (sub && used && toBase64Url(new Uint8Array(used)) !== key.data.public_key) { await sub.unsubscribe(); sub = null; }
    sub ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(key.data.public_key) });
    if (!(await store(sub))) { await sub.unsubscribe(); state.value = "off"; return "Non sono riuscito ad accenderle: riprova."; }
    state.value = "on";
    return null;
  } catch {
    state.value = "off";
    return "Questo browser non è riuscito ad accenderle: riprova.";
  } finally {
    busy.value = false;
  }
}

/** Anche senza rete il dispositivo smette: il server lo scopre al primo invio e lo toglie. */
export async function disablePush(): Promise<void> {
  if (!supported() || busy.value) return;
  busy.value = true;
  try {
    const sub = await current();
    if (sub) {
      await sub.unsubscribe();
      await supabase?.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
    }
  } catch { /* gia' spente */ } finally {
    if (state.value === "on") state.value = "off";
    busy.value = false;
  }
}

export async function testPush(): Promise<string | null> {
  const sub = supported() ? await current() : null;
  if (!sub) { state.value = "off"; return "Su questo dispositivo le notifiche non sono accese."; }
  let res = await sendTestPush(sub.endpoint);
  // Il server l'aveva perso: lo si registra di nuovo e si riprova.
  if (!res.ok && res.code === "missing" && await store(sub)) res = await sendTestPush(sub.endpoint);
  return res.ok ? null : res.error;
}

/** Una notifica toccata con PCoach gia' aperto porta alla sua pagina. */
export function openFromPush(router: Router) {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("message", (event) => {
    const { type, url } = (event.data ?? {}) as { type?: string; url?: string };
    if (type === "pcoach-open" && typeof url === "string" && url.startsWith("#/")) void router.push(url.slice(1));
  });
}
