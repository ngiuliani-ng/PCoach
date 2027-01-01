// Grafico Carico e forma (ADR 0055): periodo mostrato e asse y. Funzioni pure, usate da LoadMetricsChart.
import { addDaysISO, daysBetween } from "@shared/workouts/calendar.ts";

/** Giorni mostrati dal grafico: il log cresce ogni giorno, il grafico no. */
export const LOAD_CHART_DAYS = 90;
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

/** Asse del tempo del grafico: dalla prima voce mostrata a oggi. */
export interface ChartDomain {
  start: string;
  end: string;
}

export function chartDomain(entries: { date?: string }[], today: string): ChartDomain | null {
  const first = entries[0]?.date;
  const last = entries.at(-1)?.date;
  if (!first || !last) return null;
  return { start: first, end: today > last ? today : last };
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

// Passi «tondi» dell'asse: 1, 2, 5 × 10ⁿ, e 25 × 10ⁿ dalle decine (mai etichette con i decimali).
function niceSteps(): number[] {
  const out = [1, 2, 5];
  for (let pow = 10; pow <= 1e6; pow *= 10) out.push(pow, 2 * pow, 2.5 * pow, 5 * pow);
  return out;
}
const NICE = niceSteps();

export interface ChartScale {
  min: number;
  max: number;
  ticks: number[];
}

/**
 * Asse y stretto sui valori: lo zero sempre incluso (la banda della forma parte da li') e almeno fino a 10,
 * con il passo tondo piu' piccolo che sta in `maxTicks` tacche.
 */
export function chartScale(values: number[], maxTicks = LOAD_CHART_MAX_TICKS): ChartScale {
  const rawMin = values.length ? Math.min(0, ...values) : -10;
  const rawMax = values.length ? Math.max(10, ...values) : 10;
  const minStep = (rawMax - rawMin) / (maxTicks - 1);
  for (const step of NICE) {
    if (step < minStep) continue;
    const min = Math.floor(rawMin / step) * step;
    const max = Math.ceil(rawMax / step) * step;
    const count = Math.round((max - min) / step) + 1;
    if (count > maxTicks) continue;
    const ticks = Array.from({ length: count }, (_, i) => min + i * step);
    return { min, max, ticks };
  }
  return { min: rawMin, max: rawMax, ticks: [rawMin, rawMax] };
}
