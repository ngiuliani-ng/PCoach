// Client della Edge Function "athlete-access" (ADR 0101): inviti del coach, ingresso con il collegamento, consenso dell'atleta.
// La stessa chiamata serve a "athlete-app" (services/own.ts).
import { supabase, supabaseAnonKey, supabaseUrl } from "./supabase";

/** `code`: il motivo di un rifiuto; "network" se il server non ha risposto. */
export type AccessAnswer<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

/** `open`: chi ha il collegamento non e' ancora entrato, e basta il suo codice. */
export async function callFunction<T>(name: "athlete-access" | "athlete-app", body: Record<string, unknown>, open = false, waitMs = 30_000): Promise<AccessAnswer<T>> {
  const token = open ? "" : (await supabase?.auth.getSession())?.data.session?.access_token;
  if (!open && !token) return { ok: false, error: "Sessione scaduta: entra di nuovo." };
  // Una rete che non risponde e non fallisce lascerebbe la pagina ad aspettare senza «Riprova».
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), waitMs);
  try {
    const res = await fetch(supabaseUrl.replace(/\/$/, "") + `/functions/v1/${name}`, {
      method: "POST", headers: { "Content-Type": "application/json", apikey: supabaseAnonKey, ...(token ? { Authorization: "Bearer " + token } : {}) }, body: JSON.stringify(body), signal: stop.signal
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.ok === false || data.error) return { ok: false, code: data?.code, error: data?.error || "Il server non ha risposto come previsto: riprova fra qualche minuto." };
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, code: "network", error: "Non riesco a raggiungere il server: controlla la connessione e riprova." };
  } finally {
    clearTimeout(timer);
  }
}

const call = <T>(body: Record<string, unknown>, open = false) => callFunction<T>("athlete-access", body, open);

export const createInvite = (athleteId: string, guardian: boolean) => call<{ token: string; expires_at: string }>({ action: "invite", athlete_id: athleteId, guardian });
export const closeAccess = (athleteId: string) => call<object>({ action: "close", athlete_id: athleteId });
export const alignEmail = (athleteId: string) => call<object>({ action: "email", athlete_id: athleteId });

export const lookInvite = (token: string) => call<{ name: string; email: string; again: boolean }>({ action: "look", token }, true);
export const enterWithInvite = (token: string, password: string) => call<{ email: string }>({ action: "enter", token, password }, true);

export const giveConsent = (version: string) => call<object>({ action: "consent", version });
export const withdrawConsent = () => call<object>({ action: "withdraw" });
