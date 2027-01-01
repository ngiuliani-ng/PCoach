// Test dell'attivita' manuale su Intervals.icu per le sedute segnate come svolte a mano (ADR 0054):
// carico stimato dall'RPE e campi dell'attivita'.
import { describe, expect, it } from "vitest";
import { manualActivityPayload, manualExternalIdFor, manualLoad, plannedMinutes } from "@shared/workouts/manualActivity.ts";
import { paceContextOf } from "@shared/workouts/thresholds.ts";
import { defaultZoneModels } from "@shared/workouts/zoneModels.ts";
import { workoutTotals, type WorkoutContent } from "@shared/workouts/structure.ts";

const base: WorkoutContent & { id: string } = {
  id: "w1",
  planned_date: "2026-11-28",
  discipline: "running",
  title: "Corsa facile",
  objective: "",
  notes_for_athlete: "",
  duration_min: null,
  primary_target: "pace",
  structure: { version: 2, steps: [{ kind: "step", role: "steady", duration: { type: "time", seconds: 3600 }, target: { zone: 2 } }] }
};

describe("carico di una seduta segnata a mano", () => {
  it("minuti × RPE ÷ 6, in scala TSS", () => {
    expect(manualLoad(60, 10)).toBe(100);
    expect(manualLoad(60, 6)).toBe(60);
    expect(manualLoad(45, 7)).toBe(53);
    expect(manualLoad(0, 8)).toBe(0);
  });

  it("la durata prevista della palestra viene da duration_min", () => {
    expect(plannedMinutes({ discipline: "strength", duration_min: 40, structure: null })).toBe(40);
  });
});

describe("attività manuale su Intervals.icu", () => {
  it("durata prevista, RPE, carico, tipo e external_id; abbinata all'evento se c'è", () => {
    expect(manualActivityPayload(base, 6, 501)).toEqual({
      start_date_local: "2026-11-28T12:00:00",
      type: "Run",
      name: "Corsa facile",
      description: "Segnata come svolta in PCoach, RPE 6.",
      moving_time: 3600,
      elapsed_time: 3600,
      icu_training_load: 60,
      icu_rpe: 6,
      external_id: "pcoach-manual:w1",
      paired_event_id: 501
    });
    expect(manualExternalIdFor("w1")).toBe("pcoach-manual:w1");
  });

  it("segnata dall'atleta: vale la durata che ha scritto (ADR 0103)", () => {
    expect(manualActivityPayload({ ...base, completed_by_athlete: true, activity_minutes: 45 }, 6, null)).toMatchObject({ moving_time: 2700, icu_training_load: 45 });
    expect(manualActivityPayload({ ...base, completed_by_athlete: false, activity_minutes: 45 }, 6, null).moving_time).toBe(3600);
    // Il giorno in cui l'ha fatta l'atleta, anche se il coach l'aveva spostata senza inviarla; il coach segna il giorno della seduta.
    const done = { ...base, completed_at: "2020-01-02T12:00:00.000Z" };
    expect(manualActivityPayload({ ...done, completed_by_athlete: true }, 6, null).start_date_local).toBe("2020-01-02T12:00:00");
    expect(manualActivityPayload(done, 6, null).start_date_local).toBe(`${base.planned_date}T12:00:00`);
  });

  it("senza evento sul calendario non c'è paired_event_id", () => {
    expect(manualActivityPayload(base, 6, null)).not.toHaveProperty("paired_event_id");
  });

  it("gli step a distanza durano quanto stima il passo della soglia", () => {
    const pace = paceContextOf({ running: { zone_system: "7-zone", thresholds_log: [{ date: "2026-09-30", threshold_pace_per_km: "4:00" }] } }, defaultZoneModels());
    const reps: WorkoutContent & { id: string } = {
      ...base,
      structure: { version: 2, steps: [{ kind: "step", role: "work", duration: { type: "distance", meters: 5000 }, target: { zone: 2 } }] }
    };
    const seconds = workoutTotals(reps, pace).seconds;
    const payload = manualActivityPayload(reps, 5, null, pace);
    expect(payload.moving_time).toBe(seconds);
    expect(payload.icu_training_load).toBe(manualLoad(seconds / 60, 5));
  });
});
