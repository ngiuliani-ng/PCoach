import { describe, expect, it } from "vitest";
import { ownRaces, ownThresholds, ownWeeks, ownWindow, seenAbsences, seenMessages, seenSessions, versionsNeeded, type OwnSession, type SentState, type StoredAbsence, type StoredSession } from "@shared/access/ownView.ts";

const TODAY = "2026-10-07"; // mercoledi'
const session = (x: Partial<StoredSession> = {}): StoredSession => ({
  id: "a", status: "approved", revision: 2, slot: 0, planned_date: "2026-10-08", discipline: "running", title: "Corsa facile", notes_for_athlete: "Piano.",
  duration_min: null, structure: null, primary_target: "pace", completed_at: null, completion_source: null, completion_outcome: null, completed_activity_id: null, completed_by_athlete: false, activity_minutes: null, activity_rpe: null, athlete_rpe: null, ...x
});
const sent = (x: Partial<SentState> = {}): SentState => ({ remote_event_id: 1, synced_revision: 2, synced_date: "2026-10-08", state: "synced", pending_delete: false, ...x });
const see = (w: StoredSession, s: SentState | null, versions: Parameters<typeof seenSessions>[1] = []) => seenSessions([{ workout: w, sent: s }], versions, "2026-09-28", "2026-10-18", TODAY);

describe("seenSessions", () => {
  it("mostra solo cio' che e' partito", () => {
    expect(see(session(), sent())).toHaveLength(1);
    expect(see(session(), null)).toEqual([]);
    expect(see(session({ status: "draft" }), null)).toEqual([]);
    expect(see(session(), sent({ state: "removed", remote_event_id: null }))).toEqual([]);
    expect(see(session(), sent({ state: "error", remote_event_id: null, synced_revision: 0, synced_date: null }))).toEqual([]);
  });
  it("una modifica non inviata lascia vedere la versione e il giorno di prima", () => {
    const now = session({ revision: 3, planned_date: "2026-10-10", title: "Ripetute", notes_for_athlete: "Nuova nota" });
    const before = { workout_id: "a", revision: 2, at: "", after: { planned_date: "2026-10-08", title: "Corsa facile", notes_for_athlete: "Piano." } };
    expect(versionsNeeded([{ workout: now, sent: sent() }])).toEqual(["a"]);
    expect(see(now, sent(), [before, { ...before, revision: 3, after: { title: "Ripetute" } }])[0]).toMatchObject({ planned_date: "2026-10-08", title: "Corsa facile", notes_for_athlete: "Piano." });
  });
  it("segnata dall'atleta: resta nel giorno che aveva lui, e la cambia finche' il coach non la registra (ADR 0103)", () => {
    const mine = { completed_at: "2026-10-06T12:00:00.000Z", completion_source: "manual", completed_by_athlete: true, activity_minutes: 40, activity_rpe: 5, athlete_rpe: 5 };
    const moved = session({ revision: 3, planned_date: "2026-10-10", ...mine });
    expect(see(moved, sent({ synced_date: "2026-10-06" }))[0]).toMatchObject({ planned_date: "2026-10-06", done: { mine: true } });
    expect(see(session({ planned_date: "2026-10-06", ...mine, completed_activity_id: "i9" }), sent({ synced_date: "2026-10-06" }))[0].done?.mine).toBe(false);
    // Il coach ha scritto un altro sforzo, ma Intervals.icu non ha risposto: l'ha gia' guardata lui.
    expect(see(session({ planned_date: "2026-10-06", ...mine, activity_rpe: 7 }), sent({ synced_date: "2026-10-06" }))[0].done?.mine).toBe(false);
  });
  it("rimessa in bozza dopo l'invio, l'atleta ha ancora quella sul calendario", () => {
    expect(see(session({ status: "draft" }), sent())).toHaveLength(1);
  });
  it("una seduta tolta si vede finche' il calendario non lo sa, ma non nei giorni passati", () => {
    const gone = session({ status: "cancelled" });
    expect(see(gone, sent({ pending_delete: true }))).toHaveLength(1);
    expect(see(gone, sent({ pending_delete: false }))).toEqual([]);
    expect(see({ ...gone, planned_date: "2026-10-05" }, sent({ pending_delete: true, synced_date: "2026-10-05" }))).toEqual([]);
    expect(see(session({ status: "superseded" }), sent({ pending_delete: true, remote_event_id: null }))).toEqual([]);
  });
  it("una seduta svolta si vede sempre, nel giorno in cui sta in PCoach", () => {
    const done = session({ completed_at: "2026-10-06T08:00:00Z", planned_date: "2026-10-06", completion_outcome: "short", activity_minutes: 31.4, activity_rpe: 6 });
    expect(see(done, sent())[0]).toMatchObject({ planned_date: "2026-10-06", done: { minutes: 31.4, rpe: 6, partial: true } });
    expect(see(done, null)).toHaveLength(1);
  });
  it("spostata senza inviare e fatta nel giorno di prima: resta quel giorno", () => {
    const moved = session({ planned_date: "2026-10-09", completion_source: "intervals", completed_at: "2026-10-08T17:00:00Z" });
    expect(see(moved, sent({ synced_date: "2026-10-08" }))[0].planned_date).toBe("2026-10-08");
    expect(see({ ...moved, completed_at: "2026-10-09T17:00:00Z" }, sent({ synced_date: "2026-10-08" }))[0].planned_date).toBe("2026-10-09");
    expect(see({ ...moved, completion_source: "manual" }, sent({ synced_date: "2026-10-08" }))[0].planned_date).toBe("2026-10-09");
  });
  it("esce solo cio' che serve, in ordine di giorno", () => {
    const more = { ...session(), objective: "Per il coach", needs_review: "zone cambiate", locked: true, absence_id: "x" };
    const out = seenSessions([{ workout: more, sent: sent() }, { workout: session({ id: "b", planned_date: "2026-10-06" }), sent: sent({ synced_date: "2026-10-06" }) }], [], "2026-09-28", "2026-10-18", TODAY);
    expect(out.map((s) => s.id)).toEqual(["b", "a"]);
    expect(Object.keys(out[1]).sort()).toEqual(["discipline", "done", "duration_min", "id", "notes_for_athlete", "planned_date", "primary_target", "said", "slot", "structure", "title"]);
    expect(seenSessions([{ workout: session(), sent: sent() }], [], "2026-10-09", "2026-10-18", TODAY)).toEqual([]);
  });
});

