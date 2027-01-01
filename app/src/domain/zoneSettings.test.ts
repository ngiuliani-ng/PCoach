// Limiti, Sweet Spot e rulli cambiati nelle Impostazioni: chi tocca e quante sedute (ADR 0096).
import { expect, it } from "vitest";
import { defaultZoneModels, type ZoneModels } from "@shared/workouts/zoneModels.ts";
import { sweetSpotTarget, type ZoneTarget } from "@shared/workouts/structure.ts";
import { zoneImpact } from "./zoneSettings";

const before = defaultZoneModels();
const TODAY = "2027-01-04";
const athlete = (id: string, sports: string[], over: Record<string, unknown> = {}) => ({ id, profile: {
  disciplines: sports.map((sport) => ({ sport })),
  physiological_thresholds: { running: { zone_system: "7-zone", thresholds_log: [{ date: "2026-09-01", threshold_pace_per_km: "4:00" }] }, cycling: { zone_system: "7-zone", thresholds_log: [{ date: "2026-09-01", ftp_watts: 250 }], ...over } }
} });
const w = (athlete_id: string, discipline: "running" | "cycling", planned_date = TODAY, target: ZoneTarget = { zone: 3 }) => ({
  athlete_id, planned_date, discipline, primary_target: discipline === "running" ? "pace" as const : "power" as const,
  structure: { version: 2 as const, steps: [{ kind: "step" as const, role: "work" as const, duration: { type: "time" as const, seconds: 600 }, target }] }
});
const impact = (after: Partial<ZoneModels>, athletes: Parameters<typeof zoneImpact>[2], workouts: Parameters<typeof zoneImpact>[3] = []) => zoneImpact(before, { ...before, ...after }, athletes, workouts, TODAY);

it("limiti della bici a 7 zone: solo chi li usa, con le sedute da oggi", () => {
  const cycling_power = { ...before.cycling_power, 7: { preset: "custom", bounds: [55, 76, 91, 105, 120, 150] } };
  const list = [athlete("A", ["cycling", "running"]), athlete("B", ["running"]), athlete("C", ["cycling"], { zone_system: "5-zone" })];
  expect(impact({ cycling_power }, list, [w("A", "cycling"), w("A", "cycling", "2027-01-03"), w("A", "running"), w("C", "cycling")]))
    .toEqual([{ athleteId: "A", values: [{ discipline: "cycling", value: "bounds" }], sessions: 1 }]);
});

it("battiti della corsa: solo chi va a frequenza o ha una seduta a battiti (ADR 0105)", () => {
  const running_hr = { ...before.running_hr, 7: { preset: "custom", bounds: [84, 89, 94, 99, 102, 106] } };
  const beats = { ...w("B", "running"), primary_target: "hr" as const };
  const list = [athlete("A", ["running"]), athlete("B", ["running"])];
  expect(impact({ running_hr }, list, [w("A", "running"), beats, w("B", "running")])).toEqual([{ athleteId: "B", values: [{ discipline: "running", value: "hr_bounds" }], sessions: 1 }]);
  const chosen = athlete("A", ["running"]);
  (chosen.profile.physiological_thresholds.running as { measure?: string }).measure = "hr";
  expect(impact({ running_hr }, [chosen])).toEqual([{ athleteId: "A", values: [{ discipline: "running", value: "hr_bounds" }], sessions: 0 }]);
});

it("Sweet Spot: contano solo le sedute che lo usano", () => {
  expect(impact({ sweet_spot: { min: 88, max: 94 } }, [athlete("A", ["cycling"])], [w("A", "cycling"), w("A", "cycling", TODAY, sweetSpotTarget())]))
    .toEqual([{ athleteId: "A", values: [{ discipline: "cycling", value: "sweet_spot" }], sessions: 1 }]);
});

it("rulli: chi non ha un valore suo, e nessuna seduta cambia", () => {
  expect(impact({ indoor_pct: 8 }, [athlete("A", ["cycling"]), athlete("B", ["cycling"], { indoor_pct: 3 }), athlete("C", ["running"])], [w("A", "cycling")]))
    .toEqual([{ athleteId: "A", values: [{ discipline: "cycling", value: "indoor" }], sessions: 0 }]);
});

it("un modello che nessuno usa non tocca nessuno", () => {
  expect(impact({ swimming_pace: { 7: { preset: "custom", bounds: [70, 85, 94, 100, 103, 111] } } }, [athlete("A", ["cycling", "running"])])).toEqual([]);
});
