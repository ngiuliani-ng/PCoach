// «Riduci la settimana» (ADR 0083): dal feedback, le sedute da oggi a domenica calano della quota di una settimana
// ridotta (Impostazioni). La qualita' diventa facile, salvo «Tieni la qualita'». Si cambiano le stesse sedute, come in
// «Ripianifica» › «Solo i minuti». Funzioni pure.
import { isAway, type TimeOff } from "@shared/workouts/absences.ts";
import { addDaysISO, daysBetween } from "@shared/workouts/calendar.ts";
import { weekPlanOf, type PlanWithWeeks, type StoredMinutes, type StoredWeekMeta } from "@shared/workouts/planWeek.ts";
import { contentOf, workoutTotals, type Discipline, type WorkoutContent } from "@shared/workouts/structure.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { formatDate } from "../constants";
import { ENDURANCE, EASY_MIN, fitMinutes } from "./alignMinutes";
import type { LoadRules } from "./loadRules";
import { hasLong } from "./minutesPlan";
import { isQuality } from "./qualityGuide";
import { buildUpdatePayload, canEdit, toEasy, type EditableWorkout, type UpdatePayload, type WorkoutUpdate } from "./replanScope";
import { CAP_DAYS, RUN_CAP } from "./weekMinutes";

export interface WeekWorkout extends EditableWorkout {
  status: string;
  activity_minutes?: number | null;
}
type Plan = PlanWithWeeks & { id: string };

const r5 = (n: number) => Math.round(n / 5) * 5;
const isActive = (w: WeekWorkout) => w.status === "draft" || w.status === "approved";
const minutesOf = (w: WeekWorkout, pace?: PaceContext | null) => workoutTotals(w, pace).seconds / 60;
const LIGHT = ["scarico", "raccordo", "tapering", "gara", "pausa"];

/** Perche' «Riduci» non si offre; "ok" se si puo'. */
export type ReduceState = "ok" | "light" | "reduced" | "none";

/** Settimana che comincia con `start`, come la vede il blocco del feedback. */
export function weekAhead(o: { plans: Plan[]; workouts: WeekWorkout[]; start: string; today: string }) {
  const end = addDaysISO(o.start, 6);
  const from = o.today > o.start ? o.today : o.start;
  const found = weekPlanOf(o.plans, o.start);
  const meta = found?.meta ?? null;
  const active = o.workouts.filter((w) => isActive(w) && w.planned_date >= o.start && w.planned_date <= end);
  const editable = active.filter((w) => w.planned_date >= from && canEdit(w) && (ENDURANCE as string[]).includes(w.discipline));
  const light = !!meta && (meta.is_deload || LIGHT.includes(meta.phase ?? "") || Object.values(meta.minutes ?? {}).some((m) => m.kind === "recupero"));
  const next = weekPlanOf(o.plans, addDaysISO(o.start, 7))?.meta;
  const state: ReduceState = meta?.reduced ? "reduced" : light ? "light" : !meta || !editable.length || o.today > end ? "none" : "ok";
  return {
    from, end, planId: found?.plan.id ?? null, meta, active, editable, state,
    /** Settimana leggera subito dopo: riducendo sarebbero due di fila. */
    lightNext: next && (next.is_deload || LIGHT.includes(next.phase ?? "")) ? next.phase || "scarico" : null
  };
}

export interface ReduceInput {
  week: ReturnType<typeof weekAhead>;
  workouts: WeekWorkout[];
  keepQuality: boolean;
  rules: LoadRules;
  today: string;
  pace?: PaceContext | null;
}
export interface Reduction {
  changes: WorkoutUpdate[];
  /** Minuti delle sedute che si possono ridurre, prima e dopo. */
  before: number;
  after: number;
  meta: StoredWeekMeta | null;
  warnings: string[];
}

/** Una seduta com'e' in una settimana ridotta; null se resta com'e'. */
export function reduceSession(old: WorkoutContent, o: Pick<ReduceInput, "keepQuality" | "rules" | "pace">): WorkoutContent | null {
  const before = workoutTotals(old, o.pace).seconds / 60;
  const toZ2 = isQuality(old) && !o.keepQuality;
  // Chi e' gia' a 20' resta com'e', ma la qualita' diventa facile lo stesso.
  const wanted = before <= EASY_MIN ? Math.round(before) : Math.max(EASY_MIN, r5(before * (1 - o.rules.light_pct / 100)));
  if (!(ENDURANCE as string[]).includes(old.discipline) || !old.structure?.steps.length || (before <= wanted + 0.5 && !toZ2)) return null;
  const content = JSON.parse(JSON.stringify(contentOf(old))) as WorkoutContent;
  const neu = toZ2 ? toEasy(content, o.pace, wanted) : fitMinutes(content, wanted, o.rules, o.pace).workout;
  return Math.round(workoutTotals(neu, o.pace).seconds / 60) >= Math.round(before) && !toZ2 ? null : neu;
}

