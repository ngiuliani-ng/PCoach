import { describe, expect, it } from "vitest";
import type { OwnSession, OwnView } from "@shared/access/ownView.ts";
import { answerLines, asksOf, reportOn, reportTitle, saidLine, type ShownReport, withWaiting } from "./ownSay";
import type { Saying } from "../services/own";

const T = "2026-10-12"; // lunedi'
const session = (x: Partial<OwnSession> = {}): OwnSession => ({
  id: "a", slot: 0, planned_date: T, discipline: "running", title: "Corsa facile", notes_for_athlete: "", duration_min: null, structure: null, primary_target: "pace", done: null, said: null, ...x
});
const report = (x: Partial<ShownReport> = {}): ShownReport => ({
  id: "r", reason: "cannot", from_day: T, to_day: T, discipline: null, workout_ids: [], can_train: null, words: null, from_mood: false, state: "open", answer: null, answered_at: null, seen: false, ...x
});
const said = (x: Partial<NonNullable<OwnSession["said"]>> = {}) => ({ said: "done" as const, minutes: null, rpe: 6, words: null, ...x });
const done = { minutes: 45, rpe: null, partial: false, mine: false };

describe("che cosa si legge", () => {
  it("una segnalazione, con i giorni e lo sport", () => {
    expect(reportTitle(report(), T)).toBe("Hai scritto: non posso, oggi");
    expect(reportTitle(report({ from_day: "2026-10-13", to_day: "2026-10-22", discipline: "running" }), T)).toBe("Hai scritto: non posso, da domani a giovedì 22, solo corsa");
    expect(reportTitle(report({ reason: "low_energy", from_mood: true }), T)).toBe("Hai scritto: molta stanchezza, oggi");
    expect(reportTitle(report({ reason: null, from_day: "2026-10-11", to_day: "2026-10-11" }), T)).toBe("Hai scritto: che non riuscivi, ieri");
  });
  it("la risposta, seduta per seduta", () => {
    const item = (x: object) => ({ id: "a", title: "Soglia", day: T, what: "kept" as const, ...x });
    expect(answerLines(report({ state: "answered", answer: { absent: false, items: [item({ what: "moved", to: "2026-10-15" }), item({ title: "Lungo", day: "2026-10-13", what: "removed" })] } }), T)).toEqual(["Soglia, oggi: spostata a giovedì 15", "Lungo, domani: tolta"]);
    expect(answerLines(report({ state: "answered", to_day: "2026-10-14", answer: { absent: true, items: [] } }), T)).toEqual(["Assente da oggi a mercoledì 14"]);
    expect(answerLines(report({ state: "answered" }), T)).toEqual(["Ha letto quello che hai scritto."]);
  });
  it("che cosa ha detto di una seduta senza attività", () => {
    expect(saidLine(session({ said: said() }))).toBe("Hai scritto che l'hai fatta: i dati arrivano dall'orologio");
    expect(saidLine(session({ said: said({ said: "not_done" }) }))).toBe("Hai scritto che non l'hai fatta");
    expect(saidLine(session({ said: said(), done }))).toBe("");
  });
});

describe("che cosa si può dire", () => {
  it("dipende dal giorno e da che cosa ha già detto", () => {
    expect(asksOf(session(), [], T)).toEqual(["done", "cannot"]);
    expect(asksOf(session({ planned_date: "2026-10-14" }), [], T)).toEqual(["cannot"]);
    expect(asksOf(session({ planned_date: "2026-10-10" }), [], T)).toEqual(["done", "not_done"]);
    expect(asksOf(session({ done }), [], T)).toEqual(["tell"]);
    expect(asksOf(session({ said: said() }), [], T)).toEqual([]);
    expect(asksOf(session(), [report()], T)).toEqual(["done"]);
  });
  it("una segnalazione riguarda solo il suo sport e i suoi giorni", () => {
    expect(reportOn(session(), [report({ discipline: "cycling" })])).toBeNull();
    expect(reportOn(session({ planned_date: "2026-10-13" }), [report()])).toBeNull();
    expect(reportOn(session(), [report({ state: "answered" })])).toBeNull();
    expect(reportOn(session(), [report()])?.id).toBe("r");
  });
});

describe("senza rete", () => {
  const view = { today: T, from: "2026-10-05", to: "2026-10-25", sessions: [session(), session({ id: "b", planned_date: "2026-10-14" })], mood: null, better: false, reports: [report({ id: "old" })] } as unknown as OwnView;
  const say = (body: object): Saying => ({ key: "k", body: { day: T, ...body } as Saying["body"] });
  it("si vede ciò che ha scritto come se fosse partito, e che aspetta", () => {
    const r = withWaiting(view, [say({ action: "session", workout_id: "b", said: "not_done", words: "" }), say({ action: "report", id: "new", reason: "ill", from_mood: true, can_train: false }), say({ action: "withdraw", id: "old" })]);
    expect(r.view.mood).toBe("bad");
    expect(r.view.reports.map((x) => [x.id, x.waiting])).toEqual([["new", true]]);
    expect(r.view.sessions[1].said).toMatchObject({ said: "not_done", words: null });
    expect([...r.waiting]).toEqual(["b"]);
    expect(view.reports).toHaveLength(1);
  });
  it("una risposta di ieri non dice come sta oggi", () => expect(withWaiting(view, [say({ action: "mood", mood: "so_so", day: "2026-10-11" })]).view.mood).toBeNull());
});
