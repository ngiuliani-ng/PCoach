// Generazione e rigenerazione controllata di un piano (funzioni pure).
// 1. parseProposal: legge la risposta di Claude, riallinea la data al giorno della settimana
//    indicato, scarta cio' che e' fuori dall'intervallo richiesto, ricava la metrica e segna
//    "da verificare" le sedute che non rispettano la disponibilita' dell'atleta.
// 2. regenerationDiff: confronta le sedute esistenti del periodo con la proposta
//    (mantenute, sostituite, aggiunte, tolte), cioe' cio' che il coach vede prima di applicare.
// 3. buildApplyPayload: l'input della funzione SQL apply_plan_generation, che applica tutto
//    in un'unica transazione. Le sedute dopo il periodo restano come sono (ADR 0073).
import { NO_TIME_OFF, type TimeOff } from "@shared/workouts/absences.ts";
import { dayKey, isISODate, weekStartISO } from "@shared/workouts/calendar.ts";
import type { Discipline, WorkoutContent } from "@shared/workouts/structure.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { targetMetricOf, type Measures } from "@shared/workouts/measures.ts";
import { isDiscipline, validateWorkout } from "@shared/workouts/structure.ts";
import type { LoadProgression } from "@shared/feedback/params.ts";
import { weeklyNotes } from "./planChecks";
import { applyEdits, type ProposalEdits } from "./proposalEdit";
import type { LoadRules } from "./loadRules";
import { poolIssue, type PoolLength } from "@shared/workouts/pool.ts";
import { zoneIssue, type ZoneDiscipline } from "./athlete";
import type { AthleteTrainingProfile } from "../schema/types.generated";
import { alignToDay, availabilityIssues, isDayKey } from "./availability";
import { knownWeeks } from "@shared/workouts/planWeek.ts";
import { periodEnd, withPhases, type PlanWeek, type PlanWithWeeks, type StoredWeekMeta } from "./planWeeks";
import type { NewWorkout } from "./workoutDraft";
import { disciplineFallbackTitle, readStructure } from "./workoutDraft";

export type WeekMeta = StoredWeekMeta;

export interface ExistingForRegen {
  id: string;
  planned_date: string;
  slot: number;
  status: "draft" | "approved" | "cancelled" | "superseded";
  revision: number;
  discipline: Discipline;
  title: string;
  locked: boolean;
  completed_at: string | null;
}

/** Un avviso con la settimana di cui parla (lunedi'), o null se riguarda tutto il periodo. */
export interface PlanNote { week: string | null; text: string }

export interface Proposal {
  planName: string;
  weeksMeta: WeekMeta[];
  workouts: NewWorkout[];
  warnings: string[];
  /** Gli avvisi settimana per settimana, senza quelli che stanno gia' scritti sulla loro seduta. */
  notes: PlanNote[];
  /** Il posto di ogni seduta nella risposta di Claude: li' si agganciano i ritocchi del coach (ADR 0094). */
  index: Map<NewWorkout, number>;
  /** Le sedute prima dei ritocchi, per posto; comprese quelle lasciate fuori. */
  written: Map<number, NewWorkout>;
  /** Minuti scritti da Claude, per le sedute che PCoach ha portato ai minuti decisi dal coach. */
  before: Map<NewWorkout, number>;
}

type Raw = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