export function reduceWeek(o: ReduceInput): Reduction {
  const changes = o.week.editable.flatMap((old): WorkoutUpdate[] => {
    const neu = reduceSession(old, o);
    return neu ? [{ old, neu: { ...neu, needs_review: old.needs_review }, before: Math.round(minutesOf(old, o.pace)), after: Math.round(workoutTotals(neu, o.pace).seconds / 60) }] : [];
  });
  const byId = new Map(changes.map((c) => [c.old.id, c.after]));
  const now = (w: WeekWorkout) => byId.get(w.id) ?? minutesOf(w, o.pace);
  const sum = (f: (w: WeekWorkout) => number) => Math.round(o.week.editable.reduce((t, w) => t + f(w), 0));
  return {
    changes, before: sum((w) => minutesOf(w, o.pace)), after: sum(now),
    meta: o.week.meta && changes.length ? reducedMeta(o, changes, now) : null,
    warnings: longRuns(o, now)
  };
}

/** Settimana del piano segnata ridotta: minuti nuovi, e in `full` quelli di prima. */
function reducedMeta(o: ReduceInput, changes: WorkoutUpdate[], now: (w: WeekWorkout) => number): StoredWeekMeta {
  const meta = o.week.meta!;
  const minutes: Record<string, StoredMinutes> = { ...meta.minutes };
  for (const d of new Set(changes.map((c) => c.old.discipline))) {
    const mine = o.week.active.filter((w) => w.discipline === d);
    const planned = mine.map((w) => minutesOf(w, o.pace));
    const was = minutes[d] ?? { total: r5(planned.reduce((t, m) => t + m, 0)), long: hasLong(d as Discipline) ? r5(Math.max(...planned)) : null };
    const cut = changes.filter((c) => c.old.discipline === d).reduce((t, c) => t + c.before - c.after, 0);
    minutes[d] = {
      total: Math.max(0, r5(was.total - cut)), long: was.long === null ? null : Math.min(was.long, r5(Math.max(...mine.map(now)))),
      kind: "ridotta", full: was.full ?? { total: was.total, long: was.long, ...(was.kind ? { kind: was.kind } : {}) },
      ...(was.lost ? { lost: was.lost } : {}), ...(was.level ? { level: was.level } : {})
    };
  }
  return { ...meta, minutes, reduced: { on: o.today, kept_quality: o.keepQuality } };
}

/** Corse dopo la settimana che, riducendo, superano il 110% della piu' lunga dei 30 giorni prima. Solo un avviso. */
function longRuns(o: ReduceInput, now: (w: WeekWorkout) => number): string[] {
  const runs = o.workouts.filter((w) => w.discipline === "running" && isActive(w) && (w.completed_at || w.planned_date >= o.today));
  const over = (x: WeekWorkout, minutes: (w: WeekWorkout) => number) => {
    const longest = Math.max(0, ...runs.filter((r) => r.planned_date < x.planned_date && daysBetween(r.planned_date, x.planned_date) <= CAP_DAYS).map((r) => (r.completed_at ? r.activity_minutes ?? minutesOf(r, o.pace) : minutes(r))));
    return longest > 0 && minutesOf(x, o.pace) > longest * RUN_CAP + 0.5 ? longest : null;
  };
  return runs.filter((x) => x.planned_date > o.week.end).flatMap((x) => {
    const longest = over(x, now);
    if (longest === null || over(x, (w) => minutesOf(w, o.pace)) !== null) return [];
    return [`«${x.title}» del ${formatDate(x.planned_date, false)}: ${Math.round(minutesOf(x, o.pace))}', oltre il 110% della corsa più lunga dei 30 giorni prima (${Math.round(longest)}').`];
  });
}

export function reducePayload(athleteId: string, r: Reduction, planId: string | null): UpdatePayload {
  return { ...buildUpdatePayload(athleteId, "minutes", null, r.changes, r.meta && planId ? [{ plan_id: planId, meta: r.meta }] : []), note: REDUCED_NOTE };
}

// ---------- «Torna com'era» (ADR 0097) ----------

