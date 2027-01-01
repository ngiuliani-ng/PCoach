import { DEFAULT_MEASURES } from "@shared/workouts/measures.ts";
import { describe, expect, it } from "vitest";
import { isPoolIssue, poolIssue, poolOf } from "@shared/workouts/pool.ts";
import { parseProposal } from "./regeneration";
import { unfitPool } from "./profileWarnings";

const swim = (...meters: number[]) => ({ discipline: "swimming" as const, structure: { steps: [{ kind: "repeat" as const, count: 4, steps: meters.map((m) => ({ kind: "step" as const, role: "work" as const, duration: { type: "distance" as const, meters: m }, target: { zone: 3 } })) }] } });

describe("la vasca", () => {
  it("senza una scelta vanno bene tutte e due: multipli di 50", () => {
    expect([poolOf(null), poolOf({ swimming: {} }), poolOf({ swimming: { pool_length_m: 25 } }), poolOf({ swimming: { pool_length_m: 50 } })]).toEqual([50, 50, 25, 50]);
  });
  it("dice lo step che non finisce a bordo, anche dentro una serie", () => {
    expect(poolIssue(swim(100, 75) as never, 50)).toBe("75 m non va in una vasca da 50 m.");
    expect(poolIssue(swim(100, 75) as never, 25)).toBeNull();
    expect(poolIssue(swim(110) as never, 25)).toBe("110 m non va in una vasca da 25 m.");
    expect(poolIssue({ ...swim(75), discipline: "running" } as never, 50)).toBeNull();
    expect(poolIssue({ discipline: "swimming", structure: { steps: [{ kind: "step", role: "steady", duration: { type: "time", seconds: 605 }, target: { zone: 2 } }] } } as never, 50)).toBeNull();
    expect(isPoolIssue("75 m non va in una vasca da 50 m.")).toBe(true);
    expect(isPoolIssue("Usa la zona Z6, oltre le 5 zone dell'atleta.")).toBe(false);
  });
  it("da una proposta la seduta è da verificare, e le distanze restano quelle di Claude", () => {
    const raw = { workouts: [{ date: "2026-10-12", day: "lunedi", discipline: "swimming", title: "Tecnica", objective: "x", notes: "", steps: [{ kind: "step", role: "steady", distance_m: 1075, zone: "Z2" }] }] };
    const read = (pool: 25 | 50 | null) => { const p = parseProposal(raw, { fromDate: "2026-10-12", weeks: 1, measures: DEFAULT_MEASURES, pool }); return "error" in p ? null : p.workouts[0]; };
    expect(read(50)).toMatchObject({ needs_review: "1075 m non va in una vasca da 50 m.", structure: { steps: [{ duration: { meters: 1075 } }] } });
    expect(read(25)?.needs_review).toBeNull();
    expect(read(null)?.needs_review).toBeNull();
  });
  it("cambiando vasca tornano da verificare solo le sedute future che prima ci stavano", () => {
    const w = (id: string, o: object = {}) => ({ id, ...swim(75), planned_date: "2026-10-12", duration_min: null, status: "approved", completed_at: null, needs_review: null, ...o }) as never;
    const list = [w("a"), w("fatta", { completed_at: "x" }), w("ieri", { planned_date: "2026-10-09" }), w("gia", { needs_review: "altro" }), w("tolta", { status: "cancelled" }), w("bene", swim(100))];
    expect(unfitPool(25, 50, list, "2026-10-10")).toEqual([{ id: "a", reason: "75 m non va in una vasca da 50 m." }]);
    expect(unfitPool(50, 25, list, "2026-10-10")).toEqual([]);
    expect(unfitPool(50, 50, list, "2026-10-10")).toEqual([]);
  });
});
