// Giudizio di una seduta svolta rispetto al suo scopo (ADR 0083): la facile dall'RPE, la qualita' dai minuti in zona.
// La palestra vale se e' svolta. Gli altri esiti («svolta in parte», «nessuna attivita'»...) dicono gia' tutto da soli.
// Un solo calcolo per il contratto di Claude e per la pagina del coach, che lo rifa' sui feedback salvati prima.
import type { FeedbackParams } from "./params.ts";
import type { SessionResult } from "./types.ts";

export type VerdictKind =
  | "good"
  | "harder" // facile, con un RPE piu' alto del previsto
  | "low" // qualita' con troppi pochi minuti in zona
  | "too_much" // qualita' con molti piu' minuti in zona
  | "no_rpe"
  | "no_data";
export interface Verdict { kind: VerdictKind; text: string }

const DONE = new Set(["completed", "over", "moved"]);
const min = (n: number) => `${n} ${n === 1 ? "minuto" : "minuti"}`;

export function judgeSession(s: SessionResult, rpe: number | null, p: FeedbackParams): Verdict | null {
  if (!DONE.has(s.outcome) || s.discipline === "strength") return null;
  // Feedback salvati prima della 1.7.0: gli allunghi risultavano qualita', con pochi minuti in zona previsti.
  const easy = s.easy ?? (!s.key_session || (s.quality?.planned_min ?? Infinity) < 5);
  if (easy) {
    if (rpe === null) return { kind: "no_rpe", text: "RPE mancante" };
    if (rpe <= p.easy_rpe_max) return { kind: "good", text: `Facile come previsto, RPE ${rpe}` };
    return { kind: "harder", text: `Più dura del previsto, RPE ${rpe}${s.above_easy_min ? `, ${min(s.above_easy_min)} oltre la Z2` : ""}` };
  }
  const q = s.quality;
  if (!q) return null;
  if (q.done_min === null || q.ratio === null) return q.reason ? { kind: "no_data", text: `Non giudicabile: ${q.reason}` } : null;
  const zone = `${min(q.done_min)} in zona su ${q.planned_min}`;
  if (q.ratio * 100 < p.completed_min_pct) return { kind: "low", text: zone };
  if (q.ratio * 100 > p.quality_max_pct && q.done_min - q.planned_min >= p.quality_extra_min) return { kind: "too_much", text: `${zone}, più del previsto` };
  return { kind: "good", text: `Riuscita, ${zone}` };
}

/** RPE della seduta: quello della sua attivita' piu' lunga, come nel Piano. */
export function sessionRpe(ids: string[], activities: { activity_id: string; minutes: number; rpe?: unknown }[]): number | null {
  const mine = activities.filter((a) => ids.includes(a.activity_id)).sort((a, b) => b.minutes - a.minutes);
  const rpe = mine[0]?.rpe;
  return typeof rpe === "number" ? rpe : null;
}
