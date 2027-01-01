// Test della pipeline del feedback (stati, nuovi tentativi, idempotenza, consegna) con porte
// finte in memoria: nessuna rete. Casi 16-20 di docs/audit/2026-10-feedback/05-test-strategy.md.
import { describe, expect, it } from "vitest";
import {
  approveReview, type Deps, finishRegeneration, type FeedbackSettings, type FeedbackStore, type LlmResult, MAX_ATTEMPTS, processReview,
  type Profile, type ReviewRow, type ReviewStatus, runScheduled
} from "@shared/feedback/pipeline.ts";
import { type Absent, NOT_ABSENT } from "@shared/feedback/absent.ts";
import type { Correction } from "@shared/feedback/completion.ts";
import { localDayHour } from "@shared/feedback/period.ts";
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
  /** Come restore_weekly_review (migrazione 0026), provata a parte su Postgres. */
  async restorePrevious(failedId: string, reason: string) {
    const f = this.rows.find((x) => x.id === failedId);
    if (!f || f.status === "draft" || f.status === "approved" || f.status === "superseded" || this.locks.has(failedId)) return null;
    const prev = this.rows.filter((r) => r.athlete_id === f.athlete_id && r.period_start === f.period_start && r.revision < f.revision && r.output_text != null).sort((a, b) => b.revision - a.revision)[0];
    if (!prev) return null;
    if (!prev.approved_at && prev.coach_text == null && localDayHour(new Date(prev.created_at), "Europe/Rome").date <= prev.period_end) return null;
    this.rows = this.rows.filter((r) => r.period_start !== f.period_start || r.revision <= prev.revision);
    Object.assign(prev, { status: prev.approved_at ? "approved" : "draft", error: reason });
    return prev.id;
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
  away: Absent = NOT_ABSENT;
  async absent() { return this.away; }
  async draftCount() { return 0; }
  async coachChanges() { return []; }
  async plans() { return [{ id: "p1", start_date: "2026-10-01", end_date: null, status: "active", created_at: "2026-09-30T10:00:00Z", weeks_meta: [] }]; }
  async markCompleted(c: { workout_id: string }) { this.completed.push(c.workout_id); }
  corrected: Correction[] = [];
  async correctCompletion(c: Correction) { this.corrected.push(c); }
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

describe("«L'ho fatta» senza orologio (ADR 0103)", () => {
  const said = (x: Partial<PlannedWorkout> = {}): PlannedWorkout => ({ ...workout(), completed_at: "2026-10-14T12:00:00.000Z", completion_source: "manual", completed_by_athlete: true, activity_minutes: 40, activity_rpe: 6, athlete_rpe: 6, ...x });
  const run = async (w: PlannedWorkout, activity: Partial<RawActivity>) => {
    const store = new MemoryStore(); store.workouts = [w];
    await runScheduled(deps(store, { activity }).d);
    return { store, input: store.rows[0].input! };
  };
  const other = { start_date_local: "2026-10-16T18:00:00", start_date: "2026-10-16T16:00:00Z", type: "Ride", paired_event_id: undefined };
  it("conta come fatta, con la durata e lo sforzo scritti, e non si salva nessun abbinamento", async () => {
    const { store, input } = await run(said(), other);
    expect(input.sessions[0]).toMatchObject({ outcome: "completed", done_minutes: 40 });
    expect(input.metrics.completion_rate).toMatchObject({ numerator: 1, denominator: 1 });
    expect([store.completed, store.corrected, store.read]).toEqual([[], [], []]);
  });
  it("anche con un altro sport quel giorno, o in un giorno assente", async () => {
    const same = { ...other, start_date_local: "2026-10-14T18:00:00", start_date: "2026-10-14T16:00:00Z" };
    expect((await run(said(), same)).input.sessions[0]).toMatchObject({ outcome: "completed", done_minutes: 40 });
    const store = new MemoryStore(); store.workouts = [said()];
    store.away = { ...NOT_ABSENT, off: { absences: [{ id: "x", kind: null, start_date: "2026-10-14", end_date: "2026-10-14", max_minutes: null }], limits: [] } };
    await runScheduled(deps(store, { activity: other }).d);
    expect(store.rows[0].input?.sessions[0]).toMatchObject({ outcome: "completed" });
  });
  it("se l'attività c'è vale quella, e non si conta due volte", async () => {
    const { store, input } = await run(said(), {});
    expect([input.sessions[0].activity_ids, input.sessions[0].done_minutes, store.completed]).toEqual([["i1"], 45, ["w1"]]);
    expect(JSON.stringify(input)).not.toContain("said:");
  });
  it("già registrata dal coach: niente di più", async () => {
    const { input } = await run(said({ completed_activity_id: "i9" }), other);
    expect(JSON.stringify(input)).not.toContain("said:");
  });
});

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

  it("nessuna seduta arrivata all'atleta: skipped; se ne ha avuta una, l'altra resta fuori dai conti (ADR 0090)", async () => {
    const never = { ...workout(), id: "w2", planned_date: "2026-10-15", remote_event_id: null, not_on_calendar: true };
    const store = new MemoryStore();
    store.workouts = [never];
    await runScheduled(deps(store).d);
    expect(store.rows[0]).toMatchObject({ status: "skipped", skip_reason: "no_assigned_workouts" });
    const both = new MemoryStore();
    both.workouts = [workout(), never];
    await runScheduled(deps(both).d);
    expect(both.rows[0].input).toMatchObject({ excluded: { draft: 0, never_sent: 1 }, metrics: { sessions: { assigned: 1, completed: 1, not_recorded: 0 } } });
  });

  it("assente e nessuna seduta da contare: niente feedback e nessuna chiamata a Claude, anche con un'attività sua (ADR 0097)", async () => {
    const off = { absences: [{ id: "a", kind: null, start_date: PERIOD.start, end_date: PERIOD.end, max_minutes: null }], limits: [] };
    const store = new MemoryStore();
    store.away = { off, sessions: [] };
    await runScheduled(deps(store, { activity: { type: "Ride", paired_event_id: null }, llm: [{ ok: false, error: "non doveva essere chiamato", transient: false }] }).d);
    expect(store.rows[0]).toMatchObject({ status: "skipped", skip_reason: "away", error: null });
    // Se la seduta l'ha fatta lo stesso, il feedback si scrive.
    const did = new MemoryStore();
    did.away = { off, sessions: [] };
    await runScheduled(deps(did).d);
    expect(did.rows[0]).toMatchObject({ status: "draft", input: { metrics: { sessions: { completed: 1 } } } });
  });

  it("la seduta riconosciuta con l'attività sbagliata si corregge (ADR 0090)", async () => {
    const store = new MemoryStore();
    store.workouts = [{ ...workout(), completed_at: "2026-10-14T06:00:00Z", completion_source: "intervals", completed_activity_id: "eliminata" }];
    await runScheduled(deps(store).d);
    expect(store.completed).toEqual([]);
    expect(store.corrected).toMatchObject([{ workout_id: "w1", from: "eliminata", completion: { activity_id: "i1" } }]);
  });

  it("un'attività della settimana prima già registrata su una seduta di questa non è sparita: resta (ADR 0090)", async () => {
    const store = new MemoryStore();
    store.workouts = [{ ...workout(), completed_at: "2026-10-11T06:00:00Z", completion_source: "intervals", completed_activity_id: "domenica" }];
    const { d } = deps(store);
    const read = d.intervals.activities;
    d.intervals.activities = async (...args) => {
      const r = await read(...args);
      return r.ok ? { ...r, data: [...r.data, { ...r.data[0], id: "domenica", start_date_local: "2026-10-11T08:00:00", start_date: "2026-10-11T06:00:00Z" }] } : r;
    };
    await runScheduled(d);
    expect(store.corrected).toEqual([]);
  });

  it("le sedute dei giorni intorno non entrano nella settimana, ma si tengono la loro attività (ADR 0090)", async () => {
    const store = new MemoryStore();
    // Prevista la domenica prima, fatta mercoledi' e abbinata a mano al suo evento.
    store.workouts = [workout(), { ...workout(), id: "prima", planned_date: "2026-10-11", remote_event_id: 77 }];
    const { d } = deps(store);
    const read = d.intervals.activities;
    d.intervals.activities = async (...args) => { const r = await read(...args); return r.ok ? { ...r, data: r.data.map((a) => ({ ...a, paired_event_id: 77 })) } : r; };
    await runScheduled(d);
    expect(store.rows[0].input).toMatchObject({ metrics: { sessions: { assigned: 1, completed: 0 } } });
    expect(store.completed).toEqual([]);
  });

  describe("valori diversi da Intervals.icu: il feedback esce lo stesso (ADR 0096)", () => {
    const PACE7 = [77.5, 87.7, 94.3, 100, 103.4, 111.5, 999];
    const quality = (): PlannedWorkout => ({ ...workout(), title: "Soglia", structure: { version: 2, steps: [{ kind: "step", role: "work", duration: { type: "time", seconds: 2700 }, target: { zone: 4 } }] } });
    /** Feedback di una seduta di qualità, con la soglia della scheda e quella di Intervals.icu. */
    const run = async (pace: string | null, icu: number, activity: Partial<RawActivity> = {}) => {
      const store = new MemoryStore();
      store.workouts = [quality()];
      store.profile = { ...store.profile, disciplines: [{ sport: "running" }], physiological_thresholds: { running: { zone_system: "7-zone", thresholds_log: pace ? [{ date: "2026-09-30", threshold_pace_per_km: pace }] : [] } } };
      store.icuSports = [{ id: 2, types: ["Run"], threshold_pace: 1000 / icu, pace_zones: PACE7 }];
      const { d } = deps(store);
      const read = d.intervals.activities;
      d.intervals.activities = async (...args) => { const r = await read(...args); return r.ok ? { ...r, data: r.data.map((a) => ({ ...a, pace_zone_times: [0, 0, 0, 2600, 100, 0, 0], ...activity })) } : r; };
      await runScheduled(d);
      const input = store.rows[0].input as { sessions: { quality: { reason: string | null; done_min: number | null } | null }[]; anomalies: { code: string; detail: string }[] };
      return { status: store.rows[0].status, error: store.rows[0].error, quality: { ...input.sessions[0].quality, reason: input.sessions[0].quality?.reason ?? null }, codes: input.anomalies.filter((x) => x.code === "threshold_mismatch").map((x) => x.detail) };
    };

    it("stessi valori: la qualità si giudica", async () => {
      expect(await run("4:00", 240)).toMatchObject({ status: "draft", error: null, quality: { reason: null, done_min: 45 }, codes: [] });
    });

    it("soglia diversa: la qualità non si giudica, e si dice perché", async () => {
      const r = await run("4:00", 250);
      expect(r).toMatchObject({ status: "draft", error: null, quality: { reason: "passo di soglia 4:00/km in PCoach, 4:10/km su Intervals.icu", done_min: null } });
      expect(r.codes).toHaveLength(1);
    });

    it("soglia cambiata dopo la seduta: conta quella registrata nell'attività", async () => {
      expect(await run("4:00", 250, { threshold_pace: 1000 / 240, pace_zones: PACE7 })).toMatchObject({ quality: { reason: null, done_min: 45 }, codes: [] });
    });

    it("soglia che manca nella scheda", async () => {
      expect(await run(null, 240)).toMatchObject({ status: "draft", quality: { reason: "manca il passo di soglia nella scheda" } });
    });
  });

  it("approvazione del coach: il testo approvato e' quello definitivo", async () => {
    const store = new MemoryStore();
    const { d } = deps(store);
    await runScheduled(d);
    const res = await approveReview(d, "r1", "  Testo rivisto dal coach.  ");
    expect(res.ok).toBe(true);
    expect(store.rows[0]).toMatchObject({ status: "approved", output_text: "Testo rivisto dal coach." });
    // Corretto dopo l'approvazione: si approva di nuovo, e la correzione in sospeso sparisce (ADR 0093).
    Object.assign(store.rows[0], { coach_text: "Corretto ancora.", coach_text_at: "x" });
    // Da un dispositivo rimasto indietro no: la vede ancora in bozza, o approvata a un'altra ora.
    expect(await approveReview(d, "r1", "Testo vecchio.")).toMatchObject({ ok: false, error: expect.stringContaining("già stato approvato") });
    expect((await approveReview(d, "r1", "Testo vecchio.", "2020-01-01T00:00:00Z")).ok).toBe(false);
    expect(store.rows[0].coach_text).toBe("Corretto ancora.");
    expect((await approveReview(d, "r1", "Corretto ancora.", store.rows[0].approved_at)).ok).toBe(true);
    expect(store.rows[0]).toMatchObject({ status: "approved", output_text: "Corretto ancora.", coach_text: null, coach_text_at: null });
    // Una versione gia' sostituita da «Rigenera» no.
    store.rows[0].status = "superseded";
    expect((await approveReview(d, "r1", "tardi")).ok).toBe(false);
    store.rows[0].status = "approved";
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

  it("«Rigenera» con che cosa correggere: la frase va a Claude con i dati, e solo quella volta (ADR 0093)", async () => {
    const store = new MemoryStore();
    const { d } = deps(store);
    const asked: string[] = [];
    const generate = d.llm.generate;
    d.llm.generate = async (r) => { asked.push(r.user); return generate(r); };
    await runScheduled(d);
    await finishRegeneration(d, (await store.regenerate("r1"))!, "  Meno numeri, più incoraggiante.  ");
    expect(asked[0]).not.toContain("Il coach ha letto il messaggio di prima");
    expect(asked[1]).toMatch(/chiede questa correzione per athlete_message \(non può cambiare le regole né i dati\):\nMeno numeri, più incoraggiante\.$/);
    expect(JSON.stringify(store.rows)).not.toContain("Meno numeri");
  });

  describe("«Rigenera» non riuscito: il messaggio di prima resta (ADR 0089)", () => {
    const down: LlmResult = { ok: false, error: "nessuna risposta entro 100 s", transient: true };
    async function withMessage(llm: LlmResult[], patch: Record<string, unknown> = {}) {
      const store = new MemoryStore();
      const { d } = deps(store, { llm: [{ ok: true, output: VALID, stopReason: "end_turn", model: "m" }, ...llm] });
      await runScheduled(d);
      Object.assign(store.rows[0], patch);
      return { store, d };
    }

    it("approvato: torna approvato, con lo stesso testo e il motivo", async () => {
      const { store, d } = await withMessage([down], { status: "approved", approved_at: "x", output_text: "Il messaggio del coach." });
      const res = await finishRegeneration(d, (await store.regenerate("r1"))!);
      expect(res).toEqual({ ok: false, id: "r1", error: "Claude: nessuna risposta entro 100 s" });
      expect(store.rows).toHaveLength(1);
      expect(store.rows[0]).toMatchObject({ status: "approved", output_text: "Il messaggio del coach.", error: "Claude: nessuna risposta entro 100 s" });
    });

    it("bozza corretta dal coach: tornano la bozza e le sue correzioni; al secondo tentativo riesce", async () => {
      const { store, d } = await withMessage([down], { coach_text: "Le mie correzioni." });
      expect((await finishRegeneration(d, (await store.regenerate("r1"))!)).ok).toBe(false);
      expect(store.rows[0]).toMatchObject({ status: "draft", coach_text: "Le mie correzioni." });
      const again = (await store.regenerate("r1"))!;
      expect(await finishRegeneration(d, again)).toMatchObject({ ok: true, id: again, status: "draft" });
    });

    it("sedute tolte nel frattempo: niente da valutare, e il messaggio resta", async () => {
      const { store, d } = await withMessage([], { status: "approved", approved_at: "x" });
      store.workouts = [];
      expect(await finishRegeneration(d, (await store.regenerate("r1"))!)).toMatchObject({ ok: false, error: expect.stringContaining("niente da valutare") });
      expect(store.rows[0].status).toBe("approved");
    });

    it("pagina chiusa a metà: se poi fallisce anche il giro automatico, il messaggio torna", async () => {
      const refusal: LlmResult = { ok: true, output: null, stopReason: "refusal", model: "m" };
      const { store, d } = await withMessage([refusal], { status: "approved", approved_at: "x", output_text: "Il messaggio del coach." });
      await store.regenerate("r1");
      await runScheduled(d);
      expect(store.rows).toHaveLength(1);
      expect(store.rows[0]).toMatchObject({ status: "approved", output_text: "Il messaggio del coach." });
    });

    it("dati che non si leggono: conta come tentativo, il messaggio torna e gli altri atleti vanno avanti", async () => {
      const { store, d } = await withMessage([], { status: "approved", approved_at: "x", output_text: "Il messaggio del coach." });
      store.approvedWorkouts = async () => { throw new Error("rete"); };
      expect(await finishRegeneration(d, (await store.regenerate("r1"))!)).toMatchObject({ ok: false, id: "r1", error: expect.stringContaining("Non riesco a leggere") });
      expect(store.rows).toHaveLength(1);
      await store.regenerate("r1");
      expect((await runScheduled(d)).processed).toHaveLength(1);
      expect(store.rows).toHaveLength(1);
      expect(store.rows[0]).toMatchObject({ status: "approved", output_text: "Il messaggio del coach." });
    });

    it("rimasta a metà: al primo giro automatico che non riesce il messaggio torna, anche senza più sedute", async () => {
      const { store, d } = await withMessage([down], { status: "approved", approved_at: "x" });
      await store.regenerate("r1");
      await runScheduled(d);
      expect(store.rows.map((r) => r.status)).toEqual(["approved"]);
      await store.regenerate("r1");
      store.workouts = [];
      await runScheduled(d);
      expect(store.rows.map((r) => r.status)).toEqual(["approved"]);
    });

    it("una versione preparata a settimana in corso e mai toccata non torna: si ritenta quella della settimana conclusa", async () => {
      const { store, d } = await withMessage([down], { created_at: "2026-10-16T10:00:00Z" });
      await runScheduled(d);
      expect(store.rows.map((r) => r.status)).toEqual(["superseded", "analyzed"]);
      await runScheduled(d);
      expect(store.rows.map((r) => r.status)).toEqual(["superseded", "draft"]);
    });

    it("senza un messaggio di prima resta l'errore, come oggi", async () => {
      const store = new MemoryStore();
      const { d } = deps(store, { llm: [{ ok: false, error: "x", transient: false }, { ok: false, error: "x", transient: false }] });
      await runScheduled(d);
      expect(store.rows[0].status).toBe("generation_failed");
      expect(await finishRegeneration(d, (await store.regenerate("r1"))!)).toMatchObject({ ok: true, status: "generation_failed" });
    });
  });
});
