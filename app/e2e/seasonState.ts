// Una stagione finta (ADR 0093): lunedì 12 ottobre 2026, otto settimane alle spalle e la gara A il 29 novembre. Serve a
// Feedback, Percorso e Storico: la settimana 5–11 ottobre ha un po' di tutto e il suo messaggio è ancora da approvare.
import type { Page } from "@playwright/test";
import { ATHLETE_ID, createState, type MockState } from "./mockBackend";

type Row = Record<string, unknown>;
export const MONDAY = new Date("2026-10-12T08:30:00+02:00");
/** Va chiamata dopo `installMockBackend`, che ferma l'orologio al sabato prima. */
export const onMonday = (page: Page) => page.clock.setFixedTime(MONDAY);

const t = (minutes: number, zone: number, role = "steady") => ({ kind: "step", role, duration: { type: "time", seconds: minutes * 60 }, target: { zone } });
const reps = (count: number, work: number, zone: number, rest: number) => ({ kind: "repeat", count, label: "Serie principale", steps: [t(work, zone, "work"), t(rest, 1, "recovery")] });
const steps = (...list: unknown[]) => ({ version: 2, steps: list });
const add = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Fase e quota di ogni settimana del piano, dal 17 agosto alla gara. */
const WEEKS: [string, number][] = [
  ["carico 1 di 3", 0.8], ["carico 2 di 3", 0.88], ["carico 3 di 3", 0.96], ["scarico", 0.6], ["carico 1 di 3", 0.9], ["carico 2 di 3", 0.98], ["carico 3 di 3", 1.06], ["scarico", 0.66],
  ["carico 1 di 3", 1], ["carico 2 di 3", 1.08], ["carico 3 di 3", 1.16], ["scarico", 0.7], ["carico 1 di 3", 1.05], ["tapering", 0.72], ["gara", 0.4]
];
export const FIRST = "2026-08-17";
export const LAST_WEEK = "2026-10-05";

type Outcome = "ok" | "partial" | "missing" | "harder" | "unsent" | "norpe";
/** Che cosa è andato storto, settimana per settimana: giorno (0 = lunedì) → esito. Le altre sono svolte. */
const TROUBLE: Record<number, Record<number, Outcome>> = { 0: { 3: "missing" }, 2: { 1: "partial", 5: "missing" }, 3: {}, 4: { 6: "partial" }, 5: { 3: "harder" }, 6: { 0: "missing", 2: "missing", 5: "missing" }, 7: { 1: "partial", 2: "missing", 3: "harder", 4: "norpe", 5: "partial" } };

