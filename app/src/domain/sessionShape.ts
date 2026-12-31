// Il disegno di una seduta (ADR 0092): un blocco per step, largo quanto dura e alto quanto la zona. Solo misure, in
// unita' del disegno; i colori li mette SessionShape.vue. Funzioni pure.
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { peakZone, stepSeconds, type WorkoutContent, type WorkoutStep } from "@shared/workouts/structure.ts";
import { minutesOf } from "./sessionText";

type Session = Pick<WorkoutContent, "discipline" | "duration_min" | "structure">;
export interface ShapeBar {
  x: number;
  width: number;
  height: number;
  /** null: step senza zona, o seduta senza blocchi. */
  zone: number | null;
  /** Posizione nella struttura: blocco e, in una ripetuta, step. */
  block: number;
  step: number;
}
export interface SessionShape { width: number; bars: ShapeBar[] }

/** Una seduta senza blocchi e' un rettangolo a meta' altezza: dice solo quanto dura. */
const PLAIN = 0.44;
export const zoneHeight = (zone: number, height: number) => height * (0.2 + (Math.min(zone, 7) / 7) * 0.8);

/**
 * `perMinute`: larghezza di un minuto, la stessa per tutte le sedute della settimana. `minBar`: sotto questa larghezza
 * i blocchi di una ripetuta non si distinguono piu', e le ripetizioni si uniscono a gruppi con le stesse proporzioni.
 */
export function sessionShape(w: Session, perMinute: number, height: number, pace?: PaceContext | null, minBar = 1.5): SessionShape {
  const blocks = w.structure?.steps ?? [];
  if (!blocks.length) {
    const width = minutesOf(w, pace) * perMinute;
    return { width, bars: width > 0 ? [{ x: 0, width, height: height * PLAIN, zone: null, block: 0, step: 0 }] : [] };
  }
  const bars: ShapeBar[] = [];
  let x = 0;
  const add = (s: WorkoutStep, block: number, step: number, times = 1) => {
    const width = (stepSeconds(s, w.discipline, pace) / 60) * perMinute * times;
    if (!(width > 0)) return;
    const zone = peakZone(s.target);
    bars.push({ x, width, height: zone === null ? height * PLAIN : zoneHeight(zone, height), zone, block, step });
    x += width;
  };
  blocks.forEach((b, i) => {
    if (b.kind === "step") return add(b, i, 0);
    const widths = b.steps.map((s) => (stepSeconds(s, w.discipline, pace) / 60) * perMinute).filter((n) => n > 0);
    if (!widths.length) return;
    const together = Math.min(b.count, Math.max(1, Math.ceil(minBar / Math.min(...widths))));
    for (let left = b.count; left > 0; left -= together) b.steps.forEach((s, j) => add(s, i, j, Math.min(together, left)));
  });
  return { width: x, bars };
}

/** Minuti che occupano tutta la larghezza: la seduta piu' lunga della settimana, mai meno di un'ora. */
export function weekScale(minutes: number[]): number {
  return Math.max(60, ...minutes);
}