export interface ParseOptions {
  fromDate: string;
  weeks: number;
  /** In che misura vanno le sedute nuove (ADR 0105). */
  measures: Measures;
  /** Vincoli dell'atleta: le sedute che non li rispettano arrivano "da verificare". */
  constraints?: AthleteTrainingProfile["constraints"] | null;
  /** Assenze e limiti (ADR 0097). */
  off?: TimeOff;
  /** Sedute mantenute nel periodo: contano per la durata massima del giorno. */
  fixed?: Pick<WorkoutContent, "planned_date" | "discipline" | "structure" | "duration_min">[];
  /** Settimane del periodo con le fasi del ciclo: scarico e settimana del ciclo vengono da qui. */
  planWeeks?: PlanWeek[];
  /** Progressione del carico dell'atleta, per i controlli sulle settimane (D-02). */
  progression?: LoadProgression;
  /** Zone del sistema dell'atleta per disciplina (D-UX-3): oltre, la seduta arriva "da verificare". */
  zoneLimits?: Record<ZoneDiscipline, number>;
  /** Vasca dell'atleta: uno step che non finisce a bordo arriva "da verificare" (ADR 0099). */
  pool?: PoolLength | null;
  /** Scale di passo dell'atleta: durata degli step a distanza come Intervals.icu (ADR 0030). */
  pace?: PaceContext | null;
  /** Porta le sedute ai minuti decisi dal coach (ADR 0077), prima di ogni altro controllo. */
  adjust?: (workouts: NewWorkout[]) => { workouts: NewWorkout[]; before: Map<NewWorkout, number>; warnings: string[]; notes?: PlanNote[] };
  /** Ritocchi del coach alla proposta (ADR 0094), dopo i minuti e prima dei controlli. */
  edits?: { list: ProposalEdits; rules: LoadRules };
}

