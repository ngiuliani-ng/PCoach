// In che misura si scrivono le zone di una seduta (ADR 0017, 0105): potenza, passo o battiti. Lo decide la scheda, per la bici
// e per le corse facili; in una singola seduta il coach puo' scegliere diversamente. Modulo puro condiviso tra app ed Edge Function.
import { LOW_MAX } from "./intensity.ts";
import { flattenSteps, peakZone, stepSeconds, type Discipline, type TargetMetric, type WorkoutContent } from "./structure.ts";
import { currentThresholds, type PaceContext, type ThresholdsLike } from "./thresholds.ts";

export interface Measures {
  cycling: "power" | "hr";
  /** Solo per le sedute tutte in Z1 e Z2: nelle altre la corsa resta a passo. */
  running: "pace" | "hr";
}
export const DEFAULT_MEASURES: Readonly<Measures> = { cycling: "power", running: "pace" };

/** Le misure di un atleta. La bici senza FTP va a battiti, qualunque sia la scelta. */
export function measuresOf(t: ThresholdsLike | null | undefined): Measures {
  return {
    cycling: t?.cycling?.measure === "hr" || currentThresholds(t).cyclingFtp === null ? "hr" : "power",
    running: t?.running?.measure === "hr" ? "hr" : "pace"
  };
}

/** Tutta in Z1 e Z2. Con un allungo o una ripetuta no: il cuore arriva tardi, e chi lo insegue spinge troppo. */
export function isAllLow(w: Partial<Pick<WorkoutContent, "structure">>): boolean {
  const steps = flattenSteps(w.structure ?? null);
  return steps.length > 0 && steps.every((s) => (peakZone(s.target) ?? 99) <= LOW_MAX);
}

/** La misura di una seduta nuova. */
export function targetMetricOf(w: Pick<WorkoutContent, "structure"> & { discipline: Discipline }, m: Measures): TargetMetric {
  if (w.discipline === "strength") return "none";
  if (w.discipline === "cycling") return m.cycling;
  return w.discipline === "running" && m.running === "hr" && isAllLow(w) ? "hr" : "pace";
}

/** Sotto questa durata un blocco di lavoro a battiti non funziona: il cuore non fa in tempo a salire. */
export const MIN_HR_WORK_SECONDS = 180;
export const SHORT_HR_NOTE = "Blocchi brevi: a battiti non funzionano, il cuore arriva tardi.";
/** C'e' del lavoro oltre la Z2, a battiti, troppo breve. Si dice, e la seduta parte lo stesso. */
export const hasShortHrWork = (w: Pick<WorkoutContent, "discipline" | "structure" | "primary_target">, pace?: PaceContext | null): boolean =>
  w.primary_target === "hr" && flattenSteps(w.structure).some((s) => (peakZone(s.target) ?? 0) > LOW_MAX && stepSeconds(s, w.discipline, pace) < MIN_HR_WORK_SECONDS);
