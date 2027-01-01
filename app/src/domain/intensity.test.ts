// Domini d'intensita' ricavati dai modelli di zone (ADR 0050).
import { describe, expect, it } from "vitest";
import { defaultZoneModels, ZONE_PRESETS, type ZoneModelKey, type ZoneModels } from "@shared/workouts/zoneModels.ts";
import { domainOf, domainsLabel, domainsText, firstHighZone, intensityBands, modelKeyForMetric } from "@shared/workouts/intensity.ts";

const models = defaultZoneModels();
const bandsOf = (key: Parameters<typeof intensityBands>[1], zones: 5 | 7, m: ZoneModels = models) => intensityBands(m, key, zones);

describe("domini d'intensità dai modelli di zone", () => {
  it("bassa è sempre Z1-Z2; alta sono le zone che iniziano dalla soglia in su", () => {
    expect(domainsText(bandsOf("cycling_power", 7))).toBe("bassa Z1-Z2, media Z3-Z4, alta Z5-Z7");
    expect(domainsText(bandsOf("cycling_power", 5))).toBe("bassa Z1-Z2, media Z3-Z4, alta Z5");
    expect(domainsText(bandsOf("running_pace", 7))).toBe("bassa Z1-Z2, media Z3-Z4, alta Z5-Z7");
    expect(domainsText(bandsOf("running_pace", 5))).toBe("bassa Z1-Z2, media Z3-Z4, alta Z5");
    expect(domainsText(bandsOf("swimming_pace", 7))).toBe("bassa Z1-Z2, media Z3-Z4, alta Z5-Z7");
  });

  it("FC Friel: la zona dopo «fino a 99%» inizia alla soglia, quindi è alta", () => {
    expect(domainsText(bandsOf("cycling_hr", 7))).toBe("bassa Z1-Z2, media Z3-Z4, alta Z5-Z7");
    expect(domainsText(bandsOf("cycling_hr", 5))).toBe("bassa Z1-Z2, media Z3-Z4, alta Z5");
  });

  it("ogni preset ha bassa Z1-Z2 e almeno una zona alta", () => {
    for (const [key, presets] of Object.entries(ZONE_PRESETS)) {
      for (const p of presets) {
        const m = defaultZoneModels();
        m[key as ZoneModelKey][p.zones] = { preset: p.id, bounds: p.bounds };
        const b = intensityBands(m, key as ZoneModelKey, p.zones);
        expect(b.low_max, `${key} ${p.id}`).toBe(2);
        expect(firstHighZone(b), `${key} ${p.id}`).not.toBeNull();
      }
    }
  });

  it("segue i limiti personalizzati: Z4 che inizia al 100% è alta, una zona alta al 98% resta media", () => {
    const m = defaultZoneModels();
    m.cycling_power[7] = { preset: "custom", bounds: [55, 75, 100, 110, 120, 150] };
    expect(domainsText(bandsOf("cycling_power", 7, m))).toBe("bassa Z1-Z2, media Z3, alta Z4-Z7");
    m.cycling_power[5] = { preset: "custom", bounds: [55, 75, 90, 98] };
    expect(domainsText(bandsOf("cycling_power", 5, m))).toBe("bassa Z1-Z2, media Z3-Z5, nessuna zona alta");
    expect(firstHighZone(bandsOf("cycling_power", 5, m))).toBeNull();
  });

  it("dominio di una zona e descrizione salvata nel feedback", () => {
    const b = bandsOf("cycling_power", 7);
    expect([1, 2, 3, 4, 5, 7].map((z) => domainOf(z, b))).toEqual([0, 0, 1, 1, 2, 2]);
    expect(domainsLabel(b)).toBe("Bici, potenza, 7 zone: bassa Z1-Z2, media Z3-Z4, alta Z5-Z7");
    expect(firstHighZone(b)).toBe(5);
  });

  it("modello della metrica: la FC del nuoto usa il passo, quella della corsa ha le sue zone (ADR 0105)", () => {
    expect(modelKeyForMetric("cycling", "power")).toBe("cycling_power");
    expect(modelKeyForMetric("cycling", "hr")).toBe("cycling_hr");
    expect(modelKeyForMetric("running", "hr")).toBe("running_hr");
    expect(modelKeyForMetric("swimming", "hr")).toBe("swimming_pace");
    expect(modelKeyForMetric("swimming", "pace")).toBe("swimming_pace");
  });
});
