import { NO_TIME_OFF } from "@shared/workouts/absences.ts";
import { describe, expect, it } from "vitest";
import { blankProfile } from "../constants";
import { oldThresholds, unfitWorkouts } from "./profileWarnings";

const TODAY = "2026-10-10";
const run = (id: string, planned_date: string, minutes: number, zone = 2, over = {}) => ({
  id, planned_date, discipline: "running" as const, duration_min: null, status: "approved", completed_at: null as string | null, needs_review: null as string | null,
  structure: { version: 2 as const, steps: [{ kind: "step" as const, role: "steady" as const, duration: { type: "time" as const, seconds: minutes * 60 }, target: { zone } }] }, ...over
});

describe("giorni o durate cambiati con un piano in corso (ADR 0076)", () => {
  const before = blankProfile().constraints;
  const change = (day: string, patch: object) => ({ ...before, days_available: before.days_available.map((d) => (d.day === day ? { ...d, ...patch } : d)) });
  const list = [
    run("passata", "2026-10-05", 60), run("lunga", "2026-10-12", 90), run("corta", "2026-10-19", 45), run("svolta", "2026-10-12", 0, 2, { completed_at: "2026-10-12T08:00:00Z", planned_date: "2026-10-26" }),
    run("segnata", "2026-11-02", 90, 2, { needs_review: "Zone cambiate" }), run("annullata", "2026-10-12", 90, 2, { status: "cancelled" }), run("altro-giorno", "2026-10-14", 200)
  ];

  it("segna solo le sedute da svolgere che non ci stanno piu'", () => {
    expect(unfitWorkouts(before, before, list, TODAY, null, NO_TIME_OFF)).toEqual([]);
    expect(unfitWorkouts(before, change("lunedi", { max_duration_minutes: 60 }), list, TODAY, null, NO_TIME_OFF)).toEqual([{ id: "lunga", reason: "Il lunedì l'atleta ha al massimo 60 minuti: le sedute del giorno ne fanno 90." }]);
    expect(unfitWorkouts(before, change("lunedi", { active: false }), list, TODAY, null, NO_TIME_OFF).map((x) => x.id)).toEqual(["lunga", "corta"]);
  });

  it("una seduta che non ci stava gia' prima l'ha accettata il coach", () => {
    const tight = change("lunedi", { active: false });
    expect(unfitWorkouts(tight, { ...tight, sessions_per_week_target: 3 }, list, TODAY, null, NO_TIME_OFF)).toEqual([]);
  });
});

describe("soglie vecchie (ADR 0076)", () => {
  const profile = (date: string) => {
    const p = blankProfile();
    p.physiological_thresholds!.running!.thresholds_log = [{ date: "2025-01-01", source: "manual" }, { date, source: "manual", threshold_pace_per_km: "4:30" }];
    return p;
  };
  it("avvisa oltre 120 giorni solo con qualita' recente o in programma", () => {
    const quality = [run("q", "2026-10-06", 40, 4)];
    expect(oldThresholds(profile("2026-04-10"), quality, TODAY)).toEqual({ text: "Soglia di corsa di 6 mesi fa", sport: "running" });
    expect(oldThresholds(profile("2026-06-12"), quality, TODAY)).toBeNull(); // 120 giorni esatti
    expect(oldThresholds(profile("2026-04-10"), [run("facile", "2026-10-06", 40, 2)], TODAY)).toBeNull();
    expect(oldThresholds(profile("2026-04-10"), [run("vecchia", "2026-09-01", 40, 4)], TODAY)).toBeNull();
  });
});
