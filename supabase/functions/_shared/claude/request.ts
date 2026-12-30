// Parti comuni alle chiamate di PCoach alla Messages API (claude-proxy e weekly-feedback), ADR 0041.
// Modulo puro: niente fetch qui, solo intestazioni, parametri e lettura della risposta.

export const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";

/** Intestazioni: la beta abilita il fallback lato server sui rifiuti (`fallbacks`). */
export function anthropicHeaders(apiKey: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
    "anthropic-beta": "server-side-fallback-2026-07-01",
  };
}

/** Effort esplicito: con `NO_THINKING` sono ammessi solo i livelli fino a `high`. */
export const EFFORT = "high";

/** Generazione del piano: Claude ragiona prima di scrivere, quanto decide lui (ADR 0079). */
export const PLAN_THINKING = { type: "adaptive" } as const;

/** Feedback settimanale: nessun ragionamento esteso, durata e token prevedibili (ADR 0041).
 *  Senza strumenti `between_tools` non produce blocchi di thinking. */
export const NO_THINKING = { type: "between_tools" } as const;

/**
 * Token di uscita della generazione del piano, ragionamento compreso, per qualsiasi numero di
 * settimane. A circa 150 token al secondo sono 140 s: sotto i 150 s di una Edge Function.
 */
export const PLAN_MAX_TOKENS = 21_000;

/**
 * Parametri comuni del corpo della richiesta.
 * - `fallbacks: "default"`: un rifiuto per le categorie che il server sa ripetere viene ripetuto su
 *   un altro modello; il modello effettivo e' sempre quello di `data.model`.
 */
export const COMMON_BODY = { fallbacks: "default" } as const;

interface ContentBlock { type: string; text?: string }

/** Solo i blocchi di testo della risposta, nell'ordine in cui arrivano. */
export function responseText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return (content as ContentBlock[])
    .filter((b) => b?.type === "text" && typeof b.text === "string")
    .map((b) => b.text as string)
    .join("\n");
}
