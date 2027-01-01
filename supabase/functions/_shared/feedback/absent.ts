// Assenze nel feedback (ADR 0097): quali settimane non si confrontano perche' l'atleta non c'era. Il motivo dell'assenza non
// passa di qui: al messaggio arriva solo quanti giorni. Modulo puro.
import { awayDays, isAway, outOfCount, type TimeOff } from "../workouts/absences.ts";
import { addDaysISO } from "../workouts/calendar.ts";
import type { StoredWeekMeta } from "../workouts/planWeek.ts";
import { type Discipline, workoutTotals, type WorkoutStructure } from "../workouts/structure.ts";
import type { PaceContext } from "../workouts/thresholds.ts";

/** Oltre questa quota di minuti persi in uno sport due settimane non si confrontano. */
export const LOST_SHARE = 0.2;

/** Seduta approvata, o tolta da un'assenza. */
export interface AbsentSession {
  id: string;
  planned_date: string;
  discipline: Discipline;
  structure: WorkoutStructure | null;
  duration_min: number | null;
  status: string;
  completed_at: string | null;
  absence_id: string | null;
}
export interface Absent { off: TimeOff; sessions: AbsentSession[] }
export const NOT_ABSENT: Absent = { off: { absences: [], limits: [] }, sessions: [] };

/**
 * Una settimana in cui l'atleta ha perso piu' di un quinto dei minuti di uno sport. Senza sedute che lo dicano contano i giorni.
 * `done`: sedute appena abbinate a un'attivita', non ancora segnate come svolte.
 */
export function lostToAbsence(a: Absent, monday: string, meta: StoredWeekMeta | null, pace?: PaceContext | null, done?: ReadonlySet<string>): boolean {
  const week = Array.from({ length: 7 }, (_, i) => addDaysISO(monday, i));
  const mine = a.sessions.filter((s) => s.planned_date >= week[0] && s.planned_date <= week[6]);
  const sports = new Set<Discipline>([...mine.map((s) => s.discipline), ...a.off.limits.flatMap((l) => l.disciplines)]);
  if (!week.some((d) => isAway(a.off, d) || [...sports].some((x) => isAway(a.off, d, x)))) return false;
  const gone = mine.filter((s) => s.status === "cancelled" || (!s.completed_at && !done?.has(s.id) && outOfCount(a.off, s)));
  for (const d of sports) {
    const minutes = (list: AbsentSession[]) => list.filter((s) => s.discipline === d).reduce((t, s) => t + workoutTotals(s, pace).seconds, 0);
    const all = minutes(mine);
    if (all > 0 && minutes(gone) / all > LOST_SHARE) return true;
  }
  // Ripianificata con l'assenza gia' scritta: le sedute perse non ci sono mai state, lo dicono i minuti decisi.
  const decided = Object.values(meta?.minutes ?? {});
  if (decided.some((m) => (m.lost ?? 0) > LOST_SHARE)) return true;
  return !gone.length && !decided.length && awayDays(a.off, week[0], week[6]).length / 7 > LOST_SHARE;
}
