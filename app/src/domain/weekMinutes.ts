// Minuti di ogni settimana e disciplina (ADR 0077): il coach decide una settimana di carico piena, PCoach
// calcola le altre dalle fasi. Funzioni pure. Conti non arrotondati, risultato a passi di 5'.
import { addDaysISO, daysBetween, weekStartISO } from "@shared/workouts/calendar.ts";
import type { Discipline } from "@shared/workouts/structure.ts";
import type { LoadProgression } from "@shared/feedback/params.ts";
import type { LoadRules } from "./loadRules";
import type { PlanWeek, RaceEvent } from "./planWeeks";

export interface MinutesValue {
  total: number;
  /** Seduta lunga, compresa nel totale; null: nessun lungo imposto. */
  long: number | null;
}

/** Che settimana e' per i minuti; «iniziata» se il periodo comincia a meta'. Vuota senza uno schema di carico. */
export type MinutesKind = "carico" | "scarico" | "tapering" | "gara" | "recupero" | "rientro" | "raccordo" | "iniziata" | "ridotta" | "";

export interface MinutesCell extends MinutesValue {
  kind: MinutesKind;
  /** Solo corsa: durata massima di ogni corsa della settimana (110% della piu' lunga dei 30 giorni prima). */
  cap?: number;
  /** Il lungo e' stato abbassato dal tetto: resta al minuto, senza arrotondare a 5'. */
  capped?: boolean;
  /** Lungo scelto dal coach oltre il tetto: si avvisa soltanto. */
  aboveCap?: boolean;
  /** Cambiata dal coach. */
  own?: boolean;
  /** Settimana di carico con una gara C: i minuti senza togliere il lungo, base per i carichi dopo. */
  full?: MinutesValue;
}

export interface WeekMinutes {
  weekStart: string;
  /** Settimana senza lavoro di qualita': dopo una gara A e all'inizio di un rientro. */
  noQuality: boolean;
  cells: Partial<Record<Discipline, MinutesCell>>;
}

/** Cella cambiata dal coach; null = nessun vincolo per quella settimana. */
export type OwnCell = { total?: number | null; long?: number | null };

export interface MinutesOptions {
  weeks: PlanWeek[];
  /** Livello scelto dal coach: una settimana di carico piena. */
  level: Partial<Record<Discipline, MinutesValue>>;
  /** Ultima settimana di carico prima del periodo: base delle settimane leggere in apertura. */
  lastLoad?: Partial<Record<Discipline, MinutesValue>>;
  progression: LoadProgression;
  rules: LoadRules;
  races?: RaceEvent[];
  /** Corse svolte, o previste prima del periodo. */
  runs?: { date: string; minutes: number }[];
  /** Giorni disponibili (0 = lunedi'). */
  activeDays?: number[];
  /** Durata massima del giorno del lungo, per disciplina. */
  longestDay?: Partial<Record<Discipline, number | null>>;
  /** Rientro prudente: riparte ridotto e senza qualita', poi cresce per gradi fino al livello. Non riguarda la palestra. */
  comeback?: boolean;
  /** Settimana iniziata: minuti delle sedute ancora in programma, lungo compreso. Senza, si va in proporzione ai giorni. */
  left?: Partial<Record<Discipline, MinutesValue>> | null;
  /** Celle cambiate dal coach, per lunedi' della settimana. Restano fisse e fanno da base per i carichi dopo. */
  own?: Partial<Record<Discipline, Record<string, OwnCell>>>;
}

