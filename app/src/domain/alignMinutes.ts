// Riallineamento dei minuti di una proposta alla tabella decisa dal coach (ADR 0077). Funzioni pure.
// Per settimana e disciplina: 1) la seduta del giorno del lungo va ai minuti del lungo; 2) la differenza va sulle
// sedute facili, in proporzione alla durata; 3) se non basta, su riscaldamento e defaticamento della qualita'.
// Si toccano solo step fino a Z2 fuori dalle ripetute; mai quelli fra due blocchi di lavoro.
import { addDaysISO, dayIndex } from "@shared/workouts/calendar.ts";
import type { Discipline, WorkoutBlock, WorkoutContent, WorkoutStep } from "@shared/workouts/structure.ts";
import { peakZone, stepSeconds, workoutTotals } from "@shared/workouts/structure.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import type { LoadRules } from "./loadRules";
import { LOW_MAX } from "@shared/workouts/intensity.ts";

export type Endurance = Exclude<Discipline, "strength">;
export const ENDURANCE: Endurance[] = ["running", "cycling", "swimming"];

/** Obiettivo di una cella della tabella, in minuti. `long` null = nessun lungo (nuoto, settimana di gara). */
export interface CellTarget {
  total: number;
  long: number | null;
  /** Tetto di ogni seduta della settimana (corsa: 110% della piu' lunga dei 30 giorni prima). */
  sessionMax?: number | null;
  /** Il lungo e' stato abbassato dal tetto: va rispettato al minuto, non a passi di 5'. */
  exactLong?: boolean;
}
export type Planned = Pick<WorkoutContent, "planned_date" | "discipline" | "structure" | "duration_min">;

export interface AlignOptions<F extends Planned = Planned> {
  weeks: { weekStart: string }[];
  /** Cella assente = nessun vincolo: la disciplina in quella settimana non si tocca. */
  target: (weekStart: string, discipline: Endurance) => CellTarget | null | undefined;
  rules: LoadRules;
  /** Sedute mantenute: contano nei minuti della settimana e del giorno, non si toccano. */
  fixed?: F[];
  dayMax?: (date: string) => number | null;
  pace?: PaceContext | null;
  /** Sedute per disciplina decise nel dialogo: se ne mancano, e' il primo motivo dello scarto. */
  sessions?: (discipline: Endurance, weekStart: string) => number | null;
  /** Giorno abituale del lungo (0 = lunedi'), per disciplina. */
  longDay?: (discipline: Endurance) => number | null;
  /** Scarto sotto cui non si tocca nulla (predefinito: il passo della tabella, 5'). */
  minDelta?: number;
}
export interface AlignChange { index: number; before: number; after: number }
export interface AlignIssue {
  weekStart: string;
  discipline: Endurance;
  kind: "total" | "long";
  wanted: number;
  got: number;
  reasons: string[];
}
export interface AlignResult<T> { workouts: T[]; changes: AlignChange[]; issues: AlignIssue[] }

export const EASY_MIN = 20;
/** Sotto quanto PCoach non accorcia il riscaldamento: corsa e bici dalle Impostazioni, nuoto 10'. */
const SWIM_WARMUP_MIN = 10;
const warmupMin = (rules: LoadRules, d: Discipline) => (d === "running" ? rules.warmup_min_running : d === "cycling" ? rules.warmup_min_cycling : SWIM_WARMUP_MIN);
export const COOLDOWN_MIN = 5;
/** Riscaldamento massimo di una seduta di qualita' quando i minuti crescono: corsa e bici dalle Impostazioni. */
const SWIM_WARMUP_MAX = 30;
const warmupMax = (rules: LoadRules, d: Discipline) => (d === "running" ? rules.warmup_max_running : d === "cycling" ? rules.warmup_max_cycling : SWIM_WARMUP_MAX);
const ROUND = 5;
/** Allunghi: oltre Z2, ma cosi' brevi che la seduta resta facile. Di corsa si misurano in metri, in bici in secondi. */
export const STRIDE_MAX_M = 100;
export const STRIDE_MAX_S = 30;
/** Avviso se lo scarto supera sia il 10% sia i 10 minuti. */
export const WARN_PCT = 10;
export const WARN_MIN = 10;

