// Due settimane tipo (ADR 0110): chi alterna, per esempio una settimana in bici e una di corsa o turni diversi, ha due
// elenchi di giorni. Quale vale si sceglie settimana per settimana nel piano. Con una settimana sola non cambia nulla.
import { addDaysISO, DAY_KEYS, dayIndex } from "@shared/workouts/calendar.ts";
import { weekMetaOf, type PlanWithWeeks, type StoredWeekMeta } from "@shared/workouts/planWeek.ts";
import type { Discipline } from "@shared/workouts/structure.ts";
import type { AthleteTrainingProfile } from "../schema/types.generated";

/** La prima settimana tipo (`days_available`) o la seconda (`second_week`). */
export type UsualWeek = 1 | 2;
export type Constraints = AthleteTrainingProfile["constraints"];
type Day = Constraints["days_available"][number];
export const USUAL: readonly UsualWeek[] = [1, 2];

export const hasTwoWeeks = (c: Constraints | null | undefined): boolean => !!c?.second_week?.days_available?.length;
export const usualNames = (c: Constraints | null | undefined): Record<UsualWeek, string> => ({ 1: c?.week_name?.trim() || "Settimana A", 2: c?.second_week?.name?.trim() || "Settimana B" });
export const usualDaysOf = (c: Constraints | null | undefined, which: UsualWeek): Day[] => (which === 2 ? c?.second_week?.days_available : c?.days_available) ?? [];

const WORDS: [Discipline, RegExp][] = [
  ["running", /\b(cors[ae]|correre|run|running|trail)\b/i],
  ["cycling", /\b(bici|bike|bicicletta|ciclismo|rulli|mtb|gravel|spinning)\b/i],
  ["swimming", /\b(nuoto|nuotare|nuotata|piscina|swim)\b/i],
  ["strength", /\b(palestra|forza|pesi|gym)\b/i]
];
/** Gli sport di cui parla «che cosa fa di solito». */
export const sportsOfText = (text: string): Discipline[] => WORDS.filter(([, re]) => re.test(text)).map(([d]) => d);

/** Che cosa dicono le due settimane tipo: giorni (0 = lunedi') di ogni sport, e quello del lungo se e' scritto. */
export interface UsualWeeks {
  active: Record<UsualWeek, number[]>;
  days: Record<UsualWeek, Partial<Record<Discipline, number[]>>>;
  long: Record<UsualWeek, Partial<Record<Discipline, number>>>;
}

/** null con una settimana tipo sola: tutto resta com'e'. */
export function usualWeeks(c: Constraints | null | undefined): UsualWeeks | null {
  if (!hasTwoWeeks(c)) return null;
  const out: UsualWeeks = { active: { 1: [], 2: [] }, days: { 1: {}, 2: {} }, long: { 1: {}, 2: {} } };
  for (const which of USUAL) {
    for (const [i, key] of DAY_KEYS.entries()) {
      const day = usualDaysOf(c, which).find((d) => d.day === key);
      if (day?.active === false) continue;
      out.active[which].push(i);
      for (const d of sportsOfText(day?.fixed_activity ?? "")) {
        (out.days[which][d] ??= []).push(i);
        if (/\b(lung[oa]|fondo)\b/i.test(day!.fixed_activity!)) out.long[which][d] = i;
      }
    }
  }
  return out;
}

/** I giorni di uno sport in quella settimana tipo; null se le settimane tipo non ne parlano. */
export function sportDays(u: UsualWeeks | null | undefined, which: UsualWeek | null | undefined, d: Discipline): number[] | null {
  if (!u || !which || USUAL.every((t) => !u.days[t][d])) return null;
  return u.days[which][d] ?? [];
}

/** Il giorno del lungo in quella settimana tipo: quello scelto se c'e', se no quello scritto. undefined: nessuno. */
export function usualLongDay(u: UsualWeeks | null | undefined, which: UsualWeek | null | undefined, d: Discipline, chosen: number | undefined): number | undefined {
  const days = sportDays(u, which, d);
  if (!days) return chosen;
  return chosen !== undefined && days.includes(chosen) ? chosen : u!.long[which!][d];
}

/** Uno sport in una settimana tipo in cui ha meno sedute che nell'altra. */
export interface SportPart { days: number[]; full: number; /** Il lungo resta. */ long: boolean }
/** null: la settimana e' piena per questo sport, o non si sa quale settimana tipo e'. */
export function sportPart(u: UsualWeeks | null | undefined, which: UsualWeek | null | undefined, d: Discipline, longDay?: number): SportPart | null {
  const days = sportDays(u, which, d);
  if (!days) return null;
  const full = Math.max(...USUAL.map((t) => u!.days[t][d]?.length ?? 0));
  return days.length === full ? null : { days, full, long: usualLongDay(u, which, d, longDay) !== undefined };
}
/** Una settimana che dice com'e' un carico pieno di quello sport. Con due settimane tipo diverse serve sapere quale era. */
export function isFullFor(u: UsualWeeks | null | undefined, which: UsualWeek | null | undefined, d: Discipline): boolean {
  if (!u || u.days[1][d]?.length === u.days[2][d]?.length) return true;
  return !!which && !sportPart(u, which, d);
}

