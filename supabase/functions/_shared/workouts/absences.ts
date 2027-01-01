// Assenze e limiti di un atleta (ADR 0097): chi non si allena, in quali giorni e per quale sport. Una funzione sola per
// app e server: la usano il calendario per Claude, i controlli, i minuti e il feedback. Modulo puro.
import { addDaysISO, daysBetween } from "./calendar.ts";
import type { Discipline } from "./structure.ts";

/** Il tipo serve solo al rientro, resta al coach e si cancella 90 giorni dopo la fine: da li' in poi e' null. */
export type AbsenceKind = "away" | "illness" | "injury";

export interface Absence {
  id: string;
  kind: AbsenceKind | null;
  /** Primo e ultimo giorno, compresi. */
  start_date: string;
  end_date: string;
  /** Minuti al giorno; null: non si allena. */
  max_minutes: number | null;
}

/** Una cosa da evitare, con una scadenza. Senza `avoid` vale per tutto lo sport. */
export interface Limit {
  id: string;
  disciplines: Discipline[];
  avoid: string | null;
  start_date: string;
  end_date: string;
}

export interface TimeOff { absences: Absence[]; limits: Limit[] }
export const NO_TIME_OFF: TimeOff = { absences: [], limits: [] };

type Span = { start_date: string; end_date: string };
const covers = (s: Span, date: string) => s.start_date <= date && date <= s.end_date;
export const overlaps = (s: Span, from: string, to: string) => s.start_date <= to && s.end_date >= from;
const needsCare = (a: Absence) => a.kind === "illness" || a.kind === "injury";

/** L'assenza che vale quel giorno: con piu' d'una, quella che lascia meno tempo. */
export function absenceOn(off: TimeOff, date: string): Absence | null {
  return off.absences.filter((a) => covers(a, date)).sort((a, b) => (a.max_minutes ?? 0) - (b.max_minutes ?? 0))[0] ?? null;
}

export const limitsOn = (off: TimeOff, date: string, discipline: Discipline): Limit[] => off.limits.filter((l) => covers(l, date) && l.disciplines.includes(discipline));

/** Quel giorno non si allena: assente, o con un limite su tutto lo sport. */
export function isAway(off: TimeOff, date: string, discipline?: Discipline): boolean {
  const a = absenceOn(off, date);
  return (!!a && a.max_minutes === null) || (!!discipline && limitsOn(off, date, discipline).some((l) => !l.avoid));
}

/**
 * Una seduta in un giorno assente resta fuori dai conti, se non ha un'attivita'. Con `absence_id` il coach l'ha tenuta o
 * accorciata mentre scriveva l'assenza: conta come le altre.
 */
export const outOfCount = (off: TimeOff, w: { planned_date: string; discipline: Discipline; absence_id?: string | null }): boolean => !w.absence_id && isAway(off, w.planned_date, w.discipline);

/** Giorni in cui l'atleta non c'e', estremi compresi. */
export function awayDays(off: TimeOff, from: string, to: string): string[] {
  return Array.from({ length: Math.max(0, daysBetween(from, to) + 1) }, (_, i) => addDaysISO(from, i)).filter((d) => isAway(off, d));
}

export interface DayTime { available: boolean; maxMinutes: number | null }
/** Quanto tempo c'e' quel giorno: il piu' stretto fra la settimana tipo e le assenze. Un giorno chiuso lo apre solo una gara. */
export function timeOn(off: TimeOff, date: string, rule: DayTime | undefined, race = false): DayTime {
  if (race) return { available: true, maxMinutes: null };
  const a = absenceOn(off, date);
  const max = [rule?.maxMinutes, a?.max_minutes].filter((m): m is number => typeof m === "number" && m > 0);
  return { available: (rule?.available ?? true) && !(a && a.max_minutes === null), maxMinutes: max.length ? Math.min(...max) : null };
}

// ---------- Rientro ----------

/** Giorni di fila senza allenarsi dopo i quali il rientro prudente si accende da solo. */
export const COMEBACK_DAYS = 7;
export const COMEBACK_DAYS_CARE = 4;
/** Da qui in su i minuti di prima non dicono piu' il livello: lo sceglie il coach. */
export const LONG_PAUSE_DAYS = 28;

export interface Pause {
  from: string;
  to: string;
  /** Giorni senza allenarsi; riposi e gare in mezzo non contano e non spezzano la pausa. */
  days: number;
  /** Primo giorno in cui torna ad allenarsi. */
  back: string;
  prudent: boolean;
  long: boolean;
  /** C'e' di mezzo una malattia o un infortunio. */
  care: boolean;
}

export interface PauseInput {
  off: TimeOff;
  from: string;
  to: string;
  discipline?: Discipline;
  /** Giorni con un'attivita' svolta: la pausa si spezza li'. */
  trained?: ReadonlySet<string>;
  /** Riposo della settimana tipo, o giorno di gara. */
  isRest?: (date: string) => boolean;
}

/** Pause in un periodo, per un atleta o per un suo sport. */
export function pausesIn(o: PauseInput): Pause[] {
  const out: Pause[] = [];
  let run: { from: string; to: string; days: number; care: boolean }[] = [];
  const close = (back: string) => {
    for (const p of run) out.push({ from: p.from, to: p.to, days: p.days, back, prudent: p.days >= (p.care ? COMEBACK_DAYS_CARE : COMEBACK_DAYS), long: p.days >= LONG_PAUSE_DAYS, care: p.care });
    run = [];
  };
  for (let d = o.from; d <= o.to; d = addDaysISO(d, 1)) {
    if (o.trained?.has(d)) { close(d); continue; }
    if (isAway(o.off, d, o.discipline)) {
      const care = o.off.absences.some((a) => covers(a, d) && needsCare(a));
      const p = run[0];
      run = [p ? { ...p, to: d, days: p.days + 1, care: p.care || care } : { from: d, to: d, days: 1, care }];
    } else if (!o.isRest?.(d)) close(d);
  }
  if (run.length) close(addDaysISO(run[0].to, 1));
  return out;
}
