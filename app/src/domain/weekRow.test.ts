import { describe, expect, it } from "vitest";
import type { SyncRow } from "@shared/workouts/sync.ts";
import { buildIntervalsEvent, intervalsPayloadHash } from "@shared/workouts/intervals.ts";
import type { SendableWorkout } from "./sendPlan";
import { pendingReview, sendLabel, toDecide } from "./sendReview";
import { rowWord } from "./weekRow";

const TODAY = "2027-01-06";
const w = (id: string, over: Partial<SendableWorkout> & { completion_outcome?: string } = {}) => ({
  id, planned_date: "2027-01-07", discipline: "running", title: id, objective: "", notes_for_athlete: "", duration_min: null,
  structure: { version: 2, steps: [{ kind: "step", role: "steady", duration: { type: "time", seconds: 2700 }, target: { zone: 2 } }] },
  primary_target: "pace", status: "approved", revision: 1, completed_at: null, needs_review: null, superseded_by: null, ...over
}) as SendableWorkout;
const row = (x: SendableWorkout, over: Partial<SyncRow> = {}): SyncRow => ({
  workout_id: x.id, remote_event_id: 1, synced_revision: 1, synced_date: x.planned_date, remote_updated: "t1", state: "synced", pending_delete: false,
  create_uncertain: false, last_error: null, last_warning: null, synced_hash: intervalsPayloadHash(buildIntervalsEvent(x.id, x)), ...over
});
const word = (x: SendableWorkout, r?: SyncRow, neverSent = false) => rowWord(x, r, TODAY, neverSent)?.text ?? "";

describe("la parola di una riga (ADR 0092)", () => {
  it("una sola, la più importante", () => {
    expect(word(w("a"), row(w("a")))).toBe("");
    expect(word(w("a"))).toBe("da inviare");
    expect(word(w("a", { revision: 2 }), row(w("a")))).toBe("da inviare");
    expect(word(w("a", { status: "draft" }))).toBe("bozza");
    expect(word(w("a", { status: "draft", needs_review: "Troppo lunga" }))).toBe("da verificare");
    expect(word(w("a", { needs_review: "Troppo lunga" }), row(w("a"), { state: "error", last_error: "502" }))).toBe("da verificare");
    expect(word(w("a"), row(w("a"), { state: "error", last_error: "502" }))).toBe("non partita");
    expect(word(w("a"), row(w("a"), { last_warning: "Letta male" }))).toBe("da controllare");
  });
  it("tolte: si legge se devono ancora sparire dal calendario", () => {
    expect(word(w("a", { status: "cancelled" }), row(w("a"), { pending_delete: true }))).toBe("tolta, da inviare");
    expect(word(w("a", { status: "cancelled" }), row(w("a"), { pending_delete: true, last_error: "502" }))).toBe("non partita");
    expect(word(w("a", { status: "cancelled" }))).toBe("tolta");
  });
  it("passate: esito, e una bozza passata non è «senza attività»", () => {
    const past = { planned_date: "2027-01-05" };
    expect(word(w("a", { ...past, completed_at: "x" }))).toBe("svolta");
    expect(word(w("a", { ...past, completed_at: "x", completion_outcome: "partial" }))).toBe("in parte");
    expect(word(w("a", past), row(w("a", past)))).toBe("senza attività");
    expect(word(w("a", past), undefined, true)).toBe("mai inviata");
    expect(word(w("a", { ...past, status: "draft" }))).toBe("mai inviata");
    // Spostata indietro senza inviarla: sul calendario e' ancora piu' avanti.
    const moved = w("a", { ...past, revision: 2 });
    expect(word(moved, row(moved, { synced_date: "2027-01-09" }), true)).toBe("da decidere");
    // Il feedback ne sa di piu' (ADR 0093).
    const known = (g: "done" | "partial" | "nodata" | "missing" | "unsent") => rowWord(w("a", past), row(w("a", past)), TODAY, false, g)?.text;
    expect([known("done"), known("partial"), known("nodata"), known("missing"), known("unsent")]).toEqual(["svolta", "in parte", "senza dati", "senza attività", "mai inviata"]);
  });
});

describe("sedute da decidere", () => {
  it("solo quelle con il giorno passato, ancora sul calendario da oggi in poi", () => {
    const [moved, past, done] = [w("m", { planned_date: "2027-01-05" }), w("p", { planned_date: "2027-01-05" }), w("d", { planned_date: "2027-01-05", completed_at: "2027-01-05T10:00:00Z" })];
    const rows = { m: row(moved, { synced_date: "2027-01-09" }), p: row(past), d: row(done, { synced_date: "2027-01-09" }) };
    expect(toDecide([moved, past, done], rows, "2027-01-04", "2027-01-10", TODAY).map((x) => x.id)).toEqual(["m"]);
  });
});

describe("numero sul pulsante", () => {
  it("una seduta senza la sua soglia non si conta: si sa anche prima di leggere Intervals.icu", () => {
    const list = [w("corsa", { status: "draft" }), w("nuoto", { status: "draft", discipline: "swimming" })];
    const r = pendingReview(list, {}, "2027-01-04", "2027-01-10", TODAY, undefined, { missing: ["swimming"], missingHr: [] });
    expect([r.rows.map((x) => x.workoutId), r.holds.map((x) => [x.workoutId, x.reason])]).toEqual([["corsa"], [["nuoto", "blocked"]]]);
    expect(pendingReview(list, {}, "2027-01-04", "2027-01-10", TODAY).rows).toHaveLength(2);
  });
  const label = (list: SendableWorkout[], rows: SyncRow[] = []) => sendLabel(pendingReview(list, Object.fromEntries(rows.map((r) => [r.workout_id, r])), "2027-01-04", "2027-01-10", TODAY).rows);
  it("conta solo ciò che parte", () => {
    expect(label([w("a"), w("b", { needs_review: "Troppo lunga" }), w("c", { planned_date: "2027-01-05" })])).toBe("Invia");
    expect(label([w("a", { needs_review: "Troppo lunga" })])).toBeNull();
  });
  it("dice che cosa succede", () => {
    const [edited, gone] = [w("e", { revision: 2 }), w("g", { status: "cancelled" })];
    const rows = [row(edited), row(gone, { remote_event_id: 2, pending_delete: true })];
    expect(label([edited, gone], rows)).toBe("Invia 2 modifiche");
    expect(label([w("a", { status: "draft" })])).toBe("Approva e invia");
    expect(label([w("a", { status: "draft" }), w("b", { status: "draft" })])).toBe("Approva e invia 2 sedute");
    expect(label([w("a"), edited], rows)).toBe("Invia 2 sedute");
  });
});
