// Riepilogo e invio della nuova interfaccia (ADR 0092): legge il calendario dell'atleta, prepara l'elenco, e alla
// conferma rilegge tutto. Se qualcosa e' cambiato non parte nulla. Poi approva le bozze in elenco e invia una seduta
// alla volta. Le regole sono in domain/sendReview.ts.
import { computed, reactive } from "vue";
import type { RemoteSnapshot } from "@shared/workouts/sync.ts";
import { buildReview, inOrder, reviewSignature, reviewWeeks, type Choice, type Review, type ReviewDecision, type ReviewRow } from "../domain/sendReview";
import { eventOf } from "../domain/sendPlan";
import { applyOperation, finishSend, previewWeek, type ApplyOp } from "../services/intervalsSync";
import { useWorkoutsStore } from "../stores/workouts";
import { todayISO } from "../constants";

/** Dopo questi errori di fila ci si ferma: Intervals.icu non risponde, e ogni tentativo puo' durare decine di secondi. */
const MAX_FAILURES = 3;

export interface ReviewRequest { athleteId: string; from: string; to: string; only?: string[]; exact?: boolean }
export interface RowOutcome { state: "run" | "ok" | "ko"; error?: string; warning?: string | null }
type Step = Pick<ReviewRow, "workoutId" | "kind" | "op" | "after" | "approve"> & { moveTo?: string; cancel?: boolean };

const EMPTY: Review = { rows: [], decisions: [], holds: [], same: [] };

