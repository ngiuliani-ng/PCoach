import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
const calls: string[] = [];
let failing = "";
let onRead: (table: string) => void = () => {};
vi.mock("../services/supabase", () => {
  const query = (table: string) => {
    let patch: Row | null = null;
    const q: Record<string, unknown> = {
      update: (p: Row) => { patch = p; return q; },
      then: (done: (r: unknown) => void) => {
        const name = patch ? `${table}!` : table;
        calls.push(name);
        if (patch && failing !== name) tables[table].forEach((r) => Object.assign(r, patch));
        if (!patch) onRead(table);
        const data = structuredClone(tables[table] ?? []);
        setTimeout(() => done(failing === name ? { data: null, error: { code: "x" } } : { data, error: null }));
      }
    };
    for (const m of ["select", "eq", "neq", "gte", "lte", "in", "is", "or", "order"]) q[m] = () => q;
    return q;
  };
  return { supabase: { from: query } };
});
vi.mock("../composables/useNextUi", () => ({ nextUi: { value: true } }));
vi.mock("./athletes", () => ({ useAthletesStore: () => ({ currentId: "A", athletes: {}, paceContexts: {} }) }));
vi.mock("./absences", () => ({ useAbsencesStore: () => ({ loaded: true, absences: [] }) }));

import { useSettleReports } from "../composables/useSettleReports";
import { todayISO } from "../constants";
import { buildIntervalsEvent, intervalsPayloadHash } from "@shared/workouts/intervals.ts";
import { useReportsStore } from "./reports";
import { useWorkoutsStore } from "./workouts";

const T = todayISO();
const structure = { version: 2, steps: [{ kind: "step", role: "steady", duration: { type: "time", seconds: 3600 }, target: { zone: 2 } }] };
const session = { id: "w", athlete_id: "A", planned_date: T, slot: 0, discipline: "running", title: "Corsa", objective: "", notes_for_athlete: "", duration_min: null, structure, primary_target: "pace", status: "approved", revision: 1, completed_at: null, needs_review: null, superseded_by: null };
const sync = { workout_id: "w", remote_event_id: 1, synced_revision: 1, synced_date: T, state: "synced", pending_delete: false, synced_hash: intervalsPayloadHash(buildIntervalsEvent("w", session as never)) };
const report = { id: "r", athlete_id: "A", reason: "cannot", from_day: T, to_day: T, discipline: null, workout_ids: ["w"], before: [session], can_train: null, words: null, from_mood: false, state: "open", answer: null, answered_at: null, seen_at: null, created_at: `${T}T07:00:00Z` };
const quiet = async () => { for (let i = 0; i < 12; i++) { await nextTick(); await new Promise((r) => setTimeout(r)); } };
const count = (t: string) => calls.filter((c) => c === t).length;

describe("una segnalazione si chiude solo con sedute lette dopo", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    Object.assign(tables, structuredClone({ workouts: [session], workout_sync: [sync], training_plans: [], athlete_reports: [], athlete_moods: [], session_reports: [] }));
    calls.length = 0; failing = ""; onRead = () => {};
  });
  /** La scheda e' aperta da un po'; poi la seduta cambia altrove e arriva la segnalazione sulla seduta com'e' adesso. */
  async function arrives() {
    const workouts = useWorkoutsStore(), reports = useReportsStore();
    useSettleReports();
    await workouts.load("A"); await quiet();
    const now = { ...session, title: "Corsa lunga", revision: 2, structure: { ...structure, steps: [{ ...structure.steps[0], duration: { type: "time", seconds: 5400 } }] } };
    tables.workouts = [now];
    tables.workout_sync = [{ ...sync, synced_revision: 2, synced_hash: intervalsPayloadHash(buildIntervalsEvent("w", now as never)) }];
    tables.athlete_reports = [{ ...report, before: [now] }];
    return { workouts, reports };
  }
  it("quelle rimaste in memoria non sono una risposta: si rileggono, una volta", async () => {
    const { workouts, reports } = await arrives();
    await reports.refresh(); await quiet();
    expect([workouts.byId("w")?.title, count("workouts"), count("athlete_reports!"), reports.rows[0].state]).toEqual(["Corsa lunga", 2, 0, "open"]);
    await reports.refresh(); await quiet();
    expect(count("workouts")).toBe(2);
  });
  it("la rilettura non riesce: la pagina resta com'è, non si chiude niente, e si riprova alla prossima", async () => {
    const { workouts, reports } = await arrives();
    failing = "workouts";
    await reports.refresh(); await quiet();
    expect([workouts.loadError, workouts.byId("w")?.title, count("workouts"), reports.rows[0].state]).toEqual(["", "Corsa", 2, "open"]);
    failing = "";
    await reports.refresh(); await quiet();
    expect([workouts.byId("w")?.title, count("workouts"), reports.rows[0].state]).toEqual(["Corsa lunga", 3, "open"]);
  });
  it("cambiata dal coach durante la rilettura: vale la sua", async () => {
    const { workouts, reports } = await arrives();
    onRead = (t) => { if (t === "workouts") workouts.workouts = workouts.workouts.map((w) => ({ ...w, title: "Del coach" })); };
    await reports.refresh(); await quiet();
    expect([workouts.byId("w")?.title, reports.rows[0].state]).toEqual(["Del coach", "open"]);
  });
  it("la chiusura non riesce: si riprova alla prossima lettura, non di continuo", async () => {
    const { workouts, reports } = await arrives();
    await reports.refresh(); await quiet();
    tables.workouts = [{ ...tables.workouts[0], status: "cancelled" }];
    tables.workout_sync = [{ ...tables.workout_sync[0], state: "removed", remote_event_id: null }];
    failing = "athlete_reports!";
    await workouts.reload(); await quiet();
    expect([count("athlete_reports!"), reports.rows[0].state]).toEqual([1, "open"]);
    failing = "";
    await reports.refresh(); await quiet();
    expect([count("athlete_reports!"), reports.rows[0].state]).toEqual([2, "answered"]);
  });
  it("cambiata e partita dopo: si chiude da sé", async () => {
    const { workouts, reports } = await arrives();
    await reports.refresh(); await quiet();
    tables.workouts = [{ ...tables.workouts[0], status: "cancelled" }];
    await workouts.reload(); await quiet();
    expect(reports.rows[0].state).toBe("open");
    tables.workout_sync = [{ ...tables.workout_sync[0], state: "removed", remote_event_id: null }];
    await workouts.reload(); await quiet();
    expect([reports.rows[0].state, reports.rows[0].answer?.items[0].what, count("athlete_reports!")]).toEqual(["answered", "removed", 1]);
  });
});