const isLow = (s: WorkoutStep) => { const z = peakZone(s.target); return z !== null && z <= LOW_MAX; };
const isStride = (s: WorkoutStep, d: Discipline) =>
  (d === "running" && s.duration.type === "distance" && s.duration.meters <= STRIDE_MAX_M) ||
  (d === "cycling" && s.duration.type === "time" && s.duration.seconds > 0 && s.duration.seconds <= STRIDE_MAX_S);
const stepsOf = (b: WorkoutBlock) => (b.kind === "repeat" ? b.steps : [b]);

/** Seduta facile: nessuno step oltre Z2, salvo gli allunghi. Uno step senza zona non e' «facile». */
export function isEasy(w: Planned): boolean {
  const blocks = w.structure?.steps ?? [];
  return blocks.length > 0 && blocks.every((b) => stepsOf(b).every((s) => isLow(s) || isStride(s, w.discipline)));
}

interface Part { step: WorkoutStep; segment: "pre" | "post" }

/** Step modificabili: Z1-Z2, fuori dalle ripetute, prima del primo o dopo l'ultimo blocco di lavoro. */
function adjustable(w: Planned): Part[] {
  const blocks = w.structure?.steps ?? [];
  const work = blocks.map((b) => (isEasy(w) ? false : b.kind === "repeat" || !isLow(b)));
  const first = work.indexOf(true);
  const last = work.lastIndexOf(true);
  const out: Part[] = [];
  blocks.forEach((b, i) => {
    if (b.kind !== "step" || !isLow(b)) return;
    if (first < 0) out.push({ step: b, segment: "pre" });
    else if (i < first) out.push({ step: b, segment: "pre" });
    else if (i > last) out.push({ step: b, segment: "post" });
  });
  return out;
}

