// Attivita' manuale su Intervals.icu per una seduta segnata come svolta a mano (ADR 0054).
// Intervals.icu calcola CTL e ATL solo dalle attivita' che conosce: registrando la seduta con il
// suo carico, il grafico Carico e forma la conta come le altre. Modulo puro condiviso fra l'app
// (carico mostrato nel pannello della seduta) e l'Edge Function intervals-sync (invio reale).
//
// Campi dell'attivita' (Activity) verificati nella specifica OpenAPI ufficiale
// (https://intervals.icu/api/v1/docs) il 2026-11-30: start_date_local, type, name, description,
// moving_time, elapsed_time, icu_training_load, icu_rpe, paired_event_id, external_id.
import { INTERVALS_TYPES } from "./intervals.ts";
import type { WorkoutContent } from "./structure.ts";
import { workoutTotals } from "./structure.ts";
import type { PaceContext } from "./thresholds.ts";

/** Prefisso dell'external_id delle attivita' create da PCoach: serve a ritrovarle dopo una risposta persa. */
export function manualExternalIdFor(workoutId: string): string {
  return `pcoach-manual:${workoutId}`;
}

/**
 * Carico stimato dalla fatica percepita (session RPE) in scala TSS: minuti × RPE ÷ 6.
 * Un'ora a RPE 10 vale circa 100, come un'ora alla soglia; un'ora a RPE 6 circa 60.
 */
export function manualLoad(minutes: number, rpe: number): number {
  return Math.round((Math.max(0, minutes) * rpe) / 6);
}

/** Minuti previsti della seduta: quelli della struttura (step a distanza stimati dal passo) o la durata della palestra. */
export function plannedMinutes(content: Pick<WorkoutContent, "discipline" | "duration_min" | "structure">, pace?: PaceContext | null): number {
  return workoutTotals(content, pace).seconds / 60;
}

export interface ManualActivityPayload {
  start_date_local: string;
  type: string;
  name: string;
  description: string;
  moving_time: number;
  elapsed_time: number;
  icu_training_load: number;
  icu_rpe: number;
  external_id: string;
  paired_event_id?: number;
}

/**
 * Attivita' da creare su Intervals.icu: durata prevista, RPE indicato dal coach e carico stimato.
 * Con l'evento gia' sul calendario (`remoteEventId`) l'attivita' gli viene abbinata, come una seduta svolta.
 */
export function manualActivityPayload(
  workout: Pick<WorkoutContent, "discipline" | "duration_min" | "structure" | "planned_date" | "title"> & { id: string },
  rpe: number,
  remoteEventId: number | null,
  pace?: PaceContext | null
): ManualActivityPayload {
  const seconds = Math.round(workoutTotals(workout, pace).seconds);
  return {
    start_date_local: `${workout.planned_date}T12:00:00`,
    type: INTERVALS_TYPES[workout.discipline],
    name: workout.title,
    description: `Segnata come svolta in PCoach, RPE ${rpe}.`,
    moving_time: seconds,
    elapsed_time: seconds,
    icu_training_load: manualLoad(seconds / 60, rpe),
    icu_rpe: rpe,
    external_id: manualExternalIdFor(workout.id),
    ...(remoteEventId != null ? { paired_event_id: remoteEventId } : {})
  };
}
