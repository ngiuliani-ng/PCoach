// Una settimana vissuta (5–11 ottobre, oggi sabato 10): svolta, in parte, senza attivita', mai inviata, segnata a mano,
// da verificare e non partita. Serve alle schermate e ai percorsi della Settimana (ADR 0092).
import { ATHLETE_ID, createState, type MockState } from "./mockBackend";

const t = (seconds: number, zone: number, role = "steady") => ({ kind: "step", role, duration: { type: "time", seconds }, target: { zone } });
const steps = (...list: unknown[]) => ({ version: 2, steps: list });

export function livedWeek(): MockState {
  const s = createState();
  const base = s.tables.workouts.find((w) => w.title === "Lungo")!;
  const put = (title: string, day: string, more: Record<string, unknown> = {}, sync: Record<string, unknown> | null = {}) => {
    const id = `0000000a-0000-4000-8000-0000000000${day.slice(-2)}`;
    s.tables.workouts.push({ ...base, id, athlete_id: ATHLETE_ID, planned_date: day, title, revision: 1, status: "approved", ...more });
    if (sync) s.tables.workout_sync.push({
      workout_id: id, provider: "intervals_icu", remote_event_id: 700 + Number(day.slice(-2)), external_id: `pcoach:${id}`, synced_revision: 1, synced_date: day,
      remote_updated: "t1", state: "synced", pending_delete: false, create_uncertain: false, last_error: null, last_warning: null, ...sync
    });
    if (sync && sync.remote_event_id !== null) s.remoteEvents.set(700 + Number(day.slice(-2)), "t1");
    return id;
  };
  const done = (minutes: number, more: Record<string, unknown> = {}) => ({ completed_at: "2026-10-09T08:00:00Z", completion_source: "intervals", activity_minutes: minutes, activity_rpe: 6, completion_outcome: "completed", ...more });
  put("Corsa facile", "2026-10-05", { ...done(47), completed_activity_id: "i1" });
  put("Soglia 3 × 10'", "2026-10-06", {
    ...done(41, { completion_outcome: "partial", activity_rpe: null }), completed_activity_id: "i2",
    structure: steps(t(900, 2, "warmup"), { kind: "repeat", count: 3, label: "Serie principale", steps: [t(600, 4, "work"), t(180, 1, "recovery")] }, t(600, 1, "cooldown"))
  });
  put("Bici con salite medie e finale in progressione", "2026-10-07", { discipline: "cycling", primary_target: "power", structure: steps(t(1200, 2, "warmup"), t(3600, 3), t(600, 1, "cooldown")) });
  put("Forza generale", "2026-10-08", { discipline: "strength", structure: null, duration_min: 50, primary_target: "none" }, null);
  put("Tecnica in vasca", "2026-10-10", { ...done(40, { completion_source: "manual" }), completed_activity_id: null, discipline: "swimming", structure: steps(t(2400, 2)) });
  put("Lungo collinare", "2026-10-11", { needs_review: "Domenica ha al massimo 1 h: sono 1 h 30.", structure: steps(t(5400, 2)) }, { state: "error", remote_event_id: null, synced_revision: 0, last_error: "Intervals.icu ha risposto 503." });
  return s;
}
