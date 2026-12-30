// RPE aggiunto dal coach a un'attivita' di Intervals.icu che non ce l'ha (ADR 0086). Modulo puro: la lettura e la
// scrittura stanno nell'Edge Function intervals-sync.
const ROOT = "https://intervals.icu/api/v1";

/**
 * Indirizzo di una chiamata. Un'attivita' gia' esistente non sta sotto l'atleta: `/athlete/0/activity/{id}` non esiste
 * e risponde 404, che per una rimozione sembrerebbe «gia' rimossa».
 */
export function icuUrl(path: string): string {
  return path.startsWith("/activity/") ? ROOT + path : `${ROOT}/athlete/0${path}`;
}

/** L'RPE si sceglie da 1 a 10, senza decimali. */
export const isRpe = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 10;

/** RPE di un'attivita' letta da Intervals.icu. Su Garmin il cursore parte da 0: uno 0 e' un voto mancante (ADR 0087). */
export const readRpe = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

export type RpeDecision = { kind: "write" } | { kind: "kept"; rpe: number } | { kind: "locked" };

/** Che cosa fare con l'attivita' appena letta: quella di Strava non si modifica, un RPE che c'e' gia' resta. */
export function rpeDecision(activity: unknown): RpeDecision {
  const a = activity as { id?: unknown; source?: string | null; _note?: unknown; icu_rpe?: unknown } | null;
  if (!a || a.id == null || a._note || a.source === "STRAVA") return { kind: "locked" };
  const rpe = readRpe(a.icu_rpe);
  return rpe !== null ? { kind: "kept", rpe } : { kind: "write" };
}