describe("seenAbsences", () => {
  const away = { start_date: "2026-10-12", end_date: "2026-10-14", max_minutes: null, remote_event_id: 5, remote_hash: '["2026-10-12","2026-10-14",null]', pending_delete: false };
  const seenAway = (rows: StoredAbsence[], sessions: OwnSession[] = []) => seenAbsences(rows, sessions, "2026-09-28", "2026-10-18");
  it("solo quelle sul calendario, e mai il motivo", () => {
    expect(seenAway([{ ...away, kind: "illness" } as never])).toEqual([{ from: "2026-10-12", to: "2026-10-14" }]);
    expect(seenAway([{ ...away, remote_event_id: null }, { ...away, max_minutes: 45, remote_hash: '["2026-10-12","2026-10-14",45]' }])).toEqual([]);
  });
  it("cambiata o tolta senza inviare: valgono i giorni che l'atleta ha sul calendario", () => {
    const there = [{ from: "2026-10-12", to: "2026-10-14" }];
    expect(seenAway([{ ...away, end_date: "2026-10-20" }])).toEqual(there);
    expect(seenAway([{ ...away, pending_delete: true }])).toEqual(there);
    expect(seenAway([{ ...away, max_minutes: 45 }])).toEqual(there);
    expect(seenAway([{ ...away, remote_hash: null }])).toEqual(there);
    expect(seenAway([{ ...away, start_date: "2026-10-14", remote_hash: '["2026-10-20","2026-10-22",null]' }])).toEqual([]);
  });
  it("un giorno solo conta se non resta niente da fare", () => {
    const one = { ...away, end_date: "2026-10-12", remote_event_id: null };
    expect(seenAway([one])).toHaveLength(1);
    expect(seenAway([one], see(session({ planned_date: "2026-10-12" }), sent({ synced_date: "2026-10-12" })))).toEqual([]);
  });
});