export const RUN_CAP = 1.1;
export const CAP_DAYS = 30;
/** Sotto questi minuti una settimana di gara non lascia spazio ad altro nella disciplina. */
const RACE_MIN = 20;
/** Nuoto e palestra non crescono: stesso livello in ogni carico. */
const grows = (d: Discipline) => d === "running" || d === "cycling";
const r5 = (n: number) => Math.round(n / 5) * 5;
const by = (v: MinutesValue, k: number): MinutesValue => ({ total: v.total * k, long: v.long === null ? null : v.long * k });
const growth = (p: LoadProgression) => 1 + (p.increase_min_pct + p.increase_max_pct) / 200;
const lighter = (a: MinutesValue, b: MinutesValue): MinutesValue => ({ total: Math.min(a.total, b.total), long: a.long === null || b.long === null ? null : Math.min(a.long, b.long) });
const RACE_SPORTS: Record<string, Discipline[]> = { running: ["running"], cycling: ["cycling"], swimming: ["swimming"], triathlon: ["running", "cycling", "swimming"] };
/** Discipline di una gara: una, tre per il triathlon, nessuna per «altro». */
export const sportsOf = (r: RaceEvent): Discipline[] => RACE_SPORTS[r.discipline ?? ""] ?? [];
const withoutLong = (v: MinutesValue): MinutesValue => {
  const total = v.total - (v.long ?? 0);
  return total < RACE_MIN ? { total: 0, long: null } : { total, long: null };
};

function isRaceA(w: PlanWeek | undefined): boolean {
  return w?.phase === "gara" && w.race?.priority === "A";
}

/** Tipo di una settimana. `afterRaceA`: quella prima del periodo era di una gara A. */
export function kindOf(w: PlanWeek, prev: PlanWeek | undefined, afterRaceA = false): MinutesKind {
  if (w.phase === "raccordo" || w.phase === "scarico" || w.phase === "tapering" || w.phase === "gara") return w.phase;
  if (prev ? isRaceA(prev) : afterRaceA) return "recupero";
  return w.cycleWeek ? "carico" : "";
}

export function followsRaceA(weeks: PlanWeek[], races: RaceEvent[]): boolean {
  const before = weeks[0] && addDaysISO(weeks[0].weekStart, -7);
  return races.some((r) => r.priority === "A" && weekStartISO(r.date) === before);
}

/** Che cosa serve ricordare per calcolare la settimana di carico seguente. */
interface Memory { load: MinutesValue | null; first: MinutesValue | null; open: boolean; raced: boolean }
const EMPTY: Memory = { load: null, first: null, open: false, raced: false };

/** Prossimo carico: nello stesso ciclo cresce sull'ultimo; un ciclo nuovo riparte un gradino sopra il primo
 * carico del ciclo prima; dopo una gara A mai sopra l'ultimo carico. Null senza un carico precedente. */
function nextLoad(m: Memory, up: number): MinutesValue | null {
  if (!m.load || !m.first) return null;
  if (m.open) return by(m.load, up);
  const v = by(m.first, up);
  return m.raced && v.total > m.load.total ? m.load : v;
}
/** Una settimana nuova: il ciclo si chiude a «carico 1» e dopo una gara A. */
function enter(m: Memory, kind: MinutesKind, cycleWeek: number | null): Memory {
  if (kind === "recupero") return { ...m, open: false, raced: true };
  return cycleWeek === 1 ? { ...m, open: false } : m;
}
/** Il primo carico di un ciclo cominciato a meta' (o dopo il recupero) si ricava all'indietro. */
const loaded = (m: Memory, v: MinutesValue, cycleWeek: number | null, up: number): Memory =>
  ({ load: v, first: m.open ? m.first : by(v, 1 / up ** ((cycleWeek ?? 1) - 1)), open: true, raced: false });

