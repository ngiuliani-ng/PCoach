// Grafico Carico e forma (ADR 0055): periodo mostrato e asse y. Funzioni pure, usate da LoadMetricsChart.
import { addDaysISO } from "@shared/workouts/calendar.ts";

/** Giorni mostrati dal grafico: il log cresce ogni giorno, il grafico no. */
export const LOAD_CHART_DAYS = 90;
/** Tacche dell'asse y, al massimo: oltre, su un telefono le etichette si toccano. */
export const LOAD_CHART_MAX_TICKS = 6;

/** Le voci degli ultimi `days` giorni, fino all'ultima data del log, in ordine di data. */
export function chartWindow<T extends { date?: string }>(log: T[], days = LOAD_CHART_DAYS): T[] {
  const sorted = log.filter((e) => !!e.date).sort((a, b) => a.date!.localeCompare(b.date!));
  const last = sorted.at(-1)?.date;
  if (!last) return [];
  const from = addDaysISO(last, -(days - 1));
  return sorted.filter((e) => e.date! >= from);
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