/** Nota con cui la cronologia ricorda una riduzione: da li' si ritrova com'era ogni seduta. */
export const REDUCED_NOTE = "Settimana ridotta";
export interface ReduceEvent { workout_id: string; revision: number; before: Partial<WorkoutContent> | null }

export interface Restoration {
  /** `old`: com'e' adesso; `neu`: com'era prima di «Riduci». */
  changes: WorkoutUpdate[];
  /** Cambiate dopo la riduzione, o in un giorno in cui adesso non si allena: restano. */
  kept: WeekWorkout[];
  meta: StoredWeekMeta | null;
}
/** Rimette solo le sedute rimaste come le aveva lasciate «Riduci», mai quelle svolte. I minuti si sommano dalle sedute. */
export function restoreWeek(o: { week: ReturnType<typeof weekAhead>; events: ReduceEvent[]; off: TimeOff; pace?: PaceContext | null }): Restoration {
  const last = new Map<string, ReduceEvent>();
  for (const e of o.events) if (e.before && e.revision >= (last.get(e.workout_id)?.revision ?? 0)) last.set(e.workout_id, e);
  const reduced = o.week.active.filter((w) => w.planned_date >= o.week.from && !w.completed_at && last.has(w.id));
  const same = (w: WeekWorkout) => canEdit(w) && last.get(w.id)!.revision === w.revision && !isAway(o.off, w.planned_date, w.discipline);
  const changes = reduced.filter(same).map((old): WorkoutUpdate => {
    const neu = { ...contentOf(old), ...last.get(old.id)!.before, planned_date: old.planned_date, discipline: old.discipline } as WorkoutContent;
    return { old, neu: { ...neu, needs_review: old.needs_review }, before: Math.round(minutesOf(old, o.pace)), after: Math.round(workoutTotals(neu, o.pace).seconds / 60) };
  });
  const kept = reduced.filter((w) => !same(w));
  const meta = o.week.meta;
  if (!meta || !changes.length) return { changes, kept, meta: null };
  const minutes: Record<string, StoredMinutes> = { ...meta.minutes };
  for (const [d, m] of Object.entries(minutes)) {
    if (m.kind !== "ridotta" || !m.full) continue;
    const mine = changes.filter((c) => c.old.discipline === d);
    const total = m.total + mine.reduce((t, c) => t + c.after - c.before, 0);
    // Con una gara C i minuti pieni restano quelli di prima ancora.
    const raceWeek = total < m.full.total && !kept.some((w) => w.discipline === d);
    minutes[d] = {
      total, long: m.long === null ? null : Math.max(m.long, ...mine.map((c) => r5(c.after))), kind: m.full.kind ?? "carico",
      ...(raceWeek ? { full: { total: m.full.total, long: m.full.long } } : {}), ...(m.lost ? { lost: m.lost } : {}), ...(m.level ? { level: m.level } : {})
    };
  }
  const { reduced: _reduced, ...rest } = meta;
  return { changes, kept, meta: { ...rest, ...(meta.minutes ? { minutes } : {}) } };
}
export const restorePayload = (athleteId: string, r: Restoration, planId: string | null): UpdatePayload =>
  ({ ...buildUpdatePayload(athleteId, "minutes", null, r.changes, r.meta && planId ? [{ plan_id: planId, meta: r.meta }] : []), note: "Tornata com'era" });

// ---------- Frase per l'atleta ----------

/** Frase fissa aggiunta al messaggio: dice che cosa cambia, non perche'. */
export const reducedNote = (keptQuality: boolean) => keptQuality
  ? "Questa settimana le sedute sono un po' più corte, ma le parti intense restano: segui quelle aggiornate sul calendario."
  : "Questa settimana è più leggera: le sedute sono più corte e tutte facili. Segui quelle aggiornate sul calendario.";
const NOTES = [reducedNote(true), reducedNote(false)];

export const withoutNote = (text: string) => NOTES.reduce((t, n) => t.replace(`${n}\n\n`, "").replace(`\n\n${n}`, ""), text);
/** Il messaggio dice che la settimana e' ridotta. */
export const saysReduced = (text: string) => NOTES.some((n) => text.includes(n));
/** Il messaggio con la frase prima della firma, una volta sola. */
export function withNote(text: string, keptQuality: boolean): string {
  const clean = withoutNote(text).trimEnd();
  const note = reducedNote(keptQuality);
  const lines = clean.split("\n");
  if (lines.at(-1)?.trim() !== "Coach") return clean ? `${clean}\n\n${note}` : note;
  const body = lines.slice(0, -1).join("\n").trimEnd();
  return `${body ? `${body}\n\n` : ""}${note}\n\nCoach`;
}
