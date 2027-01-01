// Giulia ha scritto al coach (ADR 0103): due sedute domani, e una segnalazione che le riguarda. Oggi e' sabato 10 ottobre.
import { beforeOf, type SessionBefore } from "../../supabase/functions/_shared/access/reports.ts";
import { ATHLETE_ID, createState, type MockState, onCalendar, step, workout } from "./mockBackend";

type Row = Record<string, unknown>;
export const RUN = "0000000b-0000-4000-8000-000000000001";
export const SWIM = "0000000b-0000-4000-8000-000000000002";

export function reportRow(s: MockState, ids: string[], over: Row = {}): Row {
  const before = ids.map((id) => beforeOf(s.tables.workouts.find((w) => w.id === id) as unknown as SessionBefore));
  return {
    id: "0000000c-0000-4000-8000-000000000001", athlete_id: ATHLETE_ID, reason: "cannot", from_day: "2026-10-11", to_day: "2026-10-11", discipline: null, workout_ids: ids, before: structuredClone(before),
    can_train: null, words: "turno di lavoro", from_mood: false, state: "open", answer: null, answered_at: null, seen_at: null, created_at: "2026-10-10T07:00:00Z", ...over
  };
}

export function reportState(change?: (s: MockState) => void): MockState {
  const s = createState();
  const put = (id: string, planned_date: string, slot: number, event: number, over: Row) => { s.tables.workouts.push(workout({ id, planned_date, slot, ...over })); onCalendar(s, id, event); };
  put(RUN, "2026-10-11", 0, 651, { title: "Progressivo", structure: { version: 2, steps: [step(3600, 2), step(1200, 3)] } });
  put(SWIM, "2026-10-11", 1, 652, { title: "Nuoto continuo", discipline: "swimming", structure: { version: 2, steps: [step(2400, 2)] } });
  for (const event of [651, 652]) s.remoteEvents.set(event, "t1");
  s.tables.athlete_reports = [reportRow(s, [RUN])];
  s.tables.athlete_moods = [];
  s.tables.session_reports = [];
  change?.(s);
  return s;
}
/** Male da giovedi', con una malattia detta oggi: nessuna seduta la riguarda. */
export function illState(): MockState {
  return reportState((s) => {
    s.tables.athlete_reports = [reportRow(s, [], { reason: "ill", from_day: "2026-10-10", to_day: "2026-10-10", words: "febbre", from_mood: true, can_train: false })];
    s.tables.athlete_moods = [["2026-10-08", "so_so"], ["2026-10-09", "so_so"], ["2026-10-10", "bad"]].map(([day, mood]) => ({ athlete_id: ATHLETE_ID, day, mood }));
  });
}
