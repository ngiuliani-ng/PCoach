// Il metro di un'attività (ADR 0096): soglia e zone con cui Intervals.icu l'ha misurata, e quando si può giudicare.
import { describe, expect, it } from "vitest";
import { meterOf, offYardstick, type YardstickContext } from "@shared/feedback/yardstick.ts";
import type { NormalizedActivity, RawActivity } from "@shared/feedback/types.ts";
import { defaultZoneModels, type IcuSportSettings } from "@shared/workouts/zoneModels.ts";

const PACE7 = [77.5, 87.7, 94.3, 100, 103.4, 111.5, 999];
const POWER7 = [55, 75, 90, 105, 120, 150, 999];
const settings: IcuSportSettings[] = [
  { id: 1, types: ["Ride", "VirtualRide"], ftp: 262, power_zones: POWER7, sweet_spot_min: 84, sweet_spot_max: 97 },
  { id: 2, types: ["Run"], threshold_pace: 1000 / 240, pace_zones: PACE7 }
];
const c = (over: Partial<YardstickContext> = {}): YardstickContext => ({
  models: defaultZoneModels(), settings,
  profile: {
    disciplines: [{ sport: "cycling" }, { sport: "running" }],
    physiological_thresholds: {
      cycling: { zone_system: "7-zone", thresholds_log: [{ date: "2026-09-01", ftp_watts: 250 }, { date: "2026-12-10", ftp_watts: 262 }] },
      running: { zone_system: "7-zone", thresholds_log: [{ date: "2026-09-01", threshold_pace_per_km: "4:00" }] }
    }
  }, ...over
});
const ride = (date: string, ftp: number | null, over: Record<string, unknown> = {}) => ({ id: "a", date, discipline: "cycling", provider_type: "Ride", meter: { ...(ftp ? { ftp } : {}), power_zones: POWER7 }, ...over }) as unknown as NormalizedActivity;
const run = (date: string, meter: Record<string, unknown> = {}) => ({ id: "a", date, discipline: "running", provider_type: "Run", meter }) as unknown as NormalizedActivity;

it("il metro viene dai campi dell'attività, senza quelli vuoti", () => {
  expect(meterOf({ icu_ftp: 250, lthr: 0, threshold_pace: null, icu_power_zones: POWER7, pace_zones: [] } as unknown as RawActivity)).toEqual({ ftp: 250, power_zones: POWER7 });
});

describe("si può giudicare", () => {
  it("con la soglia in vigore quel giorno, anche se dopo è cambiata", () => {
    expect(offYardstick(ride("2026-11-20", 250), c())).toEqual({});
    expect(offYardstick(ride("2026-12-20", 262), c())).toEqual({});
  });
  it("con quella di prima, se la nuova è arrivata dopo la seduta", () => {
    expect(offYardstick(ride("2026-12-10", 250), c())).toEqual({});
  });
  it("sui rulli, con l'FTP dei rulli", () => {
    expect(offYardstick(ride("2026-12-20", 249, { provider_type: "VirtualRide" }), c())).toEqual({});
    expect(offYardstick(ride("2026-11-20", 238), c())).toEqual({});
    expect(offYardstick(ride("2026-11-20", 238), c({ models: { ...defaultZoneModels(), indoor_pct: 10 } }))).toHaveProperty("power");
  });
  it("con le impostazioni del suo tipo, se sono a parte", () => {
    const trail = { id: 9, types: ["TrailRun"], threshold_pace: 1000 / 300, pace_zones: PACE7 };
    expect(offYardstick({ ...run("2026-12-20"), provider_type: "TrailRun" } as NormalizedActivity, c({ settings: [...settings, trail] }))).toEqual({ pace: "passo di soglia 4:00/km in PCoach, 5:00/km su Intervals.icu" });
    expect(offYardstick({ ...run("2026-12-20"), provider_type: "TrailRun" } as NormalizedActivity, c())).toEqual({});
  });
  it("senza soglia nell'attività valgono le impostazioni di oggi", () => {
    expect(offYardstick(ride("2026-11-20", null), c())).toEqual({});
    expect(offYardstick(run("2026-12-20"), c())).toEqual({});
  });
  it("uno sport che non si misura a zone", () => {
    expect(offYardstick({ ...ride("2026-12-20", 100), discipline: "strength" } as NormalizedActivity, c())).toEqual({});
  });
});

describe("non si può giudicare", () => {
  it("con una soglia che PCoach non ha mai avuto", () => {
    expect(offYardstick(ride("2026-12-20", 280), c())).toEqual({ power: "FTP 262 W in PCoach, 280 W su Intervals.icu" });
  });
  it("con la soglia vecchia molto dopo il cambio", () => {
    // 250 W era giusto fino al 9 dicembre, e vale ancora come «quella di prima».
    expect(offYardstick(ride("2026-12-28", 250), c())).toEqual({});
    expect(offYardstick(ride("2026-12-28", 240), c())).toHaveProperty("power");
  });
  it("con altri limiti delle zone, ma solo per quella misura", () => {
    expect(offYardstick(run("2026-12-20", { threshold_pace: 1000 / 240, pace_zones: [77.5, 92, 96, 100, 103.4, 111.5, 999] }), c())).toEqual({ pace: "limiti Z2, Z3 87,7, 94,3% in PCoach, 92, 96% su Intervals.icu" });
  });
  it("la bici senza FTP, con altre zone di frequenza", () => {
    const p = c().profile;
    const noFtp = { ...p, physiological_thresholds: { ...p.physiological_thresholds, cycling: { zone_system: "7-zone", thresholds_log: [] } } };
    const hr = (zones: number[]) => ({ ...ride("2026-12-20", null), meter: { lthr: 170, hr_zones: zones } }) as unknown as NormalizedActivity;
    expect(offYardstick(hr([138, 151, 158, 168, 190]), c({ profile: noFtp }))).toEqual({ hr: "zone di frequenza 7 zone in PCoach, 5 zone su Intervals.icu" });
    expect(offYardstick(hr([138, 151, 158, 168, 173, 180, 190]), c({ profile: noFtp }))).toEqual({});
  });
  it("la FC di soglia, anche se lo sport va a passo: conta per le sedute a battiti", () => {
    const p = c().profile, t = p.physiological_thresholds!;
    const beats = c({ profile: { ...p, physiological_thresholds: { ...t, running: { ...t.running, thresholds_log: [...t.running!.thresholds_log!, { date: "2026-12-01", lthr_bpm: 172 }] } } } });
    const HR7 = [146, 153, 162, 170, 175, 182, 190];
    expect(offYardstick(run("2026-12-20", { lthr: 171, hr_zones: HR7 }), beats)).toEqual({});
    expect(offYardstick(run("2026-12-20", { lthr: 180, hr_zones: HR7 }), beats)).toEqual({ hr: "FC di soglia 172 bpm in PCoach, 180 bpm su Intervals.icu" });
  });
  it("senza il passo di soglia nella scheda", () => {
    const p = c().profile;
    expect(offYardstick(run("2026-12-20"), c({ profile: { ...p, physiological_thresholds: { ...p.physiological_thresholds, running: { thresholds_log: [] } } } }))).toEqual({ pace: "manca il passo di soglia nella scheda" });
  });
});
