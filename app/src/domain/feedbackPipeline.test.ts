// Test della pipeline del feedback (stati, nuovi tentativi, idempotenza, consegna) con porte
// finte in memoria: nessuna rete. Casi 16-20 di docs/audit/2026-10-feedback/05-test-strategy.md.
import { describe, expect, it } from "vitest";
import {
  approveReview, type Deps, type FeedbackSettings, type FeedbackStore, type LlmResult, MAX_ATTEMPTS, processReview,
  type Profile, type ReviewRow, type ReviewStatus, runScheduled
} from "@shared/feedback/pipeline.ts";
import type { Period, PlannedWorkout, RawActivity, RawStream } from "@shared/feedback/types.ts";
import type { IcuSportSettings } from "@shared/workouts/zoneModels.ts";

const PERIOD: Period = { start: "2026-10-12", end: "2026-10-18" };
const MONDAY_0805 = new Date("2026-10-19T06:05:00Z");

function workout(): PlannedWorkout {
  return {
    id: "w1", revision: 1, planned_date: "2026-10-14", slot: 0, discipline: "running", title: "Corsa", objective: "",
    duration_min: null, structure: { version: 2, steps: [{ kind: "step", role: "steady", duration: { type: "time", seconds: 2700 }, target: { zone: 2 } }] },
    primary_target: "pace", completed_at: null, remote_event_id: 501
  };
}
const ACTIVITY: RawActivity = { id: "i1", start_date_local: "2026-10-14T18:00:00", start_date: "2026-10-14T16:00:00Z", type: "Run", moving_time: 2700, paired_event_id: 501, has_heartrate: true };

class MemoryStore implements FeedbackStore {
  rows: (ReviewRow & Record<string, unknown>)[] = [];
  locks = new Map<string, number>();
  completed: string[] = [];
  /** File delle attivita' su Intervals.icu, e quelli letti. */
  files: Record<string, RawStream[]> = {};
  read: string[] = [];
  workouts = [workout()];
  /** Zone dell'atleta su Intervals.icu. */
  icuSports: IcuSportSettings[] = [];
  cfg: Partial<FeedbackSettings>;
  profile: Profile = { identity: { nome: "Elia", email: "elia@example.com" }, integrations: { intervals_icu_api_key: "k" }, methodology_preferences: {} };
  constructor(cfg: Partial<FeedbackSettings> = {}) {
    this.cfg = cfg;
  }
  async settings(): Promise<FeedbackSettings> {
    return { claude_api_key: "c", claude_model: "m", weekly_feedback_prompt_template: "", weekly_feedback_timezone: "Europe/Rome", weekly_feedback_day: "lunedi", weekly_feedback_time: "08:00", feedback_params: {}, ...this.cfg };
  }
  async athletesToReview() { return ["A1"]; }
  /** Istante di creazione delle nuove righe (di default: lunedi' 08:05). */
  createdAt = MONDAY_0805.toISOString();
  private newRow(athleteId: string, period: Period, revision: number) {
    const row = { id: `r${this.rows.length + 1}`, athlete_id: athleteId, period_start: period.start, period_end: period.end, revision, status: "pending" as ReviewStatus, skip_reason: null, attempts: 0, error: null, input: null, output: null, output_text: null, created_at: this.createdAt };
    this.rows.push(row);
    return row;
  }
  async claim(athleteId: string, period: Period) {
    if (this.rows.some((r) => r.athlete_id === athleteId && r.period_start === period.start && r.status !== "superseded")) return null;
    return { ...this.newRow(athleteId, period, 1) };
  }
  async regenerate(id: string) {
    const r = this.rows.find((x) => x.id === id);
    if (!r || r.status === "superseded" || this.locks.has(id)) return null;
    r.status = "superseded";
    return this.newRow(r.athlete_id, { start: r.period_start, end: r.period_end }, r.revision + 1).id;
  }
  async current(athleteId: string, start: string) { return this.rows.find((r) => r.athlete_id === athleteId && r.period_start === start && r.status !== "superseded") ?? null; }
  async get(id: string) { const r = this.rows.find((x) => x.id === id); return r ? { ...r } : null; }
  async lease(id: string) { if (this.locks.has(id)) return null; this.locks.set(id, 1); return this.get(id); }
  async update(id: string, expected: ReviewStatus, patch: Record<string, unknown>) {
    const r = this.rows.find((x) => x.id === id);
    if (!r || r.status !== expected) return false;
    Object.assign(r, patch);
    this.locks.delete(id);
    return true;
  }
  async release(id: string) { this.locks.delete(id); }
  async workQueue() {
    return this.rows.filter((r) => !this.locks.has(r.id) && (r.status === "pending" || r.status === "analyzed") && r.attempts < MAX_ATTEMPTS);
  }
  async athleteProfile() { return this.profile; }
  async approvedWorkouts() { return this.workouts; }
  async draftCount() { return 0; }
  async coachChanges() { return []; }
  async plans() { return [{ id: "p1", start_date: "2026-10-01", end_date: null, status: "active", created_at: "2026-09-30T10:00:00Z", weeks_meta: [] }]; }
  async markCompleted(c: { workout_id: string }) { this.completed.push(c.workout_id); }
}

