// Le sedute svolte, lette da Intervals.icu e scritte nel database dal server (ADR 0021, 0090, 0102): la stessa regola per
// «Sincronizza settimana» e per l'atleta che apre PCoach. Solo per le Edge Function; l'app ha la sua in stores/workouts.ts.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { addDaysISO } from "../workouts/calendar.ts";
import type { PaceContext } from "../workouts/thresholds.ts";
import { AROUND_DAYS, readAssigned, SENT_COLUMNS, type SentRow, sentRows, VERSION_COLUMNS, VERSION_EVENTS, type VersionEvent } from "./assigned.ts";
import { completionColumns, matchedIn, NO_COMPLETION, type RecordedWorkout, snapshotRefreshes, STILL_OPEN } from "./completion.ts";
import type { FeedbackParams } from "./params.ts";
import type { PlannedWorkout, RawActivity } from "./types.ts";

const COLUMNS = `id, revision, planned_date, slot, discipline, title, objective, duration_min, structure, primary_target, completed_at, completed_activity_id, completion_source, completed_by_athlete, athlete_rpe, activity_choice, workout_sync(${SENT_COLUMNS})`;
type Days = { start: string; end: string };
/** Una seduta non segnata non ferma le altre, ma deve restare scritto da qualche parte: solo il codice, mai i dati. */
const failed = (error: { code?: string } | null) => { if (error) console.error("seduta svolta non scritta", error.code ?? ""); };

/** Le sedute approvate come le aveva l'atleta, con quelle dei giorni intorno. null se non si sono potute leggere. */
export async function assignedIn(db: SupabaseClient, athleteId: string, days: Days, today: string): Promise<PlannedWorkout[] | null> {
  const { data, error } = await db.from("workouts").select(COLUMNS)
    .eq("athlete_id", athleteId).eq("status", "approved").gte("planned_date", addDaysISO(days.start, -AROUND_DAYS)).lte("planned_date", addDaysISO(days.end, AROUND_DAYS));
  if (error) return null;
  type Row = Omit<PlannedWorkout, "remote_event_id"> & { workout_sync?: (SentRow & { provider: string })[] };
  const rows = (data ?? []) as unknown as Row[];
  // Con una modifica non inviata vale la versione che e' sul calendario (ADR 0090).
  return readAssigned(rows.map(({ workout_sync: _sync, ...w }) => w), sentRows(rows), async (outdated) => {
    const res = await db.from("workout_events").select(VERSION_COLUMNS).in("workout_id", outdated).in("type", VERSION_EVENTS);
    return res.error ? null : (res.data ?? []) as unknown as VersionEvent[];
  }, days, today);
}

/** Segna svolte le sedute abbinate con certezza, e corregge quelle riconosciute da sole. Restituisce quante ne ha segnate. */
export async function recordCompletions(db: SupabaseClient, planned: PlannedWorkout[], activities: RawActivity[], days: Days, today: string, params: FeedbackParams, pace: PaceContext): Promise<number> {
  const { completions, corrections } = matchedIn(planned, activities, days, today, params, pace);
  let marked = 0;
  for (const c of completions) {
    const { data, error } = await db.from("workouts").update(completionColumns(c)).eq("id", c.workout_id).or(STILL_OPEN).select("id");
    failed(error);
    marked += data?.length ?? 0;
  }
  // Si corregge solo se e' ancora com'era e il coach non ha scelto nel frattempo.
  for (const c of corrections) {
    const { error } = await db.from("workouts").update(c.completion ? completionColumns(c.completion) : NO_COMPLETION)
      .eq("id", c.workout_id).eq("completion_source", "intervals").eq("completed_activity_id", c.from).is("activity_choice->included->0", null);
    failed(error);
  }
  return marked;
}

/** I dati dell'attivita' cambiati dopo il riconoscimento, per esempio l'RPE inserito piu' tardi. */
export async function refreshSnapshots(db: SupabaseClient, athleteId: string, activities: RawActivity[], days: Days): Promise<void> {
  const { data } = await db.from("workouts").select("id, completion_source, completed_activity_id, activity_choice, activity_minutes, activity_meters, activity_load, activity_rpe, athlete_rpe")
    .eq("athlete_id", athleteId).eq("completion_source", "intervals").gte("planned_date", days.start).lte("planned_date", days.end);
  for (const r of snapshotRefreshes((data ?? []) as RecordedWorkout[], activities)) {
    failed((await db.from("workouts").update(r.snapshot).eq("id", r.workout_id).eq("completion_source", "intervals")).error);
  }
}
