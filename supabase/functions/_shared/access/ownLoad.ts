// «Il tuo carico» (ADR 0104): l'atleta confrontato con se stesso, mai un voto o un consiglio. La fatica (ultimi sette giorni)
// divisa per la fitness (ultime sei settimane) di Intervals.icu, come per la «forma» che legge il coach. Modulo puro.
import { addDaysISO, daysBetween, weekStartISO } from "../workouts/calendar.ts";
import { workoutTotals } from "../workouts/structure.ts";
import type { PaceContext } from "../workouts/thresholds.ts";
import type { OwnSession } from "./ownView.ts";

/** Oltre e sotto questi rapporti non e' «come al solito»: con 1,15 e 0,85 lo sarebbe stato quasi un giorno su due. */
const MORE = 1.3;
const LESS = 0.7;
/** Con meno settimane di allenamenti la fitness sta ancora salendo da zero, e sembrerebbe sempre troppo. */
const ENOUGH_WEEKS = 6;
const SHOWN_WEEKS = 8;
/** Piu' vecchio di cosi' non dice come sta adesso. */
const OLD_DAYS = 3;

export type LoadLevel = "more" | "usual" | "less";
export interface LoadEntry { date?: string | null; ctl?: number | null; atl?: number | null }
export interface OwnLoadWeek { week: string; planned: number; done: number }
export interface OwnLoad { level: LoadLevel; /** Dalla piu' vecchia a quella in corso. */ weeks: OwnLoadWeek[] }
/** Il primo giorno di cui servono le sedute. */
export const loadFrom = (today: string): string => addDaysISO(weekStartISO(today), -7 * (SHOWN_WEEKS - 1));

export function loadLevel(log: LoadEntry[] | null | undefined, today: string): LoadLevel | null {
  const last = (Array.isArray(log) ? log : []).filter((e) => e?.date && e.date <= today && typeof e.ctl === "number" && e.ctl > 0 && typeof e.atl === "number").sort((a, b) => a.date!.localeCompare(b.date!)).at(-1);
  if (!last || daysBetween(last.date!, today) > OLD_DAYS) return null;
  const ratio = last.atl! / last.ctl!;
  return ratio > MORE ? "more" : ratio < LESS ? "less" : "usual";
}

/** null se i dati non bastano: allora non si dice niente. */
export function ownLoad(log: LoadEntry[] | null | undefined, sessions: OwnSession[], pace: PaceContext | null, today: string): OwnLoad | null {
  const level = loadLevel(log, today);
  if (!level) return null;
  const now = weekStartISO(today);
  const weeks = Array.from({ length: SHOWN_WEEKS }, (_, i): OwnLoadWeek => {
    const week = addDaysISO(now, -7 * (SHOWN_WEEKS - 1 - i)), to = addDaysISO(week, 6);
    const mine = sessions.filter((s) => s.planned_date >= week && s.planned_date <= to);
    return { week, planned: Math.round(mine.reduce((n, s) => n + workoutTotals(s, pace).seconds / 60, 0)), done: Math.round(mine.reduce((n, s) => n + (s.done?.minutes ?? 0), 0)) };
  }).filter((w) => w.planned || w.done);
  return weeks.filter((w) => w.week < now && w.done).length >= ENOUGH_WEEKS ? { level, weeks } : null;
}