export function parseProposal(raw: unknown, opts: ParseOptions): Proposal | { error: string } {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as Raw).workouts)) {
    return { error: "La risposta di Claude non contiene l'elenco «workouts»." };
  }
  const r = raw as Raw;
  const toDate = periodEnd(opts.fromDate, opts.weeks);
  const warnings: string[] = [];
  const notes: PlanNote[] = [];
  const general = (text: string) => { warnings.push(text); notes.push({ week: null, text }); };
  let workouts: NewWorkout[] = [];
  let index = new Map<NewWorkout, number>();
  let outOfRange = 0;
  let invalid = 0;
  let realigned = 0;
  for (const [at, item] of (r.workouts as Raw[]).entries()) {
    if (!item || typeof item !== "object") { invalid++; continue; }
    const rawDate = item.date;
    const discipline = item.discipline;
    if (!isISODate(rawDate) || !isDiscipline(discipline)) { invalid++; continue; }
    let date: string = rawDate;
    // Se giorno e data non coincidono vale il giorno: Claude sbaglia il calcolo del giorno
    // della settimana, mentre il giorno e' cio' su cui ragiona rispetto ai vincoli.
    if (isDayKey(item.day) && item.day !== dayKey(date)) {
      date = alignToDay(date, item.day);
      realigned++;
    }
    if (date < opts.fromDate || date > toDate) { outOfRange++; continue; }
    const strength = discipline === "strength";
    const structure = strength ? null : readStructure(item.steps);
    workouts.push({
      planned_date: date,
      discipline,
      title: str(item.title).trim() || disciplineFallbackTitle(discipline),
      objective: str(item.objective).trim(),
      notes_for_athlete: str(item.notes).trim(),
      duration_min: strength && typeof item.duration_min === "number" && item.duration_min > 0 ? Math.round(item.duration_min) : null,
      structure,
      primary_target: targetMetricOf({ discipline, structure }, opts.measures),
      slot: 0,
      status: "draft",
      needs_review: null,
      change_note: null
    });
    index.set(workouts.at(-1)!, at);
  }
  if (realigned) general(`${realigned === 1 ? "Una seduta aveva" : `${realigned} sedute avevano`} giorno e data incoerenti: è stato tenuto il giorno della settimana.`);
  if (outOfRange) general(`${outOfRange} sedute fuori dal periodo richiesto sono state scartate.`);
  if (invalid) general(`${invalid} sedute senza data o disciplina valide sono state scartate.`);
  workouts.sort((a, b) => a.planned_date.localeCompare(b.planned_date));
  const adjusted = opts.adjust?.(workouts);
  if (adjusted) {
    // Il riallineamento tiene l'ordine: il posto di ogni seduta passa alla sua copia.
    const places = workouts.map((w) => index.get(w)!);
    workouts = adjusted.workouts;
    index = new Map(workouts.map((w, i) => [w, places[i]]));
  }
  const written = new Map(workouts.map((w) => [index.get(w)!, w]));
  const edited = opts.edits && applyEdits(workouts, index, opts.edits.list, opts.edits.rules, opts.pace);
  if (edited) ({ workouts, index } = edited);

  if (opts.constraints || opts.off) {
    const fixed = opts.fixed ?? [];
    const issues = availabilityIssues([...fixed, ...workouts], opts.constraints, opts.pace, opts.off ?? NO_TIME_OFF);
    let flagged = 0;
    workouts.forEach((w, i) => {
      const issue = issues.get(fixed.length + i);
      if (issue) {
        w.needs_review = issue;
        flagged++;
      }
    });
    if (flagged) warnings.push(`${flagged === 1 ? "Una seduta non rispetta" : `${flagged} sedute non rispettano`} la disponibilità dell'atleta: ${flagged === 1 ? "è segnata" : "sono segnate"} da verificare.`);
  }

  // Zone oltre il sistema impostato per l'atleta (D-UX-3): da verificare, con il motivo.
  if (opts.zoneLimits) {
    let overZone = 0;
    for (const w of workouts) {
      if (w.needs_review) continue;
      const issue = zoneIssue(w, opts.zoneLimits);
      if (issue) {
        w.needs_review = issue;
        overZone++;
      }
    }
    if (overZone) warnings.push(`${overZone === 1 ? "Una seduta usa" : `${overZone} sedute usano`} zone oltre il sistema impostato per l'atleta: ${overZone === 1 ? "è segnata" : "sono segnate"} da verificare.`);
  }

  if (opts.pool) {
    let short = 0;
    for (const w of workouts) {
      if (w.needs_review) continue;
      w.needs_review = poolIssue(w, opts.pool);
      if (w.needs_review) short++;
    }
    if (short) warnings.push(`${short === 1 ? "Una seduta di nuoto ha" : `${short} sedute di nuoto hanno`} distanze che non vanno nella vasca dell'atleta: ${short === 1 ? "è segnata" : "sono segnate"} da verificare.`);
  }

  // Struttura incompleta (step senza durata o zona, seduta senza step): da verificare, non scartata.
  let incomplete = 0;
  for (const w of workouts) {
    if (w.needs_review) continue;
    const first = Object.values(validateWorkout(w))[0];
    if (first) {
      w.needs_review = `Struttura da completare: ${first}`;
      incomplete++;
    }
  }
  if (incomplete) warnings.push(`${incomplete === 1 ? "Una seduta ha" : `${incomplete} sedute hanno`} una struttura da completare: ${incomplete === 1 ? "è segnata" : "sono segnate"} da verificare.`);

  // Settimane: numero di sedute e variazione di volume rispetto alla fase (D-02, solo avvisi).
  // Con i minuti decisi dal coach valgono i controlli del riallineamento, disciplina per disciplina.
  if (adjusted) {
    warnings.push(...adjusted.warnings);
    // Dove il coach ha cambiato una seduta i minuti della settimana li ha decisi lui.
    notes.push(...(adjusted.notes ?? []).filter((n) => !n.week || !edited?.weeks.has(n.week)));
  } else if (opts.planWeeks && opts.progression) {
    const found = weeklyNotes(opts.planWeeks, [...(opts.fixed ?? []), ...workouts], opts.constraints?.sessions_per_week_target, opts.progression, opts.pace);
    warnings.push(...found.map((n) => n.text));
    notes.push(...found);
  }

  // Una voce per settimana, anche se Claude ne ripete una.
  let weeksMeta: WeekMeta[] = [];
  for (const w of Array.isArray(r.weeks) ? (r.weeks as Raw[]) : []) {
    if (!w || !isISODate(w.week_start)) continue;
    const start = weekStartISO(w.week_start);
    if (weeksMeta.some((m) => m.week_start === start)) continue;
    weeksMeta.push({ week_start: start, label: str(w.label).trim(), is_deload: !!w.is_deload });
  }
  weeksMeta.sort((a, b) => a.week_start.localeCompare(b.week_start));
  if (opts.planWeeks) weeksMeta = withPhases(weeksMeta, opts.planWeeks);
  return { planName: str(r.plan_name).trim() || "Nuovo piano", weeksMeta, workouts, warnings, notes, index, written, before: adjusted?.before ?? new Map() };
}