export function useSendReview() {
  const store = useWorkoutsStore();
  const state = reactive({
    phase: "idle" as "idle" | "reading" | "error" | "review" | "checking" | "sending" | "done",
    review: EMPTY as Review,
    choices: {} as Record<string, Choice | undefined>,
    /** Fra la lettura e la conferma qualcosa e' cambiato: non e' partito nulla. */
    recheck: false,
    outcomes: {} as Record<string, RowOutcome>,
    total: 0,
    /** Motivo per cui non si e' potuto leggere, o per cui l'invio si e' fermato. */
    message: ""
  });
  let request: ReviewRequest | null = null;
  /** Un invio alla volta per atleta (ADR 0090): lo stesso anche quando si riprova. */
  const sendId = crypto.randomUUID();
  /** Mentre controlla o invia la finestra non si chiude. */
  const busy = computed(() => state.phase === "checking" || state.phase === "sending");
  const done = computed(() => Object.values(state.outcomes).filter((o) => o.state === "ok").length);
  const failed = computed(() => Object.keys(state.outcomes).filter((id) => state.outcomes[id].state === "ko"));
  const revisionOf = (id: string) => store.byId(id)?.revision;
  /** Versione di ogni seduta confermata dal coach: «Riprova» manda solo quelle. */
  let confirmed: Record<string, number | undefined> = {};

  async function read(): Promise<Review | null> {
    const r = request!;
    const remote: RemoteSnapshot = { events: [], missingIds: [] };
    let blockReason: string | null = null;
    let sweetSpotReason: string | null = null;
    const fail = (message: string) => { state.message = message; state.phase = "error"; return null; };
    for (const week of reviewWeeks({ workouts: store.workouts, rows: store.syncRows, ...r })) {
      const res = await previewWeek(r.athleteId, week);
      if (!res.ok) return fail(res.error);
      blockReason ??= res.data.blocked ?? null;
      sweetSpotReason ??= res.data.blocked_sweet_spot ?? null;
      remote.events.push(...res.data.remote.events);
      remote.missingIds.push(...res.data.remote.missingIds);
    }
    await store.reload(); // la lettura puo' aver registrato sedute svolte
    if (store.loadError) return fail(store.loadError);
    const near = store.workouts.filter((w) => eventOf(store.syncRows[w.id], remote) || remote.missingIds.includes(store.syncRows[w.id]?.remote_event_id ?? -1));
    // Senza cronologia il riepilogo resta valido: manca solo il «prima».
    const sent = (await store.sentVersions(near.map((w) => w.id))) ?? {};
    return buildReview({ workouts: store.workouts, rows: store.syncRows, remote, sent, blockReason, sweetSpotReason, from: r.from, to: r.to, today: todayISO(), only: r.only, exact: r.exact });
  }

  async function open(r: ReviewRequest) {
    request = r;
    Object.assign(state, { phase: "reading", review: EMPTY, choices: {}, recheck: false, outcomes: {}, total: 0, message: "" });
    const review = await read();
    if (review) Object.assign(state, { review, phase: "review" });
  }

  const OPS: Record<ReviewDecision["kind"], ApplyOp> = { changed: "overwrite", missing: "recreate", removal: "delete", leftover: "delete", waiting: "delete" };
  /** Le scelte del coach diventano operazioni; senza scelta, o con «Lascia la sua», la seduta resta com'e'. */
  function chosen(d: ReviewDecision): Step | null {
    const c = state.choices[d.workoutId];
    if (!c || c === "leave") return null;
    const step: Step = { workoutId: d.workoutId, kind: "changed", op: OPS[d.kind], after: null, approve: d.approve };
    if (c === "remove") return { ...step, kind: "removed", op: "delete", approve: false, cancel: d.kind === "missing" };
    return c === "day" ? { ...step, moveTo: d.eventDate! } : step;
  }
  const steps = computed<Step[]>(() => inOrder([...state.review.rows, ...state.review.decisions.map(chosen).filter((s): s is Step => !!s)], (id) => store.byId(id)?.planned_date ?? ""));

  async function confirm() {
    if (state.phase !== "review" || !steps.value.length) return;
    state.phase = "checking";
    const before = reviewSignature(state.review, revisionOf);
    const review = await read();
    if (!review) return;
    if (reviewSignature(review, revisionOf) !== before) {
      const same = new Set(review.decisions.filter((d) => state.review.decisions.some((x) => JSON.stringify(x) === JSON.stringify(d))).map((d) => d.workoutId));
      const choices = Object.fromEntries(Object.entries(state.choices).filter(([id]) => same.has(id)));
      Object.assign(state, { review, choices, recheck: true, phase: "review" });
      return;
    }
    state.review = review;
    await send(steps.value);
  }

  /** Cio' che va scritto in PCoach prima di inviare; un messaggio se non si e' potuto. */
  async function prepare(list: Step[]): Promise<string | null> {
    for (const s of list) {
      if (s.moveTo) {
        const moved = await store.update(s.workoutId, { planned_date: s.moveTo, slot: store.freeSlot(s.moveTo, s.workoutId) }, "Giorno scelto dall'atleta");
        if (!moved.ok) return moved.message;
      }
      if (s.cancel) {
        const gone = await store.cancel(s.workoutId, "Tolta dall'atleta dal calendario");
        if (!gone.ok) return gone.message;
      }
    }
    const approved = await store.approve(list.filter((s) => s.approve).map((s) => s.workoutId));
    return approved.ok ? null : approved.message;
  }

  async function send(list: Step[]) {
    Object.assign(state, { phase: "sending", recheck: false, outcomes: {}, total: list.length, message: "" });
    const problem = await prepare(list);
    if (problem) {
      // Non e' partito nulla: si torna all'elenco, riletto.
      const review = await read();
      if (review) Object.assign(state, { review, choices: {}, phase: "review", message: problem });
      return;
    }
    confirmed = Object.fromEntries(list.map((s) => [s.workoutId, revisionOf(s.workoutId)]));
    let inARow = 0;
    let stopped = "";
    for (const s of list) {
      if (stopped) { state.outcomes[s.workoutId] = { state: "ko" }; continue; }
      if (s.after && state.outcomes[s.after]?.state === "ko") { state.outcomes[s.workoutId] = { state: "ko", error: "Resta la vecchia: la nuova non è partita." }; continue; }
      const w = store.byId(s.workoutId);
      if (!w) { state.outcomes[s.workoutId] = { state: "ko", error: "Seduta non trovata." }; continue; }
      state.outcomes[w.id] = { state: "run" };
      const res = await applyOperation(w.athlete_id, w.id, s.op, w.revision, sendId);
      state.outcomes[w.id] = res.ok ? { state: "ok", warning: res.data.warning } : { state: "ko", error: res.code === "busy" ? undefined : res.error };
      if (!res.ok && res.code === "busy") { stopped = res.error; continue; }
      // Una seduta cambiata nel frattempo non e' un guasto di Intervals.icu.
      if (!res.ok && (res.code === "changed" || res.code === "stale")) continue;
      inARow = res.ok ? 0 : inARow + 1;
      if (inARow === MAX_FAILURES) stopped = `Mi sono fermato dopo ${MAX_FAILURES} errori di fila: Intervals.icu non accetta gli invii in questo momento.`;
    }
    await finishSend(request!.athleteId, sendId);
    await store.reload();
    Object.assign(state, { message: stopped, phase: "done" });
  }

  /** Riparte solo cio' che non e' partito, com'era confermato. Se e' cambiato o c'e' da decidere, si torna all'elenco. */
  async function retry() {
    const ids = failed.value;
    if (state.phase !== "done" || !ids.length) return;
    request = { ...request!, only: ids, exact: true };
    state.phase = "checking";
    const review = await read();
    if (!review) return;
    Object.assign(state, { review, choices: {} });
    const changed = review.rows.some((r) => !(r.workoutId in confirmed) || confirmed[r.workoutId] !== revisionOf(r.workoutId));
    if (changed || review.decisions.length || !review.rows.length) Object.assign(state, { phase: "review", outcomes: {}, message: "", recheck: changed });
    else await send(steps.value);
  }

  const reopen = () => (request ? open(request) : Promise.resolve());
  return { state, steps, busy, done, failed, open, reopen, confirm, retry };
}
export type SendReview = ReturnType<typeof useSendReview>;