export function seasonState(): MockState {
  const s = createState();
  const base = s.tables.workouts[0];
  const [review] = s.tables.weekly_reviews;
  const data = s.tables.athletes[0].data as { goals: { target_events: Row[] }; training_status: { load_metrics_log: Row[] } };
  data.goals.target_events = [
    { date: "2026-11-29", name: "Maratona dei Colli", priority: "A", discipline: "running", distance_or_duration: "42,2 km", target_result: "3 h 40" },
    { date: "2026-10-25", name: "Dieci km del Parco", priority: "B", discipline: "running", distance_or_duration: "10 km", target_result: "" }
  ];
  data.training_status.load_metrics_log = Array.from({ length: 84 }, (_, i) => {
    const ctl = 34 + i * 0.17 + Math.sin(i / 9) * 2;
    const atl = ctl + Math.sin(i / 4.4) * 11 - 3;
    return { date: add("2026-07-21", i), ctl: +ctl.toFixed(1), atl: +atl.toFixed(1), tsb: +(ctl - atl).toFixed(1) };
  });
  Object.assign(s.tables.training_plans[0], { name: "Verso la Maratona dei Colli", start_date: FIRST, end_date: "2026-11-29", weeks_meta: WEEKS.map(([phase], i) => ({ week_start: add(FIRST, i * 7), label: phase, phase, is_deload: phase === "scarico" })) });
  s.tables.workouts = [];
  s.tables.workout_sync = [];
  s.remoteEvents.clear();
  let n = 0;
  const put = (over: Row, sent = true) => {
    const id = `0000000b-0000-4000-8000-${String(++n).padStart(12, "0")}`;
    const w: Row = { ...base, id, revision: 1, status: "approved", ...over };
    s.tables.workouts.push(w);
    if (sent) {
      s.tables.workout_sync.push({ workout_id: id, provider: "intervals_icu", remote_event_id: 2000 + n, external_id: `pcoach:${id}`, synced_revision: 1, synced_date: w.planned_date, remote_updated: "t1", state: "synced", pending_delete: false, create_uncertain: false, last_error: null, last_warning: null });
      s.remoteEvents.set(2000 + n, "t1");
    }
    return w;
  };
  WEEKS.forEach(([phase, k], i) => {
    const monday = add(FIRST, i * 7);
    const m = (minutes: number) => Math.max(20, Math.round((minutes * k) / 5) * 5);
    const past = monday <= LAST_WEEK;
    // Oltre le due settimane che iniziano le sedute ci sono fino al 15 novembre: dopo il piano è vuoto.
    if (monday > "2026-11-09") return;
    const list: [number, Row, number][] = [
      [0, { discipline: "strength", title: "Forza generale", structure: null, duration_min: 45, primary_target: "none" }, 45],
      [1, { title: "Soglia 4 × 8'", structure: steps(t(15, 2, "warmup"), reps(4, 8, 4, 2), t(10, 1, "cooldown")) }, 65],
      [2, { discipline: "cycling", primary_target: "power", title: "Bici facile sui colli", structure: steps(t(m(80), 2)) }, m(80)],
      [3, { title: "Corsa facile", structure: steps(t(m(50), 2)) }, m(50)],
      [4, { discipline: "swimming", title: "Tecnica in vasca", structure: steps(t(40, 2)) }, 40],
      [5, { discipline: "cycling", primary_target: "power", title: "Bici con salite medie e finale in progressione", structure: steps(t(20, 2, "warmup"), t(m(95), 3), t(10, 1, "cooldown")) }, m(95) + 30],
      [6, { title: "Lungo collinare", structure: steps(t(m(120), 2)) }, m(120)]
    ];
    for (const [day, over, minutes] of list) {
      const date = add(monday, day);
      const outcome = past ? TROUBLE[i]?.[day] ?? "ok" : null;
      const performed = outcome && outcome !== "missing" && outcome !== "unsent";
      const got = outcome === "partial" ? Math.round(minutes * 0.55) : minutes + ((i + day) % 3) - 1;
      const w = put({
        planned_date: date, ...over,
        ...(performed ? { completed_at: `${date}T17:00:00Z`, completion_source: "intervals", completed_activity_id: `act-${i}-${day}`, completion_outcome: outcome === "partial" ? "partial" : "completed", activity_minutes: got, activity_rpe: outcome === "norpe" ? null : outcome === "harder" ? 7 : day === 1 || day === 5 ? 7 : 4 } : {})
      }, monday <= "2026-10-12");
      if (i === 5 && day === 4) put({ planned_date: date, title: "Corsa in pista", status: "superseded", superseded_by: w.id }, false);
      if (i === 5 && day === 2) put({ planned_date: date, title: "Forza massima", discipline: "strength", structure: null, duration_min: 45, primary_target: "none", status: "cancelled" }, false);
    }
  });
  // ---------- Feedback ----------
  const weekday = ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"];
  const inputOf = (start: string) => {
    const input = structuredClone(review.input) as { sessions: Row[]; activities: Row[]; metrics: { sessions: Row; completion_rate: Row }; response: { wellness: Record<string, Row> } };
    const list = s.tables.workouts.filter((w) => w.status === "approved" && String(w.planned_date) >= start && String(w.planned_date) <= add(start, 6));
    const minutes = (w: Row) => (w.structure ? (w.structure as { steps: Row[] }).steps.reduce((sum, x) => sum + (x.kind === "repeat" ? Number(x.count) * (x.steps as Row[]).reduce((a, y) => a + Number((y.duration as Row).seconds), 0) : Number((x.duration as Row).seconds)), 0) / 60 : Number(w.duration_min));
    input.sessions = list.map((w) => {
      const outcome = !w.completed_at ? "not_recorded" : w.completion_outcome === "partial" ? "partial" : "completed";
      const easy = /facile|Lungo|Tecnica/.test(String(w.title));
      return {
        workout_id: w.id, date: w.planned_date, weekday: weekday[(new Date(`${w.planned_date}T12:00:00Z`).getUTCDay() + 6) % 7], discipline: w.discipline, title: w.title, outcome,
        activity_ids: w.completed_activity_id ? [w.completed_activity_id] : [], easy, planned_minutes: minutes(w), done_minutes: w.activity_minutes ?? null, rpe: w.activity_rpe ?? null, key_session: !easy, quality: null
      };
    });
    input.activities = list.filter((w) => w.completed_activity_id).map((w) => ({ activity_id: w.completed_activity_id, date: w.planned_date, weekday: "", discipline: w.discipline, minutes: w.activity_minutes, rpe: w.activity_rpe, classification: "matched", workout_id: w.id }));
    if (start === LAST_WEEK) {
      input.activities.push({ activity_id: "extra-1", date: "2026-10-09", weekday: "venerdì", discipline: "cycling", minutes: 40, classification: "extra" });
      input.response.wellness.sleep_hours = { week_mean: 6.1, week_days: 7, baseline_mean_28d: 7.2, baseline_days: 28, change_pct: -15 };
    }
    const count = (o: string) => input.sessions.filter((x) => x.outcome === o).length;
    Object.assign(input.metrics.sessions, { assigned: list.length, past: list.length, completed: count("completed"), partial: count("partial"), not_recorded: count("not_recorded"), extra: start === LAST_WEEK ? 1 : 0 });
    Object.assign(input.metrics.completion_rate, { numerator: count("completed"), denominator: list.length, value: count("completed") / list.length });
    return input;
  };
  const TEXTS: Record<string, string> = {
    "2026-09-28": "Ciao Giulia,\n\nsettimana tosta: quattro sedute su sette, con tre saltate. Capita. Questa settimana è di carico pieno: tieni facile il facile e arriva fresca a sabato.\n\nCoach",
    "2026-09-21": "Ciao Giulia,\n\nsette su sette. Il giovedì facile è venuto più duro del previsto: la prossima volta parti più piano.\n\nCoach"
  };
  s.tables.weekly_reviews = [
    {
      ...review, id: "fb-5ott", period_start: LAST_WEEK, period_end: "2026-10-11", input: inputOf(LAST_WEEK),
      output_text: "Ciao Giulia,\n\nsettimana a metà: quattro sedute su sette svolte e due accorciate. La soglia di martedì si è fermata a metà e la bici di mercoledì non è arrivata.\n\nLa corsa facile di giovedì è venuta più dura del previsto, RPE 7. Hai dormito meno del solito: per qualche giorno vai a letto prima.\n\nIl lungo di domenica è perfetto. Questa settimana si sale ancora un po': martedì di nuovo 4 × 8 minuti in soglia.\n\nCoach"
    },
    ...["2026-09-28", "2026-09-21"].map((start) => ({
      ...review, id: `fb-${start}`, period_start: start, period_end: add(start, 6), status: "approved", input: inputOf(start), output_text: TEXTS[start],
      generated_at: `${add(start, 7)}T06:06:00Z`, created_at: `${add(start, 7)}T06:05:00Z`, approved_at: `${add(start, 7)}T07:00:00Z`
    }))
  ];
  return s;
}
