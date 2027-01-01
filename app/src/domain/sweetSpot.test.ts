// Sweet Spot come target della bici in potenza (ADR 0063): struttura, watt, invio, confronto e generazione.
import { describe, expect, it } from "vitest";
import {
  flattenSteps, peakZone, sweetSpotTarget, timeByZone, usesSweetSpot, validateWorkout, zoneLabel, type WorkoutContent, type ZoneTarget
} from "@shared/workouts/structure.ts";
import { intervalsWorkoutText, workoutDocIssue } from "@shared/workouts/intervals.ts";
import { classifySyncOp, type SyncableWorkout } from "@shared/workouts/sync.ts";
import { alignmentOf, problemText } from "@shared/workouts/icuDiff.ts";
import { athleteCheck, pickZones } from "@shared/workouts/athleteChecks.ts";
import {
  defaultZoneModels, icuZonesUpdate, resolveZoneModels, sweetSpotError, zoneModelsErrors, type IcuSportSettings
} from "@shared/workouts/zoneModels.ts";
import { buildAthleteContextForPrompt, PLAN_RULES } from "../services/planPrompt";
import { readZone } from "./workoutDraft";
import { targetRange, zoneScalesOf } from "./zoneTargets";

const models = defaultZoneModels();
const ss: ZoneTarget = sweetSpotTarget();
const ride = (target: ZoneTarget = ss): WorkoutContent => ({
  planned_date: "2026-12-31", discipline: "cycling", title: "Sweet Spot 3 × 10'", objective: "", notes_for_athlete: "", duration_min: null, primary_target: "power",
  structure: { version: 2, steps: [
    { kind: "step", role: "warmup", duration: { type: "time", seconds: 900 }, target: { zone: 1, zone_to: 2 } },
    { kind: "repeat", count: 3, label: "Sweet Spot", steps: [
      { kind: "step", role: "work", duration: { type: "time", seconds: 600 }, target },
      { kind: "step", role: "recovery", duration: { type: "time", seconds: 300 }, target: { zone: 1 } }
    ] }
  ] }
});
const RIDE: IcuSportSettings = { id: 1, types: ["Ride"], ftp: 250, indoor_ftp: 238, power_zones: [55, 75, 90, 105, 120, 150, 999], sweet_spot_min: 84, sweet_spot_max: 97 };
const cyclist = (ftp: number | null = 250, sports = ["cycling"]) => ({
  disciplines: sports.map((sport) => ({ sport })),
  physiological_thresholds: { cycling: { zone_system: "7-zone", thresholds_log: ftp ? [{ date: "2026-11-29", ftp_watts: ftp }] : [] } }
});

describe("target Sweet Spot", () => {
  it("si scrive SS e conta come Z3-Z4: colore, tempo per zona", () => {
    expect(zoneLabel(ss)).toBe("SS");
    expect(peakZone(ss)).toBe(4);
    expect(usesSweetSpot(ride().structure)).toBe(true);
    expect(usesSweetSpot(ride({ zone: 3, zone_to: 4 }).structure)).toBe(false);
    expect(timeByZone(ride())).toEqual(timeByZone(ride({ zone: 3, zone_to: 4 })));
  });

  it("vale solo per la bici in potenza", () => {
    expect(validateWorkout(ride())).toEqual({});
    expect(validateWorkout({ ...ride(), primary_target: "hr" })["step:1.0"]).toMatch(/solo per la bici/);
    expect(validateWorkout({ ...ride(), discipline: "running", primary_target: "pace" })["step:1.0"]).toMatch(/solo per la bici/);
  });

  it("i watt vengono dai limiti di Impostazioni, non da quelli di Z3 e Z4", () => {
    const thresholds = cyclist().physiological_thresholds;
    expect(targetRange(ss, "cycling", "power", zoneScalesOf(thresholds, models))).toBe("210–243 W");
    const mine = { ...models, sweet_spot: { min: 88, max: 94 } };
    expect(targetRange(ss, "cycling", "power", zoneScalesOf(thresholds, mine))).toBe("220–235 W");
    expect(targetRange(ss, "cycling", "hr", zoneScalesOf(thresholds, models))).toBeNull();
  });
});

