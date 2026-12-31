// Riepilogo della settimana nella tab Piano (ADR 0056).
import { describe, expect, it } from "vitest";
import { defaultZoneModels } from "@shared/workouts/zoneModels.ts";
import type { WorkoutStep } from "@shared/workouts/structure.ts";
import { intensityText, weekIntensity, weekProgress, workoutBands } from "./weekSummary";

const models = defaultZoneModels();
const step = (minutes: number, zone: number | null, zone_to?: number): WorkoutStep =>
  ({ kind: "step", role: "steady", duration: { type: "time", seconds: minutes * 60 }, ...(zone === null ? {} : { target: { zone, ...(zone_to ? { zone_to } : {}) } }) }) as WorkoutStep;
const w = (discipline: "running" | "cycling" | "strength", steps: WorkoutStep[], primary_target: "pace" | "power" | "none" = discipline === "cycling" ? "power" : "pace") =>
  ({ discipline, primary_target, duration_min: discipline === "strength" ? 45 : null, structure: discipline === "strength" ? null : { version: 2 as const, steps } });

describe("domini d'intensità di una seduta", () => {
  it("dal modello della disciplina e dal numero di zone dell'atleta; niente per palestra e sedute senza target", () => {
    expect(workoutBands(w("cycling", []), models, { cycling: 7 })).toMatchObject({ zones: 7, low_max: 2, moderate_max: 4 });
    expect(workoutBands(w("running", []), models, { running: 5 })).toMatchObject({ zones: 5, moderate_max: 4 });
    expect(workoutBands(w("strength", []), models, { running: 7 })).toBeNull();
    expect(workoutBands(w("running", [], "none"), models, { running: 7 })).toBeNull();
  });
});

describe("intensità prevista della settimana", () => {
  const limits = { running: 5, cycling: 7 };
  const bandsOf = (x: Parameters<typeof workoutBands>[0]) => workoutBands(x, models, limits);

  it("somma sedute a 5 e a 7 zone nei tre domini", () => {
    // Corsa a 5 zone: 40 min Z2 (bassa), 20 min Z5 (alta). Bici a 7 zone: 30 min Z3 (media), 10 min Z6 (alta).
    const shares = weekIntensity([w("running", [step(40, 2), step(20, 5)]), w("cycling", [step(30, 3), step(10, 6)])], bandsOf)!;
    expect(shares.map((s) => Math.round(s * 100))).toEqual([40, 30, 30]);
    expect(intensityText(shares)).toBe("bassa 40%, media 30%, alta 30%");
  });

  it("gli step senza zona e la palestra non contano; un intervallo di zone si divide in parti uguali", () => {
    const shares = weekIntensity([w("running", [step(10, null), step(20, 2, 3)]), w("strength", [])], bandsOf)!;
    expect(shares).toEqual([0.5, 0.5, 0]);
    expect(intensityText(shares)).toBe("bassa 50%, media 50%, alta 0%");
    expect(intensityText(shares, true)).toBe("bassa 50%, media 50%");
  });

  it("senza tempo in zona non c'è intensità", () => {
    expect(weekIntensity([w("strength", [])], bandsOf)).toBeNull();
    expect(weekIntensity([], bandsOf)).toBeNull();
  });
});

describe("avanzamento della settimana (ADR 0057, 0088)", () => {
  const sess = (minutes: number, planned_date: string, over: Record<string, unknown> = {}) =>
    ({ ...w("running", [step(minutes, 2)]), status: "approved", planned_date, completed_at: null as string | null, activity_minutes: null as number | null, ...over });
  it("svolte su quelle già dovute, come «Svolte» nel Piano; tempo svolto sul previsto delle stesse", () => {
    const today = "2026-10-10";
    const list = [
      sess(45, "2026-10-06", { completed_at: "x", activity_minutes: 46 }),
      sess(60, "2026-10-08", { completed_at: "x" }),
      sess(30, "2026-10-09"),
      sess(50, "2026-10-10", { status: "draft" }),
      sess(55, "2026-10-11"),
      sess(40, "2026-10-07", { status: "cancelled", completed_at: "x", activity_minutes: 40 })
    ];
    expect(weekProgress(list, today)).toEqual({ done: 2, partial: 0, missing: 1, today: 1, due: 3, unsent: 0, doneSeconds: (46 + 60) * 60, dueSeconds: (45 + 60 + 30) * 60 });
    // Una seduta di oggi si dice a parte finche' non e' svolta.
    expect(weekProgress([sess(50, today)], today)).toMatchObject({ done: 0, due: 0, today: 1, doneSeconds: 0, dueSeconds: 0 });
    expect(weekProgress([sess(50, today, { completed_at: "x" })], today)).toMatchObject({ done: 1, due: 1, today: 0, doneSeconds: 50 * 60, dueSeconds: 50 * 60 });
  });
});
