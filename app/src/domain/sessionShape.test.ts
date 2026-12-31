import { describe, expect, it } from "vitest";
import type { WorkoutBlock, WorkoutContent, WorkoutStep } from "@shared/workouts/structure.ts";
import { sessionShape, weekScale, zoneHeight } from "./sessionShape";

const st = (seconds: number, zone: number): WorkoutStep => ({ kind: "step", role: "steady", duration: { type: "time", seconds }, target: { zone } });
const w = (steps: WorkoutBlock[] | null, over: Partial<WorkoutContent> = {}) => ({ discipline: "running", duration_min: null, structure: steps && { version: 2, steps }, ...over }) as WorkoutContent;

describe("disegno della seduta (ADR 0092)", () => {
  it("largo quanto dura, alto quanto la zona", () => {
    const s = sessionShape(w([st(1200, 2), { kind: "repeat", count: 3, steps: [st(240, 5), st(120, 1)] }]), 2, 100);
    expect(s.width).toBeCloseTo(76);
    expect(s.bars).toHaveLength(7);
    expect(s.bars[0]).toMatchObject({ x: 0, width: 40, zone: 2, block: 0 });
    expect(s.bars[1]).toMatchObject({ x: 40, width: 8, zone: 5, block: 1, step: 0 });
    expect(s.bars[1].height).toBeGreaterThan(s.bars[0].height);
    expect(zoneHeight(7, 100)).toBe(100);
  });

  it("ripetute troppo fitte: si uniscono, e la durata resta quella", () => {
    const dense = w([{ kind: "repeat", count: 20, steps: [st(30, 6), st(30, 1)] }]);
    const s = sessionShape(dense, 1, 40);
    expect(s.bars.length).toBeLessThan(40);
    expect(s.bars.every((b) => b.width >= 1)).toBe(true);
    expect(s.width).toBeCloseTo(20);
    expect(new Set(s.bars.map((b) => b.zone))).toEqual(new Set([6, 1]));
  });

  it("palestra: un rettangolo largo quanto dura; senza durata non disegna nulla", () => {
    expect(sessionShape(w(null, { discipline: "strength", duration_min: 45 }), 2, 50).bars).toEqual([{ x: 0, width: 90, height: 22, zone: null, block: 0, step: 0 }]);
    expect(sessionShape(w(null, { discipline: "strength" }), 2, 50).bars).toEqual([]);
  });

  it("la scala della settimana parte da un'ora", () => {
    expect(weekScale([30, 45])).toBe(60);
    expect(weekScale([30, 150])).toBe(150);
    expect(weekScale([])).toBe(60);
  });
});
