// Differenze fra scheda e Intervals.icu (ADR 0096): confronto, sedute ferme, che cosa si aggiorna e con quali campi.
import { describe, expect, it } from "vitest";
import { alignedAfter, alignmentOf, blockOf, diffTitle, disciplineOfProblem, fixesFor, icuDiffs, problemText, sportUpdate, UNREAD_SETTINGS, usesDiff, usesZones, type IcuDiff } from "@shared/workouts/icuDiff.ts";
import { sweetSpotTarget, type WorkoutContent, type ZoneTarget } from "@shared/workouts/structure.ts";
import { defaultZoneModels, type IcuSportSettings } from "@shared/workouts/zoneModels.ts";

const models = defaultZoneModels();
const PACE7 = [77.5, 87.7, 94.3, 100, 103.4, 111.5, 999];
const RUN: IcuSportSettings = { id: 2, types: ["Run"], threshold_pace: 1000 / 240, pace_zones: PACE7 };
const RIDE: IcuSportSettings = { id: 1, types: ["Ride"], ftp: 250, indoor_ftp: 238, lthr: 170, max_hr: 190, power_zones: [55, 75, 90, 105, 120, 150, 999], sweet_spot_min: 84, sweet_spot_max: 97 };
const SWIM: IcuSportSettings = { id: 3, types: ["Swim"], threshold_pace: 100 / 120, pace_zones: PACE7 };

interface Over { run?: string | null; css?: string | null; ftp?: number | null; runZones?: string; bikeZones?: string; pct?: number }
const profile = (sports: string[], { run = "4:00", css = "2:00", ftp = 250, runZones = "7-zone", bikeZones = "7-zone", pct }: Over = {}) => ({
  disciplines: sports.map((sport) => ({ sport })),
  physiological_thresholds: {
    running: { zone_system: runZones, thresholds_log: run ? [{ date: "2026-09-30", threshold_pace_per_km: run }] : [] },
    cycling: { zone_system: bikeZones, thresholds_log: ftp ? [{ date: "2026-09-01", ftp_watts: ftp }] : [], ...(pct === undefined ? {} : { indoor_pct: pct }) },
    swimming: { thresholds_log: css ? [{ date: "2026-10-04", css_pace_per_100m: css }] : [] }
  }
});
const session = (discipline: WorkoutContent["discipline"], primary_target: WorkoutContent["primary_target"], target: ZoneTarget | null = { zone: 4 }) => ({
  discipline, primary_target, structure: { version: 2, steps: [{ kind: "step", role: "work", duration: { type: "time", seconds: 600 }, target }] } as WorkoutContent["structure"]
});
const short = (list: IcuDiff[]) => list.map((d) => `${d.discipline} ${d.value}: ${d.pcoach ?? "-"} / ${d.intervals ?? "-"}`);

