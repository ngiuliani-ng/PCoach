import { describe, expect, it } from "vitest";
import { sweetSpotTarget, validateWorkout, type WorkoutBlock, type WorkoutContent, type WorkoutRepeat, type WorkoutStep } from "@shared/workouts/structure.ts";
import { DEFAULT_LOAD_RULES as RULES } from "./loadRules";
import { nextMinutesStep, retitle, sessionMinutes, withMinutes } from "./sessionMinutes";

const st = (role: WorkoutStep["role"], min: number, zone: number, over: Partial<WorkoutStep> = {}): WorkoutStep => ({ kind: "step", role, duration: { type: "time", seconds: min * 60 }, target: { zone }, ...over });
const wk = (steps: WorkoutBlock[], over: Partial<WorkoutContent> = {}): WorkoutContent => ({
  planned_date: "2027-01-05", discipline: "running", title: "Seduta", objective: "", notes_for_athlete: "", duration_min: null, structure: { version: 2, steps }, primary_target: "pace", ...over
});
/** 20' + 5 × (4' + 4') + 10' = 70'. */
const vo2 = () => wk([
  st("warmup", 20, 2, { cue: "sciolto" }),
  { kind: "repeat", count: 5, label: "Serie principale", steps: [st("work", 4, 5, { cue: "cadenza 95" }), st("recovery", 4, 1)] },
  st("cooldown", 10, 1)
], { title: "VO2max 5 × 4'" });
const series = (w: WorkoutContent) => w.structure!.steps.find((b): b is WorkoutRepeat => b.kind === "repeat")!;

describe("durata con − e + (ADR 0092)", () => {
  it("prima si accorciano le parti facili, e la serie resta", () => {
    const w = withMinutes(vo2(), 60, RULES);
    expect(sessionMinutes(w)).toBe(60);
    expect(series(w)).toEqual(series(vo2()));
    expect(w.title).toBe("VO2max 5 × 4'");
  });

  it("sotto i minimi si toglie una ripetuta: il nome la segue, le indicazioni restano", () => {
    const w = withMinutes(vo2(), 50, RULES);
    expect(series(w).count).toBe(4);
    expect(w.title).toBe("VO2max 4 × 4'");
    expect(series(w).label).toBe("Serie principale");
    expect(series(w).steps.map((s) => s.cue)).toEqual(["cadenza 95", undefined]);
    expect(Math.abs(sessionMinutes(w) - 50)).toBeLessThanOrEqual(3);
    expect(validateWorkout(w)).toEqual({});
  });

  it("allungando oltre il riscaldamento massimo cresce il defaticamento", () => {
    const w = withMinutes(vo2(), 95, RULES);
    expect(sessionMinutes(w)).toBe(95);
    expect(series(w).count).toBe(5);
    expect((w.structure!.steps[0] as WorkoutStep).duration).toEqual({ type: "time", seconds: RULES.warmup_max_running * 60 });
  });

  it("Sweet Spot e intervalli di zone non cambiano", () => {
    const bike = wk([st("warmup", 40, 1, { target: { zone: 1, zone_to: 2 } }), { kind: "repeat", count: 3, steps: [st("work", 12, 3, { target: sweetSpotTarget() }), st("recovery", 4, 1)] }, st("cooldown", 10, 1)], { discipline: "cycling", primary_target: "power" });
    const w = withMinutes(bike, sessionMinutes(bike) - 10, RULES);
    expect((w.structure!.steps[0] as WorkoutStep).target).toEqual({ zone: 1, zone_to: 2 });
    expect(series(w).steps[0].target).toEqual(sweetSpotTarget());
  });

  it("i chilometri restano chilometri, a 100 m", () => {
    const long = wk([st("steady", 0, 2, { duration: { type: "distance", meters: 15000 } })]);
    const d = (withMinutes(long, sessionMinutes(long) - 20, RULES).structure!.steps[0] as WorkoutStep).duration;
    expect(d.type).toBe("distance");
    if (d.type === "distance") { expect(d.meters).toBeLessThan(15000); expect(d.meters % 100).toBe(0); }
  });

  it("palestra: cambia la durata scritta", () => {
    expect(withMinutes(wk([], { discipline: "strength", structure: null, duration_min: 45 }), 40, RULES).duration_min).toBe(40);
  });

  it("andata e ritorno: lo zero restituisce la seduta com'era, senza toccare l'originale", () => {
    const base = vo2();
    const down: number[] = [0];
    for (let n = nextMinutesStep(base, 0, -1, RULES); n !== null; n = nextMinutesStep(base, n, -1, RULES)) down.push(n);
    expect(down.length).toBeGreaterThan(3);
    const minutes = down.map((n) => sessionMinutes(withMinutes(base, 70 + n * 5, RULES)));
    expect(minutes).toEqual([...minutes].sort((a, b) => b - a));
    expect(new Set(minutes).size).toBe(minutes.length);
    let at = down[down.length - 1];
    while (at < 0) at = nextMinutesStep(base, at, 1, RULES)!;
    expect(at).toBe(0);
    expect(withMinutes(base, 70, RULES)).toEqual(vo2());
    expect(base).toEqual(vo2());
  });

  it("senza parti facili ne' ripetute i pulsanti sono spenti", () => {
    const tempo = wk([st("steady", 40, 3)]);
    expect(nextMinutesStep(tempo, 0, -1, RULES)).toBeNull();
    expect(nextMinutesStep(tempo, 0, 1, RULES)).toBeNull();
  });

  it("il nome cambia solo se cita quella serie", () => {
    expect(retitle("6 × 3' in salita", 5, 4)).toBe("6 × 3' in salita");
    expect(retitle("10x400 m", 10, 9)).toBe("9x400 m");
    expect(retitle("Lungo", 5, 4)).toBe("Lungo");
  });
});
