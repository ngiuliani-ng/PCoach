// Riepilogo della settimana nella tab Piano (ADR 0056): tempo per disciplina e intensita' prevista nei
// tre domini del feedback (bassa, media, alta), cosi' si sommano sedute con modelli a 5 e a 7 zone.
// Funzioni pure, usate da PlanTab; `workoutBands` anche dal pannello della seduta.
import { domainOf, intensityBands, modelKeyForMetric, type ZoneBands } from "@shared/workouts/intensity.ts";
import { timeByZone, workoutTotals, type Discipline, type WorkoutContent } from "@shared/workouts/structure.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import type { ZoneModels } from "@shared/workouts/zoneModels.ts";
import type { ZoneCount } from "@shared/workouts/zones.ts";

type Content = Pick<WorkoutContent, "discipline" | "duration_min" | "structure" | "primary_target">;

/** Nomi dei domini d'intensita', nell'ordine delle quote. */
export const INTENSITY_DOMAINS = ["Bassa", "Media", "Alta"] as const;

/**
 * Domini d'intensita' di una seduta, dal modello di zone della sua disciplina e metrica e dal numero di
 * zone dell'atleta (ADR 0050). Null per la palestra e le sedute senza target.
 */
export function workoutBands(w: Pick<WorkoutContent, "discipline" | "primary_target">, models: ZoneModels, limits: Partial<Record<Discipline, number>>): ZoneBands | null {
  if (w.discipline === "strength" || w.primary_target === "none") return null;
  const zones = limits[w.discipline];
  if (!zones) return null;
  return intensityBands(models, modelKeyForMetric(w.discipline, w.primary_target), zones as ZoneCount);
}

/**
 * Quote del tempo previsto nei domini bassa, media e alta, sulle sedute con zone. Gli step senza zona non
 * contano; uno step con un intervallo di zone conta in parti uguali (`timeByZone`). Null se nessuna
 * seduta ha tempo in zona.
 */
export function weekIntensity(
  workouts: Content[],
  bandsOf: (w: Content) => ZoneBands | null,
  paceOf?: (w: Content) => PaceContext | null | undefined
): [number, number, number] | null {
  const seconds = [0, 0, 0];
  for (const w of workouts) {
    const b = bandsOf(w);
    if (!b || !w.structure) continue;
    for (const z of timeByZone(w, paceOf?.(w))) if (z.zone !== null) seconds[domainOf(z.zone, b)] += z.seconds;
  }
  const total = seconds[0] + seconds[1] + seconds[2];
  return total > 0 ? [seconds[0] / total, seconds[1] / total, seconds[2] / total] : null;
}

/** Tempo previsto per disciplina, dalla disciplina con piu' tempo. */
export function timeByDiscipline(workouts: Content[], paceOf?: (w: Content) => PaceContext | null | undefined): { discipline: Discipline; seconds: number }[] {
  const by = new Map<Discipline, number>();
  for (const w of workouts) by.set(w.discipline, (by.get(w.discipline) ?? 0) + workoutTotals(w, paceOf?.(w)).seconds);
  return [...by].map(([discipline, seconds]) => ({ discipline, seconds })).filter((d) => d.seconds > 0).sort((a, b) => b.seconds - a.seconds);
}

/**
 * Avanzamento della settimana per la Panoramica (ADR 0057): sedute svolte sulle attive e tempo svolto sul
 * previsto. Il tempo svolto e' quello dell'attivita' abbinata; una seduta segnata a mano conta il previsto.
 */
export function weekProgress<W extends Content & { status: string; completed_at: string | null; activity_minutes?: number | null }>(
  workouts: W[],
  paceOf?: (w: W) => PaceContext | null | undefined
): { done: number; total: number; doneSeconds: number; plannedSeconds: number } {
  const out = { done: 0, total: 0, doneSeconds: 0, plannedSeconds: 0 };
  for (const w of workouts) {
    if (w.status !== "draft" && w.status !== "approved") continue;
    const planned = workoutTotals(w, paceOf?.(w)).seconds;
    out.total++;
    out.plannedSeconds += planned;
    if (w.completed_at) {
      out.done++;
      out.doneSeconds += w.activity_minutes != null ? w.activity_minutes * 60 : planned;
    }
  }
  return out;
}

/** «bassa 78%, media 10%, alta 12%», con le percentuali arrotondate; con `skipZero` senza i domini vuoti. */
export function intensityText(shares: readonly number[], skipZero = false): string {
  return shares
    .map((x, i) => ({ x, name: INTENSITY_DOMAINS[i].toLowerCase() }))
    .filter((d) => !skipZero || d.x > 0)
    .map((d) => `${d.name} ${Math.round(d.x * 100)}%`)
    .join(", ");
}
