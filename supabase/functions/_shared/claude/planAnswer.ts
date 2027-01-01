// La risposta di Claude a una richiesta di piano, scritta nella sua riga di `plan_generations` dal server (ADR 0094): se il
// coach chiude la pagina, o il telefono si blocca, la proposta non si perde. Il client legge la stessa riga. Modulo puro.

/** Una richiesta senza risposta dopo questo tempo non ne avra' piu' una: la funzione si ferma a 150 secondi. */
export const PLAN_ANSWER_MS = 170_000;

export const PLAN_REFUSED = "Claude ha rifiutato la richiesta: riprova, o riformula il motivo della generazione.";

export interface ClaudeAnswer {
  text: string;
  stop_reason: string | null;
  model: string | null;
  usage: unknown;
  id: string | null;
}

/** Colonne da scrivere quando Claude ha risposto. La proposta la ricava il client, che sa leggerla e controllarla. */
export function answerPatch(a: ClaudeAnswer): Record<string, unknown> {
  const trace = { response_model: a.model, response_id: a.id, stop_reason: a.stop_reason, usage: a.usage };
  return a.stop_reason === "refusal" ? { ...trace, status: "failed", error: PLAN_REFUSED } : { ...trace, raw_response: a.text };
}

/** Colonne da scrivere quando la chiamata non e' riuscita. */
export const failurePatch = (error: string): Record<string, unknown> => ({ status: "failed", error: error || "Errore dall'API Claude." });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const generationIdOf = (v: unknown): string | null => (typeof v === "string" && UUID.test(v) ? v : null);
