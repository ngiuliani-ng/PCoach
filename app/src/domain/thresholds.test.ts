// Test delle soglie della scheda (ADR 0030): stima della durata degli step a distanza dal passo
// della zona, valore che vale in un giorno e FTP sui rulli (ADR 0096). Il confronto con Intervals.icu e' in icuDiff.test.ts.
import { describe, expect, it } from "vitest";
import {
  currentThresholds, distanceSeconds, entryOf, indoorFtp, indoorPctError, indoorPctOf, latestValues, paceContextOf, parsePace, zoneSpeedPct
} from "@shared/workouts/thresholds.ts";
import { defaultZoneModels } from "@shared/workouts/zoneModels.ts";
import { workoutDistance, workoutTotals, type WorkoutContent } from "@shared/workouts/structure.ts";

const FRIEL7 = [77.5, 87.7, 94.3, 100, 103.4, 111.5];

const thresholds = (run?: string, css?: string, ftp?: number) => ({
  running: { zone_system: "7-zone", thresholds_log: run ? [{ date: "2026-01-01", threshold_pace_per_km: "9:00" }, { date: "2026-09-30", threshold_pace_per_km: run }] : [] },
  cycling: { zone_system: "7-zone", thresholds_log: ftp ? [{ date: "2026-09-01", ftp_watts: ftp }] : [] },
  swimming: { thresholds_log: css ? [{ date: "2026-10-04", css_pace_per_100m: css }] : [] }
});

describe("soglie della scheda", () => {
  it("il valore corrente è l'ultima rilevazione per data", () => {
    expect(currentThresholds(thresholds("4:00", "1:45", 260))).toEqual({ runningPace: 240, swimmingCss: 105, cyclingFtp: 260 });
    expect(parsePace("4:5")).toBeNull();
    expect(parsePace("")).toBeNull();
  });
});

describe("stima della durata degli step a distanza", () => {
  it("zone intermedie al centro; Z1 (da 0) e l'ultima (tutto sopra) al loro unico limite", () => {
    expect(zoneSpeedPct(FRIEL7, 4)).toBeCloseTo((94.3 + 100) / 2);
    expect(zoneSpeedPct(FRIEL7, 1)).toBe(77.5);
    expect(zoneSpeedPct(FRIEL7, 7)).toBe(111.5);
    expect(zoneSpeedPct([87.7, 100], 3)).toBe(100);
  });

  it("un intervallo di zone vale la media fra la zona più bassa e la più alta", () => {
    expect(zoneSpeedPct(FRIEL7, 3, 4)).toBeCloseTo(((87.7 + 94.3) / 2 + (94.3 + 100) / 2) / 2);
    expect(zoneSpeedPct(FRIEL7, 1, 2)).toBeCloseTo((77.5 + (77.5 + 87.7) / 2) / 2);
  });

  it("800 m in Z6 con soglia 4:00/km: circa 3', come le ripetute di Tullio", () => {
    const scale = paceContextOf(thresholds("4:00"), defaultZoneModels()).running!;
    const sec = distanceSeconds(800, { zone: 6 }, scale)!;
    expect(sec).toBeGreaterThan(165);
    expect(sec).toBeLessThan(180);
  });

  it("con la soglia la seduta 8x800 sta nei 60', senza resta la stima fissa a 5:30/km", () => {
    const w: Pick<WorkoutContent, "discipline" | "duration_min" | "structure"> = {
      discipline: "running", duration_min: null,
      structure: { version: 2, steps: [
        { kind: "step", role: "warmup", duration: { type: "time", seconds: 600 }, target: { zone: 1 } },
        { kind: "repeat", count: 8, steps: [
          { kind: "step", role: "work", duration: { type: "distance", meters: 800 }, target: { zone: 6 } },
          { kind: "step", role: "recovery", duration: { type: "time", seconds: 90 }, target: { zone: 1 } }
        ] },
        { kind: "step", role: "cooldown", duration: { type: "time", seconds: 600 }, target: { zone: 1 } }
      ] }
    };
    const pace = paceContextOf(thresholds("4:00"), defaultZoneModels());
    expect(Math.round(workoutTotals(w, pace).seconds / 60)).toBe(56);
    expect(Math.round(workoutTotals(w).seconds / 60)).toBe(67);
  });

  it("il nuoto usa la CSS sui 100 m; senza soglia la disciplina resta fuori", () => {
    const pace = paceContextOf(thresholds(undefined, "2:00"), defaultZoneModels());
    expect(pace.running).toBeUndefined();
    expect(distanceSeconds(100, { zone: 4 }, pace.swimming)).toBeCloseTo(12000 / ((94.3 + 100) / 2));
    expect(distanceSeconds(100, { zone: 1 }, pace.swimming)).toBeCloseTo(12000 / 77.5);
  });
});

