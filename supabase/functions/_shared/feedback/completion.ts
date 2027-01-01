// Sedute da registrare come svolte (ADR 0019, 0021): solo quelle abbinate con certezza a
// un'attivita' di Intervals.icu (scelta dal coach, evento abbinato su Intervals.icu, oppure stesso
// giorno e stessa disciplina con una sola coppia possibile). Regola unica per l'analisi del feedback, l'apertura
// della scheda e l'anteprima di «Sincronizza settimana». Con la seduta si salvano l'esito rispetto
// al prescritto (una seduta molto ridotta e' «svolta in parte») e i dati dell'attivita', fra cui
// l'RPE, che la generazione successiva passa a Claude. Se poi arriva l'attivita' giusta, una seduta riconosciuta da sola
// si corregge; una scelta del coach non si tocca mai (ADR 0090).
import { addDaysISO } from "../workouts/calendar.ts";
import { readRpe } from "../workouts/activityRpe.ts";
import { manualActivityPayload } from "../workouts/manualActivity.ts";
import { matchWeek } from "./match.ts";
import type { PaceContext } from "../workouts/thresholds.ts";
import { normalizeActivities } from "./normalize.ts";
import { DEFAULT_FEEDBACK_PARAMS, type FeedbackParams } from "./params.ts";
import type { ActivityChoice, PlannedWorkout, RawActivity, SessionResult } from "./types.ts";

export type CompletionOutcome = "completed" | "over" | "partial" | "short";

/** Dati dell'attivita' abbinata (o la somma di quelle scelte dal coach), salvati sulla seduta (colonne di workouts). */
export interface ActivitySnapshot {
  activity_minutes: number | null;
  activity_meters: number | null;
  activity_load: number | null;
  activity_rpe: number | null;
}

export interface Completion {
  workout_id: string;
  /** L'attivita' della seduta; la piu' lunga se sono piu' di una. */
  activity_id: string;
  /** Inizio della prima attivita' in UTC. */
  completed_at: string;
  outcome: CompletionOutcome;
  /** Rapporto svolto/prescritto (tempo, o distanza per le sedute a sola distanza). */
  ratio: number | null;
  snapshot: ActivitySnapshot;
}

const DONE_OUTCOMES = new Set<string>(["completed", "over", "partial", "short"]);

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Somma dei valori presenti; null se non ce n'e' nessuno. */
function sum(values: unknown[]): number | null {
  const present = values.map(num).filter((v) => v !== null);
  return present.length ? present.reduce((s, v) => s + v, 0) : null;
}

/** Attivita' principale di una seduta: la piu' lunga. */
function mainActivity(raws: RawActivity[]): RawActivity | undefined {
  return raws.reduce<RawActivity | undefined>((best, a) => (!best || (num(a.moving_time) ?? 0) > (num(best.moving_time) ?? 0) ? a : best), undefined);
}

/** Minuti, metri e carico si sommano; l'RPE e' quello dell'attivita' principale (ADR 0066). */
export function activitySnapshot(raws: RawActivity[]): ActivitySnapshot {
  const seconds = sum(raws.map((a) => a.moving_time));
  const meters = sum(raws.map((a) => a.distance));
  return {
    activity_minutes: seconds !== null ? Math.round(seconds / 6) / 10 : null,
    activity_meters: meters !== null ? Math.round(meters) : null,
    activity_load: sum(raws.map((a) => a.icu_training_load)),
    activity_rpe: readRpe(mainActivity(raws)?.icu_rpe)
  };
}

/** Lo sforzo e' quello di Intervals.icu; senza, quello che l'atleta ha scritto in PCoach (ADR 0103). */
const withSaidRpe = (s: ActivitySnapshot, w: { athlete_rpe?: number | null }): ActivitySnapshot => ({ ...s, activity_rpe: s.activity_rpe ?? w.athlete_rpe ?? null });

/** Colonne di workouts da scrivere per una seduta svolta. */
export function completionColumns(c: Completion): Record<string, unknown> {
  return {
    completed_at: c.completed_at,
    completed_activity_id: c.activity_id,
    completion_source: "intervals",
    completed_by_athlete: false,
    completion_outcome: c.outcome,
    completion_ratio: c.ratio,
    ...c.snapshot
  };
}

/** Colonne di workouts di una seduta che torna senza attivita'. */
export const NO_COMPLETION = {
  completed_at: null, completed_activity_id: null, completion_source: null, completed_by_athlete: false, completion_outcome: null, completion_ratio: null,
  activity_minutes: null, activity_meters: null, activity_load: null, activity_rpe: null
};

