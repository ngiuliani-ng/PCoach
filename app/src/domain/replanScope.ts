// «Ripianifica» mirata (ADR 0081): solo i minuti, senza Claude, o solo la qualita'. Si cambiano le stesse sedute, con la
// loro cronologia: giorno, disciplina e tutto cio' che non e' stato chiesto restano. Funzioni pure.
import { NO_TIME_OFF, type TimeOff } from "@shared/workouts/absences.ts";
import { weekStartISO } from "@shared/workouts/calendar.ts";
import { targetMetricOf, type Measures } from "@shared/workouts/measures.ts";
import { contentOf, validateWorkout, workoutTotals, type Discipline, type WorkoutContent } from "@shared/workouts/structure.ts";
import { weekPlanOf, type PlanWithWeeks, type StoredMinutes, type StoredWeekMeta } from "@shared/workouts/planWeek.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { fromTo } from "../constants";
import type { AthleteTrainingProfile } from "../schema/types.generated";
import { ENDURANCE, fitMinutes, isEasy, withMinWarmup } from "./alignMinutes";
import { poolIssue, type PoolLength } from "@shared/workouts/pool.ts";
import { zoneIssue, type ZoneDiscipline } from "./athlete";
import { availabilityIssues, isDayIssue } from "./availability";
import { alignProposal, type AlignInput, type MinutesTargets } from "./minutesPlan";
import { withPhases, type PlanWeek, type RaceEvent } from "./planWeeks";
import { isEasySport } from "./weekMinutes";
import { isQuality } from "./qualityGuide";
import type { ProposalEdits } from "./proposalEdit";
import type { PlanNote } from "./regeneration";
import { readStructure } from "./workoutDraft";

/** Che cosa rifare in «Ripianifica». */
export type ReplanScope = "all" | "minutes" | "quality";

export interface EditableWorkout extends WorkoutContent {
  id: string;
  revision: number;
  completed_at: string | null;
  locked: boolean;
  needs_review: string | null;
}

/** Seduta cambiata: contenuto di prima e di dopo, con i minuti. */
export interface WorkoutUpdate {
  old: EditableWorkout;
  neu: WorkoutContent & { needs_review: string | null };
  before: number;
  after: number;
}
export interface UpdatePreview {
  changes: WorkoutUpdate[];
  warnings: string[];
  /** Avvisi con la settimana di cui parlano (ADR 0094). */
  notes: PlanNote[];
}

/** Sedute che «Ripianifica» puo' modificare: non svolte e non bloccate. */
export const canEdit = (w: Pick<EditableWorkout, "completed_at" | "locked">) => !w.completed_at && !w.locked;

// Copia semplice: le sedute dello store sono oggetti reattivi, che structuredClone rifiuta.
const plain = (w: WorkoutContent): WorkoutContent => JSON.parse(JSON.stringify(contentOf(w))) as WorkoutContent;
const minutesOf = (w: WorkoutContent, pace?: PaceContext | null) => Math.round(workoutTotals(w, pace).seconds / 60);
const same = (a: WorkoutContent, b: WorkoutContent) => JSON.stringify(plain(a)) === JSON.stringify(plain(b));
const label = (w: WorkoutContent) => `«${w.title}» ${fromTo(w.planned_date, "del")}`;

const EASY_TITLE: Record<Discipline, string> = { running: "Corsa facile", cycling: "Bici facile", swimming: "Nuoto facile", strength: "Palestra" };
/** Seduta di qualita' resa continua in Z2, con gli stessi minuti (o `wanted`) e testi fissi. */
export function toEasy(w: WorkoutContent, pace?: PaceContext | null, wanted?: number): WorkoutContent {
  const minutes = wanted ?? Math.max(20, Math.round(workoutTotals(w, pace).seconds / 300) * 5);
  return {
    ...plain(w), title: EASY_TITLE[w.discipline], objective: "Settimana ridotta: volume facile, senza lavoro intenso.",
    notes_for_athlete: "Ritmo facile e costante, in Z2 dall'inizio alla fine.",
    structure: { version: 2, steps: [{ kind: "step", role: "steady", duration: { type: "time", seconds: minutes * 60 }, target: { zone: 2 } }] }
  };
}

