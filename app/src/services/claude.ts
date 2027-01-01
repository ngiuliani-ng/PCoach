// Client per la Edge Function "claude-proxy", che chiama Claude lato server (CORS, chiave mai nel
// browser). Restituisce anche modello, stop_reason e consumo di token, salvati con la generazione.
import { supabase, supabaseUrl, supabaseAnonKey } from "./supabase";
import { PLAN_EFFORT } from "@shared/claude/request.ts";
import { claudeErrorText } from "../domain/claudeErrors";

export interface ClaudeUsage {
  input_tokens?: number;
  output_tokens?: number;
  [key: string]: unknown;
}

export type ClaudeProxyResult =
  | { ok: true; text: string; truncated: boolean; stopReason: string | null; model: string | null; usage: ClaudeUsage | null; id: string | null }
  /** `lost`: la risposta non e' tornata, ma il server puo' averla ricevuta e scritta (ADR 0094). */
  | { ok: false; error: string; lost?: boolean };

export async function callClaudeProxy(
  prompt: { system: string; user: string },
  maxTokens: number,
  model: string,
  generationId?: string
): Promise<ClaudeProxyResult> {
  const url = supabaseUrl.replace(/\/$/, "") + "/functions/v1/claude-proxy";
  // Il bearer è il token della sessione del coach (non la anon key pubblica): la funzione
  // verifica l'identità del chiamante prima di consumare quota Claude.
  const sessionToken = (await supabase?.auth.getSession())?.data.session?.access_token;
  if (!sessionToken) {
    return { ok: false, error: "Sessione non valida: effettua di nuovo l'accesso." };
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + sessionToken,
        apikey: supabaseAnonKey
      },
      body: JSON.stringify({ system: prompt.system, prompt: prompt.user, max_tokens: maxTokens || 4096, model, effort: PLAN_EFFORT, generation_id: generationId })
    });
    const data = await res.json().catch(() => null);
    // 546: la Edge Function ha superato il limite di durata (150 s) prima della risposta di Claude.
    if (res.status === 546) {
      return { ok: false, error: "Claude ha impiegato più del tempo massimo consentito (150 s): riprova o riduci le settimane." };
    }
    if (!res.ok || !data || data.error) {
      return { ok: false, error: data?.error ? claudeErrorText(String(data.error)) : `Il server non ha risposto come previsto (errore ${res.status}). Riprova fra qualche minuto.` };
    }
    // Rifiuto dei filtri di sicurezza di Claude: risposta 200 senza un piano da leggere.
    if (data.stop_reason === "refusal") {
      return { ok: false, error: "Claude ha rifiutato la richiesta: riprova, o riformula il motivo della generazione." };
    }
    return {
      ok: true,
      text: data.text || "",
      truncated: data.stop_reason === "max_tokens",
      stopReason: data.stop_reason ?? null,
      model: data.model ?? null,
      usage: data.usage ?? null,
      id: data.id ?? null
    };
  } catch {
    return { ok: false, error: "Non riesco a raggiungere il server: controlla la connessione e riprova.", lost: true };
  }
}

function parseOrNull(text: string): unknown | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Virgole dimenticate fra un elemento e il successivo: scrivendo una seduta per riga a volte Claude le omette, e il
 * piano intero andrebbe perso. Il contenuto delle stringhe non si tocca; una risposta troncata resta illeggibile.
 */
function withMissingCommas(json: string): string {
  return json.replace(/"(?:\\.|[^"\\])*"|[}\]](?=\s*[{["])/g, (m) => (m.length === 1 ? `${m},` : m));
}

export function extractJsonBlock(text: string): unknown | null {
  const fenced = text.match(/```json\s*([\s\S]*?)```/i) || text.match(/```\s*([\s\S]*?)```/);
  const candidate = (fenced ? fenced[1] : text).trim();
  const whole = parseOrNull(candidate);
  if (whole !== null) return whole;
  // Testo prima o dopo il JSON senza blocco di codice: si prova dalla prima "{" all'ultima "}".
  const from = candidate.indexOf("{");
  const to = candidate.lastIndexOf("}");
  if (from < 0 || to <= from) return null;
  const json = candidate.slice(from, to + 1);
  return parseOrNull(json) ?? parseOrNull(withMissingCommas(json));
}

export async function copyToClipboardFallback(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