type Session = { planned_date: string; discipline: Discipline; status: string };
/**
 * Quale settimana tipo somiglia di piu' alle sedute: serve per i piani di prima. Contano le sedute di ogni sport e, a
 * parita', i giorni: una seduta spostata non cambia la settimana. null: nessuna delle due piu' dell'altra.
 */
export function usualFromSessions(u: UsualWeeks, sessions: Pick<Session, "planned_date" | "discipline">[]): UsualWeek | null {
  if (!sessions.length) return null;
  const sports = WORDS.map(([d]) => d);
  const daysIn = (d: Discipline) => sessions.filter((w) => w.discipline === d).map((w) => dayIndex(w.planned_date));
  const sum = (n: number[]) => n.reduce((t, x) => t + x, 0);
  const counts = USUAL.map((t) => sum(sports.map((d) => Math.abs(daysIn(d).length - (u.days[t][d]?.length ?? 0)))));
  const moved = USUAL.map((t) => sum(sports.map((d) => daysIn(d).filter((i) => !u.days[t][d]?.includes(i)).length)));
  const nearer = ([a, b]: number[]): UsualWeek | null => (a === b ? null : a < b ? 1 : 2);
  return nearer(counts) ?? nearer(moved);
}

export type UsualFinder = (monday: string) => UsualWeek | null;
/** La settimana tipo di una settimana gia' in piano: quella scelta, o quella che dicono le sedute. */
export function usualFinder(c: Constraints | null | undefined, plans: PlanWithWeeks[], workouts: Session[]): UsualFinder {
  const u = usualWeeks(c);
  if (!u) return () => null;
  const found = new Map<string, UsualWeek | null>();
  return (monday) => {
    if (!found.has(monday)) {
      const end = addDaysISO(monday, 6);
      // Anche le sedute annullate dicono com'era la settimana; quelle sostituite da un piano nuovo no.
      const list = workouts.filter((w) => w.planned_date >= monday && w.planned_date <= end && ["draft", "approved", "cancelled"].includes(w.status));
      found.set(monday, weekMetaOf(plans, monday)?.usual_week ?? usualFromSessions(u, list));
    }
    return found.get(monday)!;
  };
}

/** La settimana tipo proposta: quella che ha gia', se no quella della stessa settimana del ciclo prima, se no la prima. */
export function proposeUsual(weeks: { weekStart: string; cycleWeek: number | null }[], known: StoredWeekMeta[], of: UsualFinder): Map<string, UsualWeek> {
  const start = weeks[0]?.weekStart ?? "";
  const before = known.filter((m) => m.week_start < start && of(m.week_start)).reverse();
  return new Map(weeks.map((w) => {
    const same = w.cycleWeek ? before.find((m) => m.cycle_week === w.cycleWeek) : undefined;
    return [w.weekStart, of(w.weekStart) ?? (same ? of(same.week_start)! : 1)];
  }));
}

/** Aggiunge la seconda settimana tipo. «Bici Easy / Corsa Easy» si divide: la prima parte resta, la seconda passa di la'. I nomi li scrive il coach. */
export function addSecondWeek(c: Constraints): void {
  const split = c.days_available.map((d) => {
    const parts = (d.fixed_activity ?? "").split(/\s*\/\s*/);
    const [a, b] = parts.map(sportsOfText);
    return parts.length === 2 && a.length === 1 && b.length === 1 && a[0] !== b[0] ? { parts, a: a[0], b: b[0] } : null;
  });
  const found = split.filter((x) => x !== null);
  const alike = found.length > 0 && found.every((x) => x.a === found[0].a && x.b === found[0].b);
  c.second_week = { name: "", days_available: c.days_available.map((d, i) => ({ ...d, ...(alike && split[i] ? { fixed_activity: split[i].parts[1] } : {}) })) };
  if (alike) c.days_available.forEach((d, i) => { if (split[i]) d.fixed_activity = split[i].parts[0]; });
}
/** Toglie una delle due: l'altra resta l'unica. */
export function removeWeek(c: Constraints, which: UsualWeek): void {
  if (which === 1 && c.second_week) c.days_available = c.second_week.days_available;
  delete c.second_week;
  delete c.week_name;
}
