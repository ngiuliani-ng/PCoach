// «Applica e invia» (ADR 0082): che cosa parte verso Intervals.icu in un periodo, in quale ordine e che cosa resta
// fermo. Le operazioni le classifica _shared/workouts/sync.ts, come in «Sincronizza settimana»; qui ci sono le regole
// di un invio senza anteprima: una sostituita si toglie solo quando la sua sostituta e' sul calendario dell'atleta, e
// un evento cambiato a mano su Intervals.icu non si tocca. Funzioni pure, testate in sendPlan.test.ts.
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import { changedRemotely, classifyWeek, localSyncState, type RemoteSnapshot, type SyncableWorkout, type SyncOp, type SyncRow } from "@shared/workouts/sync.ts";
import type { Alignment } from "@shared/workouts/icuDiff.ts";
import { validateWorkout } from "@shared/workouts/structure.ts";

export type Rows = Record<string, SyncRow | undefined>;
export type Linked = { id: string; status: string; superseded_by: string | null };
export type SendableWorkout = SyncableWorkout & { superseded_by: string | null };

/** Perche' una seduta resta com'e'. */
export type HoldReason =
  | "draft" // bozza gia' in piano, mantenuta
  | "review" // da verificare: resta in bozza
  | "blocked" // approvata ma con dati non validi, o usa un valore diverso da Intervals.icu
  | "changed" // cambiata a mano su Intervals.icu
  | "missing" // tolta da Intervals.icu
  | "waiting" // sostituita, con la sostituta non ancora sul calendario
  | "leftover"; // gia' svolta o passata, ancora sul calendario in un giorno che deve venire: decide il coach (ADR 0090)

export interface SendHold { workoutId: string; reason: HoldReason; detail: string }
export interface SendStep {
  workoutId: string;
  op: "create" | "update" | "delete";
  /** Lunedi' della settimana in cui parte. */
  week: string;
  /** Per una rimozione: la sostituta che deve partire prima, in questo stesso invio. */
  after: string | null;
}

/** Lunedi' delle settimane di un periodo. */
export function weeksBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let w = weekStartISO(from); w <= to; w = addDaysISO(w, 7)) out.push(w);
  return out;
}

/** Bozza che si puo' approvare: niente da verificare e dati validi. */
export function isApprovable(w: SyncableWorkout): boolean {
  return w.status === "draft" && !w.needs_review && !Object.keys(validateWorkout(w)).length;
}

/**
 * Sostituta finale di una seduta, anche dopo piu' ripianificazioni. null: non ce n'e' (tolta, o sostituta annullata
 * o eliminata). undefined: la catena esce dalle sedute conosciute.
 */
export function heirOf<T extends Linked>(w: Linked, get: (id: string) => T | undefined): T | null | undefined {
  const seen = new Set([w.id]);
  let next = w.superseded_by;
  while (next && !seen.has(next)) {
    seen.add(next);
    const h = get(next);
    if (!h) return undefined;
    if (h.status === "cancelled") return null;
    if (h.status !== "superseded") return h;
    next = h.superseded_by;
  }
  return null;
}

/** Sostituta che non e' ancora sul calendario dell'atleta (id), oppure null se la rimozione non aspetta nulla. */
export function waitsFor(w: Linked, get: (id: string) => Linked | undefined, rows: Rows, missingIds: number[] = []): string | null {
  if (w.status !== "superseded") return null;
  const heir = heirOf(w, get);
  if (heir === null) return null;
  if (heir === undefined) return w.superseded_by;
  const id = rows[heir.id]?.remote_event_id;
  return id != null && !missingIds.includes(id) ? null : heir.id;
}

/** Evento di una seduta fra quelli letti. */
export const eventOf = (row: SyncRow | undefined, remote: RemoteSnapshot) => remote.events.find((e) => e.id === row?.remote_event_id);

export interface SendInput {
  workouts: SendableWorkout[];
  rows: Rows;
  remote: RemoteSnapshot;
  /** Zone e soglie rispetto a Intervals.icu: un valore diverso ferma le sedute che lo usano (ADR 0096). */
  alignment: Alignment | null;
  from: string;
  to: string;
  today: string;
  /** Sostituite che il coach toglie subito, anche se la sostituta non parte (ADR 0094). */
  removeNow?: string[];
}

