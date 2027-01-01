// Riepilogo prima dell'invio, e invio (ADR 0092): legge il calendario dell'atleta, prepara l'elenco, e alla
// conferma rilegge tutto. Se qualcosa e' cambiato non parte nulla. Poi approva le bozze in elenco e invia una seduta
// alla volta. Le regole sono in domain/sendReview.ts.
import { computed, reactive } from "vue";
import type { RemoteSnapshot } from "@shared/workouts/sync.ts";
import type { Alignment } from "@shared/workouts/icuDiff.ts";
import { buildReview, inOrder, reviewAfterFixes, reviewSignature, reviewWeeks, type Choice, type Review, type ReviewDecision, type ReviewRow } from "../domain/sendReview";
import { eventOf } from "../domain/sendPlan";
import { applyOperation, finishSend, previewWeek, settleSend, writeToIntervals, type ApplyOp } from "../services/intervalsSync";
import { absenceToSend, type AbsenceRow } from "@shared/workouts/absenceEvent.ts";
import { dueIn, type RaceTask } from "@shared/workouts/raceEvent.ts";
import { useAbsencesStore } from "../stores/absences";
import { useRacesStore } from "../stores/races";
import { useWorkoutsStore } from "../stores/workouts";
import { todayISO } from "../constants";

/** Dopo questi errori di fila ci si ferma: Intervals.icu non risponde, e ogni tentativo puo' durare decine di secondi. */
const MAX_FAILURES = 3;

export interface ReviewRequest { athleteId: string; from: string; to: string; only?: string[]; exact?: boolean;
  /** Il coach ha gia' confermato queste modifiche in un'altra finestra: se non c'e' altro da decidere, partono. */
  confirmed?: boolean;
  /** Solo queste gare, con le sedute di `only` (ADR 0099): il resto aspetta il suo riepilogo. */
  races?: string[] }
export interface RowOutcome { state: "run" | "ok" | "ko"; error?: string; warning?: string | null }
type Step = Pick<ReviewRow, "workoutId" | "kind" | "op" | "after" | "approve"> & { moveTo?: string; cancel?: boolean };

const EMPTY: Review = { rows: [], decisions: [], holds: [], same: [], fixes: [] };
/** Cio' che parte adesso, e cio' che partirebbe aggiornando Intervals.icu (null se non serve, ADR 0096). */
interface Reading { part: Review; all: Review | null }

