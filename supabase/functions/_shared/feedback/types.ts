// Tipi dell'analisi del feedback settimanale (ADR 0019): dati in ingresso, attivita'
// normalizzate, abbinamenti e contratto passato al modello e salvato con la valutazione.
import type { Discipline, TargetMetric, WorkoutStructure } from "../workouts/structure.ts";
import type { PlanWithWeeks } from "../workouts/planWeek.ts";
import type { Verdict } from "./verdict.ts";
import type { RepsResult } from "./reps.ts";
import type { Meter } from "./yardstick.ts";

export const ANALYSIS_VERSION = "1.13.0";

/** Perche' due settimane non si confrontano quando la prima e' vuota (ADR 0093). */
export const NOTHING_BEFORE = "nella settimana prima non risultano attività";

/** `skip_reason` di una settimana senza sedute da contare perche' l'atleta era assente (ADR 0097). */
export const AWAY = "away";

export interface Period {
  start: string; // lunedi'
  end: string; // domenica
}

/**
 * Attivita' scelte dal coach per una seduta (ADR 0066). `included` non vuoto: la seduta e' fatta di
 * quelle. `included` vuoto: abbinamento automatico, senza quelle in `excluded`.
 */
export interface ActivityChoice {
  included: string[];
  excluded: string[];
}

/** Seduta approvata del periodo, come letta dal database. */
export interface PlannedWorkout {
  id: string;
  revision: number;
  planned_date: string;
  slot: number;
  discipline: Discipline;
  title: string;
  objective: string;
  duration_min: number | null;
  structure: WorkoutStructure | null;
  primary_target: TargetMetric;
  completed_at: string | null;
  /** Evento su Intervals.icu (workout_sync.remote_event_id), se inviata. */
  remote_event_id: number | null;
  /** Scelta del coach; assente o null: abbinamento automatico. */
  activity_choice?: ActivityChoice | null;
  /** Origine e attivita' di una seduta gia' svolta: servono a correggere un abbinamento automatico (ADR 0090). */
  completion_source?: string | null;
  completed_activity_id?: string | null;
  /** L'ha segnata l'atleta («senza orologio», ADR 0103): se poi arriva l'attivita', vale quella. */
  completed_by_athlete?: boolean;
  /** La durata e lo sforzo scritti dall'atleta, finche' il coach non la registra. */
  activity_minutes?: number | null;
  activity_rpe?: number | null;
  /** Sforzo scritto dall'atleta in PCoach: vale quando l'attivita' non ne ha uno. */
  athlete_rpe?: number | null;
  /** Tenuta o accorciata dal coach in un'assenza: conta anche se quel giorno l'atleta non c'era (ADR 0097). */
  absence_id?: string | null;
  /** L'atleta non l'aveva sul calendario per quel giorno (assigned.ts): conta solo se ha un'attivita' certa. */
  not_on_calendar?: boolean;
  /** L'atleta aveva scritto che non riusciva, o che non l'ha fatta (ADR 0103). Solo questo: motivo e parole restano al coach. */
  told?: boolean;
  /** Spostata in PCoach senza inviarla: l'altro giorno in cui puo' essere stata fatta (assigned.ts). */
  other_day?: string;
}

/** Modifica del coach a una seduta del periodo durante il periodo (da workout_events). */
export interface CoachChange {
  workout_id: string;
  type: string;
  at: string;
  note: string | null;
}

/** Finestra di un piano (training_plans): i giorni coperti sono "nel piano". */
export interface PlanWindow extends PlanWithWeeks {
  id: string;
}

/** Attivita' come restituita da GET /athlete/0/activities (solo i campi usati). */
export interface RawActivity {
  id?: string | number;
  start_date_local?: string;
  start_date?: string;
  type?: string;
  source?: string;
  _note?: string;
  name?: string;
  moving_time?: number | null;
  /** Durata con le pause, in secondi. */
  elapsed_time?: number | null;
  distance?: number | null;
  total_elevation_gain?: number | null;
  icu_training_load?: number | null;
  icu_rpe?: number | null;
  feel?: number | null;
  session_rpe?: number | null;
  paired_event_id?: number | null;
  device_watts?: boolean | null;
  has_heartrate?: boolean | null;
  icu_zone_times?: { id: string; secs: number }[] | null;
  icu_hr_zone_times?: number[] | null;
  pace_zone_times?: number[] | null;
  gap_zone_times?: number[] | null;
  use_gap_zone_times?: boolean | null;
  icu_ftp?: number | null;
  lthr?: number | null;
  threshold_pace?: number | null;
  icu_power_zones?: number[] | null;
  icu_hr_zones?: number[] | null;
  pace_zones?: number[] | null;
}

/** Dati grezzi di un'attivita' da GET /activity/{id}/streams.json: una voce per istante registrato. */
export interface RawStream {
  type: string;
  data: (number | null)[];
}

