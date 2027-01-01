import { describe, expect, it } from "vitest";
import { blankProfile } from "../constants";
import { currentThresholds } from "@shared/workouts/thresholds.ts";
import { dropEmptyNumbers, isPastEvent, practicingSince, sortTargetEvents, sortThresholdLogs, yearsOfPractice } from "./athlete";

describe("gare degli obiettivi", () => {
  it("in ordine di data, stabile; quelle senza una data valida in fondo, nell'ordine in cui sono", () => {
    const p = blankProfile();
    p.goals.target_events = [
      { name: "Senza data", date: "", discipline: "running", priority: "C" },
      { name: "Maratona", date: "2027-04-11", discipline: "running", priority: "A" },
      { name: "Data a metà", date: "0202-01-01x", discipline: "running", priority: "C" },
      { name: "Mezza", date: "2026-11-15", discipline: "running", priority: "B" },
      { name: "Diecimila", date: "2026-11-15", discipline: "running", priority: "C" },
      { name: "Cross", date: "2026-09-20", discipline: "running", priority: "C" }
    ];
    const events = p.goals.target_events;
    sortTargetEvents(p);
    expect(p.goals.target_events).toBe(events);
    expect(events.map((e) => e.name)).toEqual(["Cross", "Mezza", "Diecimila", "Maratona", "Senza data", "Data a metà"]);
  });

  it("passata se la data valida è prima di oggi", () => {
    const today = "2026-10-10";
    expect(isPastEvent({ date: "2026-10-09" }, today)).toBe(true);
    expect(isPastEvent({ date: today }, today)).toBe(false);
    expect(isPastEvent({ date: "" }, today)).toBe(false);
    expect(isPastEvent({}, today)).toBe(false);
  });
});

describe("rilevazioni delle soglie (ADR 0068)", () => {
  it("dalla meno alla più recente, stabile, senza data per prime; un campo vuoto non toglie il valore di prima (ADR 0096)", () => {
    const p = blankProfile();
    const log = [
      { date: "2026-12-28", source: "manual", ftp_watts: 220 },
      { date: "", source: "manual", ftp_watts: 1 },
      { date: "2026-09-20", source: "manual", ftp_watts: 230 },
      { date: "2026-12-28", source: "manual", ftp_watts: null }
    ];
    p.physiological_thresholds!.cycling!.thresholds_log = log as never;
    const ftp = () => currentThresholds(p.physiological_thresholds).cyclingFtp;
    const before = ftp();
    sortThresholdLogs(p);
    const sorted = p.physiological_thresholds!.cycling!.thresholds_log as unknown as typeof log;
    expect(sorted.map((e) => e.ftp_watts)).toEqual([1, 230, 220, null]);
    expect(before).toBe(220);
    expect(ftp()).toBe(220);
  });
});

describe("numeri e anni di pratica (ADR 0095)", () => {
  it("un campo numerico svuotato si toglie, uno a zero resta", () => {
    const p = blankProfile();
    Object.assign(p.identity, { birth_year: "", weight_kg: null });
    Object.assign(p.constraints.days_available[0], { max_duration_minutes: "" });
    Object.assign(p.constraints, { sessions_per_week_target: 0 });
    p.physiological_thresholds!.running!.thresholds_log = [{ date: "2026-10-01", threshold_pace: "4:10", lthr_bpm: "", max_hr_bpm: 190 }] as never;
    dropEmptyNumbers(p);
    expect(p.physiological_thresholds!.running!.thresholds_log).toEqual([{ date: "2026-10-01", threshold_pace: "4:10", max_hr_bpm: 190 }]);
    expect("birth_year" in p.identity || "weight_kg" in p.identity || "max_duration_minutes" in p.constraints.days_available[0]).toBe(false);
    expect(p.constraints.sessions_per_week_target).toBe(0);
  });
  it("gli anni di pratica scritti a mano si contano dalla creazione della scheda, e crescono da soli", () => {
    expect(practicingSince({ years_practice: 7 }, "2026-09-01", "2028-01-10")).toBe(2019);
    expect(yearsOfPractice({ years_practice: 7 }, "2026-09-01", "2028-01-10")).toBe(9);
    expect(yearsOfPractice({ practicing_since: 2020, years_practice: 1 }, "2026-09-01", "2026-10-10")).toBe(6);
    expect(practicingSince({}, "2026-09-01", "2026-10-10")).toBeNull();
    expect(yearsOfPractice({}, undefined, "2026-10-10")).toBeUndefined();
  });
});