export function buildMinutes(o: MinutesOptions): WeekMinutes[] {
  const { rules } = o;
  const races = o.races ?? [];
  const up = growth(o.progression);
  const deload = 1 - o.progression.deload_decrease_pct / 100;
  const light = 1 - rules.light_pct / 100;
  const after = followsRaceA(o.weeks, races);
  const inTaper = (w: PlanWeek) => races.some((r) => {
    const k = daysBetween(w.weekStart, weekStartISO(r.date)) / 7;
    return r.priority === "A" && k >= 1 && k <= r.taperWeeks;
  });
  // Il periodo «comincia» da qui anche se prima ci sono solo giorni di raccordo o una settimana gia' iniziata.
  const opening = (i: number) => o.weeks.slice(0, i).every((w) => w.phase === "raccordo" || w.from > w.weekStart);
  const kinds = o.weeks.map((w, i) => kindOf(w, o.weeks[i - 1], after));
  const out: WeekMinutes[] = o.weeks.map((w, i) => ({ weekStart: w.weekStart, noQuality: kinds[i] === "recupero", cells: {} }));

  for (const d of Object.keys(o.level) as Discipline[]) {
    const level = o.level[d];
    if (!level) continue;
    const longestDay = o.longestDay?.[d] ?? Infinity;
    let m = EMPTY;
    let done: number | null = null; // lungo dell'ultimo carico come scritto in tabella, tetto compreso
    let back: MinutesValue | null = null; // ultima settimana del rientro, finche' non torna al livello
    let returning = !!o.comeback && d !== "strength";
    const runs = d === "running" ? [...(o.runs ?? [])] : [];
    // Senza corse nei 30 giorni prima del periodo, il livello scelto dal coach non ha un tetto.
    const known = runs.some((x) => x.date >= addDaysISO(o.weeks[0].weekStart, -CAP_DAYS));
    o.weeks.forEach((w, i) => {
      const started = w.from > w.weekStart;
      const kind = kinds[i];
      let own = kind; // tipo per questa disciplina: il rientro non riguarda le altre
      m = enter(m, kind, w.cycleWeek);
      const base = back ?? m.load ?? o.lastLoad?.[d] ?? level;
      // Le settimane leggere calano dal lungo vero; i carichi puntano a quello senza tetto, e ci arrivano per gradi.
      const load = done !== null && base.long !== null ? { ...base, long: Math.min(base.long, done) } : base;
      const next = grows(d) ? nextLoad(m, up) ?? level : level;
      const first = m.load === null;
      let v: MinutesValue;
      if (kind === "carico" && returning) {
        const step: MinutesValue = back ? by(back, 1 + rules.comeback_growth_pct / 100) : by(level, light);
        // Una settimana iniziata non consuma il gradino: la prima intera e' ancora ridotta.
        if (started) { v = by(level, light); own = "rientro"; out[i].noQuality = true; }
        else if (step.total >= level.total - 2.5) { v = level; back = null; returning = false; }
        else { if (!back) out[i].noQuality = true; v = back = step; own = "rientro"; }
      } else if (kind === "carico") v = next;
      else if (kind === "scarico" || kind === "raccordo") v = by(load, deload);
      else if (kind === "tapering") v = by(load, 1 - (w.race?.taperDecreasePct ?? rules.taper_pct) / 100);
      else if (kind === "recupero") v = by(next, light);
      else if (kind === "gara") {
        const replaced = sportsOf(w.race!).includes(d) ? withoutLong(load) : load;
        // Se valgono piu' regole insieme si prende la piu' leggera.
        if (isRaceA(w)) v = { ...by(load, 1 - rules.race_pct / 100), long: null };
        else if (i > 0 ? isRaceA(o.weeks[i - 1]) : after) { v = lighter(replaced, by(next, light)); out[i].noQuality = true; }
        else if (inTaper(w)) v = lighter(replaced, by(load, 1 - rules.taper_pct / 100));
        else v = replaced;
        if (v.total < RACE_MIN) v = { total: 0, long: null };
      } else return;

      // Settimana iniziata: le sedute ancora in programma, o in proporzione ai giorni rimasti e senza un lungo imposto.
      if (started) {
        const days = o.activeDays ?? [0, 1, 2, 3, 4, 5, 6];
        const left = days.filter((x) => x >= daysBetween(w.weekStart, w.from)).length;
        v = o.left ? o.left[d] ?? { total: 0, long: null } : { total: days.length ? (v.total * left) / days.length : 0, long: null };
      }
      // Gara C: la settimana tiene la sua fase, la gara prende il posto del lungo.
      const calculated = v;
      const raceC = !started && kind !== "gara" && (w.races ?? []).some((r) => r !== w.race && sportsOf(r).includes(d));
      if (raceC) v = withoutLong(v);

      const mine = o.own?.[d]?.[w.weekStart];
      if (mine) {
        v = { total: mine.total === undefined || mine.total === null ? v.total : mine.total, long: mine.long === undefined ? v.long : mine.long };
        if (back && own === "rientro" && v.total > 0) back = v;
      }
      const cell: MinutesCell = { kind: started ? "iniziata" : own, total: r5(v.total), long: null, ...(mine ? { own: true } : {}) };
      if (v.long !== null) cell.long = Math.min(r5(v.long), longestDay, cell.total);
      if (d === "running") {
        const from = addDaysISO(w.weekStart, 6 - CAP_DAYS);
        const longest = Math.max(0, ...runs.filter((r) => r.date >= from && r.date < w.weekStart).map((r) => r.minutes));
        if (longest > 0) {
          const cap = Math.floor(longest * RUN_CAP + 1e-6);
          if (cell.long !== null && cell.long > cap) {
            if (mine || (kind === "carico" && (opening(i) || !known) && first && !o.comeback)) { cell.aboveCap = true; cell.cap = cell.long; }
            else { cell.long = cap; cell.capped = true; cell.cap = cap; }
          } else cell.cap = cap;
        }
        if (cell.long) runs.push({ date: addDaysISO(w.weekStart, 6), minutes: cell.long });
      }
      if ((own === "carico" || own === "rientro") && !started) done = cell.capped ? cell.long : null;
      // Una cella a 0 o vuota e' un'eccezione di quella settimana; con una gara C conta il carico intero.
      if (own === "carico" && !started) m = loaded(m, raceC || mine?.total === null || v.total <= 0 ? calculated : v, w.cycleWeek, up);
      if (raceC && own === "carico") cell.full = { total: r5(calculated.total), long: calculated.long === null ? null : r5(calculated.long) };
      if (mine?.total !== null) out[i].cells[d] = cell;
    });
  }
  return out;
}

