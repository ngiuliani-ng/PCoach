// Settimane del piano e ciclo di carico e scarico (funzioni pure).
// Le settimane del piano sono settimane di calendario (da lunedi'). La fase di ognuna (carico 2 di 3,
// scarico...) la calcola PCoach dallo schema dell'atleta (ad esempio 3:1) e la passa a Claude nel
// calendario: Claude non deve ricavarla da solo. Il ciclo e' ancorato ai piani salvati (`cycle_week`
// in weeks_meta), cosi' una generazione successiva o una ripianificazione a meta' ciclo
// prosegue dalla settimana giusta invece di ripartire da "carico 1".
import { addDaysISO, dayIndex, daysBetween, isISODate, weekStartISO } from "@shared/workouts/calendar.ts";
import { knownWeeks, type PlanWithWeeks, type StoredWeekMeta } from "@shared/workouts/planWeek.ts";
import type { LoadProgression } from "@shared/feedback/params.ts";

export type { PlanWithWeeks, StoredWeekMeta };

/** Settimane massime per generazione: un ciclo 3:1 intero, che con il ragionamento di Claude sta nei
 * 150 s di una chiamata a claude-proxy (PLAN_MAX_TOKENS, ADR 0079). */
export const MAX_PLAN_WEEKS = 4;

export interface LoadPattern {
  load: number;
  deload: number;
}

/** Schema di carico e scarico scritto dal coach ("3:1", "2/1"); null se non interpretabile. */
export function parseLoadPattern(text: string | null | undefined): LoadPattern | null {
  const m = /(\d+)\s*[:/]\s*(\d+)/.exec(text ?? "");
  if (!m) return null;
  const load = Number(m[1]);
  const deload = Number(m[2]);
  return load >= 1 && load <= 8 && deload >= 1 && deload <= 4 ? { load, deload } : null;
}

/** Settimana del ciclo (da 1) di una settimana di calendario gia' pianificata. */
export interface CycleAnchor {
  weekStart: string;
  cycleWeek: number;
}

/**
 * Ultimo giorno di un periodo di `weeks` settimane: sempre una domenica, quella della settimana di calendario
 * numero `weeks` contando quella di partenza (ADR 0073). E' l'unico posto in cui si calcola.
 */
export function periodEnd(fromDate: string, weeks: number): string {
  return addDaysISO(weekStartISO(fromDate), weeks * 7 - 1);
}

/** Ancora del ciclo dai piani dell'atleta: l'ultima settimana con il ciclo noto fino a quella di `fromDate`. */
export function cycleAnchor(plans: PlanWithWeeks[], fromDate: string): CycleAnchor | null {
  const limit = weekStartISO(fromDate);
  const last = knownWeeks(plans).filter((m) => typeof m.cycle_week === "number" && m.cycle_week >= 1 && m.week_start <= limit).at(-1);
  return last ? { weekStart: last.week_start, cycleWeek: last.cycle_week! } : null;
}

/** true se far ripartire il ciclo da «carico 1» cambia almeno una fase: solo allora il coach ha una scelta (ADR 0067). */
export function restartChanges(continued: PlanWeek[], restarted: PlanWeek[]): boolean {
  return continued.some((w, i) => w.phase !== restarted[i]?.phase);
}

/** Gara dell'atleta con il suo tapering (decisioni del coach D-03 e ADR 0075). */
export interface RaceEvent {
  date: string;
  name: string;
  priority: string;
  /** Sport della gara ("running", "triathlon", "other"...): dice dove la gara sostituisce il lungo. */
  discipline?: string;
  /** Settimane di tapering prima della settimana di gara. */
  taperWeeks: number;
  /** Calo del volume nel tapering rispetto all'ultima settimana di carico; null = lo decide Claude. */
  taperDecreasePct: number | null;
}

/**
 * Settimane di tapering predefinite per priorita', se la gara non le indica (ADR 0075). Con quella di gara, una
 * settimana fa 7-13 giorni di calo: due arrivavano a 20.
 */
export const DEFAULT_TAPER_WEEKS: Record<string, number> = { A: 1, B: 0, C: 0 };

