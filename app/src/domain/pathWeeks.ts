// Le settimane del Percorso (ADR 0093): da quelle appena passate alla gara A, o alla fine del piano, con le ore previste
// e quelle svolte. Una settimana senza sedute c'e' lo stesso: il coach vede dove manca il piano. Funzioni pure.
import { addDaysISO, daysBetween, weekStartISO } from "@shared/workouts/calendar.ts";
import { weekPlanOf, type PlanWithWeeks, type StoredWeekMeta } from "@shared/workouts/planWeek.ts";
import { racesInWeek, type RaceEvent } from "./planWeeks";

/** Settimane concluse sempre in vista: il ciclo di prima e quello di adesso. */
export const PATH_BACK_WEEKS = 8;
/** Oltre, le colonne non si leggono: una gara piu' lontana si scrive in testa, non fra le colonne. */
export const PATH_MAX_WEEKS = 40;

export interface PathWeek {
  start: string;
  now: boolean;
  past: boolean;
  /** Fase in una parola, con il numero nel ciclo: «Carico 2». Vuota se non si sa. */
  phase: string;
  /** Senza il numero: le settimane vicine con la stessa si raccolgono sotto un nome solo. */
  phaseGroup: string;
  meta: StoredWeekMeta | null;
  plan: string | null;
  /** Minuti previsti; null: nessuna seduta. */
  planned: number | null;
  /** Minuti svolti; null: non e' ancora iniziata. */
  done: number | null;
  races: RaceEvent[];
}

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** «carico 2 di 3» → «Carico 2»; una settimana di gara e' «Gara»; senza fase vale il nome scritto nel piano. */
export function phaseName(meta: Pick<StoredWeekMeta, "phase" | "label" | "is_deload"> | null): string {
  if (!meta) return "";
  if (meta.phase) return upper(meta.phase.replace(/ di \d+$/, ""));
  return meta.is_deload ? "Scarico" : meta.label ?? "";
}

const PHASES: [RegExp, string][] = [
  [/^carico/i, "Carico: il tempo sale da una settimana all'altra, poi arriva uno scarico."], [/^scarico/i, "Scarico: meno tempo, per assorbire il lavoro fatto."],
  [/^tapering/i, "Tapering: il tempo cala prima della gara, per arrivare riposato."], [/^gara/i, "Gara: poco tempo, il resto è la gara."], [/^raccordo/i, "Raccordo: pochi giorni leggeri prima del primo lunedì del piano."]
];
/** La fase spiegata, e se il coach ha ridotto la settimana. */
export function phaseInfo(w: Pick<PathWeek, "phase" | "meta">): string {
  return [PHASES.find(([re]) => re.test(w.phase))?.[1], w.meta?.reduced && "Ridotta da te: sedute più corte del piano."].filter(Boolean).join(" ");
}

type Plan = PlanWithWeeks & { name?: string };

export interface PathInput {
  plans: Plan[];
  /** Settimane (lunedi') con almeno una seduta attiva. */
  sessionWeeks: string[];
  races: RaceEvent[];
  today: string;
  /** Minuti previsti e svolti di una settimana; `planned` null se non ha sedute. */
  minutesOf: (start: string) => { planned: number | null; done: number };
}

export function pathWeeks(o: PathInput): PathWeek[] {
  const now = weekStartISO(o.today);
  const planned = o.plans.filter((p) => p.status !== "archived").flatMap((p) => (p.weeks_meta ?? []).map((m) => m.week_start));
  const known = [...new Set([...o.sessionWeeks, ...planned])].sort();
  if (!known.length) return [];
  const active = o.plans.find((p) => p.status === "active");
  const goal = mainRace(o.races, o.today);
  const back = addDaysISO(now, -7 * PATH_BACK_WEEKS);
  // Dall'inizio del piano, se e' cominciato prima di otto settimane fa.
  const wanted = active && weekStartISO(active.start_date) < back ? weekStartISO(active.start_date) : back;
  const first = known[0] > wanted ? known[0] : wanted;
  const end = [known.at(-1)!, now, ...(goal ? [weekStartISO(goal.date)] : [])].sort().at(-1)!;
  const start = [first, now].sort()[0];
  const count = Math.min(PATH_MAX_WEEKS, Math.floor(daysBetween(start, end) / 7) + 1);
  return Array.from({ length: count }, (_, i) => {
    const week = addDaysISO(start, i * 7);
    const found = weekPlanOf(o.plans, week);
    const minutes = o.minutesOf(week);
    const phase = phaseName(found?.meta ?? null);
    return {
      start: week, now: week === now, past: week < now, phase, phaseGroup: phase.replace(/ \d+$/, ""), meta: found?.meta ?? null, plan: found?.plan.name ?? null,
      planned: minutes.planned, done: week > now ? null : minutes.done, races: racesInWeek(o.races, week)
    };
  });
}

/** Le ore svolte si scrivono: anche zero in una settimana passata, non in quella appena iniziata. */
export const showsDone = (w: Pick<PathWeek, "planned" | "done" | "now">): boolean => !!w.planned && w.done !== null && (!w.now || w.done > 0);

/** La prossima gara A. */
export function mainRace(races: RaceEvent[], today: string): RaceEvent | null {
  return races.filter((r) => r.priority === "A" && r.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
}

/** Le fasi sotto le colonne: settimane vicine con lo stesso nome, un nuovo ciclo comincia da capo. */
export function phaseSpans(weeks: PathWeek[]): { name: string; span: number }[] {
  const out: { name: string; span: number; last: number }[] = [];
  for (const w of weeks) {
    const n = Number(w.phase.match(/ (\d+)$/)?.[1] ?? 0);
    const prev = out.at(-1);
    // Due scarichi vicini sono due settimane leggere, non una fase sola: ma il nome si scrive una volta.
    if (prev && prev.name === w.phaseGroup && (n === 0 || n > prev.last)) { prev.span++; prev.last = n; } else out.push({ name: w.phaseGroup, span: 1, last: n });
  }
  return out.map(({ name, span }) => ({ name, span }));
}

/** Tacche dell'asse, in ore tonde: al massimo quattro. */
export function hourTicks(maxMinutes: number): number[] {
  const step = [60, 120, 180, 300, 600].find((s) => maxMinutes / s <= 4) ?? 900;
  return Array.from({ length: Math.floor(maxMinutes / step) }, (_, i) => (i + 1) * step);
}