class Session<T extends Planned> {
  readonly w: T;
  readonly easy: boolean;
  readonly parts: Part[];
  readonly original: number;
  private readonly origPart: number[];
  readonly floor: number;
  readonly index: number;
  private readonly pace: PaceContext | null | undefined;
  private readonly warmupMax: number;
  private readonly warmupMin: number;
  constructor(index: number, source: T, pace: PaceContext | null | undefined, rules: LoadRules) {
    this.index = index;
    this.pace = pace;
    this.warmupMax = warmupMax(rules, source.discipline);
    this.warmupMin = warmupMin(rules, source.discipline);
    this.w = structuredClone(source);
    this.easy = isEasy(this.w);
    this.parts = adjustable(this.w);
    this.original = this.minutes;
    this.origPart = this.parts.map((p) => this.partMin(p));
    const low = this.original - this.reducible();
    this.floor = this.easy ? Math.max(low, Math.min(this.original, EASY_MIN)) : low;
  }
  get minutes(): number { return workoutTotals(this.w, this.pace).seconds / 60; }
  private partMin(p: Part) { return stepSeconds(p.step, this.w.discipline, this.pace) / 60; }
  /** Minimo di uno step: riscaldamento `warmupMin`, gli altri 5', mai sopra la durata scritta da Claude. */
  private stepFloor(i: number): number {
    return Math.min(this.origPart[i], this.parts[i].step.role === "warmup" ? this.warmupMin : COOLDOWN_MIN);
  }
  private partFloor(i: number): number {
    const p = this.parts[i];
    // Qualita': in piu', almeno `warmupMin` in tutto prima del lavoro e 5' dopo.
    if (this.easy) return this.stepFloor(i);
    const seg = this.parts.map((q, j) => (q.segment === p.segment ? j : -1)).filter((j) => j >= 0);
    const others = seg.filter((j) => j !== i).reduce((t, j) => t + this.partMin(this.parts[j]), 0);
    const segFloor = Math.min(seg.reduce((t, j) => t + this.origPart[j], 0), p.segment === "pre" ? this.warmupMin : COOLDOWN_MIN);
    return Math.max(this.stepFloor(i), segFloor - others);
  }
  private reducible(): number {
    if (this.easy) return this.parts.reduce((t, _p, i) => t + this.partMin(this.parts[i]) - this.partFloor(i), 0);
    let sum = 0;
    for (const seg of ["pre", "post"] as const) {
      const idx = this.parts.map((q, j) => (q.segment === seg ? j : -1)).filter((j) => j >= 0);
      const tot = idx.reduce((t, j) => t + this.origPart[j], 0);
      const min = Math.max(Math.min(tot, seg === "pre" ? this.warmupMin : COOLDOWN_MIN), idx.reduce((t, j) => t + this.stepFloor(j), 0));
      sum += tot - min;
    }
    return sum;
  }
  /** Cambia la durata della seduta di `delta` minuti, un passo da 5' alla volta. */
  change(delta: number): void {
    let left = delta;
    for (let guard = 0; Math.abs(left) >= 1 && guard < 200 && this.parts.length; guard++) {
      let unit = Math.min(ROUND, Math.abs(left));
      const i = left > 0 ? this.growPart() : this.shrinkPart();
      if (i < 0) break;
      const now = this.partMin(this.parts[i]);
      if (left > 0) unit = Math.min(unit, this.partMax(i) - now);
      const move = left > 0 ? unit : -Math.min(unit, now - this.partFloor(i));
      if (Math.abs(move) < 0.5) break;
      this.setPart(i, now + move);
      const done = this.partMin(this.parts[i]) - now;
      if (Math.abs(done) < 0.01) break;
      left -= done;
    }
  }
  atWarmupMax(): boolean { return this.growPart() < 0; }
  private partMax(i: number): number {
    const p = this.parts[i];
    return !this.easy && p.step.role !== "steady" ? Math.max(this.origPart[i], p.step.role === "warmup" ? this.warmupMax : 0) : Infinity;
  }
  /** Cresce la parte continua piu' lunga; senza, il riscaldamento. Il defaticamento cresce solo se non c'e' altro. */
  private growPart(): number {
    const rank = (i: number) => ({ steady: 0, work: 0, warmup: 1, cooldown: 2, recovery: 3 })[this.parts[i].step.role];
    return this.parts.map((_, i) => i).filter((i) => this.partMax(i) - this.partMin(this.parts[i]) >= 0.5).sort((a, b) => rank(a) - rank(b) || this.origPart[b] - this.origPart[a])[0] ?? -1;
  }
  /** Cala la parte piu' lunga che ha ancora margine. */
  private shrinkPart(): number {
    const idx = this.parts.map((_, i) => i).filter((i) => this.partMin(this.parts[i]) - this.partFloor(i) >= 0.5);
    return idx.sort((a, b) => this.partMin(this.parts[b]) - this.partMin(this.parts[a]))[0] ?? -1;
  }
  private setPart(i: number, minutes: number) {
    const s = this.parts[i].step;
    if (s.duration.type === "time") s.duration = { type: "time", seconds: Math.round(minutes) * 60 };
    else {
      // A multipli di 100 m, senza superare i minuti chiesti ne' in su ne' in giu'.
      const meters = (minutes * 60) / (stepSeconds(s, this.w.discipline, this.pace) / s.duration.meters);
      const round = meters > s.duration.meters ? Math.floor : Math.ceil;
      s.duration = { type: "distance", meters: Math.max(100, round(meters / 100 + (meters > s.duration.meters ? 1e-6 : -1e-6)) * 100) };
    }
  }
}

