// Dati da cui la Squadra ricava cosa richiede un'azione del coach (D-01; le righe le scrive squad.ts). Chiave, zone e soglie
// rispetto a Intervals.icu vengono dall'ultimo controllo salvato in athlete_checks (ogni 30 minuti e all'apertura
// della scheda, ADR 0037).
import type { StoredWeekMeta } from "@shared/workouts/planWeek.ts";
import { disciplineOfProblem, isHeartProblem, isWholeProblem, usesZones } from "@shared/workouts/icuDiff.ts";
import { usesSweetSpot, type WorkoutContent } from "@shared/workouts/structure.ts";
import type { ProfileLike } from "@shared/workouts/thresholds.ts";
import type { raceEvents } from "./planWeeks";
import type { Linked, Rows, SendableWorkout } from "./sendPlan";

export interface TodoWorkout extends Partial<Pick<WorkoutContent, "discipline" | "primary_target" | "structure">> {
  id: string;
  athlete_id: string;
  planned_date: string;
  title: string;
  status: string;
  needs_review: string | null;
}

export interface TodoReview {
  id: string;
  athlete_id: string;
  period_start: string;
  revision: number;
  status: string;
  error: string | null;
}

/** Ultimo controllo di un atleta su Intervals.icu (tabella athlete_checks). */
export interface TodoCheck {
  athlete_id: string;
  checked_at: string;
  key_status: string;
  zone_problems: string[];
  threshold_problems: string[];
}

/** Piano attivo di un atleta. */
export interface TodoPlan {
  athlete_id: string;
  end_date: string | null;
  weeks_meta: StoredWeekMeta[] | null;
}

/** Sedute dei prossimi giorni confrontate con cio' che e' su Intervals.icu (ADR 0082). */
export interface TodoSync {
  /** Approvate e non svolte, con il contenuto. */
  approved: (SendableWorkout & { athlete_id: string })[];
  /** Sostituite e annullate, per le rimozioni e per seguire chi le sostituisce. */
  closed: (Linked & { athlete_id: string })[];
  rows: Rows;
}

export interface TodoInput {
  athletes: { id: string; name: string; profile: ProfileLike & { goals?: { target_events?: Parameters<typeof raceEvents>[0] } | null; integrations?: { intervals_icu_api_key?: string | null } | null } }[];
  workouts: TodoWorkout[];
  /** Id delle sedute con l'ultimo invio a Intervals.icu non riuscito. */
  syncErrors: Set<string>;
  reviews: TodoReview[];
  checks?: TodoCheck[];
  /** Piani attivi; assente finche' non sono letti, per non dire «Nessun piano» a tutti. */
  plans?: TodoPlan[] | null;
  /** Assente finche' non e' letto. */
  sync?: TodoSync | null;
  today: string;
}

/** Settimane di feedback considerate: le stesse della pagina Anomalie. */
export const TODO_FEEDBACK_WEEKS = 4;
/** Le bozze da approvare contano se cadono entro questi giorni. */
export const TODO_DRAFT_DAYS = 14;
/** Un piano da fare si segnala quando quello attivo finisce entro questi giorni (ADR 0076). */
export const TODO_PLAN_DAYS = 7;
/** Le sedute non inviate contano se cadono entro questi giorni (ADR 0082). */
export const TODO_SEND_DAYS = 14;

/** Il controllo salva lo Sweet Spot insieme alle zone; «SS» e' di un controllo di prima della 1.42.0. */
export const isSweetSpotProblem = (problem: string) => /, (SS|Sweet Spot):/.test(problem);

/** Il numero di zone e' diverso, non i loro limiti. */
export const isZoneCountProblem = (problem: string) => /: \d+ zone in PCoach/.test(problem);

/** Le sedute, fra quelle date, che usano il valore di una differenza: solo loro si fermano (ADR 0096). */
export function usingProblem<T extends TodoWorkout>(problem: string, workouts: T[]): T[] {
  const sport = disciplineOfProblem(problem);
  const metric = isHeartProblem(problem) ? "hr" : sport === "cycling" ? "power" : "pace";
  return workouts.filter((w) => w.discipline === sport && (w.primary_target === metric || isWholeProblem(problem)) && (isSweetSpotProblem(problem) ? usesSweetSpot(w.structure ?? null) : usesZones(w)));
}