const VALID = {
  summary: "Seduta svolta.", observations: [{ text: "Corsa svolta.", refs: ["session:w1"] }], deviations: [], interpretations: [],
  limitations: ["Mancano dati su RPE e benessere."], recommendations: [], athlete_message: "Ciao Elia,\n\ncorsa svolta come previsto.\n\nI numeri della settimana:\n- corsa: 44 minuti su 45\n- Aderenza: 100%\n\nCoach"
};

function deps(store: MemoryStore, opts: { intervalsFails?: boolean; llm?: LlmResult[]; activity?: Partial<RawActivity> } = {}) {
  const llmQueue = [...(opts.llm ?? [])];
  const d: Deps = {
    store,
    intervals: {
      activities: async () => (opts.intervalsFails ? { ok: false, error: "503" } : { ok: true, data: [{ ...ACTIVITY, ...opts.activity }] }),
      wellness: async () => (opts.intervalsFails ? { ok: false, error: "503" } : { ok: true, data: [] }),
      streams: async (_key, id) => { store.read.push(id); return store.files[id] ? { ok: true as const, data: store.files[id] } : { ok: false as const, error: "404" }; },
      sportSettings: async () => ({ ok: true as const, data: store.icuSports })
    },
    llm: { generate: async () => llmQueue.shift() ?? { ok: true, output: VALID, stopReason: "end_turn", model: "m" } },
    now: () => MONDAY_0805
  };
  return { d };
}

