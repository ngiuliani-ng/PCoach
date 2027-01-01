// Cambiare misura a uno sport (ADR 0105): quali sedute si passano, quali restano, e il ritorno.
import { describe, expect, it } from "vitest";
import { hasShortHrWork } from "@shared/workouts/measures.ts";
import { sweetSpotTarget, type TargetMetric, type ZoneTarget } from "@shared/workouts/structure.ts";
import { backPayload, measureSwitch, SWEET_SPOT_REASON, switchPayload } from "./measureSwitch";

const TODAY = "2027-01-04";
type S = Parameters<typeof measureSwitch>[2][number];
const w = (id: string, over: Partial<Record<keyof S, unknown>> = {}, target: ZoneTarget = { zone: 2 }, seconds = 1200): S => ({
  id, planned_date: TODAY, discipline: "cycling", title: "Seduta", objective: "", notes_for_athlete: "Bevi", duration_min: null, primary_target: "power", status: "approved",
  needs_review: null, locked: false, completed_at: null, revision: 3,
  structure: { version: 2, steps: [{ kind: "step", role: "work", duration: { type: "time", seconds }, target }] }, ...over
}) as unknown as S;
const ids = (list: S[]) => list.map((x) => x.id);
const HR = { cycling: "hr", running: "hr" } as const;

describe("sedute da passare", () => {
  it("da oggi in poi, da fare, non bloccate, nell'altra misura", () => {
    const list = [w("a"), w("ieri", { planned_date: "2027-01-03" }), w("fatta", { completed_at: "2027-01-04T10:00:00Z" }), w("ferma", { locked: true }), w("tolta", { status: "cancelled" }), w("gia", { primary_target: "hr" }), w("corsa", { discipline: "running", primary_target: "pace" })];
    const s = measureSwitch("cycling", HR, list, TODAY);
    expect([s.from, s.to, ids(s.move), ids(s.sweet)]).toEqual(["power", "hr", ["a"], []]);
  });
  it("di corsa solo quelle tutte in Z1 e Z2: le ripetute restano a passo", () => {
    const run = (id: string, zone: 2 | 4, primary_target: TargetMetric = "pace") => w(id, { discipline: "running", primary_target }, { zone });
    expect(ids(measureSwitch("running", HR, [run("facile", 2), run("ripetute", 4)], TODAY).move)).toEqual(["facile"]);
    // Tornando a passo, una di qualita' scritta apposta a battiti resta com'e'.
    expect(ids(measureSwitch("running", { cycling: "power", running: "pace" }, [run("facile", 2, "hr"), run("salita", 4, "hr")], TODAY).move)).toEqual(["facile"]);
  });
  it("con lo Sweet Spot restano in potenza e sono da verificare, una volta sola", () => {
    const list = [w("a"), w("ss", {}, sweetSpotTarget()), w("gia", { needs_review: SWEET_SPOT_REASON }, sweetSpotTarget())];
    const s = measureSwitch("cycling", HR, list, TODAY);
    expect([ids(s.move), ids(s.sweet)]).toEqual([["a"], ["ss"]]);
    const p = switchPayload("A", s);
    expect(p.items.map((x) => [x.id, x.revision, x.primary_target, x.needs_review])).toEqual([["a", 3, "hr", null], ["ss", 3, "power", SWEET_SPOT_REASON]]);
    // Il resto della seduta viaggia com'e'.
    expect(p.items[0]).toMatchObject({ notes_for_athlete: "Bevi", structure: list[0].structure });
    expect(p.items[0]).not.toHaveProperty("planned_date");
    expect(ids(measureSwitch("cycling", { cycling: "power", running: "pace" }, [w("hr", { primary_target: "hr" })], TODAY).move)).toEqual(["hr"]);
  });
  it("«Rimettile com'erano»: le stesse, tranne quelle toccate dopo", () => {
    const s = measureSwitch("cycling", HR, [w("a", { needs_review: "Il sabato non può" }), w("b"), w("c")], TODAY);
    const now = [w("a", { primary_target: "hr", revision: 4, needs_review: "Il sabato non può" }), w("b", { primary_target: "hr", revision: 5 })];
    const back = backPayload("A", s, now, new Map([["a", 4], ["b", 4], ["c", 4]]));
    expect(back.items.map((x) => [x.id, x.revision, x.primary_target, x.needs_review])).toEqual([["a", 4, "power", "Il sabato non può"]]);
  });
  it("un «da verificare» messo o tolto dopo il passaggio resta com'è", () => {
    const s = measureSwitch("cycling", HR, [w("a"), w("b", { needs_review: "Il sabato non può" }), w("ss", {}, sweetSpotTarget()), w("ss2", {}, sweetSpotTarget())], TODAY);
    const now = [w("a", { primary_target: "hr", needs_review: "Il sistema di zone è cambiato" }), w("b", { primary_target: "hr" }), w("ss", { needs_review: SWEET_SPOT_REASON }, sweetSpotTarget()), w("ss2", {}, sweetSpotTarget())];
    const back = backPayload("A", s, now, new Map(now.map((x) => [x.id, x.revision])));
    expect(back.items.map((x) => [x.id, x.needs_review])).toEqual([["a", "Il sistema di zone è cambiato"], ["b", null], ["ss", null]]);
  });
  it("una seduta già com'era non si rimette: accettata dal coach, o riportata a mano", () => {
    const s = measureSwitch("cycling", HR, [w("a"), w("ss", {}, sweetSpotTarget())], TODAY);
    const now = [w("a"), w("ss", {}, sweetSpotTarget())];
    expect(backPayload("A", s, now, new Map(now.map((x) => [x.id, x.revision]))).items).toEqual([]);
  });
  it("tornando in potenza lo Sweet Spot non è più da verificare; un altro motivo resta", () => {
    const list = [w("ss", { needs_review: SWEET_SPOT_REASON }, sweetSpotTarget()), w("sabato", { needs_review: "Il sabato non può" }, sweetSpotTarget())];
    expect(ids(measureSwitch("cycling", HR, list, TODAY).sweet)).toEqual([]);
    const s = measureSwitch("cycling", { cycling: "power", running: "pace" }, list, TODAY);
    expect(switchPayload("A", s).items.map((x) => [x.id, x.primary_target, x.needs_review])).toEqual([["ss", "power", null]]);
    const now = [w("ss", { revision: 4 }, sweetSpotTarget())];
    expect(backPayload("A", s, now, new Map([["ss", 4]])).items.map((x) => x.needs_review)).toEqual([SWEET_SPOT_REASON]);
  });
});

it("blocchi brevi a battiti: solo oltre la Z2 e sotto i 3 minuti", () => {
  expect(hasShortHrWork(w("x", { primary_target: "hr" }, { zone: 4 }, 120))).toBe(true);
  expect(hasShortHrWork(w("x", { primary_target: "hr" }, { zone: 4 }, 180))).toBe(false);
  expect(hasShortHrWork(w("x", { primary_target: "hr" }, { zone: 2 }, 60))).toBe(false);
  expect(hasShortHrWork(w("x", {}, { zone: 4 }, 60))).toBe(false);
});
