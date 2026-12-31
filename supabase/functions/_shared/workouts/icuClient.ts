// Trasporto verso Intervals.icu: timeout, nuovi tentativi, messaggi leggibili. Modulo condiviso senza dipendenze da
// Deno: rete e attese si possono sostituire, cosi' i casi «risposta persa» si provano senza rete.
//
// Una creazione (POST) senza risposta non si ripete mai da sola: Intervals.icu puo' averla gia' eseguita, e ripeterla
// creerebbe un doppione. Chi la chiede rilegge e decide (sendOnce.ts, ADR 0089).
import { icuUrl } from "./activityRpe.ts";

export const ICU_TIMEOUT_MS = 10_000;
const RETRIES = 2;

/** `uncertain`: la scrittura puo' essere avvenuta anche se la risposta non e' arrivata. */
export type IcuResult = { ok: true; status: number; data: unknown } | { ok: false; status: number; error: string; uncertain: boolean };

/** Una chiamata a Intervals.icu con la chiave dell'atleta gia' dentro. */
export type IcuCall = (method: string, path: string, body?: unknown) => Promise<IcuResult>;

export interface IcuEnv {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<unknown>;
}
const DEFAULT_ENV: IcuEnv = { fetch: (...args) => fetch(...args), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };

export async function icuRequest(apiKey: string, method: string, path: string, body?: unknown, env: IcuEnv = DEFAULT_ENV): Promise<IcuResult> {
  const auth = "Basic " + btoa("API_KEY:" + apiKey);
  const creates = method === "POST";
  let last: IcuResult = { ok: false, status: 0, error: "Nessun tentativo eseguito.", uncertain: false };
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ICU_TIMEOUT_MS);
    try {
      const res = await env.fetch(icuUrl(path), {
        method,
        headers: { Authorization: auth, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text();
      clearTimeout(timer);
      let data: unknown = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      if (res.ok) return { ok: true, status: res.status, data };
      if (res.status === 401 || res.status === 403) {
        return { ok: false, status: res.status, error: "Chiave Intervals.icu non valida o senza permesso di scrittura sul calendario.", uncertain: false };
      }
      if (res.status === 404) return { ok: false, status: 404, error: "Evento non trovato su Intervals.icu.", uncertain: false };
      if (res.status === 429 || res.status >= 500) {
        const refused = res.status === 429;
        last = { ok: false, status: res.status, error: refused ? "Intervals.icu ha risposto 429 (troppe richieste)." : `Intervals.icu ha risposto ${res.status}.`, uncertain: !refused && creates };
        // 429: la richiesta e' stata rifiutata, si puo' ripetere. Un 5xx puo' arrivare dopo la creazione.
        if (creates && !refused) return last;
        const retryAfter = Number(res.headers.get("Retry-After"));
        if (attempt < RETRIES) await env.sleep(Math.min(10, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : attempt ? 3 : 1) * 1000);
        continue;
      }
      const detail = typeof data === "object" && data && "error" in data ? String((data as { error: unknown }).error) : "";
      return { ok: false, status: res.status, error: `Intervals.icu ha rifiutato la richiesta (${res.status})${detail ? ": " + detail.slice(0, 200) : ""}.`, uncertain: false };
    } catch (err) {
      clearTimeout(timer);
      const timeout = err instanceof DOMException && err.name === "AbortError";
      // Dopo un timeout o un errore di rete non sappiamo se la scrittura e' avvenuta.
      last = {
        ok: false, status: 0, uncertain: method !== "GET",
        error: timeout ? `Intervals.icu non ha risposto entro ${ICU_TIMEOUT_MS / 1000} secondi.` : "Impossibile contattare Intervals.icu.",
      };
      if (creates) return last;
      if (attempt < RETRIES) await env.sleep((attempt ? 3 : 1) * 1000);
    }
  }
  return last;
}