export function isActiveStatus(status: string): boolean {
  return status === "draft" || status === "approved";
}

const activeSorted = <T extends ExistingForRegen>(all: T[]) => all
  .filter((w) => isActiveStatus(w.status))
  .sort((a, b) => a.planned_date.localeCompare(b.planned_date) || a.slot - b.slot);

/** Sedute coinvolte da una rigenerazione: attive, dalla data di ripartenza alla fine del periodo. */
export function regenerationCandidates<T extends ExistingForRegen>(all: T[], fromDate: string, weeks: number): T[] {
  const end = periodEnd(fromDate, weeks);
  return activeSorted(all).filter((w) => w.planned_date >= fromDate && w.planned_date <= end);
}

/** Sedute attive dopo il periodo: una rigenerazione non le tocca. */
export function workoutsAfterPeriod<T extends ExistingForRegen>(all: T[], fromDate: string, weeks: number): T[] {
  const end = periodEnd(fromDate, weeks);
  return activeSorted(all).filter((w) => w.planned_date > end);
}

/** Evento della cronologia di una seduta, letto per riprendere una proposta. */
export interface WorkoutChange {
  workout_id: string;
  type: string;
  before: { planned_date?: string } | null;
  after: { planned_date?: string } | null;
}
/** Eventi che riguardano `changedAfterRequest`. */
export const CHANGE_TYPES = ["created", "restored", "locked", "moved", "edited"];

/**
 * Sedute che il coach ha bloccato, aggiunto (o ripristinato) o spostato dopo la richiesta a Claude: la proposta
 * non le conosce e, riprendendola, le sostituirebbe (ADR 0073). `changes` sono gli eventi successivi alla richiesta.
 */
export function changedAfterRequest<T extends ExistingForRegen>(candidates: T[], changes: WorkoutChange[]): T[] {
  return candidates.filter((w) => changes.some((c) => {
    if (c.workout_id !== w.id) return false;
    if (c.type === "locked") return w.locked;
    // Una modifica del contenuto insieme al giorno e' registrata come «edited».
    if (c.type === "edited") return c.before?.planned_date !== c.after?.planned_date;
    return c.type === "created" || c.type === "restored" || c.type === "moved";
  }));
}

/** Una seduta svolta resta sempre; una bloccata dal coach resta salvo scelta diversa. */
export function isForcedKeep(w: ExistingForRegen): boolean {
  return !!w.completed_at;
}
export function defaultKeep(w: ExistingForRegen): boolean {
  return !!w.completed_at || w.locked;
}

export type DiffItem =
  | { kind: "keep"; old: ExistingForRegen }
  | { kind: "replace"; old: ExistingForRegen; neu: NewWorkout }
  | { kind: "add"; neu: NewWorkout }
  | { kind: "remove"; old: ExistingForRegen };

export interface DiffDay {
  date: string;
  items: DiffItem[];
}

