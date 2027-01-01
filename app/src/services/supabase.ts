// Client Supabase centralizzato: unico punto che legge le variabili d'ambiente.
import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const configured = Boolean(url && anonKey);

/**
 * Senza una sessione il database non da' un errore ma nessuna riga: un elenco sembrerebbe vuoto, e una scrittura riuscita.
 * La richiesta allora non parte e conta come non riuscita, per tutti gli store (ADR 0107).
 */
export function needsSession(key: string, send: typeof fetch = (...args) => fetch(...args)): typeof fetch {
  return async (input, init) => {
    const address = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const bearer = new Headers(init?.headers).get("Authorization");
    if (!address.includes("/rest/v1/") || (bearer && bearer !== `Bearer ${key}`)) return send(input, init);
    return new Response(JSON.stringify({ code: "no_session", message: "Nessuna sessione" }), { status: 401, headers: { "Content-Type": "application/json" } });
  };
}

export const supabase = configured ? createClient(url as string, anonKey as string, { global: { fetch: needsSession(anonKey as string) } }) : null;

export const supabaseUrl = url ?? "";
export const supabaseAnonKey = anonKey ?? "";