/** Operazioni del periodo, settimana per settimana e con le rimozioni in fondo, e sedute che restano ferme. */
export function buildSend(i: SendInput): { steps: SendStep[]; holds: SendHold[] } {
  const inside = (d: string | null | undefined): d is string => !!d && d >= i.from && d <= i.to;
  const byId = new Map(i.workouts.map((w) => [w.id, w]));
  const scope = i.workouts.filter((w) => {
    const row = i.rows[w.id];
    return inside(w.planned_date) || (row?.remote_event_id != null && inside(row.synced_date));
  });
  const weekOf = (w: SendableWorkout) => weekStartISO(inside(w.planned_date) ? w.planned_date : i.rows[w.id]!.synced_date!);
  const steps: SendStep[] = [];
  const holds: SendHold[] = [];
  const hold = (op: SyncOp, reason: HoldReason, detail = "") => holds.push({ workoutId: op.workoutId, reason, detail });
  const removals: SyncOp[] = [];
  for (const op of classifyWeek(scope, i.rows, i.remote, i.alignment, i.today)) {
    const w = byId.get(op.workoutId)!;
    if (op.kind === "create" || op.kind === "update") steps.push({ workoutId: w.id, op: op.kind, week: weekOf(w), after: null });
    else if (op.kind === "delete" && w.status === "approved") hold(op, "leftover");
    else if (op.kind === "delete") removals.push(op);
    else if (op.kind === "conflict") hold(op, "changed");
    else if (op.kind === "remote_missing") hold(op, "missing");
    else if (op.kind === "skip_draft") hold(op, w.needs_review ? "review" : "draft", w.needs_review ?? "");
    else if (op.kind === "blocked") hold(op, "blocked", op.detail);
  }
  const sent = new Map(steps.map((s) => [s.workoutId, s]));
  for (const op of removals) {
    const w = byId.get(op.workoutId)!;
    if (changedRemotely(i.rows[w.id], eventOf(i.rows[w.id], i.remote))) { hold(op, "changed"); continue; }
    const after = i.removeNow?.includes(w.id) ? null : waitsFor(w, (id) => byId.get(id), i.rows, i.remote.missingIds);
    const first = after ? sent.get(after) : undefined;
    if (after && !first) { hold(op, "waiting"); continue; }
    // Con la sostituta spostata in una settimana dopo, la rimozione parte con quella.
    const own = weekOf(w);
    steps.push({ workoutId: w.id, op: "delete", week: first && first.week > own ? first.week : own, after });
  }
  const date = (s: SendStep) => byId.get(s.workoutId)!.planned_date;
  steps.sort((a, b) => a.week.localeCompare(b.week) || Number(a.op === "delete") - Number(b.op === "delete") || date(a).localeCompare(date(b)));
  return { steps, holds };
}

/** Cio' che manca su Intervals.icu: sedute approvate mai inviate o da aggiornare, e rimozioni che possono gia' partire. */
export function unsentOf<T extends SendableWorkout>(workouts: T[], links: Linked[], rows: Rows, from: string, to: string): { create: T[]; update: T[]; remove: string[] } {
  const byId = new Map<string, Linked>([...links, ...workouts].map((w) => [w.id, w]));
  const out = { create: [] as T[], update: [] as T[], remove: [] as string[] };
  for (const w of workouts) {
    if (w.status !== "approved" || w.completed_at || w.needs_review || w.planned_date < from || w.planned_date > to) continue;
    const s = localSyncState(w, rows[w.id]);
    if (s === "none") out.create.push(w);
    else if (s === "outdated") out.update.push(w);
  }
  for (const l of links) {
    const row = rows[l.id];
    if (!row?.pending_delete || !row.synced_date || row.synced_date < from || row.synced_date > to) continue;
    if (!waitsFor(l, (id) => byId.get(id), rows)) out.remove.push(l.id);
  }
  return out;
}
