// Storico di allenamento per la generazione (ADR 0074): minuti, distanza, seduta piu' lunga e sedute svolte di
// ogni disciplina nelle ultime settimane. Sostituisce volume attuale e picco scritti a mano nella scheda, che
// restavano indietro rispetto allo svolto. Funzioni pure: attivita' da Intervals.icu, oppure quelle salvate
// con i feedback settimanali se Intervals.icu non risponde.
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import { normalizeActivities } from "@shared/feedback/normalize.ts";
import type { RawActivity } from "@shared/feedback/types.ts";
import { isDiscipline, type Discipline } from "@shared/workouts/structure.ts";

/** Settimane concluse dello storico; quella in corso si aggiunge, segnata come tale. */
export const HISTORY_WEEKS = 8;
/** Sotto questi minuti di pausa due attivita' della stessa disciplina sono una seduta sola. */
const SPLIT_MINUTES = 15;
/** Scarto di durata entro cui un'attivita' manuale ripete quella del dispositivo dello stesso giorno. */
const MANUAL_TOLERANCE = 0.35;

export interface DisciplineWeek {
  /** null: nessuna attivita' registrata (che non vuol dire zero). */
  minutes: number | null;
  km: number | null;
  /** Seduta piu' lunga, in minuti. */
  longest: number | null;
  /** Sedute approvate con la data passata o di oggi, e quante risultano svolte. */
  planned: number;
  done: number;
}

export interface HistoryWeek {
  weekStart: string;
  /** Settimana in corso, ancora incompleta. */
  current: boolean;
  /** Nessuna attivita' registrata in tutta la settimana. */
  missing: boolean;
  disciplines: Partial<Record<Discipline, DisciplineWeek>>;
}

export interface TrainingHistory {
  source: "intervals" | "feedback";
  /** Dalla meno recente. */
  weeks: HistoryWeek[];
  /** Sedute svolte del periodo, per il tetto della corsa e il giorno del lungo. */
  sessions: { date: string; discipline: Discipline; minutes: number }[];
}

/** Attivita' con cio' che serve allo storico, qualunque sia la fonte. */
export interface HistoryActivity {
  start: string;
  discipline: string;
  minutes: number;
  /** Durata con le pause, per capire dove finisce. */
  elapsed: number;
  meters: number | null;
  manual: boolean;
}

/** Attivita' salvata con la valutazione di una settimana (contratto feedback_input). */
interface ReviewActivity {
  date: string;
  discipline: string;
  minutes: number;
  classification: string;
  source?: unknown;
  start_local?: unknown;
  meters?: unknown;
}

/** Primo giorno da leggere per lo storico. */
export function historyStart(today: string): string {
  return addDaysISO(weekStartISO(today), -7 * HISTORY_WEEKS);
}

/** Attivita' lette da Intervals.icu, senza doppioni ne' quelle prive di dati (importate da Strava). */
export function activitiesFromIntervals(raw: RawActivity[], today: string): HistoryActivity[] {
  const elapsed = new Map(raw.map((a) => [String(a.id ?? ""), (a.elapsed_time ?? 0) / 60]));
  return normalizeActivities(raw, { start: historyStart(today), end: today })
    .filter((a) => a.status === "ok")
    .map((a) => ({ start: a.start_local, discipline: a.discipline, minutes: a.minutes, elapsed: Math.max(a.minutes, elapsed.get(a.id) ?? 0), meters: a.meters, manual: a.source === "MANUAL" }));
}

/** Attivita' salvate con le valutazioni settimanali. Un contratto incompleto viene tralasciato. */
export function activitiesFromReviews(reviews: { input: unknown }[], today: string): HistoryActivity[] {
  return reviews
    .flatMap((r) => ((r.input as { activities?: ReviewActivity[] } | null)?.activities ?? []))
    .filter((a) => a.classification !== "duplicate" && a.classification !== "unavailable" && a.date >= historyStart(today) && a.date <= today)
    .map((a) => ({
      start: typeof a.start_local === "string" && a.start_local ? a.start_local : `${a.date}T12:00:00`,
      discipline: a.discipline, minutes: a.minutes, elapsed: a.minutes, meters: typeof a.meters === "number" ? a.meters : null, manual: a.source === "MANUAL"
    }));
}

const day = (a: HistoryActivity) => a.start.slice(0, 10);
const startMinute = (a: HistoryActivity) => Date.parse(`${a.start.slice(0, 19)}Z`) / 60_000;

