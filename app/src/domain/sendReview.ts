// Riepilogo prima di ogni invio (ADR 0092): bozze, modifiche e sedute tolte in un elenco solo, con cio' che resta da
// decidere e cio' che non parte. Il coach conferma l'elenco, e parte solo quello. Funzioni pure.
import { changedRemotely, classifySyncOp, localSyncState, type RemoteSnapshot, type SyncOp } from "@shared/workouts/sync.ts";
import { buildIntervalsEvent, remoteEventHash } from "@shared/workouts/intervals.ts";
import { alignedAfter, blockOf, fixesFor, type Alignment, type IcuDiff } from "@shared/workouts/icuDiff.ts";
import { contentOf, type WorkoutContent } from "@shared/workouts/structure.ts";
import { weekStartISO } from "@shared/workouts/calendar.ts";
import type { ApplyOp } from "../services/intervalsSync";
import { eventOf, heirOf, isApprovable, waitsFor, weeksBetween, type Rows, type SendableWorkout } from "./sendPlan";

export interface ReviewRow {
  workoutId: string;
  kind: "new" | "changed" | "removed";
  op: ApplyOp;
  /** Bozza: la conferma la approva. */
  approve: boolean;
  /** Come l'atleta ce l'ha adesso; null se non ce l'ha, o se quella versione non si e' trovata. */
  before: WorkoutContent | null;
  /** Rimozione: la sostituta che deve arrivare prima. */
  after: string | null;
  /** Perche' parte di nuovo: l'invio prima non e' riuscito, non ha avuto risposta, o PCoach oggi la scrive in un altro modo. */
  why: "retry" | "uncertain" | "format" | null;
}
/** «pcoach»: vale quella di PCoach. «day»: vale il giorno dell'atleta. «leave»: resta la sua. «remove»: si toglie. */
export type Choice = "pcoach" | "day" | "leave" | "remove";
export interface ReviewDecision {
  workoutId: string;
  /**
   * L'atleta l'ha cambiata, l'ha tolta, o ha cambiato quella che il coach toglie; gia' svolta ma ancora da fare sul
   * calendario; sostituita da una che non parte ancora.
   */
  kind: "changed" | "missing" | "removal" | "leftover" | "waiting";
  choices: Choice[];
  /** Giorno in cui sta sul calendario dell'atleta. */
  eventDate: string | null;
  /** Impronta dell'evento letto: se l'atleta lo cambia ancora prima della conferma, si ricontrolla. */
  eventHash: string | null;
  /** L'atleta ha spostato solo il giorno. */
  onlyDay: boolean;
  approve: boolean;
}
export interface ReviewHold {
  workoutId: string;
  reason: "review" | "invalid" | "blocked" | "past";
  detail: string;
}
export interface Review {
  rows: ReviewRow[]; decisions: ReviewDecision[]; holds: ReviewHold[];
  /** Gia' sul calendario, uguali. */
  same: string[];
  /** Valori da aggiornare su Intervals.icu perche' partano anche le sedute ferme per quelli (ADR 0096). */
  fixes: IcuDiff[];
}

export interface ReviewInput {
  /** Tutte le sedute conosciute: servono anche le sostitute di altre settimane. */
  workouts: SendableWorkout[];
  rows: Rows;
  remote: RemoteSnapshot;
  /** Versione inviata di ogni seduta, dalla cronologia. */
  sent: Record<string, WorkoutContent | undefined>;
  /** Zone e soglie rispetto a Intervals.icu; null quando non si sono ancora lette. */
  alignment: Alignment | null;
  from: string;
  to: string;
  today: string;
  /** Solo queste sedute («Invia solo questa»), in qualunque settimana, con cio' che sostituiscono. Senza, tutto il periodo. */
  only?: string[];
  /** «Riprova»: proprio quelle di `only`, senza aggiungerne. */
  exact?: boolean;
}
type Scope = Pick<ReviewInput, "workouts" | "rows" | "from" | "to" | "only" | "exact">;

/** Le sedute di cui si occupa il riepilogo: quelle chieste o del periodo, e quelle che sostituiscono, dovunque siano. */
function scopeOf({ workouts, rows, from, to, only, exact }: Scope): { asked: SendableWorkout[]; replaced: SendableWorkout[] } {
  const inside = (d: string | null | undefined) => !!d && d >= from && d <= to;
  const asked = workouts.filter((w) => (only ? only.includes(w.id) : inside(w.planned_date) || (rows[w.id]?.remote_event_id != null && inside(rows[w.id]!.synced_date))));
  if (exact) return { asked, replaced: [] };
  const byId = new Map(workouts.map((w) => [w.id, w]));
  const ids = new Set(asked.map((w) => w.id));
  const replaced = workouts.filter((w) => !ids.has(w.id) && w.status === "superseded" && !!rows[w.id]?.pending_delete && ids.has(heirOf(w, (id) => byId.get(id))?.id ?? ""));
  return { asked, replaced };
}
/** Settimane del calendario da leggere, con quella in cui la seduta e' adesso e quella in cui era all'ultimo invio. */
export function reviewWeeks(i: Scope): string[] {
  const { asked, replaced } = scopeOf(i);
  const days = [...(i.only ? asked : []), ...replaced].flatMap((w) => [w.planned_date, i.rows[w.id]?.synced_date]).filter((d): d is string => !!d);
  return [...new Set([...(i.only ? [] : weeksBetween(i.from, i.to)), ...days.map(weekStartISO)])].sort();
}

