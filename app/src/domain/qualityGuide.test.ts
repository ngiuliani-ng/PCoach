import { describe, expect, it } from "vitest";
import type { WorkoutBlock, WorkoutStep } from "@shared/workouts/structure.ts";
import { cautiousWeeks, distanceKm, hardMinutes, goalRace, isQuality, lastQuality, methodForPrompt, methodIssue, methodWeeks, seasonForPrompt, structureText, targetPace } from "./qualityGuide";
import { planWeeks, raceEvents } from "./planWeeks";

const P3 = { load: 3, deload: 1 };
const EVENTS = [
  { date: "2027-02-21", name: "Misano", priority: "A" as const, discipline: "running" as const, target_result: "39m", distance_or_duration: "10Km" },
  { date: "2027-04-18", name: "Mezza", priority: "A" as const, discipline: "running" as const, target_result: "95m", distance_or_duration: "21Km" }
];
const RACES = raceEvents(EVENTS);
const step = (role: WorkoutStep["role"], zone: number, seconds: number | null, meters = 0): WorkoutStep =>
  ({ kind: "step", role, duration: seconds ? { type: "time", seconds } : { type: "distance", meters }, target: { zone } });
const w = (planned_date: string, blocks: WorkoutBlock[], over = {}) => ({
  planned_date, discipline: "running" as const, title: planned_date, objective: "", notes_for_athlete: "", duration_min: null, primary_target: "pace" as const,
  status: "approved", structure: { version: 2 as const, steps: blocks }, ...over
});
const intervals = (n: number, zone = 4): WorkoutBlock[] => [step("warmup", 2, 900), { kind: "repeat", count: n, steps: [step("work", zone, null, 1000), step("recovery", 1, 150)] }, step("cooldown", 1, 600)];

describe("metodologia spiegata e controllata (ADR 0080)", () => {
  const weeks = methodWeeks(planWeeks("2027-01-04", 4, P3), () => false);

  it("solo le settimane di carico con qualita'", () => {
    expect(weeks.map((x) => x.weekStart)).toEqual(["2027-01-04", "2027-01-11", "2027-01-18"]);
    expect(methodWeeks(planWeeks("2027-01-04", 4, P3), (d) => d === "2027-01-04")).toHaveLength(2);
  });

  it("piramidale: l'alta non manca, e resta sotto la media", () => {
    expect(methodForPrompt("piramidale").significato).toContain("bassa > media > alta");
    expect(methodIssue("piramidale", [0.898, 0.098, 0.005], weeks, RACES)).toBe("Intensità alta al 0,5% nelle settimane di carico: con «Piramidale» è indicativamente il 3-7%.");
    expect(methodIssue("piramidale", [0.866, 0.096, 0.038], weeks, RACES)).toBeNull();
    expect(methodIssue("piramidale", [0.8, 0.05, 0.15], weeks, RACES)).toContain("la media è di più");
  });

  it("polarizzato, soglia prevalente, e nessun avviso senza dati", () => {
    expect(methodIssue("polarizzato_80_20", [0.8, 0.15, 0.05], weeks, RACES)).toContain("«Polarizzato 80/20»");
    expect(methodIssue("polarizzato_80_20", [0.78, 0.05, 0.17], weeks, RACES)).toBeNull();
    expect(methodIssue("soglia_prevalente", [0.85, 0.12, 0.03], weeks, RACES)).toContain("circa metà");
    expect(methodIssue("soglia_prevalente", [0.46, 0.45, 0.09], weeks, RACES)).toBeNull();
    expect(methodIssue("piramidale", [0.8, 0.19, 0.007], weeks, RACES, "nella corsa")).toBe("Intensità alta al 0,7% nella corsa, nelle settimane di carico: con «Piramidale» è indicativamente il 3-7%.");
    expect(methodIssue("piramidale", null, weeks, RACES)).toBeNull();
    expect(methodIssue("piramidale", [1, 0, 0], [], RACES)).toBeNull();
  });

  it("misto: polarizzato nelle ultime 8 settimane da una gara A, piramidale prima; a cavallo non si confronta", () => {
    const polarized = [0.78, 0.05, 0.17] as const;
    expect(methodIssue("misto", polarized, weeks, RACES)).toBeNull();
    const far = methodWeeks(planWeeks("2026-11-02", 4, P3), () => false);
    expect(methodIssue("misto", polarized, far, RACES)).toContain("la media è di più");
    const across = methodWeeks(planWeeks("2026-12-14", 4, P3), () => false);
    expect(methodIssue("misto", [1, 0, 0], across, RACES)).toBeNull();
  });
});

