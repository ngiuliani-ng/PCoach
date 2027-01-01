// Giudizio di una seduta svolta rispetto al suo scopo (ADR 0083): la facile dall'RPE, la qualita' dalla media di ogni
// ripetuta, letta dal file (ADR 0084), o dai minuti in zona dove le ripetute non si misurano. A battiti decide il coach
// dall'RPE (ADR 0105).
// La palestra vale se e' svolta. Gli altri esiti («svolta in parte», «nessuna attivita'»...) dicono gia' tutto da soli.
// Un solo calcolo per il contratto di Claude e per la pagina del coach, che lo rifa' sui feedback salvati prima.
import type { FeedbackParams } from "./params.ts";
import type { SessionResult } from "./types.ts";
import type { RepsResult } from "./reps.ts";
import { formatPace } from "../workouts/thresholds.ts";

export type VerdictKind =
  | "good"
  | "harder" // facile, con un RPE piu' alto del previsto
  | "low" // qualita' con troppo poche ripetute, o minuti, in zona
  | "too_much" // qualita' piu' lunga o piu' forte del previsto
  | "not_judged" // qualita' con i soli minuti in zona, che da soli non bastano a giudicarla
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
  // Il cuore arriva dopo lo sforzo: pochi minuti in zona non dicono che e' andata male (ADR 0105).
  if (q.metric === "hr") {
    if (!s.activity_ids.length) return null;
    return rpe === null ? { kind: "no_rpe", text: "RPE mancante" } : { kind: "not_judged", text: `RPE ${rpe}${q.done_min === null ? "" : `, ${min(q.done_min)} in zona su ${q.planned_min}`}: a battiti si guarda l'RPE` };
  }
  if (q.reps) return judgeReps(q.reps, q, p);
  if (q.done_min === null || q.ratio === null) return q.reason ? { kind: "no_data", text: `Non giudicabile: ${q.reason}` } : null;
  const zone = `${min(q.done_min)} in zona su ${q.planned_min}`;
  if (q.reps === null) return { kind: "not_judged", text: `${zone}, file dell'attività non leggibile` };
  if (q.ratio * 100 < p.completed_min_pct) {
    // La potenza oscilla: ogni secondo sotto il limite non conta, e pochi minuti non dicono che e' andata male.
    return q.metric === "power" ? { kind: "not_judged", text: `${zone}, senza giudizio` } : { kind: "low", text: zone };
  }
  if (q.ratio * 100 > p.quality_max_pct && q.done_min - q.planned_min >= p.quality_extra_min) return { kind: "too_much", text: `${zone}, più del previsto` };
  return { kind: "good", text: `Riuscita, ${zone}` };
}

const MAX_LISTED = 6;
const value = (n: number, r: RepsResult) => (r.unit === "W" ? `${n} W` : `${formatPace(n)}/km`);

function judgeReps(r: RepsResult, q: NonNullable<SessionResult["quality"]>, p: FeedbackParams): Verdict {
  const head = `${r.done} ${r.done === 1 ? "ripetuta" : "ripetute"} su ${r.planned} in zona`;
  const mean = `media ${value(Math.round(r.averages.reduce((t, x) => t + x, 0) / r.planned), r)}`;
  if ((r.done / r.planned) * 100 < p.completed_min_pct) {
    const [a, b] = [Math.min(...r.averages), Math.max(...r.averages)];
    const list = r.planned <= MAX_LISTED ? `medie ${r.averages.map((x) => (r.unit === "W" ? x : formatPace(x))).join(", ")} ${r.unit === "W" ? "W" : "al km"}` : `medie da ${value(a, r)} a ${value(b, r)}`;
    const limits = new Set(r.from);
    return { kind: "low", text: `${head}, ${list}${limits.size === 1 ? ` (previste da ${value(r.from[0], r)})` : ""}` };
  }
  if (r.above > r.planned / 2) return { kind: "too_much", text: `${head}, ${mean}: più forte del previsto` };
  if (q.ratio !== null && q.done_min !== null && q.ratio * 100 > p.quality_max_pct && q.done_min - q.planned_min >= p.quality_extra_min) {
    return { kind: "too_much", text: `${head}, ma ${min(q.done_min)} in zona su ${q.planned_min}: più del previsto` };
  }
  return { kind: "good", text: `${head}, ${mean}` };
}

/** RPE della seduta: quello della sua attivita' piu' lunga, come nel Piano. */
export function sessionRpe(ids: string[], activities: { activity_id: string; minutes: number; rpe?: unknown }[]): number | null {
  const mine = activities.filter((a) => ids.includes(a.activity_id)).sort((a, b) => b.minutes - a.minutes);
  const rpe = mine[0]?.rpe;
  return typeof rpe === "number" ? rpe : null;
}