/** Multiplo di 5' piu' vicino a `delta`, entro lo spazio in su (`up`) e in giu' (`down`): gli step restano tondi. */
function steps5(delta: number, up: number, down: number): number {
  const near = Math.round(delta / ROUND) * ROUND;
  if (near > 0 && near > up + 0.5) return near - ROUND;
  if (near < 0 && -near > down + 0.5) return near + ROUND;
  return near;
}

/** Distribuisce `delta` minuti fra le sedute, in proporzione alla durata, entro i limiti di ognuna, a passi
 * di 5' (meno solo se il limite della seduta e' piu' vicino). Restituisce cio' che avanza. */
function spread<T extends Planned>(pool: Session<T>[], delta: number, max: (s: Session<T>) => number): number {
  let left = delta;
  const stuck = new Set<Session<T>>();
  for (let guard = 0; guard < 500 && Math.abs(left) >= ROUND / 2; guard++) {
    const up = left > 0;
    const room = (s: Session<T>) => (up ? max(s) - s.minutes : s.minutes - s.floor);
    const open = pool.filter((s) => s.parts.length && !stuck.has(s) && room(s) >= 1);
    if (!open.length) break;
    const ratio = (s: Session<T>) => s.minutes / Math.max(s.original, 1);
    open.sort((a, b) => (up ? ratio(a) - ratio(b) : ratio(b) - ratio(a)) || b.original - a.original || a.index - b.index);
    const s = open[0];
    const unit = Math.min(ROUND, room(s));
    const before = s.minutes;
    s.change(up ? unit : -unit);
    const done = s.minutes - before;
    if (Math.abs(done) < 0.5) stuck.add(s);
    else left -= done;
  }
  return left;
}

/** Riscaldamento minimo della qualita' di corsa e bici: se quello scritto da Claude e' piu' corto, si allunga (ADR 0080). */
export function withMinWarmup<T extends Planned>(w: T, rules: LoadRules, pace?: PaceContext | null): T {
  if ((w.discipline !== "running" && w.discipline !== "cycling") || !w.structure?.steps.length || isEasy(w)) return w;
  const parts = adjustable(w).filter((p) => p.segment === "pre");
  const minutes = (s: WorkoutStep) => stepSeconds(s, w.discipline, pace) / 60;
  const min = warmupMin(rules, w.discipline);
  const short = min - parts.reduce((t, p) => t + minutes(p.step), 0);
  if (short < 0.5) return w;
  const out = JSON.parse(JSON.stringify(w)) as T;
  const step = adjustable(out).filter((p) => p.segment === "pre").sort((a, b) => Number(b.step.role === "warmup") - Number(a.step.role === "warmup"))[0]?.step;
  if (step) step.duration = { type: "time", seconds: Math.round(minutes(step) + short) * 60 };
  else out.structure!.steps.unshift({ kind: "step", role: "warmup", duration: { type: "time", seconds: min * 60 }, target: { zone: 2 } });
  return out;
}

/** Riporta una sola seduta ai minuti dati, con riscaldamento e parti facili: il lavoro resta com'e' (ADR 0081). */
export function fitMinutes<T extends Planned>(w: T, minutes: number, rules: LoadRules, pace?: PaceContext | null): { workout: T; got: number; off: boolean } {
  const s = new Session(0, w, pace, rules);
  const delta = minutes - s.minutes;
  if (Math.abs(delta) >= ROUND - 0.5) s.change(steps5(delta, Infinity, s.minutes - s.floor));
  const gap = Math.abs(s.minutes - minutes);
  return { workout: s.w, got: s.minutes, off: gap > WARN_MIN && gap > (minutes * WARN_PCT) / 100 };
}

