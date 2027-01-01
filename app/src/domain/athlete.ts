// Dati dell'atleta che servono alla pianificazione delle sedute.
import type { AthleteTrainingProfile } from "../schema/types.generated";
import type { WorkoutContent } from "@shared/workouts/structure.ts";
import { flattenSteps, peakZone } from "@shared/workouts/structure.ts";
import { currentThresholds } from "@shared/workouts/thresholds.ts";
import { zoneCountsOf, type ZoneDiscipline } from "@shared/workouts/zones.ts";
import { giveRaceIds } from "@shared/workouts/raceEvent.ts";
import { IDENTITY_KEYS } from "@shared/access/proposals.ts";

/** true se c'e' un FTP: la bici si pianifica in potenza, altrimenti in frequenza cardiaca (decisione del coach, ADR 0017). */
export const hasFtp = (profile: AthleteTrainingProfile | null | undefined): boolean => currentThresholds(profile?.physiological_thresholds).cyclingFtp !== null;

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

/** Un campo numerico svuotato diventa "" o null: si toglie, perche' vuol dire «nessun valore». Modifica la scheda sul posto. */
export function dropEmptyNumbers(profile: AthleteTrainingProfile): void {
  const clean = (o: object | null | undefined, ...keys: string[]) => {
    for (const k of keys) {
      const v = (o as Record<string, unknown> | null | undefined)?.[k];
      if (v === "" || v === null) delete (o as Record<string, unknown>)[k];
    }
  };
  clean(profile.identity, "birth_year", "weight_kg");
  clean(profile.constraints, "sessions_per_week_target");
  clean(profile.methodology_preferences, "load_increase_min_pct", "load_increase_max_pct", "deload_decrease_pct");
  for (const d of profile.disciplines ?? []) clean(d, "years_practice", "practicing_since");
  for (const d of profile.constraints?.days_available ?? []) clean(d, "max_duration_minutes");
  for (const e of profile.goals?.target_events ?? []) clean(e, "taper_weeks", "taper_volume_decrease_pct");
}

/**
 * Anno in cui ha iniziato uno sport. Le schede di prima hanno gli anni di pratica scritti a mano: si contano dalla
 * creazione della scheda, perche' un numero fisso invecchia.
 */
export function practicingSince(d: { practicing_since?: number; years_practice?: number }, createdAt: string | undefined, today: string): number | null {
  if (typeof d.practicing_since === "number") return d.practicing_since;
  if (typeof d.years_practice !== "number") return null;
  return Number((createdAt && ISO_DATE.test(createdAt) ? createdAt : today).slice(0, 4)) - Math.round(d.years_practice);
}

/** Anni di pratica di oggi, per Claude e per la scheda. */
export function yearsOfPractice(d: { practicing_since?: number; years_practice?: number }, createdAt: string | undefined, today: string): number | undefined {
  const since = practicingSince(d, createdAt, today);
  return since === null ? undefined : Math.max(0, Number(today.slice(0, 4)) - since);
}

/** I campi che l'atleta scrive da solo (ADR 0104, `IDENTITY_KEYS`). */
const OWN_FIELDS = Object.values(IDENTITY_KEYS) as (keyof AthleteTrainingProfile["identity"])[];
/**
 * La scheda salvata e' cambiata mentre il coach la stava modificando. Se l'atleta ha scritto solo cose sue, entrano nella
 * scheda aperta dove il coach non ha toccato quel campo, e il resto delle modifiche resta. true: fatto.
 */
export function takeOwnFields(card: AthleteTrainingProfile, before: AthleteTrainingProfile, after: AthleteTrainingProfile, compare: (p: AthleteTrainingProfile) => string): boolean {
  const same = { ...after, identity: { ...after.identity } };
  for (const k of OWN_FIELDS) { if (before.identity[k] === undefined) delete same.identity[k]; else Object.assign(same.identity, { [k]: before.identity[k] }); }
  // Una versione nuova senza niente di suo non l'ha scritta l'atleta.
  if (compare(same) !== compare(before) || OWN_FIELDS.every((k) => (after.identity[k] ?? "") === (before.identity[k] ?? ""))) return false;
  for (const k of OWN_FIELDS) if ((card.identity[k] ?? "") === (before.identity[k] ?? "")) { if (after.identity[k] === undefined) delete card.identity[k]; else Object.assign(card.identity, { [k]: after.identity[k] }); }
  return true;
}

/** Gare, con il loro identificativo, e rilevazioni in ordine di data: all'apertura della scheda e al salvataggio, non mentre si scrive. */
export function sortDatedLists(profile: AthleteTrainingProfile): void {
  giveRaceIds(profile.goals?.target_events);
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
