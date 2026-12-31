import { describe, expect, it } from "vitest";
import { hourTicks, mainRace, pathWeeks, phaseName, phaseSpans, PATH_MAX_WEEKS } from "./pathWeeks";
import { raceEvents } from "./planWeeks";

const meta = (week_start: string, phase: string, label = "") => ({ week_start, label, is_deload: phase === "scarico", phase });
const plan = (weeks_meta: ReturnType<typeof meta>[], more: Record<string, unknown> = {}) => ({
  name: "Verso la mezza", status: "active", start_date: weeks_meta[0].week_start, end_date: "2026-11-01", created_at: "2026-09-01T00:00:00Z", weeks_meta, ...more
});
const races = raceEvents([{ date: "2026-11-15", name: "Mezza", priority: "A" }, { date: "2026-10-18", name: "10 km", priority: "B" }, { date: "2026-09-06", name: "Passata", priority: "A" }]);
const run = (over: Partial<Parameters<typeof pathWeeks>[0]> = {}) => pathWeeks({
  plans: [plan([meta("2026-10-05", "carico 1 di 3"), meta("2026-10-12", "carico 2 di 3"), meta("2026-10-19", "scarico")])], sessionWeeks: ["2026-10-05", "2026-10-12"], races, today: "2026-10-14",
  minutesOf: (s) => (s <= "2026-10-12" ? { planned: 300, done: 120 } : { planned: null, done: 0 }), ...over
});

describe("settimane del Percorso (ADR 0093)", () => {
  it("dalla prima nota alla gara A, anche dove il piano non c'è", () => {
    const weeks = run();
    expect(weeks.map((w) => w.start)).toEqual(["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09"]);
    expect(weeks.map((w) => [w.phase, w.planned, w.done])).toEqual([["Carico 1", 300, 120], ["Carico 2", 300, 120], ["Scarico", null, null], ["", null, null], ["", null, null], ["", null, null]]);
    expect(weeks.filter((w) => w.races.length).map((w) => [w.start, w.races[0].name])).toEqual([["2026-10-12", "10 km"], ["2026-11-09", "Mezza"]]);
    expect(weeks.filter((w) => w.now).map((w) => w.start)).toEqual(["2026-10-12"]);
  });

  it("otto settimane indietro, o dall'inizio del piano se è prima; mai più di quaranta", () => {
    expect(run({ sessionWeeks: ["2026-01-05"] })[0].start).toBe("2026-08-17");
    expect(run({ sessionWeeks: ["2026-01-05"], plans: [plan([meta("2026-07-06", "carico 1 di 3")])] })[0].start).toBe("2026-07-06");
    expect(run({ races: raceEvents([{ date: "2028-01-01", name: "Lontana", priority: "A" }]) })).toHaveLength(PATH_MAX_WEEKS);
    expect(run({ plans: [], sessionWeeks: [] })).toEqual([]);
  });

  it("piano che comincia più avanti: si parte da questa settimana", () => {
    expect(run({ plans: [plan([meta("2026-10-26", "carico 1 di 3")])], sessionWeeks: [], races: [] }).map((w) => w.start)).toEqual(["2026-10-12", "2026-10-19", "2026-10-26"]);
  });

  it("le fasi si raccolgono, e un ciclo nuovo ricomincia", () => {
    const w = (phase: string) => ({ phase, phaseGroup: phase.replace(/ \d+$/, "") }) as never;
    expect(phaseSpans([w("Carico 2"), w("Carico 3"), w("Carico 1"), w("Scarico"), w("Scarico"), w("")])).toEqual([{ name: "Carico", span: 2 }, { name: "Carico", span: 1 }, { name: "Scarico", span: 2 }, { name: "", span: 1 }]);
    expect(phaseName({ phase: "", label: "Costruzione", is_deload: false })).toBe("Costruzione");
    expect(phaseName({ label: "Recupero", is_deload: true })).toBe("Scarico");
  });

  it("gara principale e tacche in ore tonde", () => {
    expect(mainRace(races, "2026-10-14")?.name).toBe("Mezza");
    expect(mainRace(races, "2026-11-16")).toBeNull();
    expect([hourTicks(230), hourTicks(700), hourTicks(30)]).toEqual([[60, 120, 180], [180, 360, 540], []]);
  });
});
