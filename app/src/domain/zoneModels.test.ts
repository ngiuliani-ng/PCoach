// Test dei modelli di zone e dei campi che PCoach scrive su Intervals.icu (ADR 0029). Il confronto e' in icuDiff.test.ts.
import { describe, expect, it } from "vitest";
import {
  boundsError, defaultZoneModels, icuZonesUpdate, resolveZoneModels, zoneModelsErrors, type IcuSportSettings
} from "@shared/workouts/zoneModels.ts";

// Zone predefinite di Intervals.icu, come lette da un account reale il 2026-10-12.
const RIDE: IcuSportSettings = { id: 1, types: ["Ride", "VirtualRide"], ftp: 273, lthr: 177, max_hr: 195, power_zones: [55, 75, 90, 105, 120, 150, 999], hr_zones: [142, 157, 164, 176, 181, 186, 195], pace_zones: null };
const RUN: IcuSportSettings = { id: 2, types: ["Run", "TrailRun"], lthr: 177, max_hr: 195, threshold_pace: 3.56, power_zones: null, hr_zones: [149, 157, 166, 176, 181, 186, 195], pace_zones: [77.5, 87.7, 94.3, 100, 103.4, 111.5, 999] };

describe("modelli di zone", () => {
  it("i predefiniti sono i modelli più usati: Coggan per la potenza, Friel per FC e passo", () => {
    const m = defaultZoneModels();
    expect(m.cycling_power[7]).toEqual({ preset: "coggan7", bounds: [55, 75, 90, 105, 120, 150] });
    expect(Object.keys(m.cycling_power)).toEqual(["5", "7"]);
    expect(m.cycling_hr[5]).toEqual({ preset: "friel5", bounds: [81, 89, 93, 99] });
    expect(m.running_pace[7]?.bounds).toEqual([77.5, 87.7, 94.3, 100, 103.4, 111.5]);
    expect(Object.keys(m.swimming_pace)).toEqual(["7"]);
    expect(zoneModelsErrors(m)).toEqual({});
  });

  it("i limiti sono n-1 valori crescenti nell'intervallo della misura", () => {
    expect(boundsError("cycling_power", 5, [55, 75, 90, 105])).toBeNull();
    expect(boundsError("cycling_power", 5, [55, 75, 90])).toMatch(/Servono 4 valori/);
    expect(boundsError("cycling_power", 5, [55, 90, 75, 105])).toMatch(/crescere/);
    expect(boundsError("cycling_hr", 5, [20, 83, 94, 99])).toMatch(/da 40 a 130/);
  });

  it("un modello salvato non valido torna al predefinito, uno valido resta", () => {
    const m = resolveZoneModels({ cycling_power: { 3: { preset: "seiler3", bounds: [75, 100] }, 5: { preset: "x", bounds: [1] }, 7: { preset: "custom", bounds: [50, 70, 88, 100, 118, 145] } } });
    expect(m.cycling_power[7]).toEqual({ preset: "custom", bounds: [50, 70, 88, 100, 118, 145] });
    expect(m.cycling_power[5]?.preset).toBe("coggan5");
    // I modelli a 3 zone salvati prima di ADR 0050 si ignorano.
    expect(Object.keys(m.cycling_power)).toEqual(["5", "7"]);
  });

  it("i rulli: 5% finché il coach non lo cambia; un valore salvato non valido torna a 5 (ADR 0096)", () => {
    expect(defaultZoneModels().indoor_pct).toBe(5);
    expect(resolveZoneModels({}).indoor_pct).toBe(5);
    expect(resolveZoneModels({ indoor_pct: 7.5 }).indoor_pct).toBe(7.5);
    expect(resolveZoneModels({ indoor_pct: 80 }).indoor_pct).toBe(5);
    expect(zoneModelsErrors({ ...defaultZoneModels(), indoor_pct: 80 })).toHaveProperty("indoor_pct");
  });
});

describe("scrittura su Intervals.icu", () => {
  const models = defaultZoneModels();

  it("potenza e passo in percentuale, con l'ultima zona aperta (999)", () => {
    const power = icuZonesUpdate("cycling_power", 5, models, RIDE);
    expect(power).toMatchObject({ ok: true, body: { power_zones: [55, 75, 90, 105, 999], power_zone_names: ["Recupero attivo", "Resistenza", "Tempo", "Soglia", "Sopra soglia"] } });
    const pace = icuZonesUpdate("running_pace", 5, models, RUN);
    expect(pace).toMatchObject({ ok: true, body: { pace_zones: [77.5, 87.7, 94.3, 100, 999] } });
  });

  it("la FC in bpm dalla soglia di Intervals.icu, con l'ultima zona fino alla FC massima", () => {
    const hr = icuZonesUpdate("cycling_hr", 5, models, RIDE);
    expect(hr).toMatchObject({ ok: true, body: { hr_zones: [143, 158, 165, 175, 195], lthr: 177, max_hr: 195 } });
  });

  it("con la FC della scheda valgono quei battiti; la massima è la più alta fra le due (ADR 0105)", () => {
    expect(icuZonesUpdate("running_hr", 7, models, RUN, { lthr: 172, max: 198 })).toMatchObject({ ok: true, body: { hr_zones: [146, 153, 162, 170, 175, 182, 198], lthr: 172, max_hr: 198 } });
    expect(icuZonesUpdate("running_hr", 5, models, RUN, { lthr: 172, max: null })).toMatchObject({ ok: true, body: { hr_zones: [146, 153, 162, 170, 195] } });
    expect(icuZonesUpdate("running_hr", 7, models, { ...RUN, max_hr: null }, { lthr: 172, max: 180 })).toEqual({ ok: false, error: "Serve la FC massima, sopra 182." });
  });

  it("senza FC di soglia o massima la FC non si scrive", () => {
    expect(icuZonesUpdate("cycling_hr", 5, models, { ...RIDE, lthr: null })).toMatchObject({ ok: false });
  });

  it("un modello personalizzato usa nomi generici", () => {
    const custom = { ...models, cycling_power: { ...models.cycling_power, 5: { preset: "custom", bounds: [50, 70, 88, 100] } } };
    expect(icuZonesUpdate("cycling_power", 5, custom, RIDE)).toMatchObject({ ok: true, body: { power_zone_names: ["Zona 1", "Zona 2", "Zona 3", "Zona 4", "Zona 5"] } });
  });
});
