// Client della Edge Function "notify" (ADR 0098): la chiave pubblica per accendere le notifiche, e la notifica di prova.
import { supabase, supabaseAnonKey, supabaseUrl } from "./supabase";

export type NotifyAnswer<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

async function call<T>(body: Record<string, unknown>): Promise<NotifyAnswer<T>> {
  const token = (await supabase?.auth.getSession())?.data.session?.access_token;
  if (!token) return { ok: false, error: "Sessione non valida: effettua di nuovo l'accesso." };
  try {
    const res = await fetch(supabaseUrl.replace(/\/$/, "") + "/functions/v1/notify", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, apikey: supabaseAnonKey }, body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.error) return { ok: false, code: data?.code, error: data?.error || "Il server non ha risposto come previsto: riprova fra qualche minuto." };
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, error: "Non riesco a raggiungere il server: controlla la connessione e riprova." };
  }
}

export const readPushKey = () => call<{ public_key: string }>({ action: "key" });
export const sendTestPush = (endpoint: string) => call<{ ok: true }>({ action: "test", endpoint });