/** Da dove vengono i minuti di una settimana, disciplina per disciplina: la spiegazione sotto la tabella. */
export function explainWeek(o: { table: WeekMinutes[]; weeks: PlanWeek[]; index: number; progression: LoadProgression; rules: LoadRules }): { disciplines: Discipline[]; why: string }[] {
  const w = o.weeks[o.index];
  const up = `+${((growth(o.progression) - 1) * 100).toLocaleString("it-IT", { maximumFractionDigits: 1 })}%`;
  const out: { disciplines: Discipline[]; why: string }[] = [];
  const cells = o.table[o.index]?.cells ?? {};
  for (const d of Object.keys(cells) as Discipline[]) {
    const c = cells[d]!;
    const before = o.table.slice(0, o.index).map((x) => x.cells[d]?.kind).filter((k) => k === "carico" || k === "rientro").at(-1);
    const race = w.race && sportsOf(w.race).includes(d);
    let why = "";
    if (c.own) why = "l'hai decisa tu";
    else if (c.kind === "iniziata") why = "le sedute ancora in programma, o la parte che resta della settimana";
    else if (c.kind === "carico") why = !before || before === "rientro" ? "il livello che hai deciso" : !grows(d) ? "il livello: nuoto e palestra non crescono" : w.cycleWeek !== 1 ? `${up} sul carico prima` : `${up} sul primo carico del ciclo prima${o.table[o.index - 1]?.cells[d]?.kind === "recupero" ? ", mai oltre l'ultimo carico" : ""}`;
    else if (c.kind === "scarico" || c.kind === "raccordo") why = `−${o.progression.deload_decrease_pct}% sull'ultimo carico`;
    else if (c.kind === "tapering") why = `−${w.race?.taperDecreasePct ?? o.rules.taper_pct}% sull'ultimo carico`;
    else if (c.kind === "recupero") why = `−${o.rules.light_pct}% sul carico che verrebbe, senza qualità`;
    else if (c.kind === "rientro") why = before ? `al massimo +${o.rules.comeback_growth_pct}% sulla settimana prima` : `−${o.rules.light_pct}% sul livello, senza qualità`;
    else if (c.kind === "gara") why = isRaceA(w) ? `−${o.rules.race_pct}% sull'ultimo carico, gara esclusa` : race ? "l'ultimo carico meno il lungo, che è la gara" : "come l'ultimo carico";
    if (c.full && !c.own) why += ", meno il lungo, che è la gara";
    if (c.capped) why += "; lungo fermato al 110% del più lungo dei 30 giorni prima";
    const same = out.find((x) => x.why === why);
    if (same) same.disciplines.push(d);
    else if (why) out.push({ disciplines: [d], why });
  }
  return out;
}