/** Toglie le attivita' manuali che ripetono quella di un dispositivo: stesso giorno e disciplina, durata simile. */
function withoutRepeatedManual(list: HistoryActivity[]): HistoryActivity[] {
  return list.filter((a) => !a.manual || !list.some((b) => !b.manual && b.discipline === a.discipline && day(b) === day(a)
    && Math.abs(a.minutes - b.minutes) / Math.max(a.minutes, b.minutes) <= MANUAL_TOLERANCE));
}

/** Sedute svolte: riscaldamento, lavoro e defaticamento registrati a parte sono una seduta sola. */
function sessionsOf(list: HistoryActivity[]): HistoryActivity[] {
  const out: HistoryActivity[] = [];
  for (const a of [...list].sort((x, y) => x.start.localeCompare(y.start))) {
    const last = out.filter((x) => x.discipline === a.discipline).at(-1);
    const gap = last ? startMinute(a) - (startMinute(last) + last.elapsed) : Infinity;
    if (last && gap < SPLIT_MINUTES) {
      last.elapsed = Math.max(last.elapsed, startMinute(a) + a.elapsed - startMinute(last));
      last.minutes += a.minutes;
      last.meters = last.meters === null && a.meters === null ? null : (last.meters ?? 0) + (a.meters ?? 0);
    } else out.push({ ...a });
  }
  return out;
}

/**
 * Storico delle ultime HISTORY_WEEKS settimane concluse piu' quella in corso; null se non c'e' nessuna attivita'.
 * Una settimana senza attivita' e' «mancante», mai zero: l'atleta puo' essersi allenato senza registrare.
 */
export function trainingHistory(
  source: TrainingHistory["source"],
  activities: HistoryActivity[],
  workouts: { planned_date: string; discipline: string; status: string; completed_at: string | null }[],
  today: string
): TrainingHistory | null {
  const real = withoutRepeatedManual(activities.filter((a) => isDiscipline(a.discipline) && a.minutes >= 1));
  if (!real.length) return null;
  const thisWeek = weekStartISO(today);
  const sessions = sessionsOf(real);
  const due = workouts.filter((w) => w.status === "approved" && (w.planned_date < today || (w.planned_date === today && w.completed_at)));
  const weeks: HistoryWeek[] = [];
  for (let start = historyStart(today); start <= thisWeek; start = addDaysISO(start, 7)) {
    const inWeek = (date: string) => weekStartISO(date) === start;
    const mine = sessions.filter((a) => inWeek(day(a)));
    const planned = due.filter((w) => inWeek(w.planned_date));
    const disciplines: HistoryWeek["disciplines"] = {};
    for (const d of new Set([...mine, ...planned].map((x) => x.discipline as Discipline))) {
      const list = mine.filter((a) => a.discipline === d);
      const meters = list.filter((a) => a.meters !== null).reduce((t, a) => t + a.meters!, 0);
      const mineDue = planned.filter((w) => w.discipline === d);
      disciplines[d] = {
        minutes: list.length ? Math.round(list.reduce((t, a) => t + a.minutes, 0)) : null,
        km: meters > 0 ? Math.round(meters / 100) / 10 : null,
        longest: list.length ? Math.round(Math.max(...list.map((a) => a.minutes))) : null,
        planned: mineDue.length, done: mineDue.filter((w) => w.completed_at).length
      };
    }
    weeks.push({ weekStart: start, current: start === thisWeek, missing: !mine.length, disciplines });
  }
  return { source, weeks, sessions: sessions.map((a) => ({ date: day(a), discipline: a.discipline as Discipline, minutes: a.minutes })) };
}

/** Lo storico come lo legge Claude, una voce per settimana; una frase se non c'e'. */
export function historyForPrompt(h: TrainingHistory | null) {
  if (!h) return "nessuno storico disponibile";
  return {
    fonte: h.source === "intervals" ? "attività di Intervals.icu" : "attività salvate con i feedback settimanali",
    settimane: h.weeks.map((w) => ({
      settimana: w.weekStart,
      ...(w.current ? { in_corso: true } : {}),
      ...(w.missing ? { dati: "mancanti" } : {}),
      ...Object.fromEntries(Object.entries(w.disciplines).map(([d, v]) => [d, {
        ...(v.minutes !== null ? { minuti: v.minutes, seduta_piu_lunga_min: v.longest } : {}),
        ...(v.km !== null ? { km: v.km } : {}),
        ...(v.planned ? { sedute_svolte: `${v.done} su ${v.planned}` } : {})
      }]))
    }))
  };
}