describe("seenMessages", () => {
  const m = (x: object) => ({ period_start: "2026-09-28", revision: 1, status: "approved", output_text: "Ciao.", approved_at: "2026-10-05T07:00:00Z", ...x });
  it("vale l'ultimo testo approvato di ogni settimana", () => {
    expect(seenMessages([m({ status: "superseded" }), m({ revision: 2, status: "draft", output_text: "Nuovo", approved_at: null }), m({ period_start: "2026-09-21", output_text: "Prima." })]))
      .toEqual([{ week: "2026-09-28", at: "2026-10-05T07:00:00Z", text: "Ciao." }, { week: "2026-09-21", at: "2026-10-05T07:00:00Z", text: "Prima." }]);
    expect(seenMessages([m({ status: "superseded" }), m({ revision: 2, output_text: "Nuovo" })])[0].text).toBe("Nuovo");
  });
  it("una bozza o un testo vuoto non si vedono", () => {
    expect(seenMessages([m({ status: "draft", approved_at: null }), m({ period_start: "2026-09-21", output_text: " " })])).toEqual([]);
  });
});

describe("gare e strada", () => {
  const meta = (week_start: string, phase: string) => ({ week_start, label: "", is_deload: phase === "scarico", phase });
  const plan = { status: "active", start_date: "2026-09-28", end_date: "2026-10-25", created_at: "2026-09-20T00:00:00Z", weeks_meta: [meta("2026-09-28", "carico 1 di 3"), meta("2026-10-05", "carico 2 di 3"), meta("2026-10-12", "scarico"), meta("2026-10-19", "")] };
  it("dal piano di adesso alla gara principale, anche dove il piano manca", () => {
    const races = ownRaces([{ name: "Mezza", date: "2026-11-01", priority: "A", discipline: "running", note: "privata" }, { name: "Senza data", date: "" }]);
    expect(races).toEqual([{ name: "Mezza", date: "2026-11-01", priority: "A", discipline: "running", distance: null, goal: null }]);
    expect(ownWeeks([plan], races, TODAY)).toEqual([
      { week: "2026-09-28", phase: "load" }, { week: "2026-10-05", phase: "load" }, { week: "2026-10-12", phase: "easy" }, { week: "2026-10-19", phase: "load" }, { week: "2026-10-26", phase: null }]);
  });
  it("senza un piano, o con il piano finito, non c'e' una strada", () => {
    expect(ownWeeks([], [], TODAY)).toEqual([]);
    expect(ownWeeks([plan], [], "2026-11-20")).toEqual([]);
  });
});

it("delle soglie escono solo i valori, e la finestra e' di tre settimane", () => {
  const t = ownThresholds({ cycling: { zone_system: "7-zone", thresholds_log: [{ date: "2026-09-01", ftp_watts: 275, note: "stanco", test_type: "20 min" }, { date: "2026-09-10", lthr_bpm: 160, max_hr_bpm: 185 }, { date: "2026-09-12", max_hr_bpm: 186 }], indoor_pct: 5 } });
  expect(t.cycling).toEqual({ zone_system: "7-zone", measure: null, thresholds_log: [{ date: "2026-09-01", ftp_watts: 275 }, { date: "2026-09-10", lthr_bpm: 160 }] });
  expect(t.running?.thresholds_log).toEqual([]);
  expect(ownWindow(TODAY)).toEqual({ from: "2026-09-28", to: "2026-10-18" });
});
