// Minuti di ogni settimana e disciplina (ADR 0077): il coach decide una settimana di carico piena, PCoach
// calcola le altre dalle fasi. Funzioni pure. Conti non arrotondati, risultato a passi di 5'.
import { addDaysISO, daysBetween, weekStartISO } from "@shared/workouts/calendar.ts";
import type { Discipline } from "@shared/workouts/structure.ts";
import type { LoadProgression } from "@shared/feedback/params.ts";
import type { LoadRules } from "./loadRules";
import { REPEAT_SHARE, type WeekLoss } from "./absencePlan";
import type { PlanWeek, RaceEvent } from "./planWeeks";
import { sportDays, sportPart, type SportPart, type UsualWeeks } from "./usualWeeks";

export interface MinutesValue {
  total: number;
  /** Seduta lunga, compresa nel totale; null: nessun lungo imposto. */
  long: number | null;
}

/** Che settimana e' per i minuti; «iniziata» se il periodo comincia a meta'. Vuota senza uno schema di carico. */
export type MinutesKind = "carico" | "scarico" | "tapering" | "gara" | "recupero" | "rientro" | "raccordo" | "iniziata" | "ridotta" | "pausa" | "";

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
  /** Settimana di carico con una gara C, o con giorni assenti: i minuti interi, base per i carichi dopo. */
  full?: MinutesValue;
  /** Quota tolta per i giorni assenti (0-1), gia' calata (ADR 0097). */
  cut?: number;
  /** Rientro dopo una pausa: il carico a cui sta tornando. */
  level?: MinutesValue;
  /** Da dove viene il numero, per spiegarlo. */
  how?: How;
  /** Nella settimana tipo di quella settimana lo sport ha meno sedute che nell'altra (ADR 0110). */
  part?: boolean;
}
/** Livello deciso, +x% sul carico prima, stesso carico di prima, dopo una pausa, primo del ciclo nuovo, e i due passi del rientro. */
type How = "level" | "grow" | "repeat" | "paused" | "cycle" | "back" | "back-load" | "step";

export interface WeekMinutes {
  weekStart: string;
  /** Settimana senza lavoro di qualita': dopo una gara A e all'inizio di un rientro. */
  noQuality: boolean;
  /** Sport senza qualita' in una settimana in cui gli altri ce l'hanno: il rientro di uno non ferma gli altri (ADR 0097). */
  easySports?: Discipline[];
  /** Sedute che cadevano nei giorni assenti, per sport. */
  lost?: Partial<Record<Discipline, number>>;
  /** Quota persa dove non si sa quante sedute erano: se ne stima il numero. */
  lostShare?: Partial<Record<Discipline, number>>;
  /** Sedute previste dalla settimana tipo, dove sono meno che nell'altra. */
  part?: Partial<Record<Discipline, number>>;
  cells: Partial<Record<Discipline, MinutesCell>>;
}

/** In quella settimana lo sport non ha lavoro di qualita'. */
export const isEasySport = (row: WeekMinutes | undefined, d: Discipline): boolean => !!row && (row.noQuality || !!row.easySports?.includes(d));
/** Nessuno sport di resistenza ha lavoro di qualita'. */
export const isEasyWeek = (row: WeekMinutes | undefined): boolean => !!row && (row.noQuality || (!!row.easySports?.length && (Object.keys(row.cells) as Discipline[]).every((d) => d === "strength" || row.easySports!.includes(d))));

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
  /** Dopo una pausa, i giorni in cui ogni sport riparte, in ordine: gli altri non rallentano (ADR 0097). */
  returns?: Partial<Record<Discipline, string[]>>;
  /** Quanto si perde per le assenze, per lunedi' della settimana. */
  losses?: Map<string, WeekLoss>;
  /** Settimana iniziata: minuti delle sedute ancora in programma, lungo compreso. Senza, si va in proporzione ai giorni. */
  left?: Partial<Record<Discipline, MinutesValue>> | null;
  /** Celle cambiate dal coach, per lunedi' della settimana. Restano fisse e fanno da base per i carichi dopo. */
  own?: Partial<Record<Discipline, Record<string, OwnCell>>>;
  /** Due settimane tipo (ADR 0110): quale vale sta nella settimana (`PlanWeek.usual`). */
  usual?: UsualWeeks | null;
  /** Sedute e giorno del lungo decisi: dicono quanto resta di uno sport nella settimana dell'altro. */
  sessions?: Partial<Record<Discipline, number>>;
  longDay?: Partial<Record<Discipline, number>>;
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
/** Da dove viene il prossimo carico. */
const origin = (m: Memory): How => (!m.load ? "level" : m.open ? (m.repeat ? "repeat" : "grow") : m.paused ? "paused" : "cycle");
const withoutLong = (v: MinutesValue): MinutesValue => {
  const total = v.total - (v.long ?? 0);
  return total < RACE_MIN ? { total: 0, long: null } : { total, long: null };
};