export function regenerationDiff(candidates: ExistingForRegen[], keepIds: Set<string>, proposal: NewWorkout[]): DiffDay[] {
  const byDate = new Map<string, DiffItem[]>();
  const push = (date: string, item: DiffItem) => {
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date)!.push(item);
  };
  const kept = (w: ExistingForRegen) => keepIds.has(w.id) || isForcedKeep(w);
  candidates.filter(kept).forEach((w) => push(w.planned_date, { kind: "keep", old: w }));

  const replaceable = candidates.filter((w) => !kept(w));
  const paired = new Set<string>();
  for (const neu of proposal) {
    const sameDay = replaceable.filter((w) => w.planned_date === neu.planned_date && !paired.has(w.id));
    const old = sameDay.find((w) => w.discipline === neu.discipline) ?? sameDay[0];
    if (old) {
      paired.add(old.id);
      push(neu.planned_date, { kind: "replace", old, neu });
    } else {
      push(neu.planned_date, { kind: "add", neu });
    }
  }
  replaceable.filter((w) => !paired.has(w.id)).forEach((w) => push(w.planned_date, { kind: "remove", old: w }));
  return [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, items]) => ({ date, items }));
}

export function diffCounts(days: DiffDay[]): Record<DiffItem["kind"], number> {
  const counts = { keep: 0, replace: 0, add: 0, remove: 0 };
  days.forEach((d) => d.items.forEach((i) => counts[i.kind]++));
  return counts;
}

export interface ApplyPayload {
  generation_id: string;
  athlete_id: string;
  from_date: string;
  plan: { name: string; start_date: string; end_date: string; weeks_meta: WeekMeta[] };
  keep: { id: string; revision: number }[];
  supersede: { id: string; revision: number }[];
  insert: (Omit<NewWorkout, "status"> & { replaces: string | null })[];
}

export function buildApplyPayload(args: {
  generationId: string;
  athleteId: string;
  fromDate: string;
  weeks: number;
  proposal: Proposal;
  diff: DiffDay[];
  /** Sedute dopo il periodo (`workoutsAfterPeriod`): restano, con le loro settimane e la fine del piano. */
  after: ExistingForRegen[];
  /** Piani dell'atleta, da cui vengono le settimane dopo il periodo. */
  plans: PlanWithWeeks[];
}): ApplyPayload {
  const keep: ApplyPayload["keep"] = [];
  const supersede: ApplyPayload["supersede"] = [];
  const insert: ApplyPayload["insert"] = [];
  const usedSlots = new Map<string, Set<number>>();
  const used = (date: string) => {
    if (!usedSlots.has(date)) usedSlots.set(date, new Set());
    return usedSlots.get(date)!;
  };
  // Prima le mantenute, che conservano il loro slot; poi le nuove occupano il primo libero.
  for (const day of args.diff) {
    for (const item of day.items) {
      if (item.kind === "keep") {
        keep.push({ id: item.old.id, revision: item.old.revision });
        used(day.date).add(item.old.slot);
      } else if (item.kind === "replace" || item.kind === "remove") {
        supersede.push({ id: item.old.id, revision: item.old.revision });
      }
    }
  }
  for (const day of args.diff) {
    for (const item of day.items) {
      if (item.kind !== "replace" && item.kind !== "add") continue;
      const slots = used(day.date);
      let slot = 0;
      while (slots.has(slot)) slot++;
      slots.add(slot);
      const { status: _status, ...rest } = item.neu;
      insert.push({ ...rest, slot, replaces: item.kind === "replace" ? item.old.id : null });
    }
  }
  // La funzione SQL rifiuta sedute attive non classificate: quelle dopo il periodo vanno fra le mantenute.
  args.after.forEach((w) => keep.push({ id: w.id, revision: w.revision }));
  const lastDay = periodEnd(args.fromDate, args.weeks);
  const planEnd = args.plans.find((p) => p.status === "active")?.end_date ?? "";
  const endDate = args.after.length ? [lastDay, planEnd, args.after.at(-1)!.planned_date].sort().at(-1)! : lastDay;
  const weeksAfter = knownWeeks(args.plans).filter((m) => m.week_start > lastDay && m.week_start <= endDate);
  return {
    generation_id: args.generationId,
    athlete_id: args.athleteId,
    from_date: args.fromDate,
    plan: { name: args.proposal.planName, start_date: args.fromDate, end_date: endDate, weeks_meta: [...args.proposal.weeksMeta, ...weeksAfter] },
    keep,
    supersede,
    insert
  };
}
