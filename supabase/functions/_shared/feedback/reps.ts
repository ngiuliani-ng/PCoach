// Ripetute lette dal file dell'attivita' (ADR 0084). I giri di Intervals.icu non sono affidabili e il tempo nelle zone
// conta secondo per secondo: con la potenza che oscilla una seduta fatta bene risulta a meta'. Qui si cercano nella
// traccia le ripetute previste, in ordine e senza sovrapposizioni, dove la media e' piu' alta, e si guarda quella media.
// Modulo puro, testato in reps.test.ts.
import { flattenSteps, peakZone, stepSeconds, type WorkoutStep } from "../workouts/structure.ts";
import { isStride } from "../workouts/easy.ts";
import { LOW_MAX, modelKeyForMetric } from "../workouts/intensity.ts";
import type { PaceContext } from "../workouts/thresholds.ts";
import type { ZoneCount } from "../workouts/zones.ts";
import type { ZoneModels } from "../workouts/zoneModels.ts";
import type { NormalizedActivity, PlannedWorkout, RawStream } from "./types.ts";

/** Sotto questa durata la media di una ripetuta dipende troppo da come reagiscono GPS e misuratore. */
export const MIN_REP_SECONDS = 60;
/** Margine sotto il limite basso (precisione dei misuratori) e sopra quello alto. */
const LOW_TOLERANCE = 0.98;
const HIGH_TOLERANCE = 1.03;
/** Vuoto nella registrazione oltre il quale, da fermi, e' una pausa. */
const PAUSE_SECONDS = 10;
const MOVING_MPS = 0.5;

export interface RepsResult {
  unit: "W" | "s/km";
  planned: number;
  /** Ripetute con la media almeno al limite basso della zona. */
  done: number;
  /** Di queste, quelle oltre il limite alto. */
  above: number;
  /** Media di ogni ripetuta, in ordine. */
  averages: number[];
  /** Limite basso di ogni ripetuta, nella stessa unita'. */
  from: number[];
}

interface Rep { seconds: number; meters: number | null; lo: number; hi: number; gap: number }

export interface RepsContext {
  models: ZoneModels;
  zones: ZoneCount;
  ftp: number | null;
  pace?: PaceContext | null;
}

/** Lavoro da misurare: step oltre la Z2, allunghi esclusi, di almeno un minuto. Servono almeno due ripetute. */
export function plannedReps(w: PlannedWorkout, pace?: PaceContext | null): { step: WorkoutStep; seconds: number; gap: number }[] {
  if ((w.discipline !== "cycling" || w.primary_target !== "power") && (w.discipline !== "running" || w.primary_target !== "pace")) return [];
  const out: { step: WorkoutStep; seconds: number; gap: number }[] = [];
  let rest = 0;
  for (const s of flattenSteps(w.structure)) {
    const seconds = stepSeconds(s, w.discipline, pace);
    if (s.role === "work" && (peakZone(s.target) ?? 0) > LOW_MAX && !isStride(s, w.discipline) && seconds >= MIN_REP_SECONDS) {
      out.push({ step: s, seconds, gap: out.length ? Math.round(rest / 2) : 0 });
      rest = 0;
    } else rest += seconds;
  }
  return out.length >= 2 ? out : [];
}

/** Ripetute con i limiti in watt o in metri al secondo; null senza la soglia. */
function targets(w: PlannedWorkout, c: RepsContext): Rep[] | null {
  const power = w.discipline === "cycling";
  const reference = power ? c.ftp : c.pace?.running ? 1 / c.pace.running.secondsPerMeter : null;
  const bounds = c.models[modelKeyForMetric(w.discipline, w.primary_target)]?.[c.zones]?.bounds;
  if (!reference || !bounds?.length) return null;
  const at = (pct: number) => (reference * pct) / 100;
  return plannedReps(w, c.pace).map(({ step, seconds, gap }) => {
    const t = step.target!;
    const top = peakZone(t)!;
    const [lo, hi] = t.sweet_spot && power
      ? [c.models.sweet_spot.min, c.models.sweet_spot.max]
      : [t.zone <= 1 ? 0 : bounds[t.zone - 2], bounds[top - 1] ?? Infinity];
    return { seconds: Math.round(seconds), meters: step.duration.type === "distance" ? step.duration.meters : null, lo: at(lo), hi: at(hi), gap };
  });
}

export interface Trace { value: Float64Array; meters: Float64Array }