describe("settimane in cui sale una cosa sola (ADR 0080)", () => {
  const meta = (phase: string, is_deload = false) => [{ status: "active", start_date: "2026-12-01", end_date: "2027-01-03", created_at: "2026-11-30", weeks_meta: [{ week_start: "2026-12-28", label: "", is_deload, phase }] }];
  const history = (done: number, planned: number, over = {}) => ({ source: "intervals" as const, sessions: [], weeks: [{ weekStart: "2026-12-28", current: false, missing: false, disciplines: { running: { minutes: 100, km: null, longest: 60, planned, done } }, ...over }] });
  const four = planWeeks("2027-01-04", 4, P3);

  it("dopo uno scarico, prima del periodo o dentro; non dopo un altro carico", () => {
    expect(cautiousWeeks(four, meta("scarico", true), null)).toEqual([{ settimana: "2027-01-04", dopo: "una settimana di scarico" }]);
    expect(cautiousWeeks(four, meta("gara", true), null)[0].dopo).toBe("una gara");
    expect(cautiousWeeks(four, meta("carico 3 di 3"), history(4, 4))).toEqual([]);
    const cut = meta("carico 3 di 3").map((p) => ({ ...p, weeks_meta: p.weeks_meta!.map((m) => ({ ...m, reduced: { on: m.week_start, kept_quality: false } })) }));
    expect(cautiousWeeks(four, cut, history(4, 4))[0].dopo).toBe("una settimana ridotta");
    expect(cautiousWeeks(planWeeks("2027-01-04", 4, P3, { weekStart: "2027-01-04", cycleWeek: 3 }), meta("carico 2 di 3"), null)).toEqual([{ settimana: "2027-01-18", dopo: "una settimana di scarico" }]);
  });

  it("dopo una settimana saltata: meno del 60% delle sedute, o nessuna attivita'", () => {
    expect(cautiousWeeks(four, meta("carico 3 di 3"), history(1, 4))).toEqual([{ settimana: "2027-01-04", dopo: "una settimana con poche sedute svolte" }]);
    expect(cautiousWeeks(four, [], history(0, 0, { missing: true, disciplines: {} }))).toEqual([{ settimana: "2027-01-04", dopo: "una settimana senza attività registrate" }]);
    // In corso: non si sa ancora.
    expect(cautiousWeeks(four, meta("carico 3 di 3"), history(1, 4, { current: true }))).toEqual([]);
    expect(cautiousWeeks(four, [], null)).toEqual([]);
  });
});

describe("minuti da Z4 in su", () => {
  it("per settimana, con tutte le discipline insieme; lo Sweet Spot conta a meta'", () => {
    const bike = w("2027-01-05", [step("warmup", 2, 1800), { ...step("work", 3, 1200), target: { zone: 3, zone_to: 4, sweet_spot: true } }], { discipline: "cycling" });
    const run = w("2027-01-08", [step("warmup", 2, 900), step("work", 4, 1200), step("work", 5, 300)]);
    expect(hardMinutes(planWeeks("2027-01-04", 2, P3), [bike, run, w("2027-01-12", [step("steady", 2, 3600)])])).toEqual([35, 0]);
  });
});

