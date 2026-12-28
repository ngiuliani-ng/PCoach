// Elenco per scegliere le attivita' di una seduta (ADR 0066): quelle del giorno nella stessa
// disciplina, piu' quelle gia' abbinate anche se svolte in un altro giorno.
import { normalizeActivities } from "@shared/feedback/normalize.ts";
import { recordedActivityIds } from "@shared/feedback/completion.ts";
import type { ActivityChoice, RawActivity } from "@shared/feedback/types.ts";

interface ChoiceWorkout {
  id: string;
  title: string;
  planned_date: string;
  discipline: string;
  status: string;
  completed_at: string | null;
  completed_activity_id: string | null;
  completion_source: string | null;
  activity_choice?: ActivityChoice | null;
}

export interface ActivityOption {
  id: string;
  date: string;
  /** Ora locale d'inizio, "20:15". */
  time: string;
  name: string;
  minutes: number;
  meters: number | null;
  rpe: number | null;
  /** Titolo della seduta che la usa gia': non si puo' scegliere. */
  usedBy: string | null;
}

export interface ActivityOptions {
  options: ActivityOption[];
  /** Attivita' che oggi compongono la seduta. */
  selected: string[];
  /** Attivita' della seduta che Intervals.icu non ha piu' (eliminate). */
  missing: number;
  /** Attivita' del giorno senza dati via API (importate da Strava): non si possono usare. */
  unavailable: number;
}

export function activityOptions(workout: ChoiceWorkout, workouts: ChoiceWorkout[], raw: RawActivity[]): ActivityOptions {
  const current = workout.completed_at && workout.completion_source === "intervals" ? recordedActivityIds(workout) : [];
  const usedBy = new Map<string, string>();
  for (const w of workouts) {
    if (w.id === workout.id || w.status !== "approved" || !w.completed_at) continue;
    for (const id of recordedActivityIds(w)) usedBy.set(id, w.title);
  }
  const all = normalizeActivities(raw, { start: "0000-01-01", end: "9999-12-31" });
  const options = all
    .filter((a) => current.includes(a.id) || (a.status === "ok" && a.date === workout.planned_date && a.discipline === workout.discipline))
    .map((a) => ({
      id: a.id, date: a.date, time: a.start_local.slice(11, 16), name: a.name, minutes: a.minutes, meters: a.meters, rpe: a.rpe,
      usedBy: usedBy.get(a.id) ?? null
    }));
  return {
    options,
    selected: current.filter((id) => options.some((o) => o.id === id)),
    missing: current.filter((id) => !options.some((o) => o.id === id)).length,
    unavailable: all.filter((a) => a.status === "unavailable" && a.date === workout.planned_date && (a.discipline === workout.discipline || a.discipline === "other")).length
  };
}

/** Minuti e metri delle attivita' spuntate. */
export function choiceTotals(options: ActivityOption[], selected: string[]): { minutes: number; meters: number } {
  const chosen = options.filter((o) => selected.includes(o.id));
  return { minutes: chosen.reduce((s, o) => s + o.minutes, 0), meters: chosen.reduce((s, o) => s + (o.meters ?? 0), 0) };
}