/** Traccia a un valore al secondo, in somma progressiva: potenza (o metri) e metri. Le pause si saltano. */
export function buildTrace(files: RawStream[][], signal: "watts" | "distance"): Trace | null {
  const value = [0];
  const meters = [0];
  for (const streams of files) {
    const data = (type: string) => streams.find((s) => s.type === type)?.data;
    const time = data("time");
    const main = data(signal);
    const distance = data("distance");
    if (!time?.length || !main?.length || !main.some((v) => typeof v === "number" && v > 0)) return null;
    let last = distance?.find((d): d is number => typeof d === "number") ?? 0;
    for (let i = 0; i < time.length; i++) {
      const dt = i + 1 < time.length ? (time[i + 1] ?? 0) - (time[i] ?? 0) : 1;
      if (!(dt > 0)) continue;
      const next = distance?.[Math.min(i + 1, time.length - 1)];
      const step = typeof next === "number" ? Math.max(0, next - last) : 0;
      if (typeof next === "number") last = next;
      if (dt > PAUSE_SECONDS && step / dt < MOVING_MPS) continue;
      for (let k = 0; k < Math.round(dt); k++) {
        meters.push(meters.at(-1)! + step / dt);
        value.push(value.at(-1)! + (signal === "watts" ? main[i] ?? 0 : step / dt));
      }
    }
  }
  return { value: Float64Array.from(value), meters: Float64Array.from(meters) };
}

/** Media di ogni ripetuta nel punto della traccia in cui, tutte insieme e in ordine, rendono di piu'. */
export function findReps(trace: Trace, reps: Pick<Rep, "seconds" | "meters" | "gap">[]): number[] | null {
  const { value, meters } = trace;
  const n = value.length - 1;
  const best = reps.map(() => new Float64Array(n + 1).fill(-Infinity));
  const from = reps.map(() => new Int32Array(n + 1).fill(-1));
  const to = reps.map(() => new Int32Array(n + 1).fill(-1));
  reps.forEach((r, k) => {
    let start = -1;
    for (let end = 1; end <= n; end++) {
      best[k][end] = best[k][end - 1];
      from[k][end] = from[k][end - 1];
      to[k][end] = to[k][end - 1];
      if (r.meters === null) start = end - r.seconds;
      else while (start + 1 < end && meters[end] - meters[start + 1] >= r.meters) start++;
      if (start < 0) continue;
      const before = k === 0 ? 0 : start - r.gap >= 0 ? best[k - 1][start - r.gap] : -Infinity;
      const score = before + ((value[end] - value[start]) / (end - start)) * r.seconds;
      if (score > best[k][end]) { best[k][end] = score; from[k][end] = start; to[k][end] = end; }
    }
  });
  const out: number[] = [];
  let limit = n;
  for (let k = reps.length - 1; k >= 0; k--) {
    if (limit < 0 || from[k][limit] < 0 || best[k][limit] === -Infinity) return null;
    const [s, e] = [from[k][limit], to[k][limit]];
    out.unshift((value[e] - value[s]) / (e - s));
    limit = s - reps[k].gap;
  }
  return out;
}

/** Attivita' di cui serve il file: quelle di una seduta con ripetute da misurare. */
export function needsFile(w: PlannedWorkout, acts: NormalizedActivity[], pace?: PaceContext | null): boolean {
  return acts.length > 0 && plannedReps(w, pace).length > 0 && (w.primary_target !== "power" || acts.every((a) => a.sensors.power));
}

/** Ripetute misurate; null se il file, la soglia o la traccia non bastano. */
export function measureReps(w: PlannedWorkout, files: RawStream[][], c: RepsContext): RepsResult | null {
  const reps = targets(w, c);
  const trace = reps?.length ? buildTrace(files, w.discipline === "cycling" ? "watts" : "distance") : null;
  const found = reps && trace ? findReps(trace, reps) : null;
  if (!reps || !found) return null;
  const show = (v: number) => (w.discipline === "cycling" ? Math.round(v) : v > 0 ? Math.round(1000 / v) : 0);
  return {
    unit: w.discipline === "cycling" ? "W" : "s/km", planned: reps.length,
    done: found.filter((v, i) => v >= reps[i].lo * LOW_TOLERANCE).length,
    above: found.filter((v, i) => v > reps[i].hi * HIGH_TOLERANCE).length,
    averages: found.map(show), from: reps.map((r) => show(r.lo))
  };
}
