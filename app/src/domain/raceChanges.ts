// Gare cambiate dopo la generazione (ADR 0076): confronta tapering, settimane di gara e date delle gare salvate
// nel piano con quelle che risultano oggi dalla scheda. Funzione pura.
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import type { StoredWeekMeta } from "@shared/workouts/planWeek.ts";
import { formatDate } from "../constants";
import { raceMeta, racePhase, racesInWeek, type RaceEvent } from "./planWeeks";

const RACE_PHASES = ["tapering", "gara"];
const NAMES: Record<string, string> = { tapering: "tapering", gara: "di gara" };

/**
 * Frase su cosa cambia nelle settimane future del piano, oppure null. Riguarda solo le gare: le fasi del ciclo
 * dipendono da dove era arrivato. Le settimane salvate prima della 1.26.0 non hanno la fase e non si confrontano.
 */
function changesOf(weeks: StoredWeekMeta[], races: RaceEvent[], today: string): { text: string; from: string } | null {
  const nextMonday = addDaysISO(weekStartISO(today), 7);
  const involved = new Map<string, RaceEvent>();
  const parts: string[] = [];
  const starts: string[] = [];
  for (const w of weeks.filter((x) => x.phase !== undefined && x.week_start >= nextMonday)) {
    const now = raceMeta(races, w.week_start);
    const before = RACE_PHASES.includes(w.phase!) ? w.phase! : "";
    if (before === now.phase && w.race_date === now.race_date) continue;
    starts.push(w.week_start);
    const special = racePhase(races, w.week_start)?.race;
    for (const r of [...racesInWeek(races, w.week_start), ...(special ? [special] : [])]) involved.set(r.date + r.name, r);
    const week = `settimana del ${formatDate(w.week_start, false)}`;
    if (now.phase !== before) parts.push(now.phase ? `la ${week} diventa ${NAMES[now.phase]}` : `la ${week} non è più ${NAMES[before]}`);
    else parts.push(`nella ${week} ${!w.race_date ? "c'è una gara" : now.race_date ? "la gara cambia giorno" : "la gara non c'è più"}`);
  }
  if (!parts.length) return null;
  const names = [...involved.values()].sort((a, b) => a.date.localeCompare(b.date)).map((r) => `«${r.name}», ${formatDate(r.date, false)}`);
  const text = `${names.length ? `${names.join("; ")}: ` : ""}${parts.join(", ")}.`;
  return { text: text.charAt(0).toUpperCase() + text.slice(1), from: starts.sort()[0] };
}

export const raceChanges = (weeks: StoredWeekMeta[], races: RaceEvent[], today: string): string | null => changesOf(weeks, races, today)?.text ?? null;
/** Lunedi' della prima settimana che cambia: «Ripianifica» parte da li' (ADR 0088). */
export const raceChangesFrom = (weeks: StoredWeekMeta[], races: RaceEvent[], today: string): string | null => changesOf(weeks, races, today)?.from ?? null;