/** Settimana gia' passata, con i minuti salvati nel piano. */
const NAMES: Partial<Record<MinutesKind, string>> = { recupero: "Settimana ridotta", rientro: "Rientro", iniziata: "Settimana iniziata" };
/** «Carico 2», «Scarico», «Rientro»: che settimana e', per chi legge i minuti. */
export function weekName(w: Pick<PlanWeek, "weekStart" | "phase">, table: WeekMinutes[]): string {
  const kinds = Object.values(table.find((x) => x.weekStart === w.weekStart)?.cells ?? {}).map((c) => c.kind);
  const special = kinds.find((k) => NAMES[k]);
  const phase = w.phase.replace(/ di \d+$/, "");
  return special ? NAMES[special]! : phase.charAt(0).toUpperCase() + phase.slice(1);
}

export interface PastMinutes { kind: MinutesKind; cycleWeek: number | null; value: MinutesValue }

/** Livello proposto dopo un piano con i minuti salvati: quello che la tabella avrebbe dato continuando. */
export function nextLevel(past: PastMinutes[], cycleWeek: number, p: LoadProgression): MinutesValue | null {
  let m = EMPTY;
  for (const w of past) {
    m = enter(m, w.kind, w.cycleWeek);
    if (w.kind === "carico") m = loaded(m, w.value, w.cycleWeek, growth(p));
  }
  return nextLoad(enter(m, "carico", cycleWeek), growth(p));
}

/** Massimo raggiungibile in una settimana: il lungo, piu' le altre sedute, ognuna al piu' come il lungo e come il suo giorno. */
export function reachable(cell: MinutesValue, sessions: number, dayMax: number[] = []): number {
  if (cell.long === null || sessions < 1) return Infinity;
  const others = dayMax.length ? [...dayMax].sort((a, b) => b - a).slice(0, sessions - 1).map((m) => Math.min(m, cell.long!)) : Array<number>(sessions - 1).fill(cell.long);
  return cell.long + others.reduce((t, m) => t + m, 0);
}

/**
 * Troppe settimane leggere attorno a una gara A: lunedi' dello scarico da rivedere, se fra lo scarico e il
 * tapering c'e' al massimo una settimana di carico. `weeks` arriva fino alla prossima gara A, anche oltre il
 * periodo; `until` e' l'ultimo giorno del periodo: si avvisa solo finche' lo scarico si puo' cambiare.
 */
export function lightWeeksIssue(weeks: PlanWeek[], until: string): string | null {
  const race = weeks.findIndex(isRaceA);
  if (race < 0) return null;
  let i = race - 1;
  while (i >= 0 && weeks[i].phase === "tapering") i--;
  let loads = 0;
  while (i >= 0 && weeks[i].phase.startsWith("carico")) { loads++; i--; }
  return loads <= 1 && i >= 0 && weeks[i].phase === "scarico" && weeks[i].weekStart <= until ? weeks[i].weekStart : null;
}