describe("distanza totale della seduta (ADR 0051)", () => {
  const run = (steps: WorkoutContent["structure"]): WorkoutContent => ({
    planned_date: "2026-10-14", discipline: "running", title: "Corsa", objective: "", notes_for_athlete: "", duration_min: null, primary_target: "pace", structure: steps
  });
  const warm = { kind: "step", role: "warmup", duration: { type: "distance", meters: 2000 }, target: { zone: 2 } } as const;
  const steady = { kind: "step", role: "steady", duration: { type: "time", seconds: 1800 }, target: { zone: 2 } } as const;
  const pace = paceContextOf(thresholds("4:00"), defaultZoneModels());

  it("tutta a distanza: la somma esatta", () => {
    expect(workoutDistance(run({ version: 2, steps: [warm, warm] }), pace)).toEqual({ meters: 4000, estimated: false });
  });

  it("step a tempo convertiti con il passo della zona: 30 min in Z2 con soglia 4:00/km sono 6195 m", () => {
    // Z2 di Friel vale (77,5 + 87,7) / 2 = 82,6% della velocita' di soglia: 1800 s x 82,6 / (0,24 s/m x 100).
    expect(workoutDistance(run({ version: 2, steps: [steady] }), pace)).toEqual({ meters: 6195, estimated: true });
    expect(workoutDistance(run({ version: 2, steps: [warm, steady] }), pace)).toEqual({ meters: 8195, estimated: true });
  });

  it("non si stima senza soglia, senza zona o per la bici a tempo", () => {
    expect(workoutDistance(run({ version: 2, steps: [warm, steady] }))).toBeNull();
    expect(workoutDistance(run({ version: 2, steps: [warm, { ...steady, target: null }] }), pace)).toBeNull();
    expect(workoutDistance({ ...run({ version: 2, steps: [steady] }), discipline: "cycling" }, pace)).toBeNull();
    expect(workoutDistance(run(null), pace)).toBeNull();
  });

  it("i totali dicono quanta durata è stimata e se dalla soglia", () => {
    const t = workoutTotals(run({ version: 2, steps: [warm, steady] }), pace);
    expect(t.distanceSeconds).toBe(Math.round((2000 * 0.24 * 100) / 82.6));
    expect(t.paceFromThreshold).toBe(true);
    expect(workoutTotals(run({ version: 2, steps: [warm, steady] })).paceFromThreshold).toBe(false);
    expect(workoutTotals(run({ version: 2, steps: [steady] }), pace)).toMatchObject({ distanceSeconds: 0, paceFromThreshold: false });
  });
});

describe("storia di ogni valore (ADR 0096)", () => {
  const log = [{ date: "2026-11-10", ftp_watts: 262 }, { date: "2026-12-20", lthr_bpm: 171, notes: "Solo battiti" }, { date: "2026-09-01", ftp_watts: 250, lthr_bpm: 168 }];
  const t = { cycling: { thresholds_log: log } };

  it("un campo vuoto vuol dire «come prima»: una rilevazione con i soli battiti non toglie l'FTP", () => {
    expect(currentThresholds(t).cyclingFtp).toBe(262);
    expect(entryOf(log, "ftp_watts")?.date).toBe("2026-11-10");
    expect(latestValues(log)).toEqual({ date: "2026-12-20", ftp_watts: 262, lthr_bpm: 171, notes: "Solo battiti" });
    expect(latestValues([])).toBeUndefined();
    // La nota e il tipo di test di una rilevazione vecchia non valgono per la soglia nuova.
    expect(latestValues([{ date: "2026-05-10", source: "manual", test_type: "test_20min", note: "Al caldo: poco affidabile", ftp_watts: 250, lthr_bpm: 168 }, { date: "2026-12-10", source: "manual", ftp_watts: 262 }]))
      .toEqual({ date: "2026-12-10", source: "manual", ftp_watts: 262, lthr_bpm: 168 });
  });

  it("in un giorno vale l'ultima fino a quel giorno; prima della prima, la prima", () => {
    expect(["2026-08-01", "2026-09-01", "2026-11-09", "2026-11-10", "2027-01-01"].map((d) => currentThresholds(t, d).cyclingFtp)).toEqual([250, 250, 250, 262, 262]);
  });
});

describe("rulli in percentuale (ADR 0096)", () => {
  it("la percentuale dell'atleta, altrimenti quella di tutti; anche 0", () => {
    expect(indoorPctOf({ cycling: {} }, 5)).toBe(5);
    expect(indoorPctOf({ cycling: { indoor_pct: 8.5 } }, 5)).toBe(8.5);
    expect(indoorPctOf({ cycling: { indoor_pct: 0 } }, 5)).toBe(0);
    expect(indoorPctOf({ cycling: { indoor_pct: 90 } }, 5)).toBe(5);
    expect([indoorFtp(250, 5), indoorFtp(262, 5), indoorFtp(250, 0)]).toEqual([238, 249, 250]);
  });
  it("da 0 a 30, al massimo un decimale", () => {
    expect([0, 5, 7.5, 30].map(indoorPctError)).toEqual([null, null, null, null]);
    for (const v of [-1, 31, 5.25, NaN, "5", null]) expect(indoorPctError(v)).toMatch(/Da 0 a 30/);
  });
});