/** Gare valide della scheda (data ISO), con i default di tapering per priorita'. */
export function raceEvents(events: { date?: string; name?: string; priority?: string; discipline?: string; taper_weeks?: number; taper_volume_decrease_pct?: number }[] | null | undefined): RaceEvent[] {
  return (events ?? [])
    .filter((e) => isISODate(e.date))
    .map((e) => {
      const priority = e.priority ?? "C";
      const weeks = typeof e.taper_weeks === "number" && Number.isInteger(e.taper_weeks) && e.taper_weeks >= 0 && e.taper_weeks <= 4 ? e.taper_weeks : DEFAULT_TAPER_WEEKS[priority] ?? 0;
      const pct = typeof e.taper_volume_decrease_pct === "number" && e.taper_volume_decrease_pct > 0 && e.taper_volume_decrease_pct <= 80 ? e.taper_volume_decrease_pct : null;
      return { date: e.date as string, name: (e.name ?? "").trim() || "gara", priority, ...(e.discipline ? { discipline: e.discipline } : {}), taperWeeks: weeks, taperDecreasePct: pct };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

const RANK: Record<string, number> = { A: 0, B: 1, C: 2 };

/** Gare di una settimana di calendario, dalla piu' importante. */
export function racesInWeek(races: RaceEvent[], weekStart: string): RaceEvent[] {
  return races.filter((r) => weekStartISO(r.date) === weekStart).sort((a, b) => (RANK[a.priority] ?? 2) - (RANK[b.priority] ?? 2));
}

/** Una gara C e' un allenamento: non cambia la fase e non ferma il ciclo, a meno che il coach le abbia dato un tapering. */
const changesPhase = (r: RaceEvent) => r.priority !== "C" || r.taperWeeks > 0;

/** Fase di una settimana data dalle gare: di gara o di tapering; null se la decide il ciclo. */
export function racePhase(races: RaceEvent[], weekStart: string): { phase: "gara" | "tapering"; race: RaceEvent; weeksToRace?: number } | null {
  const own = racesInWeek(races, weekStart).find(changesPhase);
  if (own) return { phase: "gara", race: own };
  for (const race of races.filter(changesPhase)) {
    const k = daysBetween(weekStart, weekStartISO(race.date)) / 7;
    if (k >= 1 && k <= race.taperWeeks) return { phase: "tapering", race, weeksToRace: k };
  }
  return null;
}

/** Cio' che di una settimana dipende dalle gare, come si salva in weeks_meta. */
export function raceMeta(races: RaceEvent[], weekStart: string): { phase: "gara" | "tapering" | ""; race_date?: string } {
  const date = racesInWeek(races, weekStart)[0]?.date;
  return { phase: racePhase(races, weekStart)?.phase ?? "", ...(date ? { race_date: date } : {}) };
}

export interface PlanWeek {
  /** 0 per i pochi giorni prima del primo lunedi' (raccordo), poi dalla 1. */
  number: number;
  /** Lunedi' della settimana. */
  weekStart: string;
  /** Primo e ultimo giorno della settimana dentro il periodo pianificato. */
  from: string;
  to: string;
  /** "carico 2 di 3", "scarico", "raccordo", "tapering", "gara", "pausa", oppure "" senza uno schema riconoscibile. */
  phase: string;
  isDeload: boolean;
  cycleWeek: number | null;
  /** Gara a cui si riferiscono le settimane di tapering e di gara (il ciclo e' sospeso). */
  race?: RaceEvent;
  /** Settimane mancanti alla settimana di gara, per il tapering (1 = quella prima della gara). */
  weeksToRace?: number;
  /** Settimana toccata da un'assenza: i giorni in cui non si allena (0 se e' solo piu' corta; ADR 0097). */
  away?: number;
  /** Dopo una pausa il ciclo prosegue, per scelta del coach. */
  wentOn?: boolean;
  /** Settimana di pausa che sarebbe stata uno scarico. */
  wasDeload?: boolean;
  /** Tutte le gare della settimana, dalla piu' importante, comprese le C che non ne cambiano la fase. */
  races?: RaceEvent[];
}

/**
 * Settimane di calendario del periodo. Se il periodo inizia da lunedi' a giovedi', quella settimana
 * e' la 1; se inizia da venerdi' a domenica, quei giorni sono un raccordo (settimana 0) e la 1 parte
 * dal lunedi' successivo. Il ciclo prosegue dall'ancora dei piani salvati se c'e', altrimenti parte
 * dalla settimana 1 (e il raccordo resta fuori dal ciclo).
 *
 * Gare (D-03, ADR 0075): la settimana che contiene una gara e' «gara», le `taperWeeks` precedenti sono
 * «tapering». In quelle settimane il ciclo e' sospeso (non avanza); dopo una gara di priorita' A riparte da
 * «carico 1». Una settimana di `pauses` (assenza lunga, ADR 0097) e' «pausa», e anche dopo si riparte da «carico 1», pure se e'
 * gia' passata. Una gara C non cambia la fase. Una gara A gia' passata fra l'ancora e l'inizio del periodo fa ripartire il ciclo.
 */
export function planWeeks(fromDate: string, weeks: number, pattern: LoadPattern | null, anchor: CycleAnchor | null = null, races: RaceEvent[] = [], pauses: string[] = []): PlanWeek[] {
  const toDate = periodEnd(fromDate, weeks);
  const firstMonday = weekStartISO(fromDate);
  const offset = dayIndex(fromDate) <= 3 ? 1 : 0;
  let base = anchor ?? { weekStart: offset ? firstMonday : addDaysISO(firstMonday, 7), cycleWeek: 1 };
  const pastA = races.filter((r) => r.priority === "A" && anchor && weekStartISO(r.date) > anchor.weekStart && weekStartISO(r.date) < firstMonday).at(-1);
  if (pastA) base = { weekStart: addDaysISO(weekStartISO(pastA.date), 7), cycleWeek: 1 };
  // `anchor` puo' essere la settimana da ripianificare, scritta prima dell'assenza: conta la pausa, se non e' gia' chiusa (`openPauses`).
  const pastPause = pauses.filter((m) => anchor && m < firstMonday && (!pastA || m >= base.weekStart)).at(-1);
  if (pastPause) base = { weekStart: addDaysISO(pastPause, 7), cycleWeek: 1 };
  let paused = 0;
  const result: PlanWeek[] = [];
  for (let start = firstMonday; start <= toDate; start = addDaysISO(start, 7)) {
    const number = daysBetween(firstMonday, start) / 7 + offset;
    const end = addDaysISO(start, 6);
    const inWeek = racesInWeek(races, start);
    const range = { number, weekStart: start, from: start < fromDate ? fromDate : start, to: end > toDate ? toDate : end, ...(inWeek.length ? { races: inWeek } : {}) };
    const special = racePhase(races, start);
    if (special) {
      result.push({ ...range, ...special, isDeload: true, cycleWeek: null });
      paused++;
      if (special.phase === "gara" && special.race.priority === "A") {
        base = { weekStart: addDaysISO(start, 7), cycleWeek: 1 };
        paused = 0;
      }
      continue;
    }
    if (pauses.includes(start) && pattern) {
      // Che settimana sarebbe stata: le ferie in uno scarico non chiedono un rientro prudente.
      const length = pattern.load + pattern.deload;
      const pos = (((base.cycleWeek - 1 + daysBetween(base.weekStart, start) / 7 - paused) % length) + length) % length;
      result.push({ ...range, phase: "pausa", isDeload: true, cycleWeek: null, ...(pos >= pattern.load ? { wasDeload: true } : {}) });
      base = { weekStart: addDaysISO(start, 7), cycleWeek: 1 };
      paused = 0;
      continue;
    }
    let phase = "";
    let isDeload = false;
    let cycleWeek: number | null = null;
    if (number === 0 && !anchor) phase = "raccordo";
    else if (pattern) {
      const length = pattern.load + pattern.deload;
      const pos = (((base.cycleWeek - 1 + daysBetween(base.weekStart, start) / 7 - paused) % length) + length) % length;
      cycleWeek = pos + 1;
      isDeload = pos >= pattern.load;
      phase = isDeload ? "scarico" : `carico ${pos + 1} di ${pattern.load}`;
    }
    result.push({ ...range, phase, isDeload, cycleWeek });
  }
  return result;
}

/**
 * Altezza (0-1) della fase nel profilo del ciclo mostrato prima di generare: i carichi salgono fino a 1, le
 * settimane leggere stanno sotto il primo carico. E' un ordine, non una stima del volume.
 */
export function phaseLevel(w: PlanWeek, pattern: LoadPattern | null): number {
  if (w.weeksToRace) return Math.min(0.3 + 0.1 * w.weeksToRace, 0.55);
  if (w.isDeload || !w.cycleWeek || !pattern) return 0.3;
  return pattern.load === 1 ? 1 : 0.6 + (0.4 * (w.cycleWeek - 1)) / (pattern.load - 1);
}

/** Ultima data coperta: fine del piano attivo o ultima seduta attiva; "" se non c'e' nulla. */
function lastCovered(planEnd: string | null | undefined, activeDates: string[]): string {
  return [planEnd ?? "", ...activeDates].reduce((a, b) => (b > a ? b : a), "");
}

/**
 * Periodo proposto da «Ripianifica»: dal lunedi' prossimo alla fine del piano, al massimo MAX_PLAN_WEEKS.
 * `planOver`: dopo domenica il piano non ha altre settimane; resta da rifare solo questa, da domani.
 * `from`: primo giorno indicato da chi apre il dialogo (la settimana che inizia, una gara cambiata: ADR 0088).
 */
export function replanPeriod(planEnd: string | null | undefined, activeDates: string[], today: string, from?: string | null): { fromDate: string; weeks: number; planOver: boolean } {
  const monday = addDaysISO(weekStartISO(today), 7);
  const last = lastCovered(planEnd, activeDates);
  if (from && from >= today && from <= last) {
    return { fromDate: from, weeks: Math.min(MAX_PLAN_WEEKS, Math.floor(daysBetween(weekStartISO(from), last) / 7) + 1), planOver: last < monday };
  }
  if (last < monday) return { fromDate: addDaysISO(today, 1), weeks: 1, planOver: true };
  return { fromDate: monday, weeks: Math.min(MAX_PLAN_WEEKS, Math.floor(daysBetween(monday, last) / 7) + 1), planOver: false };
}

/**
 * Primo giorno per proseguire il piano: il giorno dopo l'ultima data coperta (fine del piano attivo
 * o ultima seduta attiva), ma mai prima di domani.
 */
export function continueFromDate(planEnd: string | null | undefined, activeDates: string[], today: string): string {
  const last = lastCovered(planEnd, activeDates);
  const tomorrow = addDaysISO(today, 1);
  const next = last ? addDaysISO(last, 1) : tomorrow;
  return next > tomorrow ? next : tomorrow;
}

/** Variazione di carico attesa in una settimana, con le percentuali scelte per l'atleta. */
export function loadChangeText(w: PlanWeek, p: LoadProgression): string {
  if (w.phase === "raccordo") return "settimana leggera";
  if (w.phase === "pausa") return "settimana con più giorni di assenza: il ciclo riparte da quella dopo";
  if (w.race && w.phase === "gara") return `settimana della gara «${w.race.name}» (${w.race.date}, priorità ${w.race.priority})`;
  if (w.race && w.phase === "tapering") {
    const left = `${w.weeksToRace} ${w.weeksToRace === 1 ? "settimana" : "settimane"} alla settimana della gara «${w.race.name}» (${w.race.date})`;
    return w.race.taperDecreasePct !== null ? `tapering: volume −${w.race.taperDecreasePct}% rispetto all'ultima settimana di carico, ${left}` : `tapering: volume in calo, ${left}`;
  }
  if (w.isDeload) return `volume −${p.deload_decrease_pct}% rispetto all'ultima settimana di carico`;
  if (w.cycleWeek === 1) return "inizio ciclo: carico simile alla seconda settimana di carico del ciclo precedente se è stata svolta, altrimenti in linea con i minuti realmente svolti nelle ultime settimane";
  if (w.cycleWeek) return `carico +${p.increase_min_pct}-${p.increase_max_pct}% rispetto alla settimana precedente`;
  return "";
}

/** Numero e fase della settimana che contiene la data. */
export function weekOf(all: PlanWeek[], date: string): PlanWeek | undefined {
  return all.find((w) => date >= w.from && date <= w.to);
}

/**
 * Settimane da salvare nel piano: una per settimana del periodo, con l'etichetta di Claude e, se lo
 * schema e' noto, scarico e settimana del ciclo calcolati da PCoach (che fanno da ancora la volta dopo).
 */
export function withPhases(fromClaude: StoredWeekMeta[], all: PlanWeek[]): StoredWeekMeta[] {
  return all.map((w) => {
    const claude = fromClaude.find((m) => m.week_start === w.weekStart);
    const label = claude?.label || (w.phase ? w.phase[0].toUpperCase() + w.phase.slice(1) : "");
    const base = { week_start: w.weekStart, label, phase: w.phase, ...(w.races?.length ? { race_date: w.races[0].date } : {}), ...(w.wentOn ? { went_on: true } : {}) };
    if (w.race) return { ...base, is_deload: true };
    if (w.phase === "pausa") return { ...base, is_deload: !!w.wasDeload };
    return w.cycleWeek === null
      ? { ...base, is_deload: claude?.is_deload ?? false }
      : { ...base, is_deload: w.isDeload, cycle_week: w.cycleWeek };
  });
}
