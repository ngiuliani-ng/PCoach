// Assenze e minuti del piano (ADR 0097): quanto si perde in ogni settimana, quali settimane sono una pausa e da quando uno
// sport riparte piu' piano. La quota persa si legge dall'ultima settimana di carico intera: quei giorni, quello sport.
// I minuti persi non si recuperano e non passano a un altro sport. Funzioni pure.
import { absenceOn, awayDays, isAway, pausesIn, type Pause, type TimeOff } from "@shared/workouts/absences.ts";
import { addDaysISO, dayIndex, weekStartISO } from "@shared/workouts/calendar.ts";
import { knownWeeks, type PlanWithWeeks } from "@shared/workouts/planWeek.ts";
import type { RaceEvent } from "./planWeeks";
import { workoutTotals, type Discipline, type WorkoutContent } from "@shared/workouts/structure.ts";
import type { LoadRules } from "./loadRules";
import { sportDays, usualLongDay, type UsualFinder, type UsualWeek, type UsualWeeks } from "./usualWeeks";
import type { PaceContext } from "@shared/workouts/thresholds.ts";

/** Oltre questa quota persa la settimana di carico dopo ripete lo stesso gradino. */
export const REPEAT_SHARE = 0.2;
/** Una settimana e' di pausa con almeno questi giorni di assenza di fila e piu' di questa quota persa. */
export const PAUSE_DAYS = 4;
export const PAUSE_SHARE = 0.5;
/** Quanto indietro si guarda: oltre, una pausa non dice piu' niente su questo piano. */
const LOOK_BACK_DAYS = 84;
const WEEK = [0, 1, 2, 3, 4, 5, 6];

type Session = Pick<WorkoutContent, "planned_date" | "discipline" | "structure" | "duration_min"> & { status: string; completed_at: string | null };
/** Minuti e sedute per giorno della settimana, da lunedi'. */
export type DayMinutes = Partial<Record<Discipline, { minutes: number[]; sessions: number[] }>>;

export interface WeekLoss {
  /** Giorni in cui non si allena. */
  days: number;
  /** Quota dei minuti persa, per sport (0-1). */
  share: Partial<Record<Discipline, number>>;
  /** Sedute che cadevano in quei giorni. */
  sessions: Partial<Record<Discipline, number>>;
  /** Sport con il lungo in un giorno assente o troppo corto: non si impone. */
  noLong: Discipline[];
  /** Il giorno del lungo: quanto pesa nella settimana, quanto se ne perde e quante sedute. Con una gara al suo posto non si perde due volte. */
  long: Partial<Record<Discipline, { weight: number; lost: number; sessions: number }>>;
  /** Giorni della settimana (0 = lunedi') in cui lo sport e' fermo. */
  gone: Partial<Record<Discipline, number[]>>;
  /** Sport senza una settimana di riferimento: le sedute perse si stimano dalla quota. */
  unknown: Discipline[];
  /** Quota persa in tutto. */
  total: number;
}

export interface AbsencePlanInput {
  off: TimeOff;
  plans: PlanWithWeeks[];
  workouts: Session[];
  disciplines: Discipline[];
  fromDate: string;
  endDate: string;
  /** Giorni della settimana tipo in cui si allena (0 = lunedi'). */
  activeDays: number[];
  longDay?: Partial<Record<Discipline, number>>;
  /** Un giorno di gara non spezza una pausa; una gara A o B gia' corsa chiude il rientro. */
  races?: Pick<RaceEvent, "date" | "priority">[];
  /** Le regole del rientro: dicono quando e' finito. */
  rules: Pick<LoadRules, "light_pct" | "comeback_growth_pct">;
  pace?: PaceContext | null;
  /** Due settimane tipo (ADR 0110): che cosa dicono, e quale vale per un lunedi'. */
  usual?: { weeks: UsualWeeks; of: UsualFinder } | null;
}

export interface SportReturn {
  /** Primo giorno in cui torna ad allenarsi in quello sport. */
  back: string;
  days: number;
  long: boolean;
}
export interface AbsencePlan {
  /** Per lunedi' della settimana; solo quelle toccate. */
  losses: Map<string, WeekLoss>;
  /** Lunedi' delle settimane di pausa, anche passate. */
  pauses: string[];
  /** Sport che ripartono piu' piano: un rientro dopo ogni pausa, in ordine. */
  returns: Partial<Record<Discipline, SportReturn[]>>;
  /** Giorni della pausa piu' lunga fra queste; 0 se non ce n'e'. */
  days: number;
  /** Il rientro prudente si accende da solo: non dopo ferie cadute tutte in settimane gia' leggere. */
  prudent: boolean;
}