/** L'atleta ha cambiato solo il giorno: con quel giorno, la versione inviata ha la stessa impronta dell'evento. */
export function movedOnly(id: string, sent: WorkoutContent | undefined, sentHash: string | null | undefined, event: { hash?: string | null; date?: string | null } | undefined): boolean {
  if (!sent || !sentHash || !event?.hash || !event.date) return false;
  const on = (day: string) => remoteEventHash({ ...buildIntervalsEvent(id, sent), start_date_local: day });
  // Se Intervals.icu ha riscritto il testo, il confronto non dice nulla: meglio non affermarlo.
  return on(sent.planned_date) === sentHash && event.date !== sent.planned_date && on(event.date) === event.hash;
}

export function buildReview(i: ReviewInput): Review {
  const byId = new Map(i.workouts.map((w) => [w.id, w]));
  const out: Review = { rows: [], decisions: [], holds: [], same: [], fixes: [] };
  const removals: SendableWorkout[] = [];
  const hold = (w: SendableWorkout, reason: ReviewHold["reason"], detail = "") => out.holds.push({ workoutId: w.id, reason, detail });

  const decide = (w: SendableWorkout, kind: ReviewDecision["kind"], choices: Choice[]) => {
    const row = i.rows[w.id];
    const event = eventOf(row, i.remote);
    out.decisions.push({
      workoutId: w.id, kind, choices, eventDate: event?.date ?? null, eventHash: event?.hash ?? null, onlyDay: movedOnly(w.id, i.sent[w.id], row?.remote_hash, event), approve: w.status === "draft"
    });
  };

  const { asked, replaced } = scopeOf(i);
  for (const w of [...asked, ...replaced]) {
    const row = i.rows[w.id];
    const event = eventOf(row, i.remote);
    // Le bozze gia' passate restano fuori: non si approva cio' che non si puo' piu' fare.
    if (w.status === "draft" && w.planned_date < i.today) continue;
    if (w.status === "draft" && !isApprovable(w)) { hold(w, w.needs_review ? "review" : "invalid", w.needs_review ?? ""); continue; }
    const approve = w.status === "draft";
    const op: SyncOp | null = classifySyncOp(approve ? { ...w, status: "approved" } : w, row, i.remote, i.alignment, i.today);
    if (!op) continue;
    if (op.kind === "same") {
      if (row?.remote_event_id != null && row.state !== "unlinked" && !w.completed_at) out.same.push(w.id);
      continue;
    }
    if (op.kind === "skip_past") {
      hold(w, "past");
    } else if (op.kind === "blocked") {
      const stopped = !w.needs_review && op.detail === blockOf(w, i.alignment);
      hold(w, w.needs_review ? "review" : stopped ? "blocked" : "invalid", op.detail);
      if (stopped) out.fixes.push(...fixesFor(w, i.alignment).filter((d) => !out.fixes.includes(d)));
    } else if (op.kind === "delete") {
      if (w.status === "approved") decide(w, "leftover", ["remove", "leave"]);
      else if (row && i.remote.missingIds.includes(row.remote_event_id!)) out.rows.push({ workoutId: w.id, kind: "removed", op: "delete", approve: false, before: null, after: null, why: null });
      else if (changedRemotely(row, event)) decide(w, "removal", ["remove", "leave"]);
      else removals.push(w);
    } else if (op.kind === "conflict") {
      const movable = !!event?.date && event.date !== row?.synced_date && event.date >= i.today;
      decide(w, "changed", movable ? ["pcoach", "day", "leave"] : ["pcoach", "leave"]);
    } else if (op.kind === "remote_missing") decide(w, "missing", ["pcoach", "remove"]);
    else out.rows.push({ workoutId: w.id, kind: op.kind === "create" ? "new" : "changed", op: op.kind as ApplyOp, approve, before: op.kind === "update" ? i.sent[w.id] ?? null : null, after: null, why: op.detail === "retry" || op.detail === "uncertain" || op.detail === "format" ? op.detail : null });
  }

  const going = new Set(out.rows.filter((r) => r.kind !== "removed").map((r) => r.workoutId));
  for (const w of removals) {
    const after = waitsFor(w, (id) => byId.get(id), i.rows, i.remote.missingIds);
    // Senza una scelta la vecchia resta: l'atleta non rimane mai senza seduta per caso.
    if (after && !going.has(after)) decide(w, "waiting", ["remove", "leave"]);
    else out.rows.push({ workoutId: w.id, kind: "removed", op: "delete", approve: false, before: i.sent[w.id] ?? contentOf(w), after, why: null });
  }
  out.rows = inOrder(out.rows, (id) => byId.get(id)!.planned_date);
  const byDay = (a: { workoutId: string }, b: { workoutId: string }) => byId.get(a.workoutId)!.planned_date.localeCompare(byId.get(b.workoutId)!.planned_date);
  out.decisions.sort(byDay);
  out.holds.sort(byDay);
  out.same.sort((a, b) => byDay({ workoutId: a }, { workoutId: b }));
  return out;
}

