// La richiesta a Claude vive qui e non nella pagina (ADR 0094): il coach puo' andare altrove. La risposta la scrive il
// server nella sua riga; se la risposta non torna fino a qui (rete caduta, telefono bloccato) si rilegge quella riga.
import { defineStore } from "pinia";
import { PLAN_ANSWER_MS } from "@shared/claude/planAnswer.ts";
import { claudeErrorText } from "../domain/claudeErrors";
import { NO_ANSWER } from "../domain/planRequest";
import { callClaudeProxy } from "../services/claude";
import { useTodoStore } from "./todo";
import { useWorkoutsStore } from "./workouts";

export type Answer = { ok: true; text: string; truncated: boolean } | { ok: false; error: string };
const POLL_MS = 4_000;
/** Caduta subito, la richiesta non e' mai partita: non c'e' nulla da aspettare. */
const LOST_AFTER_MS = 2_000;

/** Fuori dallo stato: una promessa non si osserva. */
const flights = new Map<string, Promise<Answer>>();
/** Si aspetta, ma al ritorno sulla pagina si guarda subito: con il telefono bloccato i minuti sono gia' passati. */
const pause = () => new Promise<void>((resolve) => {
  const done = () => { clearTimeout(timer); document.removeEventListener("visibilitychange", onShow); resolve(); };
  const onShow = () => { if (document.visibilityState === "visible") done(); };
  const timer = setTimeout(done, POLL_MS);
  document.addEventListener("visibilitychange", onShow);
});

export const usePlanRequestsStore = defineStore("planRequests", {
  /** `pasted`: la risposta incollata a mano e non ancora letta, per richiesta. */
  state: () => ({ pasted: {} as Record<string, string> }),
  actions: {
    ask(r: { generationId: string; prompt: { system: string; user: string }; maxTokens: number; model: string }): Promise<Answer> {
      const job = this.send(r).finally(() => { flights.delete(r.generationId); void useTodoStore().refresh(); });
      flights.set(r.generationId, job);
      void useTodoStore().refresh();
      return job;
    },
    async send(r: { generationId: string; prompt: { system: string; user: string }; maxTokens: number; model: string }): Promise<Answer> {
      const workouts = useWorkoutsStore();
      const started = performance.now();
      const res = await callClaudeProxy(r.prompt, r.maxTokens, r.model, r.generationId);
      if (res.ok) {
        // Il server l'ha gia' scritta: si ripete perche' una sua scrittura non riuscita non la perda.
        await workouts.saveGenerationResult(r.generationId, { raw_response: res.text, response_model: res.model, response_id: res.id, stop_reason: res.stopReason, usage: res.usage });
        return { ok: true, text: res.text, truncated: res.truncated };
      }
      if (res.lost && performance.now() - started > LOST_AFTER_MS) return this.read(r.generationId, Date.now() - (performance.now() - started));
      await workouts.saveGenerationResult(r.generationId, { status: "failed", error: res.error });
      return { ok: false, error: res.error };
    },
    /** La risposta di una richiesta gia' partita, anche da un'altra pagina o prima di un ricaricamento. */
    wait(generationId: string, since: number): Promise<Answer> {
      return flights.get(generationId) ?? this.read(generationId, since);
    },
    async read(generationId: string, since: number): Promise<Answer> {
      const workouts = useWorkoutsStore();
      for (;;) {
        const row = await workouts.generationAnswer(generationId);
        if (row?.raw_response) return { ok: true, text: row.raw_response, truncated: row.stop_reason === "max_tokens" };
        if (row && row.status !== "proposed") return { ok: false, error: row.error ? claudeErrorText(row.error) : NO_ANSWER };
        if (Date.now() - since > PLAN_ANSWER_MS) {
          await workouts.saveGenerationResult(generationId, { status: "failed", error: NO_ANSWER });
          return { ok: false, error: NO_ANSWER };
        }
        await pause();
      }
    }
  }
});