/** I minuti di uno sport nella settimana tipo in cui ne ha meno: il lungo se il suo giorno c'e', e le altre sedute in proporzione. */
function partOf(v: MinutesValue, part: SportPart, sessions: number, withLong: boolean): MinutesValue {
  const long = part.long ? v.long : null;
  const others = Math.max(0, part.days.length - (part.long && withLong ? 1 : 0));
  const each = (v.total - (v.long ?? 0)) / Math.max(1, sessions - (withLong ? 1 : 0));
  return { total: (long ?? 0) + each * others, long };
}

function isRaceA(w: PlanWeek | undefined): boolean {
  return w?.phase === "gara" && w.race?.priority === "A";
}

/** Tipo di una settimana. `afterRaceA`: quella prima del periodo era di una gara A. */
export function kindOf(w: PlanWeek, prev: PlanWeek | undefined, afterRaceA = false): MinutesKind {
  if (w.phase === "raccordo" || w.phase === "scarico" || w.phase === "tapering" || w.phase === "gara" || w.phase === "pausa") return w.phase;
  if (prev ? isRaceA(prev) : afterRaceA) return "recupero";
  return w.cycleWeek ? "carico" : "";
}

export function followsRaceA(weeks: PlanWeek[], races: RaceEvent[]): boolean {
  const before = weeks[0] && addDaysISO(weeks[0].weekStart, -7);
  return races.some((r) => r.priority === "A" && weekStartISO(r.date) === before);
}

/** Che cosa serve ricordare per calcolare la settimana di carico seguente. */
interface Memory {
  load: MinutesValue | null; first: MinutesValue | null; open: boolean; raced: boolean;
  /** Troppi minuti persi: il carico dopo ripete lo stesso gradino. */
  repeat?: boolean;
  /** Dopo una pausa si riparte dal primo carico del ciclo interrotto. */
  paused?: boolean;
}
const EMPTY: Memory = { load: null, first: null, open: false, raced: false };

/** Prossimo carico: nello stesso ciclo cresce sull'ultimo; un ciclo nuovo riparte un gradino sopra il primo
 * carico del ciclo prima; dopo una gara A mai sopra l'ultimo carico, dopo una pausa dal primo carico di prima. Null senza un carico precedente. */