/** Tutti gli abbinamenti certi, anche delle sedute gia' registrate come svolte. */
function certainFrom(sessions: SessionResult[], workouts: PlannedWorkout[], activities: RawActivity[]): (Completion & { activity_ids: string[] })[] {
  const byId = new Map(workouts.map((w) => [w.id, w]));
  const out: (Completion & { activity_ids: string[] })[] = [];
  for (const s of sessions) {
    const w = byId.get(s.workout_id);
    if (!w || !s.activity_ids.length) continue;
    if (s.confidence !== "confirmed" && s.confidence !== "high") continue;
    if (!DONE_OUTCOMES.has(s.outcome)) continue;
    const raws = activities.filter((a) => s.activity_ids.includes(String(a.id)));
    const starts = raws.map((a) => a.start_date).filter((d) => !!d).sort();
    out.push({
      workout_id: w.id,
      activity_id: String(mainActivity(raws)?.id ?? s.activity_ids[0]),
      completed_at: starts[0] ?? `${s.date}T12:00:00Z`,
      outcome: s.outcome as CompletionOutcome,
      ratio: s.ratio,
      snapshot: withSaidRpe(activitySnapshot(raws), w),
      activity_ids: s.activity_ids
    });
  }
  return out;
}

const plain = ({ activity_ids: _ids, ...c }: Completion & { activity_ids: string[] }): Completion => c;

/** Segnata dall'atleta e non ancora registrata dal coach su Intervals.icu: un'attivita' certa prende il suo posto. */
const onlySaid = (w: PlannedWorkout) => !!w.completed_by_athlete && !w.completed_activity_id;
/**
 * Fatte senza orologio, e non ancora registrate dal coach (ADR 0103): nel feedback contano come quando lo saranno, con
 * l'attivita' che PCoach creerebbe. Solo quelle rimaste senza un'attivita' loro, anche se quel giorno ce n'e' un'altra o
 * l'atleta risultava assente; non diventano mai un abbinamento da salvare.
 */
export function saidActivities(sessions: SessionResult[], workouts: PlannedWorkout[], pace?: PaceContext | null): RawActivity[] {
  const matched = new Set(sessions.filter((s) => DONE_OUTCOMES.has(s.outcome)).map((s) => s.workout_id));
  return workouts.filter((w) => !matched.has(w.id) && onlySaid(w) && w.activity_minutes && w.activity_rpe)
    .map((w) => ({ ...manualActivityPayload(w, w.activity_rpe!, w.remote_event_id, pace), id: `said:${w.id}` }));
}
/** La stessa condizione per chi scrive: non svolta, o svolta solo a parole. */
export const STILL_OPEN = "completed_at.is.null,and(completed_by_athlete.is.true,completed_activity_id.is.null)";

/** Completamenti certi fra le sedute abbinate; esclude quelle gia' registrate come svolte. */
export function completionsFrom(sessions: SessionResult[], workouts: PlannedWorkout[], activities: RawActivity[]): Completion[] {
  const done = new Set(workouts.filter((w) => w.completed_at && !onlySaid(w)).map((w) => w.id));
  return certainFrom(sessions, workouts, activities).filter((c) => !done.has(c.workout_id)).map(plain);
}

/** Seduta riconosciuta da sola che ora ha un'altra attivita' (ADR 0090). */
export interface Correction {
  workout_id: string;
  /** Attivita' registrata finora: si corregge solo se e' ancora quella. */
  from: string;
  /** null: la sua attivita' e' di un'altra seduta, e questa torna senza. */
  completion: Completion | null;
}

/** Riconosciuta da PCoach, senza una scelta del coach. */
const automatic = (w: PlannedWorkout) => !!w.completed_at && w.completion_source === "intervals" && !!w.completed_activity_id && !w.activity_choice?.included.length;

/**
 * Correzioni delle sedute riconosciute da sole. Solo con un abbinamento certo: se e' diventato incerto resta quello di
 * prima. L'attivita' registrata deve essere fra quelle lette, oppure mancare pur cadendo nei giorni letti (`window`): se
 * e' di un altro giorno non si sa nulla, e non si tocca.
 */
export function correctionsFrom(
  sessions: SessionResult[], workouts: PlannedWorkout[], activities: RawActivity[], window: { start: string; end: string }, today: string
): Correction[] {
  const certain = certainFrom(sessions, workouts, activities);
  const read = new Set(activities.map((a) => String(a.id)));
  // Il giorno di `completed_at` e' in UTC: ai bordi dei giorni letti puo' essere quello prima o dopo.
  const inside = (at: string) => { const d = at.slice(0, 10); return d > window.start && (d < window.end || window.end >= today); };
  return workouts.filter(automatic).flatMap((w): Correction[] => {
    const from = w.completed_activity_id!;
    const mine = certain.find((c) => c.workout_id === w.id);
    if (mine) return mine.activity_id !== from && (read.has(from) || inside(w.completed_at!)) ? [{ workout_id: w.id, from, completion: plain(mine) }] : [];
    return certain.some((c) => c.workout_id !== w.id && c.activity_ids.includes(from)) ? [{ workout_id: w.id, from, completion: null }] : [];
  });
}