/** L'elenco con Intervals.icu aggiornato: comprende anche le sedute ferme per i valori di `fixes`. Null se non serve aggiornare. */
export function reviewAfterFixes(i: ReviewInput, review: Review): Review | null {
  return review.fixes.length ? buildReview({ ...i, alignment: alignedAfter(i.alignment!, review.fixes) }) : null;
}

/** Ordine d'invio: le tolte senza sostituta, dal giorno piu' vicino; poi nuove e cambiate; per ultime le sostituite. */
export function inOrder<T extends Pick<ReviewRow, "workoutId" | "kind" | "after">>(rows: T[], dayOf: (id: string) => string): T[] {
  const rank = (r: T) => (r.kind !== "removed" ? 1 : r.after ? 2 : 0);
  return [...rows].sort((a, b) => rank(a) - rank(b) || dayOf(a.workoutId).localeCompare(dayOf(b.workoutId)));
}

/** Firma di cio' che il coach ha letto: se cambia prima della conferma, non parte nulla. */
export function reviewSignature(r: Review, revisionOf: (id: string) => number | undefined): string {
  return JSON.stringify([
    r.rows.map((x) => [x.workoutId, x.op, x.approve, revisionOf(x.workoutId)]),
    r.decisions.map((x) => [x.workoutId, x.kind, x.eventDate, x.eventHash, x.onlyDay, revisionOf(x.workoutId)]),
    r.fixes.map((x) => [x.discipline, x.value, x.pcoach, x.intervals])
  ]);
}

/**
 * Cio' che partirebbe adesso, senza aver riletto Intervals.icu: si suppone che il calendario sia come all'ultimo invio.
 * E' lo stesso calcolo del riepilogo, cosi' il numero sul pulsante e' il numero delle sue righe.
 * `missing`: le soglie che nella scheda mancano, che si sanno anche senza leggere niente.
 */
export function pendingReview(workouts: SendableWorkout[], rows: Rows, from: string, to: string, today: string, only?: string[], missing?: Pick<Alignment, "missing" | "missingHr">): Review {
  const events = Object.values(rows).filter((r) => r?.remote_event_id != null).map((r) => ({ id: r!.remote_event_id!, updated: r!.remote_updated, hash: r!.remote_hash ?? null, date: r!.synced_date }));
  return buildReview({ workouts, rows, remote: { events, missingIds: [] } as RemoteSnapshot, sent: {}, alignment: missing ? { read: true, diffs: [], ...missing } : null, from, to, today, only });
}

/**
 * Sedute con il giorno passato che l'atleta vede ancora piu' avanti (ADR 0090): si decide nel riepilogo. Le gia' svolte
 * no: se l'evento e' abbinato all'attivita' lo dice solo Intervals.icu, e le propone il riepilogo dopo averlo letto.
 */
export function toDecide(workouts: SendableWorkout[], rows: Rows, from: string, to: string, today: string): SendableWorkout[] {
  return scopeOf({ workouts, rows, from, to }).asked.filter((w) => w.status === "approved" && localSyncState(w, rows[w.id], today) === "pending_delete");
}

/** Testo del pulsante; null se non c'e' nulla da inviare. `others`: assenze e gare non ancora sul calendario (ADR 0097, 0099). */
export function sendLabel(rows: Pick<ReviewRow, "kind" | "approve">[], others = 0): string | null {
  const n = rows.length + others;
  if (!n) return null;
  const verb = rows.some((r) => r.approve) ? "Approva e invia" : "Invia";
  if (n === 1) return verb;
  // Con un'assenza o una gara non sono solo sedute.
  if (others) return `${verb} tutto`;
  return rows.some((r) => r.approve || r.kind === "new") ? `${verb} ${n} sedute` : `${verb} ${n} modifiche`;
}