export interface MinutesOnlyInput extends Pick<AlignInput<WorkoutContent>, "targets" | "weeks" | "table" | "usual" | "rules" | "dayMax" | "runs" | "pace"> {
  /** Sedute attive del periodo. */
  workouts: EditableWorkout[];
  races: RaceEvent[];
  constraints?: AthleteTrainingProfile["constraints"] | null;
  off?: TimeOff;
}

/** Sedute da svolgere nel giorno di una gara: i soli minuti non bastano, vanno tolte. */
export function onRaceDay<T extends EditableWorkout>(workouts: T[], races: RaceEvent[]): T[] {
  return workouts.filter((w) => canEdit(w) && races.some((r) => r.date === w.planned_date));
}

/** Porta le sedute gia' in piano ai minuti della tabella. Giorni, qualita', titoli e note restano. */
export function minutesOnly(o: MinutesOnlyInput): UpdatePreview {
  const editable = o.workouts.filter(canEdit);
  const fixed = o.workouts.filter((w) => !canEdit(w)).map(plain);
  const noQuality = (w: WorkoutContent) => {
    const row = o.table.find((x) => x.weekStart === weekStartISO(w.planned_date));
    return !!row && isEasySport(row, w.discipline) && !!row.cells[w.discipline] && (ENDURANCE as string[]).includes(w.discipline) && !!w.structure && !isEasy(w);
  };
  const start = editable.map((w) => (noQuality(w) ? toEasy(w, o.pace) : plain(w)));
  const aligned = alignProposal({ workouts: start, fixed, targets: o.targets, weeks: o.weeks, table: o.table, usual: o.usual, rules: o.rules, dayMax: o.dayMax, runs: o.runs, pace: o.pace });
  // Il motivo «da verificare» cambia solo se riguarda la durata del giorno: gli altri li ha visti il coach.
  const issuesOf = (list: WorkoutContent[]) => (o.constraints || o.off ? availabilityIssues([...fixed, ...list], o.constraints, o.pace, o.off ?? NO_TIME_OFF, (monday) => o.weeks.find((w) => w.weekStart === monday)?.usual ?? null) : new Map<number, string>());
  const now = issuesOf(aligned.workouts);
  const changes = editable.flatMap((old, i): WorkoutUpdate[] => {
    const neu = aligned.workouts[i];
    if (same(old, neu)) return [];
    const issue = now.get(fixed.length + i) ?? null;
    const review = issue ?? (isDayIssue(old.needs_review ?? "") ? null : old.needs_review);
    return [{ old, neu: { ...neu, needs_review: review }, before: minutesOf(old, o.pace), after: minutesOf(neu, o.pace) }];
  });
  return { changes, warnings: aligned.warnings, notes: aligned.notes };
}

// ---------- Solo la qualita' ----------

/** Seduta chiesta a Claude, con la revisione del momento della richiesta. L'indice piu' uno e' il suo «n». */
export interface RequestedWorkout { id: string; revision: number }

/** Cio' che si salva in plan_generations.targets: i minuti decisi e, per la sola qualita', le sedute chieste a Claude. */
export interface SavedTargets extends MinutesTargets { scope?: ReplanScope; items?: RequestedWorkout[]; /** Sedute che il coach ha deciso di non applicare. */ skipped?: string[]; /** Ritocchi alla proposta (ADR 0094). */ edits?: ProposalEdits }

export const qualityToRewrite = <T extends EditableWorkout>(workouts: T[]): T[] => workouts.filter((w) => canEdit(w) && isQuality(w));

export interface QualityOptions {
  /** In che misura vanno le sedute riscritte (ADR 0105). */
  measures: Measures;
  rules: AlignInput<WorkoutContent>["rules"];
  zoneLimits: Record<ZoneDiscipline, number>;
  pool?: PoolLength | null;
  pace?: PaceContext | null;
}

type Raw = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/**
 * Mette la qualita' scritta da Claude nelle stesse sedute, riportandole ai minuti che avevano. Una seduta che Claude
 * non restituisce, o cambiata dopo la richiesta, resta com'e' e si segnala.
 */