function nextLoad(m: Memory, up: number): MinutesValue | null {
  if (!m.load || !m.first) return null;
  if (m.open) return m.repeat ? m.load : by(m.load, up);
  if (m.paused) return m.first;
  const v = by(m.first, up);
  return m.raced && v.total > m.load.total ? m.load : v;
}
/** Una settimana nuova: il ciclo si chiude a «carico 1» e dopo una gara A. */
function enter(m: Memory, kind: MinutesKind, cycleWeek: number | null): Memory {
  if (kind === "recupero") return { ...m, open: false, raced: true };
  if (kind === "pausa") return { ...m, open: false, paused: true };
  return cycleWeek === 1 ? { ...m, open: false } : m;
}
/** Il primo carico di un ciclo cominciato a meta' (o dopo il recupero) si ricava all'indietro. */
const loaded = (m: Memory, v: MinutesValue, cycleWeek: number | null, up: number, repeat = false): Memory =>
  ({ load: v, first: m.open ? m.first : by(v, 1 / up ** ((cycleWeek ?? 1) - 1)), open: true, raced: false, repeat });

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
    let skipped = false; // un carico e' passato nella settimana tipo dell'altro sport
    const dated = !!o.comeback && Object.keys(o.returns ?? {}).length > 0;
    let returning = !!o.comeback && !dated && d !== "strength";
    /** Rientro dopo una pausa: dal giorno in cui si torna, qualunque sia la fase. */
    const queue = dated ? [...(o.returns![d] ?? [])] : [];
    let coming: string | null = null;
    while (queue.length && queue[0] < o.weeks[0].weekStart) coming = queue.shift()!;
    const pace = 1 + rules.comeback_growth_pct / 100;
    if (coming) {
      // Gia' cominciato: i gradini delle settimane intere fatte prima del piano contano.
      const firstFull = weekStartISO(addDaysISO(coming, 6));
      const steps = daysBetween(firstFull, o.weeks[0].weekStart) / 7;
      if (steps > 0) back = by(level, Math.min(1, light * pace ** (steps - 1)));
      if (light * pace ** Math.max(0, steps) >= 1) { back = null; coming = null; }
    }
    const runs = d === "running" ? [...(o.runs ?? [])] : [];
    // Senza corse nei 30 giorni prima del periodo, il livello scelto dal coach non ha un tetto.
    const known = runs.some((x) => x.date >= addDaysISO(o.weeks[0].weekStart, -CAP_DAYS));
    o.weeks.forEach((w, i) => {
      const started = w.from > w.weekStart;
      const kind = kinds[i];
      let own = kind; // tipo per questa disciplina: il rientro non riguarda le altre
      m = enter(m, kind, w.cycleWeek);
      // Dopo un'altra pausa il rientro ricomincia.
      while (queue.length && queue[0] <= addDaysISO(w.weekStart, 6)) { coming = queue.shift()!; back = null; }
      const base = (coming ? null : back) ?? m.load ?? (skipped ? level : o.lastLoad?.[d]) ?? level;
      // Le settimane leggere calano dal lungo vero; i carichi puntano a quello senza tetto, e ci arrivano per gradi.
      const load = done !== null && base.long !== null ? { ...base, long: Math.min(base.long, done) } : base;
      const next = grows(d) ? nextLoad(m, up) ?? level : level;
      const first = m.load === null;
      let how: How | undefined = kind === "carico" ? origin(m) : undefined;
      let v: MinutesValue;
      if (kind === "carico" && returning) {
        const step: MinutesValue = back ? by(back, 1 + rules.comeback_growth_pct / 100) : by(level, light);
        // Una settimana iniziata non consuma il gradino: la prima intera e' ancora ridotta.
        if (started) { v = by(level, light); own = "rientro"; how = "back"; out[i].noQuality = true; }
        else if (step.total >= level.total - 2.5) { v = level; back = null; returning = false; }
        else { if (!back) out[i].noQuality = true; how = back ? "step" : "back"; v = back = step; own = "rientro"; }
      } else if (kind === "carico" || kind === "pausa") v = next;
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

      if (coming) {
        // La settimana in cui si torna, se non e' intera, non consuma il gradino; una settimana di pausa nemmeno.
        const whole = coming <= w.weekStart && !started && kind !== "pausa";
        const step = whole && back ? by(back, pace) : by(next, light);
        if (whole && step.total >= next.total - 2.5) { back = null; coming = null; }
        else {
          if (!back) out[i].easySports = [...(out[i].easySports ?? []), d];
          if (step.total < v.total) how = whole && back ? "step" : m.load ? "back-load" : "back";
          v = lighter(v, step);
          if (whole) back = step;
          if (kind === "carico") own = "rientro";
        }
        if (kind === "gara" && w.race?.priority !== "C") { back = null; coming = null; }
      }

      // Settimana tipo in cui lo sport ha meno sedute. Non fa da base: il carico dopo riparte dall'ultimo pieno.
      const part = sportPart(o.usual, w.usual, d, o.longDay?.[d]);
      if (part) {
        v = partOf(v, part, o.sessions?.[d] ?? part.full, level.long !== null);
        out[i].part = { ...out[i].part, [d]: part.days.length };
        if (kind === "carico") skipped = true;
      }

      // Settimana iniziata: le sedute ancora in programma, o in proporzione ai giorni rimasti e senza un lungo imposto.
      if (started) {
        const days = sportDays(o.usual, w.usual, d) ?? o.activeDays ?? [0, 1, 2, 3, 4, 5, 6];
        const gone = o.losses?.get(w.weekStart)?.gone[d] ?? [];
        const left = days.filter((x) => x >= daysBetween(w.weekStart, w.from) && !gone.includes(x)).length;
        v = o.left ? o.left[d] ?? { total: 0, long: null } : { total: days.length ? (v.total * left) / days.length : 0, long: null };
      }
      // Gara C: la settimana tiene la sua fase, la gara prende il posto del lungo.
      const calculated = v;
      const raceC = !started && kind !== "gara" && (w.races ?? []).some((r) => r !== w.race && sportsOf(r).includes(d));
      if (raceC) v = withoutLong(v);
      // Giorni assenti: la quota che avevano in una settimana normale. In una settimana iniziata le sedute tolte non ci sono gia' piu'.
      const loss = started ? undefined : o.losses?.get(w.weekStart);
      // Il lungo lo sostituisce la gara: il suo giorno, se e' assente, non si perde una seconda volta.
      const long = level.long !== null && (raceC || (kind === "gara" && sportsOf(w.race!).includes(d))) ? loss?.long[d] : undefined;
      const share = Math.max(0, (loss?.share[d] ?? 0) - (long?.lost ?? 0));
      const lost = long ? (long.weight < 1 ? Math.min(1, share / (1 - long.weight)) : 0) : share;
      const cut = lost > 0 && v.total > 0;
      if (cut) v = { total: v.total * (1 - lost), long: loss!.noLong.includes(d) || v.long === null || v.long >= v.total * (1 - lost) ? null : v.long };
      const sessions = (loss?.sessions[d] ?? 0) - Math.min(1, long?.sessions ?? 0);
      if (sessions > 0) out[i].lost = { ...out[i].lost, [d]: sessions };
      else if (cut && loss!.unknown.includes(d)) out[i].lostShare = { ...out[i].lostShare, [d]: lost };

      const mine = o.own?.[d]?.[w.weekStart];
      if (mine) {
        v = { total: mine.total === undefined || mine.total === null ? v.total : mine.total, long: mine.long === undefined ? v.long : mine.long };
        if (back && own === "rientro" && v.total > 0) back = v;
      }
      const cell: MinutesCell = { kind: started ? "iniziata" : own, total: r5(v.total), long: null, ...(mine ? { own: true } : {}), ...(cut ? { cut: lost } : {}), ...(how ? { how } : {}), ...(part ? { part: true } : {}) };
      if (dated && own === "rientro") cell.level = { total: r5(next.total), long: next.long === null ? null : r5(next.long) };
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
      if ((own === "carico" || own === "rientro") && !started && !part) done = cell.capped ? cell.long : null;
      // Una cella a 0 o vuota e' un'eccezione di quella settimana; con una gara C conta il carico intero.
      if (own === "carico" && !started && !part) m = loaded(m, raceC || (cut && !mine) || mine?.total === null || v.total <= 0 ? calculated : v, w.cycleWeek, up, share > REPEAT_SHARE);
      if ((raceC || cut) && own === "carico") cell.full = { total: r5(calculated.total), long: calculated.long === null ? null : r5(calculated.long) };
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
    const race = w.race && sportsOf(w.race).includes(d);
    let why = "";
    if (c.own) why = "l'hai decisa tu";
    else if (c.part && !c.total) why = "niente, in questa settimana tipo";
    else if (c.part) why = "solo le sedute di questa settimana tipo";
    else if (c.kind === "iniziata") why = "le sedute ancora in programma, o la parte che resta della settimana";
    else if (c.how === "back") why = `−${o.rules.light_pct}% sul livello, senza qualità`;
    else if (c.how === "back-load") why = `−${o.rules.light_pct}% sul carico che verrebbe, senza qualità`;
    else if (c.how === "step") why = `al massimo +${o.rules.comeback_growth_pct}% sulla settimana prima`;
    else if (c.kind === "carico") why = c.how === "level" ? "il livello che hai deciso" : !grows(d) ? "il livello: nuoto e palestra non crescono" : c.how === "repeat" ? "come il carico prima, in cui si è perso più di un quinto dei minuti" : c.how === "paused" ? "come il primo carico del ciclo interrotto dalla pausa" : c.how === "grow" ? `${up} sul carico prima` : `${up} sul primo carico del ciclo prima${o.table[o.index - 1]?.cells[d]?.kind === "recupero" ? ", mai oltre l'ultimo carico" : ""}`;
    else if (c.kind === "scarico" || c.kind === "raccordo") why = `−${o.progression.deload_decrease_pct}% sull'ultimo carico`;
    else if (c.kind === "tapering") why = `−${w.race?.taperDecreasePct ?? o.rules.taper_pct}% sull'ultimo carico`;
    else if (c.kind === "recupero") why = `−${o.rules.light_pct}% sul carico che verrebbe, senza qualità`;
    else if (c.kind === "gara") why = isRaceA(w) ? `−${o.rules.race_pct}% sull'ultimo carico, gara esclusa` : race ? "l'ultimo carico meno il lungo, che è la gara" : "come l'ultimo carico";
    else if (c.kind === "pausa") why = "il carico previsto";
    if (c.full && !c.cut && !c.own) why += ", meno il lungo, che è la gara";
    if (c.cut && !c.own) why += ", meno i minuti che di solito cadono nei giorni assenti";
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

export interface PastMinutes { kind: MinutesKind; cycleWeek: number | null; value: MinutesValue; /** Persi per un'assenza piu' di un quinto dei minuti. */ repeat?: boolean }

/** Livello proposto dopo un piano con i minuti salvati: quello che la tabella avrebbe dato continuando. */
export function nextLevel(past: PastMinutes[], cycleWeek: number, p: LoadProgression): MinutesValue | null {
  let m = EMPTY;
  for (const w of past) {
    m = enter(m, w.kind, w.cycleWeek);
    if (w.kind === "carico") m = loaded(m, w.value, w.cycleWeek, growth(p), w.repeat);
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
