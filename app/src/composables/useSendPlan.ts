// Invio di un periodo a Intervals.icu dopo «Applica e invia» (ADR 0082): approva le sedute indicate, legge il
// calendario di ogni settimana e poi esegue un'operazione alla volta. Ripeterlo e' sicuro: riparte dalla lettura e
// manda solo cio' che manca. Le regole sono in domain/sendPlan.ts.
import { computed, reactive } from "vue";
import type { RemoteSnapshot } from "@shared/workouts/sync.ts";
import type { Alignment } from "@shared/workouts/icuDiff.ts";
import { buildSend, isApprovable, weeksBetween, type SendHold, type SendStep } from "../domain/sendPlan";
import { applyOperation, finishSend, previewWeek, settleSend } from "../services/intervalsSync";
import { useWorkoutsStore } from "../stores/workouts";
import { todayISO } from "../constants";

/** Dopo questi errori di fila ci si ferma: Intervals.icu non risponde, e ogni tentativo puo' durare decine di secondi. */
const MAX_FAILURES = 3;

export interface SendOutcome { state: "run" | "ok" | "ko"; error?: string; warning?: string | null }
export interface SendRequest {
  athleteId: string;
  from: string;
  to: string;
  /** Sedute da approvare: le nuove, o le bozze appena cambiate. */
  approve: string[];
  /** Sedute sostituite da togliere subito dal calendario, anche se la nuova non parte. */
  remove?: string[];
}

export function useSendPlan() {
  const store = useWorkoutsStore();
  const state = reactive({
    phase: "idle" as "idle" | "approving" | "reading" | "sending" | "done",
    steps: [] as SendStep[],
    holds: [] as SendHold[],
    outcomes: {} as Record<string, SendOutcome>,
    /** Motivo per cui l'invio non e' partito o si e' fermato. */
    stopped: ""
  });
  let request: SendRequest | null = null;
  /** Un invio alla volta per atleta (ADR 0090): lo stesso anche quando si riprova. */
  const sendId = crypto.randomUUID();
  const running = computed(() => state.phase !== "idle" && state.phase !== "done");
  const failed = computed(() => state.steps.filter((s) => state.outcomes[s.workoutId]?.state === "ko"));
  /** Anche le sedute ferme per un valore diverso: una volta sistemato, «Riprova» le manda. */
  const canRetry = computed(() => state.phase === "done" && (!!state.stopped || failed.value.length > 0 || state.holds.some((h) => h.reason === "blocked")));

  function stop(reason: string) {
    state.stopped = reason;
    state.phase = "done";
  }

  async function run(r: SendRequest) {
    request = r;
    Object.assign(state, { phase: "approving", steps: [], holds: [], outcomes: {}, stopped: "" });

    const ids = r.approve.filter((id) => { const w = store.byId(id); return !!w && isApprovable(w); });
    const approved = await store.approve(ids);
    if (!approved.ok) return stop(`Approvazione non riuscita: ${approved.message}`);

    // Prima si leggono tutte le settimane: le sedute ferme per un valore diverso restano qui, con il motivo.
    state.phase = "reading";
    const remote: RemoteSnapshot = { events: [], missingIds: [] };
    let alignment: Alignment | null = null;
    for (const week of weeksBetween(r.from, r.to)) {
      const res = await previewWeek(r.athleteId, week);
      if (!res.ok) return stop(res.error);
      alignment = res.data.alignment ?? alignment;
      remote.events.push(...res.data.remote.events);
      remote.missingIds.push(...res.data.remote.missingIds);
    }
    await store.reload(); // la lettura puo' aver registrato sedute svolte
    if (store.loadError) return stop(store.loadError);

    const plan = buildSend({ workouts: store.workouts, rows: store.syncRows, remote, alignment, from: r.from, to: r.to, today: todayISO(), removeNow: r.remove });
    state.steps = plan.steps;
    state.holds = plan.holds;
    state.phase = "sending";
    let inARow = 0;
    for (const step of plan.steps) {
      if (step.after && state.outcomes[step.after]?.state !== "ok") {
        state.holds.push({ workoutId: step.workoutId, reason: "waiting", detail: "" });
        continue;
      }
      const w = store.byId(step.workoutId)!;
      state.outcomes[w.id] = { state: "run" };
      const res = await applyOperation(w.athlete_id, w.id, step.op, w.revision, sendId);
      // Se ne e' in corso un altro ci si ferma, senza insistere.
      if (!res.ok && res.code === "busy") {
        delete state.outcomes[w.id];
        state.stopped = res.error;
        break;
      }
      state.outcomes[w.id] = res.ok ? { state: "ok", warning: res.data.warning } : { state: "ko", error: res.error };
      inARow = res.ok ? 0 : inARow + 1;
      if (inARow === MAX_FAILURES) {
        state.stopped = `Mi sono fermato dopo ${MAX_FAILURES} errori di fila: Intervals.icu non accetta gli invii in questo momento.`;
        break;
      }
    }
    if (plan.steps.length) await finishSend(r.athleteId, sendId);
    await store.reload();
    state.phase = "done";
  }

  async function retry() {
    if (!request || running.value) return;
    state.phase = "reading";
    await settleSend(sendId);
    await run(request);
  }

  return { state, running, failed, canRetry, run, retry };
}
export type SendState = ReturnType<typeof useSendPlan>["state"];
