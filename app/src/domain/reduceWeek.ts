// «Riduci la settimana» (ADR 0083): dal feedback, le sedute da oggi a domenica calano della quota di una settimana
// ridotta (Impostazioni). La qualita' diventa facile, salvo «Tieni la qualita'». Si cambiano le stesse sedute, come in
// «Ripianifica» › «Solo i minuti». Funzioni pure.
import { addDaysISO, daysBetween } from "@shared/workouts/calendar.ts";
import { weekPlanOf, type PlanWithWeeks, type StoredMinutes, type StoredWeekMeta } from "@shared/workouts/planWeek.ts";
import { workoutTotals, type Discipline } from "@shared/workouts/structure.ts";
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
const LIGHT = ["scarico", "raccordo", "tapering", "gara"];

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

export function reduceWeek(o: ReduceInput): Reduction {
  const k = 1 - o.rules.light_pct / 100;
  const changes = o.week.editable.flatMap((old): WorkoutUpdate[] => {
    const before = minutesOf(old, o.pace);
    const toZ2 = isQuality(old) && !o.keepQuality;
    // Chi e' gia' a 20' resta com'e', ma la qualita' diventa facile lo stesso.
    const wanted = before <= EASY_MIN ? Math.round(before) : Math.max(EASY_MIN, r5(before * k));
    if (!old.structure?.steps.length || (before <= wanted + 0.5 && !toZ2)) return [];
    const { planned_date, discipline, title, objective, notes_for_athlete, duration_min, structure, primary_target } = JSON.parse(JSON.stringify(old)) as WeekWorkout;
    const content = { planned_date, discipline, title, objective, notes_for_athlete, duration_min, structure, primary_target };
    const neu = toZ2 ? toEasy(content, o.pace, wanted) : fitMinutes(content, wanted, o.rules, o.pace).workout;
    const after = Math.round(workoutTotals(neu, o.pace).seconds / 60);
    if (after >= Math.round(before) && !toZ2) return [];
    return [{ old, neu: { ...neu, needs_review: old.needs_review }, before: Math.round(before), after }];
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
      kind: "ridotta", full: was.full ?? { total: was.total, long: was.long }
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
  return { ...buildUpdatePayload(athleteId, "minutes", null, r.changes, r.meta && planId ? [{ plan_id: planId, meta: r.meta }] : []), note: "Settimana ridotta" };
}

// ---------- Frase per l'atleta ----------

/** Frase fissa aggiunta al messaggio: dice che cosa cambia, non perche'. */
export const reducedNote = (keptQuality: boolean) => keptQuality
  ? "Questa settimana le sedute sono un po' più corte, ma le parti intense restano: segui quelle aggiornate sul calendario."
  : "Questa settimana è più leggera: le sedute sono più corte e tutte facili. Segui quelle aggiornate sul calendario.";
const NOTES = [reducedNote(true), reducedNote(false)];

export const withoutNote = (text: string) => NOTES.reduce((t, n) => t.replace(`${n}\n\n`, "").replace(`\n\n${n}`, ""), text);
/** Il messaggio con la frase prima della firma, una volta sola. */
export function withNote(text: string, keptQuality: boolean): string {
  const clean = withoutNote(text).trimEnd();
  const note = reducedNote(keptQuality);
  const lines = clean.split("\n");
  if (lines.at(-1)?.trim() !== "Coach") return clean ? `${clean}\n\n${note}` : note;
  const body = lines.slice(0, -1).join("\n").trimEnd();
  return `${body ? `${body}\n\n` : ""}${note}\n\nCoach`;
}