export function alignWorkouts<T extends Planned>(workouts: T[], opts: AlignOptions): AlignResult<T> {
  const all = workouts.map((w, i) => new Session(i, w, opts.pace, opts.rules));
  const fixed = opts.fixed ?? [];
  const minutesOf = (w: Planned) => workoutTotals(w, opts.pace).seconds / 60;
  const minDelta = opts.minDelta ?? ROUND;
  const issues: AlignIssue[] = [];

  for (const { weekStart } of opts.weeks) {
    const end = addDaysISO(weekStart, 6);
    const inWeek = (w: Planned, d: Discipline) => w.discipline === d && w.planned_date >= weekStart && w.planned_date <= end;
    for (const discipline of ENDURANCE) {
      const target = opts.target(weekStart, discipline);
      if (!target) continue;
      const list = all.filter((s) => inWeek(s.w, discipline));
      const kept = fixed.filter((w) => inWeek(w, discipline)).map(minutesOf);
      if (!list.length && !kept.length) {
        if (target.total > 0) issues.push({ weekStart, discipline, kind: "total", wanted: target.total, got: 0, reasons: ["nessuna seduta in settimana"] });
        continue;
      }
      const dayRoom = (s: Session<T>) => {
        const max = opts.dayMax?.(s.w.planned_date) ?? null;
        if (max === null) return Infinity;
        const others = [...all.filter((o) => o !== s).map((o) => o.w), ...fixed].filter((w) => w.planned_date === s.w.planned_date);
        return Math.max(max - others.reduce((t, w) => t + minutesOf(w), 0), 0);
      };
      const cap = target.sessionMax ?? Infinity;
      const total = () => list.reduce((t, s) => t + s.minutes, 0) + kept.reduce((t, m) => t + m, 0);

      // 1. Il lungo: la seduta nel giorno del lungo; se manca, la piu' lunga fra le facili; se non ce ne sono, la piu' lunga.
      let long: Session<T> | null = null;
      const keptLong = Math.max(0, ...kept);
      if (target.long !== null && list.length) {
        const day = opts.longDay?.(discipline) ?? null;
        const onDay = (s: Session<T>) => Number(day !== null && dayIndex(s.w.planned_date) === day);
        const order = [...list].sort((a, b) => onDay(b) - onDay(a) || Number(b.easy) - Number(a.easy) || Math.round(b.minutes) - Math.round(a.minutes) || b.w.planned_date.localeCompare(a.w.planned_date));
        if (order[0].minutes >= keptLong) {
          long = order[0];
          const goal = Math.min(target.long, cap, Math.max(dayRoom(long), Math.min(long.minutes, target.long)));
          const delta = steps5(Math.max(goal, long.floor) - long.minutes, Math.min(dayRoom(long), cap) - long.minutes, long.minutes - long.floor);
          if (target.exactLong || long.minutes > cap + 0.5) long.change(Math.max(goal, long.floor) - long.minutes);
          else if (Math.abs(delta) >= minDelta - 0.5) long.change(delta);
        }
      }
      const longMin = long ? Math.max(long.minutes, 0) : target.long ?? Infinity;
      const upper = (s: Session<T>) => Math.max(Math.min(dayRoom(s), longMin, cap), 0);
      const rest = list.filter((s) => s !== long);
      // Nessuna seduta piu' lunga del lungo, dove le parti facili lo permettono.
      for (const s of rest) if (s.minutes - Math.min(longMin, cap) >= (s.minutes > cap + 0.5 ? 0.5 : Math.max(1, minDelta - 0.5))) s.change(Math.max(Math.min(longMin, cap), s.floor) - s.minutes);

      // 2. sedute facili; 3. riscaldamento e defaticamento della qualita'.
      const easy = rest.filter((s) => s.easy);
      const quality = rest.filter((s) => !s.easy);
      let left = target.total - total();
      if (Math.abs(left) >= minDelta - 0.5) {
        left = spread(easy, left, upper);
        if (Math.abs(left) >= minDelta - 0.5) spread(quality, left, upper);
      }

      const got = total();
      const reasons = new Set<string>();
      const off = (want: number, have: number) => Math.abs(have - want) > WARN_MIN && Math.abs(have - want) > (want * WARN_PCT) / 100;
      if (off(target.total, got)) {
        const up = target.total > got;
        const expected = opts.sessions?.(discipline, weekStart) ?? null;
        const missing = expected === null ? 0 : expected - list.length - kept.length;
        if (missing > 0 && target.total > got) reasons.add(missing === 1 ? "manca una seduta" : `mancano ${missing} sedute`);
        else if (!rest.length) reasons.add("una sola seduta, già portata al lungo");
        else for (const s of rest) {
          if (!s.parts.length) reasons.add("sedute senza parti facili modificabili");
          else if (!up) reasons.add(s.easy ? "sedute facili al minimo" : "riscaldamento e defaticamento al minimo");
          else if (!s.easy && s.atWarmupMax()) reasons.add("riscaldamento della qualità già al massimo");
          else if (dayRoom(s) <= Math.min(longMin, cap) + 0.5) reasons.add("durata massima del giorno");
          else if (cap < longMin) reasons.add("tetto della singola corsa");
          else reasons.add("le altre sedute sono già lunghe quanto il lungo");
        }
        issues.push({ weekStart, discipline, kind: "total", wanted: target.total, got: Math.round(got), reasons: [...reasons] });
      }
      if (target.long !== null) {
        const longest = Math.max(keptLong, ...list.map((s) => s.minutes), 0);
        // Si controlla la seduta del lungo, e che nessun'altra la superi.
        const seen = long && longest <= long.minutes + ROUND ? long.minutes : longest;
        if (off(target.long, seen) || (long && longest > long.minutes + ROUND)) {
          const why = !long ? "la più lunga è una seduta mantenuta"
            : target.long > cap && longest < target.long ? "tetto della singola corsa"
            : longest < target.long ? (long.parts.length ? "durata massima del giorno" : "nessuna parte facile modificabile")
            : longest > long.minutes + 0.5 ? "un'altra seduta è più lunga e non si può accorciare" : "il lavoro di qualità e i minimi superano il lungo richiesto";
          issues.push({ weekStart, discipline, kind: "long", wanted: target.long, got: Math.round(longest), reasons: [why] });
        }
      }
    }
  }
  const changes = all.filter((s) => Math.abs(s.minutes - s.original) >= 0.5).map((s) => ({ index: s.index, before: Math.round(s.original), after: Math.round(s.minutes) }));
  return { workouts: all.map((s) => s.w), changes, issues };
}