export function useSendReview() {
  const store = useWorkoutsStore();
  const state = reactive({
    phase: "idle" as "idle" | "reading" | "error" | "review" | "checking" | "sending" | "done",
    part: EMPTY as Review,
    all: null as Review | null,
    /** Il coach ha scelto «Invia solo»: le sedute ferme per un valore diverso restano qui. */
    partOnly: false,
    choices: {} as Record<string, Choice | undefined>,
    /** Fra la lettura e la conferma qualcosa e' cambiato: non e' partito nulla. */
    recheck: false,
    /** Di un invio si e' persa la risposta: prima di riprovare si aspetta che il server abbia finito. */
    settling: false,
    outcomes: {} as Record<string, RowOutcome>,
    /** Assenze da portare sul calendario, o da togliere (ADR 0097), con il loro esito. */
    absences: [] as AbsenceRow[],
    absenceOutcomes: {} as Record<string, RowOutcome>,
    /** Gare da portare sul calendario, da aggiornare o da togliere (ADR 0099). */
    races: [] as RaceTask[],
    raceOutcomes: {} as Record<string, RowOutcome>,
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
  const failedAbsences = computed(() => state.absences.filter((a) => state.absenceOutcomes[a.id]?.state === "ko"));
  const failedRaces = computed(() => state.races.filter((t) => state.raceOutcomes[t.id]?.state === "ko"));
  /** Assenze e gare da mandare, oltre alle sedute. */
  const others = computed(() => state.absences.length + state.races.length);
  const waitingRaces = (r: ReviewRequest) => (r.only && !r.races ? [] : useRacesStore().tasksOf(r.athleteId, todayISO()).filter((t) => (r.races ? r.races.includes(t.id) : dueIn(t, r.from, r.to))));
  /** Da mandare con questo riepilogo: quelle del periodo, e quelle da togliere. Una seduta scelta da sola parte da sola. */
  const waitingAbsences = (r: ReviewRequest) => (r.races || (r.only && !r.confirmed) ? [] : useAbsencesStore().absences.filter((a) => a.athlete_id === r.athleteId && absenceToSend(a, todayISO()) && (a.pending_delete || (a.start_date <= r.to && a.end_date >= r.from))));
  const revisionOf = (id: string) => store.byId(id)?.revision;
  /** Versione di ogni seduta confermata dal coach: «Riprova» manda solo quelle. */
  let confirmed: Record<string, number | undefined> = {};

  /** L'elenco in vista: con Intervals.icu da aggiornare comprende anche le sedute che lo aspettano. */
  const review = computed(() => (state.partOnly ? state.part : state.all ?? state.part));

  async function read(): Promise<Reading | null> {
    const r = request!;
    const remote: RemoteSnapshot = { events: [], missingIds: [] };
    let alignment: Alignment | null = null;
    const fail = (message: string) => { state.message = message; state.phase = "error"; return null; };
    for (const week of reviewWeeks({ workouts: store.workouts, rows: store.syncRows, ...r })) {
      const res = await previewWeek(r.athleteId, week);
      if (!res.ok) return fail(res.error);
      alignment = res.data.alignment ?? alignment;
      remote.events.push(...res.data.remote.events);
      remote.missingIds.push(...res.data.remote.missingIds);
    }
    await store.reload(); // la lettura puo' aver registrato sedute svolte
    if (store.loadError) return fail(store.loadError);
    const near = store.workouts.filter((w) => eventOf(store.syncRows[w.id], remote) || remote.missingIds.includes(store.syncRows[w.id]?.remote_event_id ?? -1));
    // Senza cronologia il riepilogo resta valido: manca solo il «prima».
    const sent = (await store.sentVersions(near.map((w) => w.id))) ?? {};
    const input = { workouts: store.workouts, rows: store.syncRows, remote, sent, alignment, from: r.from, to: r.to, today: todayISO(), only: r.only, exact: r.exact };
    const part = buildReview(input);
    return { part, all: reviewAfterFixes(input, part) };
  }

  async function open(r: ReviewRequest) {
    request = r;
    Object.assign(state, { phase: "reading", part: EMPTY, all: null, partOnly: false, choices: {}, recheck: false, outcomes: {}, absences: [], absenceOutcomes: {}, races: [], raceOutcomes: {}, total: 0, message: "" });
    // Aperto da un link, assenze e gare possono non essere ancora lette.
    const [next] = await Promise.all([read(), ...[useAbsencesStore(), useRacesStore()].map((s) => (s.loaded ? null : s.refresh()))]);
    if (!next || request !== r) return;
    state.absences = waitingAbsences(r);
    state.races = waitingRaces(r);
    Object.assign(state, { ...next, phase: "review" });
    const { rows, decisions, holds } = next.part;
    if (r.confirmed && !next.all && !decisions.length && !holds.length && (rows.length || others.value)) await send(steps.value);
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
  const stepsOf = (r: Review): Step[] => inOrder([...r.rows, ...r.decisions.map(chosen).filter((s): s is Step => !!s)], (id) => store.byId(id)?.planned_date ?? "");
  const steps = computed<Step[]>(() => stepsOf(review.value));
  /** Quante partono senza aggiornare Intervals.icu. */
  const partCount = computed(() => stepsOf(state.part).length);
  const signature = (r: Reading) => [r.part, r.all ?? EMPTY].map((x) => reviewSignature(x, revisionOf)).join("\n");

  /** `partOnly`: le sedute ferme per un valore diverso restano ferme, e Intervals.icu non si tocca. */
  async function confirm(partOnly = false) {
    if (state.phase !== "review" || (!(partOnly ? partCount.value : steps.value.length) && !others.value)) return;
    state.phase = "checking";
    const before = signature(state);
    const next = await read();
    if (!next) return;
    if (signature(next) !== before) {
      const now = (next.all ?? next.part).decisions.map((d) => JSON.stringify(d));
      const same = new Set(review.value.decisions.filter((d) => now.includes(JSON.stringify(d))).map((d) => d.workoutId));
      const choices = Object.fromEntries(Object.entries(state.choices).filter(([id]) => same.has(id)));
      Object.assign(state, { ...next, choices, recheck: true, phase: "review" });
      return;
    }
    Object.assign(state, { ...next, partOnly });
    const problem = partOnly ? null : await writeToIntervals(request!.athleteId, next.part.fixes);
    if (problem) return back(problem);
    await send(steps.value);
  }

  /** Non e' partito nulla: si torna all'elenco, riletto, con il motivo. */
  async function back(message: string) {
    const next = await read();
    if (next) Object.assign(state, { ...next, partOnly: false, choices: {}, phase: "review", message });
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
    if (problem) return back(problem);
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
    if (!stopped) await sendOthers();
    await finishSend(request!.athleteId, sendId);
    await store.reload();
    Object.assign(state, { message: stopped, phase: "done" });
  }

  /** Assenze e gare partono dopo le sedute: se una non riesce, le sedute sono gia' a posto. */
  async function sendOthers() {
    for (const a of state.absences) {
      if (state.absenceOutcomes[a.id]?.state === "ok") continue;
      state.absenceOutcomes[a.id] = { state: "run" };
      const problem = await useAbsencesStore().send(request!.athleteId, a.id, sendId);
      state.absenceOutcomes[a.id] = problem ? { state: "ko", error: problem } : { state: "ok" };
    }
    for (const t of state.races) {
      if (state.raceOutcomes[t.id]?.state === "ok") continue;
      state.raceOutcomes[t.id] = { state: "run" };
      const problem = await useRacesStore().send(request!.athleteId, t.id, sendId);
      state.raceOutcomes[t.id] = problem ? { state: "ko", error: problem } : { state: "ok" };
    }
  }

  /** Riparte solo cio' che non e' partito, com'era confermato. Se e' cambiato o c'e' da decidere, si torna all'elenco. */
  async function retry() {
    const ids = failed.value;
    if (state.phase !== "done" || (!ids.length && !failedAbsences.value.length && !failedRaces.value.length)) return;
    state.phase = "checking";
    state.settling = true;
    await settleSend(sendId);
    state.settling = false;
    if (!ids.length) {
      state.phase = "sending";
      await sendOthers();
      await finishSend(request!.athleteId, sendId);
      state.phase = "done";
      return;
    }
    request = { ...request!, only: ids, exact: true };
    const next = await read();
    if (!next) return;
    Object.assign(state, { ...next, choices: {} });
    const { rows, decisions } = next.part;
    const changed = rows.some((r) => !(r.workoutId in confirmed) || confirmed[r.workoutId] !== revisionOf(r.workoutId));
    if (changed || next.all || decisions.length || !rows.length) Object.assign(state, { phase: "review", outcomes: {}, message: "", partOnly: false, recheck: changed });
    else await send(steps.value);
  }

  const reopen = () => (request ? open(request) : Promise.resolve());
  return { state, review, steps, partCount, busy, done, failed, failedAbsences, failedRaces, others, open, reopen, confirm, retry };
}
export type SendReview = ReturnType<typeof useSendReview>;