describe("confronto con Intervals.icu", () => {
  it("tutto uguale, entro 1 secondo, 1 watt e 1 punto: nessuna differenza", () => {
    expect(icuDiffs(profile(["running", "cycling", "swimming"]), [RUN, RIDE, SWIM], models)).toEqual([]);
    const near = [{ ...RUN, threshold_pace: 1000 / 240.6 }, { ...RIDE, ftp: 251, power_zones: [55, 76, 90, 105, 120, 150, 999] }];
    expect(icuDiffs(profile(["running", "cycling"]), near, models)).toEqual([]);
  });

  it("soglie diverse, nell'unità della scheda, con il valore che PCoach può prendere", () => {
    const list = icuDiffs(profile(["running", "swimming"]), [{ ...RUN, threshold_pace: 1000 / 250 }, { ...SWIM, threshold_pace: 100 / 115 }], models);
    expect(short(list)).toEqual(["running threshold: 4:00/km / 4:10/km", "swimming threshold: 2:00/100 m / 1:55/100 m"]);
    expect(list.map((d) => d.take)).toEqual([250, 115]);
    expect(problemText(list[0])).toBe("Corsa, passo di soglia: 4:00/km in PCoach, 4:10/km su Intervals.icu");
    expect(list.map(diffTitle)).toEqual(["Passo di soglia diverso", "CSS diversa"]);
  });

  it("un valore che manca da una parte sola si vede, e PCoach può prenderlo solo se c'è", () => {
    expect(short(icuDiffs(profile(["cycling"]), [{ ...RIDE, ftp: null }], models))).toEqual(["cycling threshold: 250 W / -"]);
    const only = icuDiffs(profile(["running"], { run: null }), [RUN], models);
    expect(only).toMatchObject([{ value: "threshold", pcoach: null, intervals: "4:00/km", take: 240 }]);
  });

  it("si confrontano solo gli sport praticati; uno sport che su Intervals.icu non c'è si aggiunge lì", () => {
    expect(icuDiffs(profile(["running"]), [RUN, { ...RIDE, ftp: 200 }], models)).toEqual([]);
    const [d] = icuDiffs(profile(["swimming"]), [RIDE], models);
    expect(d).toMatchObject({ value: "zones", intervals: null, take: null });
    expect(d.locked).toMatch(/manca il nuoto/);
  });

  it("numero di zone: PCoach prende solo 5 o 7, e il nuoto resta a 7", () => {
    const five = { ...RUN, pace_zones: [77.5, 87.7, 94.3, 100, 999] };
    expect(icuDiffs(profile(["running"]), [five], models)).toMatchObject([{ value: "zones", pcoach: "7 zone", intervals: "5 zone", take: 5 }]);
    expect(icuDiffs(profile(["running"]), [{ ...RUN, pace_zones: [87.7, 100, 999] }], models)).toMatchObject([{ value: "zones", take: null }]);
    expect(icuDiffs(profile(["swimming"]), [{ ...SWIM, pace_zones: five.pace_zones }], models)).toMatchObject([{ value: "zones", take: null }]);
  });

  it("limiti diversi con lo stesso numero di zone: quali zone, e che valgono per tutti", () => {
    const [one] = icuDiffs(profile(["running"]), [{ ...RUN, pace_zones: [77.5, 90, 94.3, 100, 103.4, 111.5, 999] }], models);
    expect(one).toMatchObject({ value: "bounds", name: "Limite Z2", pcoach: "87,7%", intervals: "90%", shared: true, take: null });
    expect(diffTitle(one)).toBe("Limite Z2 diverso");
    const [two] = icuDiffs(profile(["cycling"]), [{ ...RIDE, power_zones: [55, 80, 95, 105, 120, 150, 999] }], models);
    expect(two).toMatchObject({ name: "Limiti Z2, Z3", pcoach: "75, 90%", intervals: "80, 95%" });
    expect(diffTitle(two)).toBe("Limiti Z2, Z3 diversi");
  });

  it("la bici senza FTP si confronta in battiti, non con potenza e Sweet Spot", () => {
    const hr = { ...RIDE, ftp: null, sweet_spot_min: 88, hr_zones: [138, 151, 158, 168, 190] };
    expect(icuDiffs(profile(["cycling"], { ftp: null, bikeZones: "5-zone" }), [hr], models)).toEqual([]);
    expect(icuDiffs(profile(["cycling"], { ftp: null, bikeZones: "5-zone" }), [{ ...hr, hr_zones: [130, 151, 158, 168, 190] }], models))
      .toMatchObject([{ value: "bounds", metric: "hr", pcoach: "138 bpm", intervals: "130 bpm" }]);
  });

  it("Sweet Spot: assente o diverso è una differenza, non letto no", () => {
    const ss = (over: Partial<IcuSportSettings>) => short(icuDiffs(profile(["cycling"]), [{ ...RIDE, ...over }], models));
    expect(ss({ sweet_spot_min: 88 })).toEqual(["cycling sweet_spot: 84-97% / 88-97%"]);
    expect(ss({ sweet_spot_min: null, sweet_spot_max: null })).toEqual(["cycling sweet_spot: 84-97% / -"]);
    expect(ss({ sweet_spot_min: undefined })).toEqual([]);
  });
});

describe("FTP sui rulli", () => {
  it("la percentuale di tutti, o quella dell'atleta", () => {
    expect(short(icuDiffs(profile(["cycling"]), [{ ...RIDE, indoor_ftp: 230 }], models))).toEqual(["cycling indoor: 238 W / 230 W"]);
    expect(icuDiffs(profile(["cycling"], { pct: 8 }), [{ ...RIDE, indoor_ftp: 230 }], models)).toEqual([]);
  });
  it("più alto di quello di strada non si può prendere; se manca si può aggiungere", () => {
    expect(icuDiffs(profile(["cycling"]), [{ ...RIDE, indoor_ftp: 260 }], models)).toMatchObject([{ value: "indoor", take: null }]);
    // Piu' del 30% in meno non si puo' salvare: si puo' solo aggiornare Intervals.icu.
    expect(icuDiffs(profile(["cycling"]), [{ ...RIDE, indoor_ftp: 170 }], models)).toMatchObject([{ value: "indoor", take: null }]);
    expect(icuDiffs(profile(["cycling"]), [{ ...RIDE, indoor_ftp: 175 }], models)).toMatchObject([{ value: "indoor", take: 175 }]);
    expect(icuDiffs(profile(["cycling"]), [{ ...RIDE, indoor_ftp: null }], models)).toMatchObject([{ value: "indoor", intervals: null, take: null }]);
    expect(icuDiffs(profile(["cycling"]), [{ ...RIDE, indoor_ftp: undefined }], models)).toEqual([]);
  });
});