export const NO_ABSENCES: AbsencePlan = { losses: new Map(), pauses: [], returns: {}, days: 0, prudent: false };
const daysOf = (monday: string) => WEEK.map((i) => addDaysISO(monday, i));
const touched = (off: TimeOff, monday: string, d: Discipline) => daysOf(monday).some((x) => isAway(off, x, d) || !!absenceOn(off, x));
const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);

/** Com'e' fatta una settimana di carico: l'ultima prima del piano senza assenze, sport per sport; se non c'e', la prima dopo. */
export function usualDays(o: Pick<AbsencePlanInput, "off" | "plans" | "workouts" | "disciplines" | "fromDate" | "pace" | "usual">, which: UsualWeek | null = null): DayMinutes {
  const start = weekStartISO(o.fromDate);
  // Con due settimane tipo il confronto e' con una dello stesso tipo.
  const loads = knownWeeks(o.plans).filter((m) => !m.is_deload && !m.reduced && (!which || o.usual?.of(m.week_start) === which)).map((m) => m.week_start);
  const order = [...loads.filter((m) => m < start).reverse(), ...loads.filter((m) => m >= start)];
  const active = o.workouts.filter((w) => w.status === "draft" || w.status === "approved");
  const out: DayMinutes = {};
  for (const d of o.disciplines) {
    const mine = active.filter((w) => w.discipline === d).map((w) => ({ date: w.planned_date, minutes: workoutTotals(w, o.pace).seconds / 60 })).filter((w) => w.minutes >= 1);
    const week = order.find((m) => !touched(o.off, m, d) && mine.some((w) => weekStartISO(w.date) === m));
    if (!week) continue;
    const day = (i: number) => mine.filter((w) => w.date === addDaysISO(week, i));
    out[d] = { minutes: WEEK.map((i) => sum(day(i).map((w) => w.minutes))), sessions: WEEK.map((i) => day(i).length) };
  }
  return out;
}

/** Quanto si perde in una settimana. Senza una settimana di riferimento si va in proporzione ai giorni. Null: niente. */
export function weekLoss(monday: string, usual: DayMinutes, o: Pick<AbsencePlanInput, "off" | "disciplines" | "activeDays" | "longDay" | "usual">): WeekLoss | null {
  const dates = daysOf(monday);
  if (!o.disciplines.some((d) => touched(o.off, monday, d))) return null;
  const dayTotal = WEEK.map((i) => sum(Object.values(usual).map((u) => u.minutes[i])));
  const out: WeekLoss = { days: awayDays(o.off, monday, dates[6]).length, share: {}, sessions: {}, noLong: [], long: {}, gone: {}, unknown: [], total: 0 };
  let lostAll = 0, all = 0;
  const shares: number[] = [];
  const which = o.usual?.of(monday);
  for (const d of o.disciplines) {
    const mine = usual[d];
    const open = sportDays(o.usual?.weeks, which, d) ?? o.activeDays;
    const weight = mine?.minutes ?? WEEK.map((i) => (open.includes(i) ? 1 : 0));
    // Un giorno corto perde solo i minuti oltre il suo massimo.
    const part = dates.map((date, i) => {
      if (isAway(o.off, date, d)) return 1;
      const max = absenceOn(o.off, date)?.max_minutes;
      return typeof max === "number" && mine && dayTotal[i] > max ? 1 - max / dayTotal[i] : 0;
    });
    const total = sum(weight), lost = sum(weight.map((m, i) => m * part[i]));
    const share = total ? lost / total : 0;
    shares.push(share);
    if (mine) { lostAll += lost; all += total; }
    if (share > 0) out.share[d] = share;
    const gone = mine ? sum(mine.sessions.map((n, i) => (part[i] === 1 ? n : 0))) : 0;
    if (gone) out.sessions[d] = gone;
    if (!mine) out.unknown.push(d);
    const still = WEEK.filter((i) => part[i] === 1);
    if (still.length) out.gone[d] = still;
    const long = usualLongDay(o.usual?.weeks, which, d, o.longDay?.[d]) ?? (mine ? mine.minutes.indexOf(Math.max(...mine.minutes)) : null);
    if (long !== null && part[long] > 0) out.noLong.push(d);
    if (long !== null && total) out.long[d] = { weight: weight[long] / total, lost: (weight[long] * part[long]) / total, sessions: part[long] === 1 ? mine?.sessions[long] ?? 0 : 0 };
  }
  out.total = all ? lostAll / all : sum(shares) / (shares.length || 1);
  return out;
}

