// Conseguenze della scheda sulle sedute gia' in piano e sulla generazione (ADR 0076). Funzioni pure.
import type { TimeOff } from "@shared/workouts/absences.ts";
import { daysBetween, addDaysISO } from "@shared/workouts/calendar.ts";
import { flattenSteps, peakZone, type WorkoutContent } from "@shared/workouts/structure.ts";
import { entryOf, type LogEntry, type PaceContext } from "@shared/workouts/thresholds.ts";
import type { AthleteTrainingProfile } from "../schema/types.generated";
import { poolIssue, type PoolLength } from "@shared/workouts/pool.ts";
import type { PlanWithWeeks } from "@shared/workouts/planWeek.ts";
import { availabilityIssues } from "./availability";
import { usualFinder } from "./usualWeeks";
import { MAIN_THRESHOLD } from "./profileErrors";

type Constraints = AthleteTrainingProfile["constraints"] | null | undefined;
type Planned = Pick<WorkoutContent, "planned_date" | "discipline" | "structure" | "duration_min"> & { id: string; status: string; completed_at: string | null; needs_review: string | null };

/**
 * Sedute da svolgere che non stanno piu' nei giorni o nelle durate dell'atleta dopo una modifica della scheda, con
 * il motivo. Quelle che non ci stavano gia' prima le ha accettate il coach; quelle gia' da verificare restano com'erano.
 */
export function unfitWorkouts(before: Constraints, after: Constraints, workouts: Planned[], today: string, pace: PaceContext | null | undefined, off: TimeOff, plans: PlanWithWeeks[] = []): { id: string; reason: string }[] {
  const list = workouts.filter((w) => (w.status === "draft" || w.status === "approved") && w.planned_date >= today);
  const was = availabilityIssues(list, before, pace, off, usualFinder(before, plans, workouts));
  const is = availabilityIssues(list, after, pace, off, usualFinder(after, plans, workouts));
  return list.flatMap((w, i) => {
    const reason = is.get(i);
    return reason && reason !== was.get(i) && !w.completed_at && !w.needs_review ? [{ id: w.id, reason }] : [];
  });
}

/** Nuoto che non finisce piu' a bordo con la vasca nuova (ADR 0099). Cio' che non ci stava gia' prima resta com'e'. */
export function unfitPool(before: PoolLength, after: PoolLength, workouts: Planned[], today: string): { id: string; reason: string }[] {
  if (before === after) return [];
  return workouts.filter((w) => (w.status === "draft" || w.status === "approved") && w.planned_date >= today && !w.completed_at && !w.needs_review && !poolIssue(w, before))
    .flatMap((w) => { const reason = poolIssue(w, after); return reason ? [{ id: w.id, reason }] : []; });
}

/** Oltre questi giorni una soglia puo' non descrivere piu' l'atleta. */
export const OLD_THRESHOLD_DAYS = 120;
const RECENT_QUALITY_DAYS = 28;
const NAMES = { running: "corsa", cycling: "bici", swimming: "nuoto" } as const;

/**
 * Un solo avviso, con le soglie vecchie delle discipline in cui c'e' qualita' nelle ultime settimane o in
 * programma: senza ripetute i valori esatti contano poco. `sport`: la prima da aprire. null se non c'e' nulla da dire.
 */
export function oldThresholds(profile: AthleteTrainingProfile, workouts: Pick<Planned, "planned_date" | "discipline" | "structure" | "status">[], today: string): { text: string; sport: string } | null {
  const since = addDaysISO(today, -RECENT_QUALITY_DAYS);
  const quality = new Set(workouts
    .filter((w) => w.status === "approved" && w.planned_date >= since && flattenSteps(w.structure).some((s) => (peakZone(s.target) ?? 0) > 2))
    .map((w) => w.discipline as string));
  const old = (Object.keys(NAMES) as (keyof typeof NAMES)[]).flatMap((d) => {
    const last = entryOf(profile.physiological_thresholds?.[d]?.thresholds_log as LogEntry[] | undefined, MAIN_THRESHOLD[d])?.date;
    if (!last || !quality.has(d) || daysBetween(last, today) <= OLD_THRESHOLD_DAYS) return [];
    return [{ sport: d, text: `${NAMES[d]} di ${Math.round(daysBetween(last, today) / 30.4)} mesi fa` }];
  });
  return old.length ? { text: `${old.length === 1 ? "Soglia" : "Soglie"} di ${old.map((o) => o.text).join(", ")}`, sport: old[0].sport } : null;
}