describe("gara e obiettivo", () => {
  it("distanze e risultati scritti a mano", () => {
    expect(["10Km", "110 Km", "21,1 km", "5000 m", "Mezza maratona", "maratona", "", "tre ore"].map(distanceKm)).toEqual([10, 110, 21.1, 5, 21.0975, 42.195, null, null]);
    expect(["39m", "39'", "39:00", "39 min", "0:39:00"].map((t) => targetPace(t, 10))).toEqual([234, 234, 234, 234, 234]);
    expect(targetPace("1:35", 21)).toBeCloseTo(271.4, 1);
    expect(targetPace("1h35", 21)).toBeCloseTo(271.4, 1);
    expect([targetPace("", 10), targetPace("arrivare", 10), targetPace("39m", null), targetPace("39m", 110)]).toEqual([null, null, null, null]);
  });

  it("la prossima gara A; senza, la prossima", () => {
    expect(goalRace(RACES, "2027-01-04")?.name).toBe("Misano");
    expect(goalRace(RACES, "2027-02-22")?.name).toBe("Mezza");
    expect(goalRace(raceEvents([{ date: "2027-01-20", name: "C", priority: "C" }, ...EVENTS]), "2027-01-04")?.name).toBe("Misano");
    expect(goalRace(RACES, "2027-05-01")).toBeNull();
  });

  it("passo dell'obiettivo rispetto a oggi, fasi dopo il periodo", () => {
    const s = seasonForPrompt({ fromDate: "2027-01-04", toDate: "2027-01-31", races: RACES, events: EVENTS, weeks: planWeeks("2027-01-04", 7, P3, null, RACES), thresholdPace: 259, paceBounds: [77.5, 87.7, 94.3, 100, 103.4, 111.5], longestLong: 90 })!;
    expect(s.gara).toMatchObject({ nome: "Misano", settimane_dall_inizio: 6, passo_obiettivo: "3:54/km", passo_obiettivo_rispetto_a_oggi: "11% più veloce della soglia attuale (4:19/km)", zona_passo_obiettivo: "Z6" });
    // Simone, 30/12/2026: 46' sui 10 km con soglia 4:41 e' appena sopra la soglia, Z5 e non Z4.
    const near = seasonForPrompt({ fromDate: "2027-01-04", toDate: "2027-01-31", races: RACES, events: [{ ...EVENTS[0], target_result: "46m" }], weeks: [], thresholdPace: 281, paceBounds: [77.5, 87.7, 94.3, 100, 103.4, 111.5], longestLong: null })!;
    expect(near.gara).toMatchObject({ passo_obiettivo: "4:36/km", zona_passo_obiettivo: "Z5" });
    expect(s.lungo_massimo_previsto_min).toBe(90);
    expect(s.fasi_dopo_il_periodo).toEqual([{ settimana: "2027-02-01", fase: "carico 1 di 3" }, { settimana: "2027-02-08", fase: "tapering" }, { settimana: "2027-02-15", fase: "gara" }]);
    const bike = [{ date: "2027-03-27", name: "GF", priority: "A" as const, discipline: "cycling" as const, target_result: "", distance_or_duration: "110 Km" }];
    expect(seasonForPrompt({ fromDate: "2027-01-04", toDate: "2027-01-31", races: raceEvents(bike), events: bike, weeks: [], thresholdPace: 259, longestLong: null })!.gara).not.toHaveProperty("passo_obiettivo");
    const hilly = seasonForPrompt({ fromDate: "2027-01-04", toDate: "2027-01-31", races: RACES, events: [{ ...EVENTS[0], elevation_m: 850 }], weeks: [], thresholdPace: 259, longestLong: null });
    expect(hilly?.gara).toMatchObject({ dislivello_m: 850 });
    expect(s?.gara).not.toHaveProperty("dislivello_m");
    expect(seasonForPrompt({ fromDate: "2027-05-04", toDate: "2027-05-31", races: RACES, events: EVENTS, weeks: [], thresholdPace: 259, longestLong: null })).toBeNull();
  });
});

describe("ultime sedute di qualita'", () => {
  it("struttura in una riga", () => {
    expect(structureText({ version: 2, steps: intervals(4) })).toBe("15' Z2 + 4x(1000 m Z4, 2'30\" Z1) + 10' Z1");
    expect(structureText(null)).toBe("");
  });

  it("le ultime 6 per disciplina prima del periodo; niente bozze, facili, allunghi e palestra", () => {
    const strides: WorkoutBlock[] = [step("steady", 2, 1800), { kind: "repeat", count: 4, steps: [step("work", 5, null, 100), step("recovery", 1, 60)] }];
    expect(isQuality(w("2026-12-01", strides))).toBe(false);
    expect(isQuality(w("2026-12-01", [], { discipline: "strength", structure: null, duration_min: 40 }))).toBe(false);
    const dates = ["2026-11-20", "2026-11-24", "2026-12-01", "2026-12-05", "2026-12-08", "2026-12-12", "2026-12-15", "2027-01-02", "2027-01-05"];
    const all = [...dates.map((d) => w(d, intervals(4))), w("2026-10-20", intervals(3)), w("2026-12-20", intervals(4), { status: "draft" }), w("2026-12-21", [step("steady", 2, 2700)]), w("2026-11-21", intervals(3), { discipline: "cycling" })];
    expect(lastQuality(all, "2027-01-04", "2026-12-30").map((x) => `${x.discipline[0]} ${x.planned_date}`)).toEqual(["c 2026-11-21", "r 2026-12-01", "r 2026-12-05", "r 2026-12-08", "r 2026-12-12", "r 2026-12-15", "r 2027-01-02"]);
  });
});