/** Giorno di benessere da GET /athlete/0/wellness (solo i campi usati). */
export interface RawWellness {
  id: string; // data
  ctl?: number | null;
  atl?: number | null;
  hrv?: number | null;
  restingHR?: number | null;
  sleepSecs?: number | null;
  sleepQuality?: number | null;
  fatigue?: number | null;
  soreness?: number | null;
  stress?: number | null;
  mood?: number | null;
  motivation?: number | null;
}

export type ActivityDiscipline = Discipline | "other";
export type ActivityStatus = "ok" | "unavailable" | "duplicate";

export interface ZoneSeconds {
  power: number[] | null;
  hr: number[] | null;
  pace: number[] | null;
}

export interface NormalizedActivity {
  id: string;
  date: string;
  start_local: string;
  start_utc: string | null;
  source: string;
  provider_type: string;
  discipline: ActivityDiscipline;
  minutes: number;
  meters: number | null;
  elevation_m: number | null;
  zone_seconds: ZoneSeconds;
  load: number | null;
  rpe: number | null;
  feel: number | null;
  session_rpe: number | null;
  sensors: { hr: boolean; power: boolean; pace: boolean };
  paired_event_id: number | null;
  /** Soglia e zone con cui Intervals.icu l'ha misurata (yardstick.ts). */
  meter?: Meter;
  /** Perche' il suo tempo nelle zone non si puo' usare, per misura. */
  off?: Partial<Record<TargetMetric, string>>;
  name: string;
  status: ActivityStatus;
  duplicate_of?: string;
}

export type SessionOutcome =
  | "completed"
  | "over"
  | "partial"
  | "short"
  /** Solo nelle valutazioni salvate prima della 1.6.1: l'abbinamento non ipotizza spostamenti (ADR 0043). */
  | "moved"
  | "substituted"
  | "not_recorded"
  | "data_unavailable"
  | "pending"
  | "ambiguous";

export type MatchMethod = "coach_choice" | "paired_event" | "same_day" | "same_day_order" | "split" | "moved" | "substitution";
export type Confidence = "confirmed" | "high" | "medium" | "low";

export interface SessionResult {
  workout_id: string;
  revision: number;
  date: string;
  /** Giorno della settimana in italiano, calcolato da PCoach (il modello lo sbaglia). */
  weekday: string;
  discipline: Discipline;
  title: string;
  outcome: SessionOutcome;
  activity_ids: string[];
  method: MatchMethod | null;
  confidence: Confidence | null;
  planned_minutes: number;
  planned_meters: number | null;
  done_minutes: number | null;
  /** Rapporto svolto/prescritto (tempo, o distanza per le sedute a sola distanza). */
  ratio: number | null;
  ratio_basis: "time" | "distance" | null;
  /** Seduta facile: niente oltre la Z2, allunghi esclusi. Assente nelle valutazioni prima della 1.7.0. */
  easy?: boolean;
  /** Seduta facile: minuti oltre la Z2 in piu' degli allunghi previsti; null se non misurati. */
  above_easy_min?: number | null;
  /** RPE dell'attivita' piu' lunga della seduta. */
  rpe?: number | null;
  /** Giudizio rispetto allo scopo della seduta (ADR 0083); null se l'esito basta da solo. */
  verdict?: Verdict | null;
  /** Seduta di qualita': lavoro oltre la Z2, allunghi esclusi. */
  key_session: boolean;
  quality: { metric: TargetMetric; from_zone: number; planned_min: number; done_min: number | null; ratio: number | null; reason?: string;
    /** Ripetute misurate dal file (ADR 0084); null: previste ma il file non basta; assente: non si misurano. */
    reps?: RepsResult | null;
  } | null;
}

/** ambiguous: svolta ma non attribuibile a una seduta precisa (conta nel volume, non e' extra). */
export type ActivityClass = "matched" | "ambiguous" | "extra" | "substitute" | "out_of_plan" | "other" | "unavailable" | "duplicate";

export interface ActivityResult {
  activity_id: string;
  date: string;
  weekday: string;
  discipline: ActivityDiscipline;
  minutes: number;
  classification: ActivityClass;
  workout_id?: string;
  substitutes?: string;
}

export interface Anomaly {
  code:
    | "activities_unavailable"
    | "duplicate_removed"
    | "unmapped_type"
    | "ambiguous_match"
    | "early_evaluation"
    | "plan_changed_midweek"
    | "period_outside_plan"
    | "metric_mismatch"
    | "threshold_mismatch";
  detail: string;
}

export type ForbiddenClaim =
  | "recovery_diagnosis"
  | "overtraining"
  | "injury_risk"
  | "fitness_change"
  | "missed_session_as_fact"
  | "causal_attribution";

export type Topic = "adherence" | "volume" | "intensity" | "key_sessions" | "trend" | "load_status" | "response";
