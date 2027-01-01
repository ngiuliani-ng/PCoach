// Grafico del carico (ADR 0055, 0108): periodo mostrato e assi. Funzioni pure, usate da LoadMetricsChart.
import { addDaysISO, daysBetween } from "@shared/workouts/calendar.ts";

/** Giorni mostrati dal grafico: il log cresce ogni giorno, il grafico no. */
export const LOAD_CHART_DAYS = 90;
/** Giorni dopo oggi in cui una gara entra nel grafico: al massimo metà del disegno. */
export const LOAD_CHART_AHEAD = 90;
/** Tacche dell'asse y, al massimo: oltre, su un telefono le etichette si toccano. */
export const LOAD_CHART_MAX_TICKS = 6;

/**
 * Le voci degli ultimi `days` giorni, in ordine di data. Il periodo finisce oggi (`today`): un log fermo da
 * giorni lascia vuota la parte recente, non la nasconde, e le voci dopo oggi (Intervals.icu proietta il
 * carico dei giorni futuri) non si mostrano. Senza `today` il periodo finisce all'ultima voce.
 */
export function chartWindow<T extends { date?: string }>(log: T[], days = LOAD_CHART_DAYS, today?: string): T[] {
  const sorted = log.filter((e) => !!e.date && (!today || e.date <= today)).sort((a, b) => a.date!.localeCompare(b.date!));
  const last = sorted.at(-1)?.date;
  if (!last) return [];
  const end = today ?? last;
  const from = addDaysISO(end, -(days - 1));
  return sorted.filter((e) => e.date! >= from);
}

/**
 * Ultima voce del log con la forma (TSB), non oltre oggi: la «forma» in cima alle pagine dell'atleta e nella Squadra
 * (ADR 0057). Una voce di domani e' una proiezione di Intervals.icu, non la forma di oggi.
 */
export function latestLoad<T extends { date?: string; tsb?: number | null }>(log: T[] | null | undefined, today: string): (T & { date: string; tsb: number }) | null {
  let last: T | null = null;
  for (const e of log ?? []) if (e.date && e.date <= today && e.tsb != null && (!last || e.date > last.date!)) last = e;
  return last as (T & { date: string; tsb: number }) | null;
}

/** Asse del tempo del grafico: dalla prima voce mostrata a oggi, o alla gara più lontana fra le prossime. */
export interface ChartDomain {
  start: string;
  end: string;
}

/** Le gare future fino a `LOAD_CHART_AHEAD` giorni allungano l'asse: oltre, il passato resterebbe schiacciato. */
export function chartDomain(entries: { date?: string }[], today: string, events: { date: string }[] = []): ChartDomain | null {
  const first = entries[0]?.date;
  const last = entries.at(-1)?.date;
  if (!first || !last) return null;
  const ahead = addDaysISO(today, LOAD_CHART_AHEAD);
  const end = [last, today, ...events.map((e) => e.date).filter((d) => d <= ahead)].sort().at(-1)!;
  return { start: first, end };
}

/** Posizione di una data sull'asse del tempo, da 0 (inizio) a 1 (fine); un solo giorno sta al centro. */
export function dateRatio(date: string, d: ChartDomain): number {
  const span = daysBetween(d.start, d.end);
  return span <= 0 ? 0.5 : daysBetween(d.start, date) / span;
}

/** Le gare dentro il periodo mostrato. */
export function eventsInDomain<T extends { date: string }>(events: T[], d: ChartDomain): T[] {
  return events.filter((e) => e.date >= d.start && e.date <= d.end);
}

/**
 * Il primo di ogni mese del periodo; il giorno d'inizio, se prima del mese dopo c'è posto per scriverlo (`room`, da 0 a 1).
 */
export function monthStarts(d: ChartDomain, room: number): string[] {
  const out: string[] = [];
  for (let day = `${d.start.slice(0, 7)}-01`; day <= d.end; day = `${addDaysISO(day, 31).slice(0, 7)}-01`) if (day >= d.start) out.push(day);
  if (out[0] !== d.start && (!out.length || dateRatio(out[0], d) >= room)) out.unshift(d.start);
  return out;
}

export interface ChartScale {
  min: number;
  max: number;
  ticks: number[];
}

/** Asse di fitness e fatica, stretto sui valori: tacche tonde, almeno ogni 10, mai più di `maxTicks`. */
export function chartScale(values: number[], maxTicks = LOAD_CHART_MAX_TICKS): ChartScale {
  const lo = values.length ? Math.min(...values) : 0;
  const hi = values.length ? Math.max(...values) : 10;
  for (let pow = 10; ; pow *= 10) {
    for (const step of [pow, 2 * pow, 2.5 * pow, 5 * pow]) {
      const min = Math.floor(lo / step) * step;
      const max = Math.max(Math.ceil(hi / step) * step, min + step);
      const count = Math.round((max - min) / step) + 1;
      if (count <= maxTicks) return { min, max, ticks: Array.from({ length: count }, (_, i) => min + i * step) };
    }
  }
}
