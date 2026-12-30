// Seduta facile o di qualita' (ADR 0077, 0083): la stessa regola per il riallineamento dei minuti, «Ripianifica»,
// «Riduci la settimana» e il giudizio del feedback. Modulo puro condiviso tra app ed Edge Function.
import { flattenSteps, peakZone, type Discipline, type WorkoutContent, type WorkoutStep } from "./structure.ts";
import { LOW_MAX } from "./intensity.ts";

/** Allunghi: oltre Z2, ma cosi' brevi che la seduta resta facile. Di corsa si misurano in metri, in bici in secondi. */
export const STRIDE_MAX_M = 100;
export const STRIDE_MAX_S = 30;

/** Step fino a Z2. Uno step senza zona non e' «facile». */
export const isLow = (s: WorkoutStep) => { const z = peakZone(s.target); return z !== null && z <= LOW_MAX; };
export const isStride = (s: WorkoutStep, d: Discipline) =>
  (d === "running" && s.duration.type === "distance" && s.duration.meters <= STRIDE_MAX_M) ||
  (d === "cycling" && s.duration.type === "time" && s.duration.seconds > 0 && s.duration.seconds <= STRIDE_MAX_S);

/** Seduta facile: nessuno step oltre Z2, salvo gli allunghi. Senza step non si sa, quindi no. */
export function isEasy(w: Pick<WorkoutContent, "discipline" | "structure">): boolean {
  const steps = flattenSteps(w.structure);
  return steps.length > 0 && steps.every((s) => isLow(s) || isStride(s, w.discipline));
}
