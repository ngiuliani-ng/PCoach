// Ritocchi del coach a una proposta di Claude, prima di applicarla (ADR 0094): giorno, durata, nota, oppure «tieni quella
// di ora». Si salvano con la proposta e si rifanno ogni volta dalla risposta di Claude, dopo il conto dei minuti: le
// altre sedute non cambiano. Una seduta si riconosce dal suo posto nella risposta. Funzioni pure.
import { weekStartISO } from "@shared/workouts/calendar.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import type { LoadRules } from "./loadRules";
import { MINUTES_STEP, nextMinutesStep, sessionMinutes, withMinutes } from "./sessionMinutes";
import type { NewWorkout } from "./workoutDraft";

export interface SessionEdit {
  date?: string;
  minutes?: number;
  notes?: string;
  /** Lasciata fuori: l'id della seduta che resta al suo posto, vuoto se non ce n'era una. */
  out?: string;
}
export interface ProposalEdits {
  /** Per posto nella risposta di Claude. */
  sessions: Record<number, SessionEdit>;
  /** Sedute che la proposta toglierebbe e il coach tiene. */
  stay: string[];
}
export const noEdits = (): ProposalEdits => ({ sessions: {}, stay: [] });
export const hasEdits = (e: ProposalEdits | null | undefined): boolean => !!e && (Object.keys(e.sessions).length > 0 || e.stay.length > 0);

/** Sedute in piano che restano per scelta del coach dopo aver letto la proposta. */
export const stayIds = (e: ProposalEdits): string[] => [...Object.values(e.sessions).flatMap((x) => (x.out ? [x.out] : [])), ...e.stay];

/** Cambia una voce; una voce senza piu' nulla sparisce, cosi' «com'era» e' davvero com'era. */
export function withEdit(e: ProposalEdits, index: number, patch: SessionEdit): ProposalEdits {
  const next = Object.fromEntries(Object.entries({ ...e.sessions[index], ...patch }).filter(([, v]) => v !== undefined)) as SessionEdit;
  const { [index]: _old, ...others } = e.sessions;
  return { ...e, sessions: Object.keys(next).length ? { ...others, [index]: next } : others };
}

export interface Edited {
  workouts: NewWorkout[];
  index: Map<NewWorkout, number>;
  /** Lunedi' delle settimane toccate: li' i minuti li ha decisi il coach, seduta per seduta. */
  weeks: Set<string>;
}

export function applyEdits(written: NewWorkout[], index: Map<NewWorkout, number>, edits: ProposalEdits, rules: LoadRules, pace?: PaceContext | null): Edited {
  const out: Edited = { workouts: [], index: new Map(), weeks: new Set() };
  for (const w of written) {
    const at = index.get(w)!;
    const e = edits.sessions[at];
    if (e && (e.date || e.minutes || e.out !== undefined)) for (const d of [w.planned_date, e.date]) if (d) out.weeks.add(weekStartISO(d));
    if (e?.out !== undefined) continue;
    const neu: NewWorkout = !e ? w : {
      ...(e.minutes ? withMinutes(w, e.minutes, rules, pace) : w),
      planned_date: e.date ?? w.planned_date, notes_for_athlete: e.notes ?? w.notes_for_athlete
    };
    out.workouts.push(neu);
    out.index.set(neu, at);
  }
  out.workouts.sort((a, b) => a.planned_date.localeCompare(b.planned_date));
  return out;
}

/** Minuti dopo un tocco su − o +, contati da come l'ha scritta Claude; `undefined`: di nuovo quella. null: pulsante spento. */
export function stepMinutes(written: NewWorkout, now: number | undefined, direction: 1 | -1, rules: LoadRules, pace?: PaceContext | null): { minutes: number | undefined } | null {
  const start = sessionMinutes(written, pace);
  const at = now === undefined ? 0 : Math.round((now - start) / MINUTES_STEP);
  const next = nextMinutesStep(written, at, direction, rules, pace);
  return next === null ? null : { minutes: next === 0 ? undefined : Math.round(start + next * MINUTES_STEP) };
}