describe("limiti della SS in Impostazioni", () => {
  it("interi, minimo sotto il massimo; un valore salvato non valido o assente torna al predefinito", () => {
    expect(sweetSpotError({ min: 84, max: 97 })).toBeNull();
    expect(sweetSpotError({ min: 84.5, max: 97 })).toMatch(/interi/);
    expect(sweetSpotError({ min: 97, max: 84 })).toMatch(/più basso/);
    expect(zoneModelsErrors({ ...models, sweet_spot: { min: 97, max: 84 } })).toHaveProperty("sweet_spot");
    expect(resolveZoneModels({}).sweet_spot).toEqual({ min: 84, max: 97 });
    expect(resolveZoneModels({ sweet_spot: { min: 88, max: 94 } }).sweet_spot).toEqual({ min: 88, max: 94 });
    expect(resolveZoneModels({ sweet_spot: { min: 97, max: 84 } }).sweet_spot).toEqual({ min: 84, max: 97 });
  });
});

describe("Sweet Spot su Intervals.icu", () => {
  it("lo step parte come SS", () => {
    expect(intervalsWorkoutText(ride())).toContain("\n- 10m SS\n");
  });

  it("avviso se Intervals.icu non legge la SS come target di potenza", () => {
    const doc = (power?: unknown) => [{ duration: 900 }, { reps: 3, steps: [{ duration: 600, power }, { duration: 300 }] }];
    expect(workoutDocIssue(ride(), doc({ start: 84, end: 97 }))).toBeNull();
    expect(workoutDocIssue(ride(), doc())).toMatch(/non ha letto la SS/);
    expect(workoutDocIssue(ride({ zone: 4 }), doc())).toBeNull();
  });

  it("è un valore a sé: scrivere le zone non lo tocca (ADR 0096)", () => {
    const power = icuZonesUpdate("cycling_power", 7, models, RIDE);
    expect(power.ok && Object.keys(power.body)).not.toContain("sweet_spot_min");
  });

  it("una SS diversa ferma solo le sedute che la usano, e compare fra i controlli dell'atleta", () => {
    const list = pickZones([{ ...RIDE, sweet_spot_min: 88, sweet_spot_max: 94 }]);
    const a = alignmentOf(cyclist(), list, models);
    expect(a.diffs.map((d) => d.value)).toEqual(["sweet_spot"]);
    const why = "Sweet Spot diverso: 84-97% in PCoach, 88-94% su Intervals.icu.";
    const w = (c: WorkoutContent): SyncableWorkout => ({ ...c, id: "w", status: "approved", revision: 1, completed_at: null, needs_review: null });
    expect(classifySyncOp(w(ride()), null, null, a)).toMatchObject({ kind: "blocked", detail: why });
    expect(classifySyncOp(w(ride({ zone: 4 })), null, null, a)?.kind).toBe("create");
    expect(athleteCheck("A", cyclist(), true, list, null, new Date(), models).zone_problems).toEqual(a.diffs.map(problemText));
  });
});

describe("Sweet Spot nella generazione", () => {
  it("legge SS e Sweet Spot dalla proposta di Claude", () => {
    expect(readZone("SS")).toEqual(ss);
    expect(readZone("sweet spot", "Z4")).toEqual(ss);
    expect(readZone("Z3", "Z4")).toEqual({ zone: 3, zone_to: 4 });
    // Ogni step ha il suo oggetto: l'editor lo modifica in place.
    expect(readZone("SS")).not.toBe(readZone("SS"));
    expect(flattenSteps(ride().structure)).toHaveLength(7);
  });

  it("Claude riceve i limiti solo con la bici in potenza", () => {
    expect(PLAN_RULES).toContain('"sweet_spot_bici"');
    const mine = { ...models, sweet_spot: { min: 88, max: 94 } };
    expect(buildAthleteContextForPrompt(cyclist() as never, [], [], null, mine).sweet_spot_bici).toBe("88-94% dell'FTP");
    expect(buildAthleteContextForPrompt(cyclist(null) as never).sweet_spot_bici).toBeNull();
  });
});