/**
 * Le pause passate che contano ancora: dopo, il ciclo non e' ripartito da carico 1, non c'e' stato uno scarico e il coach non
 * ha scelto di proseguire. Quelle dentro il periodo restano tutte.
 */
function openPauses(pauses: string[], plans: PlanWithWeeks[], start: string): string[] {
  const known = knownWeeks(plans);
  return pauses.filter((p) => p >= start || !known.some((m) => m.week_start > p && m.week_start <= start && !pauses.includes(m.week_start)
    && (m.went_on || (m.week_start < start && (m.cycle_week === 1 || m.is_deload)))));
}

/** Tutto cio' che le assenze cambiano in un piano che va da `fromDate` a `endDate`. */
export function absencePlan(o: AbsencePlanInput): AbsencePlan {
  const from = weekStartISO(addDaysISO(o.fromDate, -LOOK_BACK_DAYS));
  if (!o.off.absences.length && !o.off.limits.length) return NO_ABSENCES;
  const byWeek = new Map<UsualWeek | null, DayMinutes>();
  const usual = (which: UsualWeek | null) => { if (!byWeek.has(which)) byWeek.set(which, usualDays(o, which)); return byWeek.get(which)!; };
  const losses = new Map<string, WeekLoss>();
  for (let m = from; m <= o.endDate; m = addDaysISO(m, 7)) { const l = weekLoss(m, usual(o.usual?.of(m) ?? null), o); if (l) losses.set(m, l); }
  const openOn = (date: string) => { const which = o.usual?.of(weekStartISO(date)); return (which ? o.usual!.weeks.active[which] : o.activeDays).includes(dayIndex(date)); };
  const trained = (d?: Discipline) => new Set(o.workouts.filter((w) => w.completed_at && (!d || w.discipline === d)).map((w) => w.planned_date));
  const raceDays = new Set((o.races ?? []).map((r) => r.date));
  const pausesOf = (d?: Discipline): Pause[] => pausesIn({ off: o.off, from, to: o.endDate, discipline: d, trained: trained(d), isRest: (x) => raceDays.has(x) || !openOn(x) });
  const runs = pausesOf().filter((p) => p.days >= PAUSE_DAYS);
  const pauses = [...losses].filter(([m, l]) => l.total > PAUSE_SHARE && runs.some((p) => p.from <= addDaysISO(m, 6) && p.to >= m)).map(([m]) => m);
  const returns: AbsencePlan["returns"] = {};
  const light = new Set(knownWeeks(o.plans).filter((m) => m.is_deload).map((m) => m.week_start));
  let prudent = false;
  /** Settimane che servono per tornare al livello di prima: oltre, il rientro e' finito. */
  const weeksBack = Math.ceil(-Math.log(1 - o.rules.light_pct / 100) / Math.log(1 + o.rules.comeback_growth_pct / 100));
  const start = weekStartISO(o.fromDate);
  const over = (back: string) => addDaysISO(weekStartISO(addDaysISO(back, 6)), 7 * weeksBack) <= start
    || (o.races ?? []).some((r) => r.priority !== "C" && weekStartISO(r.date) >= weekStartISO(back) && weekStartISO(r.date) < start);
  for (const d of o.disciplines) {
    // La palestra non cambia. Ogni pausa ha il suo rientro: di quelli gia' cominciati conta l'ultimo.
    const found = d === "strength" ? [] : pausesOf(d).filter((p) => p.prudent && p.back <= o.endDate);
    const mine = [...found.filter((p) => p.back < start).slice(-1).filter((p) => !over(p.back)), ...found.filter((p) => p.back >= start)];
    if (!mine.length) continue;
    returns[d] = mine.map(({ back, days, long }) => ({ back, days, long }));
    for (const p of mine) {
      let easyWeeks = true;
      for (let m = weekStartISO(p.from); m <= p.to; m = addDaysISO(m, 7)) easyWeeks &&= light.has(m);
      prudent ||= p.care || !easyWeeks;
    }
  }
  return { losses, pauses: openPauses(pauses, o.plans, start), returns, days: Math.max(0, ...Object.values(returns).flat().map((r) => r.days)), prudent };
}