export function readQuality(raw: unknown, requested: RequestedWorkout[], workouts: EditableWorkout[], o: QualityOptions): UpdatePreview | { error: string } {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as Raw).workouts)) return { error: "La risposta di Claude non contiene l'elenco «workouts»." };
  const items = (raw as Raw).workouts as Raw[];
  const changes: WorkoutUpdate[] = [];
  const warnings: string[] = [];
  const notes: PlanNote[] = [];
  const warn = (text: string, date: string | null) => { warnings.push(text); notes.push({ week: date && weekStartISO(date), text }); };
  requested.forEach((r, i) => {
    const old = workouts.find((w) => w.id === r.id);
    if (!old) { warn("Una seduta non è più in programma: Claude l'aveva riscritta, ma non si applica.", null); return; }
    if (old.revision !== r.revision || !canEdit(old)) { warn(`${label(old)} è cambiata dopo la richiesta: resta com'è.`, old.planned_date); return; }
    const item = items.find((x) => x && typeof x === "object" && Number(x.n) === i + 1);
    const structure = item ? readStructure(item.steps) : null;
    if (!item || !structure) { warn(`${label(old)}: Claude non l'ha riscritta, resta com'è.`, old.planned_date); return; }
    const written: WorkoutContent = {
      ...plain(old), title: str(item.title) || old.title, objective: str(item.objective), notes_for_athlete: str(item.notes),
      structure, primary_target: targetMetricOf({ discipline: old.discipline, structure }, o.measures)
    };
    const before = minutesOf(old, o.pace);
    const fit = fitMinutes(withMinWarmup(written, o.rules, o.pace), before, o.rules, o.pace);
    if (fit.off) warn(`«${written.title}» ${fromTo(old.planned_date, "del")}: ${Math.round(fit.got)}' invece di ${before}', il riscaldamento non basta a pareggiare.`, old.planned_date);
    const first = Object.values(validateWorkout(fit.workout))[0];
    if (same(old, fit.workout)) return; // Claude l'ha lasciata com'era
    const review = zoneIssue(fit.workout, o.zoneLimits) ?? (o.pool ? poolIssue(fit.workout, o.pool) : null) ?? (first ? `Struttura da completare: ${first}` : null);
    if (review) warnings.push(`«${written.title}» ${fromTo(old.planned_date, "del")} è da verificare: ${review}`);
    changes.push({ old, neu: { ...fit.workout, needs_review: review }, before, after: Math.round(fit.got) });
  });
  return { changes, warnings, notes };
}

// ---------- Applicazione ----------

export interface UpdatePayload {
  athlete_id: string;
  generation_id: string | null;
  note: string;
  items: ({ id: string; revision: number; needs_review: string | null } & Omit<WorkoutContent, "planned_date" | "discipline">)[];
  /** Voci di weeks_meta riscritte, ognuna nel piano che descrive quella settimana. */
  weeks: { plan_id: string; meta: StoredWeekMeta }[];
}

/** Settimane del periodo con fase e minuti nuovi, nel piano che le descrive. Quelle fuori da ogni piano si saltano. */
export function updatedWeeks(plans: (PlanWithWeeks & { id: string })[], weeks: PlanWeek[], minutes: (weekStart: string) => Record<string, StoredMinutes> | null): UpdatePayload["weeks"] {
  return weeks.flatMap((w) => {
    const found = weekPlanOf(plans, w.weekStart);
    if (!found) return [];
    // L'etichetta di Claude vale finche' la fase e' la stessa.
    const [next] = withPhases(found.meta.phase === w.phase ? [found.meta] : [{ ...found.meta, label: "" }], [w]);
    const m = minutes(w.weekStart);
    // Con i minuti decisi di nuovo, una riduzione di prima non vale piu' (ADR 0083).
    const { reduced } = found.meta;
    return [{ plan_id: found.plan.id, meta: { ...next, ...(m ? { minutes: m } : reduced ? { reduced } : {}) } }];
  });
}

export function buildUpdatePayload(athleteId: string, scope: ReplanScope, generationId: string | null, changes: WorkoutUpdate[], weeks: UpdatePayload["weeks"]): UpdatePayload {
  return {
    athlete_id: athleteId, generation_id: generationId, note: scope === "quality" ? "Qualità ripianificata" : "Minuti ripianificati",
    items: changes.map(({ old, neu }) => {
      const { planned_date: _date, discipline: _discipline, ...content } = neu;
      return { id: old.id, revision: old.revision, ...content };
    }),
    weeks
  };
}