describe("che cosa si ferma", () => {
  const off = alignmentOf(profile(["running", "cycling"]), [{ ...RUN, threshold_pace: 1000 / 250 }, { ...RIDE, sweet_spot_min: 88, indoor_ftp: 200 }], models);

  it("solo le sedute che usano il valore diverso", () => {
    expect(blockOf(session("running", "pace"), off)).toBe("Passo di soglia diverso: 4:00/km in PCoach, 4:10/km su Intervals.icu.");
    expect(blockOf(session("running", "hr"), off)).toBeNull();
    expect(blockOf(session("running", "pace", null), off)).toBeNull();
    expect(blockOf(session("running", "none", null), off)).toBeNull();
    expect(blockOf(session("cycling", "power"), off)).toBeNull();
    expect(blockOf(session("cycling", "power", sweetSpotTarget()), off)).toBe("Sweet Spot diverso: 84-97% in PCoach, 88-97% su Intervals.icu.");
  });

  it("i rulli diversi non fermano niente", () => {
    const indoor = off.diffs.find((d) => d.value === "indoor")!;
    expect(indoor).toBeDefined();
    expect(usesDiff(session("cycling", "power"), indoor)).toBe(false);
  });

  it("soglia che manca nella scheda: ferme le sedute a passo di quello sport, non le altre", () => {
    const a = alignmentOf(profile(["running", "swimming"], { css: null }), [RUN, SWIM], models);
    expect(a.missing).toEqual(["swimming"]);
    expect(blockOf(session("swimming", "pace"), a)).toBe("Manca la CSS del nuoto nella scheda.");
    expect(blockOf(session("running", "pace"), a)).toBeNull();
    expect(fixesFor(session("swimming", "pace"), a)).toEqual([]);
    // La bici senza FTP va a frequenza (ADR 0017): non manca di niente.
    expect(alignmentOf(profile(["cycling"], { ftp: null }), [RIDE], models).missing).toEqual([]);
  });

  it("impostazioni non lette: ferme solo le sedute con una zona", () => {
    const a = alignmentOf(profile(["running"]), null, models);
    expect(blockOf(session("running", "pace"), a)).toBe(UNREAD_SETTINGS);
    expect(blockOf(session("running", "pace", null), a)).toBeNull();
    expect(fixesFor(session("running", "pace"), a)).toEqual([]);
  });

  it("anche una seduta letta solo in parte", () => {
    expect(usesZones({})).toBe(false);
    expect(blockOf({ discipline: "running" }, off)).toBeNull();
  });
});

describe("che cosa basta aggiornare", () => {
  it("le differenze che la seduta usa; dopo, parte", () => {
    const a = alignmentOf(profile(["cycling"]), [{ ...RIDE, ftp: 262, sweet_spot_min: 88 }], models);
    const easy = session("cycling", "power"), ss = session("cycling", "power", sweetSpotTarget());
    expect(fixesFor(easy, a).map((d) => d.value)).toEqual(["threshold"]);
    expect(fixesFor(ss, a).map((d) => d.value)).toEqual(["threshold", "sweet_spot"]);
    expect(blockOf(easy, alignedAfter(a, fixesFor(easy, a)))).toBeNull();
    expect(blockOf(ss, alignedAfter(a, fixesFor(easy, a)))).toMatch(/^Sweet Spot/);
  });
  it("niente, se una non si può scrivere", () => {
    const a = alignmentOf(profile(["swimming"]), [RIDE], models);
    expect(blockOf(session("swimming", "pace"), a)).toMatch(/nessuna su Intervals.icu/);
    expect(fixesFor(session("swimming", "pace"), a)).toEqual([]);
  });
});

describe("campi scritti su Intervals.icu", () => {
  it("più valori in una scrittura sola, e solo quelli chiesti", () => {
    expect(sportUpdate(profile(["cycling"]), "cycling", ["threshold", "indoor"], RIDE, models)).toEqual({ ok: true, body: { ftp: 250, indoor_ftp: 238 } });
    expect(sportUpdate(profile(["running"], { run: "4:02" }), "running", ["threshold"], RUN, models)).toEqual({ ok: true, body: { threshold_pace: 4.1322 } });
    expect(sportUpdate(profile(["cycling"]), "cycling", ["sweet_spot"], RIDE, models)).toEqual({ ok: true, body: { sweet_spot_min: 84, sweet_spot_max: 97 } });
    const zones = sportUpdate(profile(["running"], { runZones: "5-zone" }), "running", ["zones"], RUN, models);
    expect(zones).toMatchObject({ ok: true, body: { pace_zones: [77.5, 87.7, 94.3, 100, 999] } });
    expect(zones.ok && Object.keys(zones.body)).not.toContain("threshold_pace");
  });
  it("senza soglia, o senza niente da scrivere, lo dice", () => {
    expect(sportUpdate(profile(["running"], { run: null }), "running", ["threshold"], RUN, models).ok).toBe(false);
    expect(sportUpdate(profile(["cycling"], { ftp: null }), "cycling", ["indoor"], RIDE, models).ok).toBe(false);
    expect(sportUpdate(profile(["running"]), "running", [], RUN, models).ok).toBe(false);
  });
});

it("lo sport di una frase salvata, anche da una versione di prima", () => {
  expect(disciplineOfProblem("Corsa (passo): 5 zone in PCoach, 7 su Intervals.icu")).toBe("running");
  expect(disciplineOfProblem("Bici, SS: 84-97% in PCoach")).toBe("cycling");
  expect(disciplineOfProblem("altro")).toBeNull();
});