/**
 * Completamenti certi delle sedute approvate in un intervallo di giorni (fino a oggi), e correzioni di quelli gia'
 * registrati. In `workouts` anche le sedute intorno: chi legge giorni diversi deve arrivare allo stesso risultato.
 */
export function matchedIn(
  workouts: PlannedWorkout[], activities: RawActivity[], window: { start: string; end: string }, today: string,
  params: FeedbackParams = DEFAULT_FEEDBACK_PARAMS, pace?: PaceContext | null
): { completions: Completion[]; corrections: Correction[] } {
  const inWindow = workouts.filter((w) => w.planned_date >= window.start && w.planned_date <= window.end);
  const { sessions } = matchWeek({
    workouts: inWindow, others: workouts.filter((w) => !inWindow.includes(w)), activities: normalizeActivities(activities, window), today, params, pace, inPlan: () => true
  });
  return { completions: completionsFrom(sessions, inWindow, activities), corrections: correctionsFrom(sessions, inWindow, activities, window, today) };
}

/** I soli completamenti nuovi. */
export const completionsIn = (...args: Parameters<typeof matchedIn>): Completion[] => matchedIn(...args).completions;

/** Seduta con le attivita' scelte dal coach: null se fra quelle lette non ce n'e' nessuna usabile. */
export function chosenCompletion(
  workout: PlannedWorkout, included: string[], activities: RawActivity[], today: string,
  params: FeedbackParams = DEFAULT_FEEDBACK_PARAMS, pace?: PaceContext | null
): Completion | null {
  const w: PlannedWorkout = { ...workout, completed_at: null, remote_event_id: null, not_on_calendar: false, activity_choice: { included, excluded: [] } };
  const chosen = activities.filter((a) => included.includes(String(a.id)));
  const { sessions } = matchWeek({
    workouts: [w], activities: normalizeActivities(chosen, { start: "0000-01-01", end: "9999-12-31" }), today, params, pace, inPlan: () => true
  });
  return sessions[0].method === "coach_choice" ? completionsFrom(sessions, [w], chosen)[0] ?? null : null;
}

/** Giorni riletti all'apertura della scheda. */
export const RECENT_COMPLETION_DAYS = 14;

/** Gli ultimi giorni, da oggi all'indietro. */
export const recentWindow = (today: string) => ({ start: addDaysISO(today, -(RECENT_COMPLETION_DAYS - 1)), end: today });

/** Completamenti certi delle sedute approvate degli ultimi giorni, da oggi all'indietro. */
export function recentCompletions(
  workouts: PlannedWorkout[], activities: RawActivity[], today: string, params: FeedbackParams = DEFAULT_FEEDBACK_PARAMS,
  pace?: PaceContext | null
): Completion[] {
  return completionsIn(workouts, activities, recentWindow(today), today, params, pace);
}

/** Seduta gia' registrata come svolta, con i dati dell'attivita' salvati. */
export interface RecordedWorkout extends Partial<ActivitySnapshot> {
  id: string;
  completion_source: string | null;
  completed_activity_id: string | null;
  activity_choice?: ActivityChoice | null;
  athlete_rpe?: number | null;
}

/** Id delle attivita' di una seduta svolta: quelle scelte dal coach, altrimenti l'unica abbinata. */
export function recordedActivityIds(w: Pick<RecordedWorkout, "completed_activity_id" | "activity_choice">): string[] {
  if (!w.completed_activity_id) return [];
  return w.activity_choice?.included.length ? w.activity_choice.included : [w.completed_activity_id];
}

/**
 * Sedute registrate da Intervals.icu i cui dati dell'attivita' sono cambiati: ad esempio l'RPE
 * inserito dall'atleta dopo che la seduta e' stata riconosciuta come svolta.
 */
export function snapshotRefreshes(workouts: RecordedWorkout[], activities: RawActivity[]): { workout_id: string; snapshot: ActivitySnapshot }[] {
  const out: { workout_id: string; snapshot: ActivitySnapshot }[] = [];
  for (const w of workouts) {
    if (w.completion_source !== "intervals") continue;
    const ids = recordedActivityIds(w);
    const raws = activities.filter((a) => ids.includes(String(a.id)));
    // Se ne manca una (eliminata, o fuori dai giorni letti) la somma sarebbe parziale: non si tocca.
    if (!ids.length || raws.length !== ids.length) continue;
    const snap = withSaidRpe(activitySnapshot(raws), w);
    const changed = (Object.keys(snap) as (keyof ActivitySnapshot)[]).some((k) => (w[k] ?? null) !== snap[k]);
    if (changed) out.push({ workout_id: w.id, snapshot: snap });
  }
  return out;
}
