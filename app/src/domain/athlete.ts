// Dati dell'atleta che servono alla pianificazione delle sedute.
import type { AthleteTrainingProfile } from "../schema/types.generated";
import type { WorkoutContent } from "@shared/workouts/structure.ts";
import { flattenSteps, peakZone } from "@shared/workouts/structure.ts";
import { zoneCountsOf, type ZoneDiscipline } from "@shared/workouts/zones.ts";

/** true se l'ultima soglia di bici registrata ha un FTP: la bici si pianifica in potenza,
 * altrimenti in frequenza cardiaca (decisione del coach, ADR 0017). */
export function hasFtp(profile: AthleteTrainingProfile | null | undefined): boolean {
  const log = profile?.physiological_thresholds?.cycling?.thresholds_log ?? [];
  const latest = [...log].sort((a, b) => (a.date || "").localeCompare(b.date || "")).at(-1) as { ftp_watts?: number | null } | undefined;
  return typeof latest?.ftp_watts === "number" && latest.ftp_watts > 0;
}

export type { ZoneDiscipline } from "@shared/workouts/zones.ts";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Gara con una data valida prima di `today`: nella scheda resta in sola lettura. */
export function isPastEvent(e: { date?: string | null }, today: string): boolean {
  return !!e.date && ISO_DATE.test(e.date) && e.date < today;
}

/**
 * Ordina in loco le gare degli obiettivi per data (stabile); quelle senza una data valida vanno in fondo,
 * nell'ordine in cui sono. Si chiama all'apertura della scheda e al salvataggio, non mentre si scrive.
 */
export function sortTargetEvents(profile: AthleteTrainingProfile): void {
  const events = profile.goals?.target_events;
  if (!events?.length) return;
  const key = (e: { date?: string | null }) => (e.date && ISO_DATE.test(e.date) ? e.date : "￿");
  const sorted = events.map((e, i) => ({ e, i })).sort((a, b) => key(a.e).localeCompare(key(b.e)) || a.i - b.i).map((x) => x.e);
  events.splice(0, events.length, ...sorted);
}

/**
 * Ordina in loco le rilevazioni delle soglie dalla meno alla piu' recente (stabile), quelle senza una data
 * valida per prime: l'ultima e' quella attuale, come per tutto il codice che la legge. Il Profilo le mostra
 * al contrario (ADR 0068).
 */
export function sortThresholdLogs(profile: AthleteTrainingProfile): void {
  const key = (e: { date?: string | null }) => (e.date && ISO_DATE.test(e.date) ? e.date : "");
  for (const sport of ["running", "cycling", "swimming"] as const) {
    const log = profile.physiological_thresholds?.[sport]?.thresholds_log as { date?: string | null }[] | undefined;
    if (log && log.length > 1) log.sort((a, b) => key(a).localeCompare(key(b)));
  }
}

/** Gare e rilevazioni in ordine di data: all'apertura della scheda e al salvataggio, non mentre si scrive. */
export function sortDatedLists(profile: AthleteTrainingProfile): void {
  sortTargetEvents(profile);
  sortThresholdLogs(profile);
}

/**
 * Zone del sistema impostato per l'atleta (decisione del coach D-UX-3): corsa e bici dal loro
 * `zone_system` (5 o 7 zone), il nuoto senza un sistema proprio usa 7 zone. Le sedute devono
 * restare entro queste zone, le stesse impostate sull'account Intervals.icu dell'atleta.
 */
export function zoneLimits(profile: AthleteTrainingProfile | null | undefined): Record<ZoneDiscipline, number> {
  return zoneCountsOf(profile?.physiological_thresholds);
}

const DISCIPLINE_PHRASE: Record<ZoneDiscipline, string> = { running: "la corsa", cycling: "la bici", swimming: "il nuoto" };

/** Motivo per cui una seduta usa zone oltre il sistema dell'atleta, oppure null. */
/** Un motivo scritto da `zoneIssue`. */
export const isZoneIssue = (reason: string) => /^Usa la zona Z\d+, oltre le /.test(reason);
export function zoneIssue(w: Pick<WorkoutContent, "discipline" | "structure">, limits: Record<ZoneDiscipline, number>): string | null {
  const max = limits[w.discipline as ZoneDiscipline];
  if (!max) return null;
  const peaks = flattenSteps(w.structure).map((s) => peakZone(s.target) ?? 0);
  const highest = Math.max(0, ...peaks);
  return highest > max ? `Usa la zona Z${highest}, oltre le ${max} zone impostate per ${DISCIPLINE_PHRASE[w.discipline as ZoneDiscipline]}.` : null;
}