/** Palestra: non ha step, si cambia la durata. In proporzione, a passi di 5', mai sotto 20' ne' oltre il giorno. */
export function alignStrength<T extends Planned>(workouts: T[], total: number, dayMax?: (date: string) => number | null): { workouts: T[]; got: number; off: boolean } {
  const now = workouts.reduce((t, w) => t + (w.duration_min ?? 0), 0);
  const out = workouts.map((w) => ({ ...w }));
  if (!now || Math.abs(total - now) < ROUND) return { workouts: out, got: now, off: false };
  const lim = (w: T) => dayMax?.(w.planned_date) ?? Infinity;
  out.forEach((w) => { w.duration_min = Math.min(lim(w), Math.max(EASY_MIN, Math.round(((w.duration_min ?? 0) * total) / now / ROUND) * ROUND)); });
  for (let guard = 0; guard < 50; guard++) {
    const left = total - out.reduce((t, w) => t + w.duration_min!, 0);
    if (Math.abs(left) < ROUND) break;
    const s = [...out].sort((x, y) => (left > 0 ? x.duration_min! - y.duration_min! : y.duration_min! - x.duration_min!)).find((w) => (left > 0 ? w.duration_min! + ROUND <= lim(w) : w.duration_min! - ROUND >= EASY_MIN));
    if (!s) break;
    s.duration_min! += left > 0 ? ROUND : -ROUND;
  }
  const got = out.reduce((t, w) => t + w.duration_min!, 0);
  return { workouts: out, got, off: Math.abs(got - total) > WARN_MIN && Math.abs(got - total) > (total * WARN_PCT) / 100 };
}