describe("pipeline del feedback", () => {
  it("lunedi' alle 08:05: crea la valutazione e la porta in bozza", async () => {
    const store = new MemoryStore();
    const { d } = deps(store);
    const res = await runScheduled(d);
    expect(res.planned).toBe(1);
    const row = store.rows[0];
    expect(row).toMatchObject({ status: "draft", period_start: PERIOD.start, output_text: VALID.athlete_message });
    expect(row.input?.sessions[0]).toMatchObject({ outcome: "completed", confidence: "confirmed" });
    expect(row.prompt_template_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(store.completed).toEqual(["w1"]);
  });

  it("ripetute: legge il file della sola attività che serve; se manca, nessun giudizio e il feedback esce lo stesso (ADR 0084)", async () => {
    const run = async (files: Record<string, RawStream[]>) => {
      const store = new MemoryStore();
      const step = (role: "warmup" | "work" | "recovery", seconds: number, zone: number) => ({ kind: "step" as const, role, duration: { type: "time" as const, seconds }, target: { zone } });
      store.profile.physiological_thresholds = { running: { zone_system: "7-zone", thresholds_log: [{ date: "2026-09-01", threshold_pace_per_km: "4:00" }] } };
      store.icuSports = [{ id: 1, types: ["Run"], threshold_pace: 1000 / 240, pace_zones: [77.5, 87.7, 94.3, 100, 103.4, 111.5, 999] } as unknown as IcuSportSettings];
      store.workouts = [{ ...workout(), structure: { version: 2, steps: [step("warmup", 1200, 2), { kind: "repeat", count: 3, steps: [step("work", 360, 4), step("recovery", 140, 1)] }] } }];
      store.files = files;
      const { d } = deps(store, { activity: { pace_zone_times: [0, 1800, 0, 900, 0, 0, 0] } });
      await runScheduled(d);
      return { store, session: store.rows[0].input!.sessions[0], status: store.rows[0].status };
    };
    const speed = Array.from({ length: 2701 }, (_, i) => (i > 1200 && (i - 1200) % 500 <= 360 ? 4.05 : 2.8));
    let meters = 0;
    const file: RawStream[] = [{ type: "time", data: speed.map((_, i) => i) }, { type: "distance", data: speed.map((v) => (meters += v)) }];
    const ok = await run({ i1: file });
    expect(ok.store.read).toEqual(["i1"]);
    expect(ok.session.verdict).toEqual({ kind: "good", text: "3 ripetute su 3 in zona, media 4:07/km" });
    const missing = await run({});
    expect(missing.session.verdict).toMatchObject({ kind: "not_judged" });
    expect(missing.status).toBe("draft");
  });

  it("18. due esecuzioni: una sola valutazione per atleta e settimana", async () => {
    const store = new MemoryStore();
    const { d } = deps(store);
    await Promise.all([runScheduled(d), runScheduled(d)]);
    await runScheduled(d);
    expect(store.rows).toHaveLength(1);
  });

  it("fuori dalla finestra non crea nulla; il giorno e' sempre il lunedi' (D-11)", async () => {
    expect((await runScheduled(deps(new MemoryStore({ weekly_feedback_time: "09:00" })).d)).planned).toBe(0);
    // Un giorno diverso salvato in passato non conta piu'.
    expect((await runScheduled(deps(new MemoryStore({ weekly_feedback_day: "domenica" })).d)).planned).toBe(1);
  });

  it("un fuso orario non valido nelle impostazioni non ferma il feedback: vale Europe/Rome", async () => {
    expect((await runScheduled(deps(new MemoryStore({ weekly_feedback_timezone: "Roma" })).d)).planned).toBe(1);
  });

  it("D-08: la valutazione preparata a settimana in corso e non approvata viene sostituita il lunedi'", async () => {
    const store = new MemoryStore();
    store.createdAt = "2026-10-16T10:00:00Z"; // venerdi': settimana in corso
    await store.claim("A1", PERIOD);
    store.createdAt = MONDAY_0805.toISOString();
    const { d } = deps(store);
    expect((await runScheduled(d)).planned).toBe(1);
    expect(store.rows.map((r) => [r.revision, r.status])).toEqual([[1, "superseded"], [2, "draft"]]);
    // All'esecuzione successiva la valutazione del lunedi' resta.
    await runScheduled(d);
    expect(store.rows).toHaveLength(2);
  });

  it("ADR 0038: una bozza anticipata di cui il coach ha corretto il testo non viene sostituita il lunedi'", async () => {
    const store = new MemoryStore();
    store.createdAt = "2026-10-16T10:00:00Z";
    await store.claim("A1", PERIOD);
    Object.assign(store.rows[0], { status: "draft", coach_text: "Testo corretto dal coach." });
    const { d } = deps(store);
    await runScheduled(d);
    expect(store.rows.map((r) => [r.revision, r.status, r.coach_text])).toEqual([[1, "draft", "Testo corretto dal coach."]]);
  });

  it("D-08: una valutazione anticipata gia' approvata resta", async () => {
    const store = new MemoryStore();
    store.createdAt = "2026-10-16T10:00:00Z";
    await store.claim("A1", PERIOD);
    store.rows[0].status = "approved";
    const { d } = deps(store);
    expect((await runScheduled(d)).planned).toBe(0);
    expect(store.rows).toHaveLength(1);
  });

  it("16. Intervals.icu non risponde: nuovi tentativi, poi analysis_failed", async () => {
    const store = new MemoryStore();
    const { d } = deps(store, { intervalsFails: true });
    await runScheduled(d);
    expect(store.rows[0]).toMatchObject({ status: "pending", attempts: 1 });
    await runScheduled(d);
    await runScheduled(d);
    expect(store.rows[0]).toMatchObject({ status: "analysis_failed", attempts: 3 });
    await runScheduled(d);
    expect(store.rows[0].attempts).toBe(3);
  });

  it("17a. errore transitorio di Claude: l'analisi resta salvata e si riprova", async () => {
    const store = new MemoryStore();
    const { d } = deps(store, { llm: [{ ok: false, error: "timeout", transient: true }] });
    await runScheduled(d);
    expect(store.rows[0]).toMatchObject({ status: "analyzed", attempts: 1 });
    expect(store.rows[0].input).not.toBeNull();
    await runScheduled(d);
    expect(store.rows[0].status).toBe("draft");
  });

  it("17b. risposta troncata due volte: generation_failed, nessun testo", async () => {
    const store = new MemoryStore();
    const truncated: LlmResult = { ok: true, output: null, stopReason: "max_tokens", model: "m" };
    const { d } = deps(store, { llm: [truncated, truncated] });
    await runScheduled(d);
    expect(store.rows[0]).toMatchObject({ status: "generation_failed", output_text: null });
    expect(String(store.rows[0].error)).toContain("max_tokens");
  });

  it("17c. output non valido corretto al secondo tentativo", async () => {
    const store = new MemoryStore();
    const bad: LlmResult = { ok: true, output: { ...VALID, observations: [{ text: "x", refs: ["session:zzz"] }] }, stopReason: "end_turn", model: "m" };
    const { d } = deps(store, { llm: [bad] });
    await runScheduled(d);
    expect(store.rows[0].status).toBe("draft");
  });

  it("17d. rifiuto di Claude: generation_failed subito, senza secondo tentativo", async () => {
    const store = new MemoryStore();
    const refusal: LlmResult = { ok: true, output: null, stopReason: "refusal", model: "m" };
    const { d } = deps(store, { llm: [refusal] });
    await runScheduled(d);
    expect(store.rows[0]).toMatchObject({ status: "generation_failed", output_text: null });
    expect(String(store.rows[0].error)).toContain("rifiutato");
  });

  it("nessuna seduta approvata: skipped, senza chiamare Claude", async () => {
    const store = new MemoryStore();
    store.workouts = [];
    const { d } = deps(store, { llm: [{ ok: false, error: "non doveva essere chiamato", transient: false }] });
    await runScheduled(d);
    expect(store.rows[0]).toMatchObject({ status: "skipped", skip_reason: "no_assigned_workouts" });
  });

  it("zone non allineate con Intervals.icu: il feedback non parte finché non si allineano", async () => {
    const store = new MemoryStore();
    store.profile = { ...store.profile, disciplines: [{ sport: "running" }], physiological_thresholds: { running: { zone_system: "5-zone", thresholds_log: [{ date: "2026-09-30", threshold_pace_per_km: "4:00" }] } } };
    store.icuSports = [{ id: 2, types: ["Run"], threshold_pace: 1000 / 240, pace_zones: [77.5, 87.7, 94.3, 100, 103.4, 111.5, 999] }];
    const { d } = deps(store);
    await runScheduled(d);
    const row = store.rows[0];
    expect(row.status).toBe("analysis_failed");
    expect(row.error).toBe("Zone non allineate con Intervals.icu (Corsa (passo): 5 zone in PCoach, 7 su Intervals.icu). Allineale dalla scheda dell'atleta, poi premi «Riprova».");
    expect(store.completed).toEqual([]);
    // Il coach allinea le zone e riprova.
    store.profile.physiological_thresholds.running.zone_system = "7-zone";
    Object.assign(row, { status: "pending", attempts: 0, error: null });
    await processReview(d, row.id);
    expect(store.rows[0].status).toBe("draft");
  });

  it("soglie diverse da Intervals.icu: il feedback non parte finché non si aggiorna Intervals.icu", async () => {
    const store = new MemoryStore();
    store.profile = {
      ...store.profile, disciplines: [{ sport: "running" }],
      physiological_thresholds: { running: { zone_system: "7-zone", thresholds_log: [{ date: "2026-09-30", threshold_pace_per_km: "4:00" }] } }
    };
    store.icuSports = [{ id: 2, types: ["Run"], threshold_pace: 1000 / 250, pace_zones: [77.5, 87.7, 94.3, 100, 103.4, 111.5, 999] }];
    const { d } = deps(store);
    await runScheduled(d);
    const row = store.rows[0];
    expect(row.status).toBe("analysis_failed");
    expect(row.error).toBe("Soglie non allineate con Intervals.icu (Corsa, passo di soglia: 4:00/km in PCoach, 4:10/km su Intervals.icu). Aggiorna Intervals.icu dalla scheda dell'atleta, poi premi «Riprova».");
    // Il coach aggiorna Intervals.icu e riprova.
    store.icuSports[0].threshold_pace = 1000 / 240;
    Object.assign(row, { status: "pending", attempts: 0, error: null });
    await processReview(d, row.id);
    expect(store.rows[0].status).toBe("draft");
  });

  it("soglia mancante per uno sport praticato: il feedback non parte finché non si aggiunge nel Profilo", async () => {
    const store = new MemoryStore();
    store.profile = { ...store.profile, disciplines: [{ sport: "running" }], physiological_thresholds: { running: { zone_system: "7-zone", thresholds_log: [] } } };
    store.icuSports = [{ id: 2, types: ["Run"], threshold_pace: 1000 / 240, pace_zones: [77.5, 87.7, 94.3, 100, 103.4, 111.5, 999] }];
    const { d } = deps(store);
    await runScheduled(d);
    const row = store.rows[0];
    expect(row.status).toBe("analysis_failed");
    expect(row.error).toBe("Soglia mancante nella scheda (il passo di soglia della corsa). Aggiungila nel Profilo, poi premi «Riprova».");
    store.profile.physiological_thresholds.running.thresholds_log = [{ date: "2026-09-30", threshold_pace_per_km: "4:00" }];
    Object.assign(row, { status: "pending", attempts: 0, error: null });
    await processReview(d, row.id);
    expect(store.rows[0].status).toBe("draft");
  });

  it("approvazione del coach: il testo approvato e' quello definitivo", async () => {
    const store = new MemoryStore();
    const { d } = deps(store);
    await runScheduled(d);
    const res = await approveReview(d, "r1", "  Testo rivisto dal coach.  ");
    expect(res.ok).toBe(true);
    expect(store.rows[0]).toMatchObject({ status: "approved", output_text: "Testo rivisto dal coach." });
    expect((await approveReview(d, "r1", "di nuovo")).ok).toBe(false);
    // Una valutazione approvata non e' piu' lavoro per l'esecuzione schedulata.
    expect(await store.workQueue()).toEqual([]);
  });

  it("approvazione con testo vuoto: rifiutata, la bozza resta", async () => {
    const store = new MemoryStore();
    const { d } = deps(store);
    await runScheduled(d);
    expect(await approveReview(d, "r1", "   ")).toMatchObject({ ok: false });
    expect(store.rows[0].status).toBe("draft");
  });

  it("una riga bloccata da un'altra esecuzione non viene elaborata due volte", async () => {
    const store = new MemoryStore();
    const { d } = deps(store);
    await store.claim("A1", PERIOD);
    store.locks.set("r1", 1);
    expect((await processReview(d, "r1"))?.status).toBe("pending");
  });
});
