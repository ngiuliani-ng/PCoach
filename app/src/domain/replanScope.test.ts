import { describe, expect, it } from "vitest";
import type { Discipline, WorkoutBlock, WorkoutStep } from "@shared/workouts/structure.ts";
import { workoutTotals } from "@shared/workouts/structure.ts";
import { reactive } from "vue";
import { fitMinutes, withMinWarmup } from "./alignMinutes";
import { DEFAULT_LOAD_RULES, validateLoadRules } from "./loadRules";
import { alignProposal, emptyTargets, type MinutesTargets } from "./minutesPlan";
import { planWeeks, raceEvents, type RaceEvent } from "./planWeeks";
import { buildUpdatePayload, minutesOnly, onRaceDay, qualityToRewrite, readQuality, toEasy, updatedWeeks, type EditableWorkout } from "./replanScope";
import { structureText } from "./qualityGuide";
import { buildMinutes, explainWeek } from "./weekMinutes";

const P3 = { load: 3, deload: 1 };
const progression = { increase_min_pct: 5, increase_max_pct: 10, deload_decrease_pct: 33 };
const st = (role: WorkoutStep["role"], zone: number, minutes: number): WorkoutStep => ({ kind: "step", role, duration: { type: "time", seconds: minutes * 60 }, target: { zone } });
const intervals = (n: number, zone = 4): WorkoutBlock[] => [st("warmup", 2, 15), { kind: "repeat", count: n, steps: [st("work", zone, 4), st("recovery", 1, 2)] }, st("cooldown", 1, 10)];
const w = (planned_date: string, blocks: WorkoutBlock[], over: Partial<EditableWorkout> = {}): EditableWorkout => ({
  id: planned_date, revision: 1, planned_date, discipline: "running", title: `Seduta ${planned_date.slice(8)}`, objective: "Obiettivo", notes_for_athlete: "Note del coach", duration_min: null,
  primary_target: "pace", completed_at: null, locked: false, needs_review: null, structure: { version: 2, steps: blocks }, ...over
});
const total = (list: { discipline: Discipline; duration_min: number | null; structure: EditableWorkout["structure"] }[]) => list.reduce((t, x) => t + workoutTotals(x).seconds / 60, 0);
// Una settimana: 5x4' (55'), facile 40', lungo 70' = 165'.
const week = (monday = 4) => {
  const d = (n: number) => `2027-01-${String(monday + n).padStart(2, "0")}`;
  return [w(d(0), intervals(5)), w(d(2), [st("steady", 2, 40)]), w(d(5), [st("steady", 2, 70)])];
};
const setup = (workouts: EditableWorkout[], level: { total: number; long: number }, over: { races?: RaceEvent[]; comeback?: boolean } = {}) => {
  const weeks = planWeeks("2027-01-04", 1, P3);
  const targets: MinutesTargets = { ...emptyTargets(), level: { running: level }, sessions: { running: 3 }, longDay: { running: 5 }, comeback: !!over.comeback };
  const table = buildMinutes({ weeks, level: targets.level, progression, rules: DEFAULT_LOAD_RULES, comeback: targets.comeback });
  return { workouts, targets, weeks, table, rules: DEFAULT_LOAD_RULES, dayMax: () => null, runs: [], pace: null, races: over.races ?? [], constraints: null };
};

describe("solo i minuti (ADR 0081)", () => {
  it("porta le stesse sedute ai minuti nuovi: giorni, ripetute, titoli e note restano", () => {
    const list = week();
    const r = minutesOnly(setup(list, { total: 190, long: 80 }));
    const after = list.map((x) => r.changes.find((c) => c.old.id === x.id)?.neu ?? x);
    expect(total(after)).toBe(190);
    expect(workoutTotals(after[2]).seconds / 60).toBe(80);
    expect(after[0].structure!.steps[1]).toEqual(list[0].structure!.steps[1]);
    expect(after.map((x) => [x.planned_date, x.title, x.notes_for_athlete])).toEqual(list.map((x) => [x.planned_date, x.title, x.notes_for_athlete]));
    expect(r.warnings).toEqual([]);
  });

  it("minuti gia' giusti: nessuna modifica. Le sedute dello store sono reattive", () => {
    expect(minutesOnly(setup(reactive(week()) as EditableWorkout[], { total: 165, long: 70 })).changes).toEqual([]);
    expect(minutesOnly(setup(reactive(week()) as EditableWorkout[], { total: 190, long: 80 })).changes.length).toBeGreaterThan(0);
  });

  it("svolte e bloccate non si toccano, ma contano nei minuti", () => {
    const list = week();
    list[0].completed_at = "2027-01-04T18:00:00Z";
    list[1].locked = true;
    const r = minutesOnly(setup(list, { total: 175, long: 80 }));
    expect(r.changes.map((c) => c.old.id)).toEqual(["2027-01-09"]);
    expect(r.changes[0].after).toBe(80);
  });

  it("rientro prudente: nella settimana senza qualita' le ripetute diventano continue in Z2", () => {
    const r = minutesOnly(setup(week(), { total: 220, long: 90 }, { comeback: true }));
    const quality = r.changes.find((c) => c.old.id === "2027-01-04")!;
    expect(quality.neu.title).toBe("Corsa facile");
    expect(structureText(quality.neu.structure)).toMatch(/^\d+' Z2$/);
    expect(r.warnings).toEqual([]);
    expect(structureText(toEasy(week()[0]).structure)).toBe("55' Z2");
  });

  it("un avviso di durata del giorno risolto si toglie, gli altri motivi restano", () => {
    const constraints = { days_available: [{ day: "sabato", active: true, max_duration_minutes: 60 }] } as never;
    const list = week();
    const base = { ...setup(list, { total: 140, long: 60 }), constraints, dayMax: (d: string) => (d === "2027-01-09" ? 60 : null) };
    const flagged = minutesOnly(base).changes.find((c) => c.old.id === "2027-01-09")!;
    expect(flagged.after).toBe(60);
    list[2].needs_review = "Le zone sono cambiate";
    expect(minutesOnly(base).changes.find((c) => c.old.id === "2027-01-09")!.neu.needs_review).toBe("Le zone sono cambiate");
  });

  it("nel giorno di una gara i soli minuti non bastano", () => {
    const races = raceEvents([{ date: "2027-01-09", name: "Dieci", priority: "B", discipline: "running" }]);
    const list = week();
    expect(onRaceDay(list, races).map((x) => x.id)).toEqual(["2027-01-09"]);
    list[2].completed_at = "2027-01-09T10:00:00Z";
    expect(onRaceDay(list, races)).toEqual([]);
  });
});

describe("solo la qualita' (ADR 0081)", () => {
  const opts = { measures: { cycling: "hr", running: "pace" } as const, rules: DEFAULT_LOAD_RULES, zoneLimits: { running: 7, cycling: 7, swimming: 7 }, pace: null };
  const item = (n: number, work: Record<string, unknown>, over = {}) => ({
    n, title: "VO2max 6x3'", objective: "Alza il VO2max", notes: "Costante",
    steps: [{ kind: "step", role: "warmup", duration_sec: 900, zone: "Z2" }, { kind: "repeat", count: 6, steps: [{ kind: "step", role: "work", duration_sec: 180, zone: "Z5", ...work }, { kind: "step", role: "recovery", duration_sec: 120, zone: "Z1" }] }, { kind: "step", role: "cooldown", duration_sec: 300, zone: "Z1" }], ...over
  });
  const ask = (list: EditableWorkout[]) => list.map(({ id, revision }) => ({ id, revision }));

  it("si riscrivono solo le sedute oltre la Z2, da svolgere e non bloccate", () => {
    const list = [...week(), w("2027-01-11", intervals(5), { locked: true }), w("2027-01-12", intervals(5), { completed_at: "2027-01-12T10:00:00Z" })];
    expect(qualityToRewrite(list).map((x) => x.id)).toEqual(["2027-01-04"]);
  });

  it("la qualita' nuova entra nella stessa seduta, con i minuti di prima", () => {
    const list = week();
    const r = readQuality({ workouts: [item(1, {})] }, ask([list[0]]), list, opts);
    if ("error" in r) throw new Error(r.error);
    expect(r.warnings).toEqual([]);
    const [c] = r.changes;
    expect(c.old.id).toBe("2027-01-04");
    expect([c.before, c.after]).toEqual([55, 55]);
    expect(c.neu).toMatchObject({ planned_date: "2027-01-04", title: "VO2max 6x3'", needs_review: null });
    expect(structureText(c.neu.structure)).toBe("20' Z2 + 6x(3' Z5, 2' Z1) + 5' Z1");
  });

  it("non restituita, cambiata dopo la richiesta o sparita: resta com'e' e si segnala", () => {
    const list = [week()[0], w("2027-01-11", intervals(4)), w("2027-01-18", intervals(4))];
    const requested = [...ask(list), { id: "sparita", revision: 1 }];
    list[1].revision = 2;
    const r = readQuality({ workouts: [item(2, {}), item(4, {}), { n: 3, steps: [] }] }, requested, list, opts);
    if ("error" in r) throw new Error(r.error);
    expect(r.changes).toEqual([]);
    expect(r.warnings).toHaveLength(4);
    expect(r.warnings.join(" ")).toMatch(/Claude non l'ha riscritta.*è cambiata dopo la richiesta.*non è più in programma/);
    expect(readQuality({ piano: [] }, requested, list, opts)).toHaveProperty("error");
  });

  it("identica a prima: nessuna modifica; zone oltre il sistema dell'atleta: da verificare", () => {
    const list = week();
    const same = { n: 1, title: list[0].title, objective: list[0].objective, notes: list[0].notes_for_athlete, steps: [{ kind: "step", role: "warmup", duration_sec: 900, zone: "Z2" }, { kind: "repeat", count: 5, steps: [{ kind: "step", role: "work", duration_sec: 240, zone: "Z4" }, { kind: "step", role: "recovery", duration_sec: 120, zone: "Z1" }] }, { kind: "step", role: "cooldown", duration_sec: 600, zone: "Z1" }] };
    expect(readQuality({ workouts: [same] }, ask([list[0]]), list, opts)).toEqual({ changes: [], warnings: [], notes: [] });
    const over = readQuality({ workouts: [item(1, { zone: "Z6" })] }, ask([list[0]]), list, { ...opts, zoneLimits: { running: 5, cycling: 7, swimming: 7 } });
    if ("error" in over) throw new Error(over.error);
    expect(over.changes[0].neu.needs_review).toBeTruthy();
    expect(over.warnings[0]).toContain("da verificare");
  });

  it("i minuti si pareggiano senza toccare il lavoro; se non basta lo dice", () => {
    const long = fitMinutes(w("2027-01-04", intervals(5)), 120, DEFAULT_LOAD_RULES);
    expect(long).toMatchObject({ got: 70, off: true }); // riscaldamento al massimo, 30'
    expect(fitMinutes(w("2027-01-04", intervals(5)), 57, DEFAULT_LOAD_RULES)).toMatchObject({ got: 55, off: false });
  });
});

describe("riscaldamento minimo della qualita' (ADR 0080)", () => {
  // Come nella proposta vera del 30/12/2026: 8' prima degli allunghi e delle ripetute.
  const short = (): WorkoutBlock[] => [st("warmup", 2, 8), { kind: "repeat", count: 4, steps: [{ ...st("work", 5, 1), duration: { type: "distance", meters: 100 } }, st("recovery", 1, 1)] }, ...intervals(5).slice(1)];

  it("si allunga a 15', o al valore delle Impostazioni; uno gia' lungo e le sedute facili restano", () => {
    expect(structureText(withMinWarmup(w("2027-01-04", short()), DEFAULT_LOAD_RULES).structure)).toMatch(/^15' Z2 \+ 4x\(100 m Z5/);
    expect(structureText(withMinWarmup(w("2027-01-04", short()), { ...DEFAULT_LOAD_RULES, warmup_min_running: 20 }).structure)).toMatch(/^20' Z2/);
    expect(structureText(withMinWarmup(w("2027-01-04", intervals(5).slice(1)), DEFAULT_LOAD_RULES).structure)).toMatch(/^15' Z2 \+ 5x/);
    expect(structureText(withMinWarmup(w("2027-01-04", intervals(5), { discipline: "cycling" }), DEFAULT_LOAD_RULES).structure)).toMatch(/^30' Z2 \+ 5x/);
    expect(validateLoadRules({ ...DEFAULT_LOAD_RULES, warmup_min_cycling: 45 })).toEqual({ warmup_min_cycling: "Il minimo non può superare il massimo." });
    for (const x of [w("2027-01-04", intervals(5)), w("2027-01-04", [st("steady", 2, 10)]), w("2027-01-04", short(), { discipline: "swimming" })]) expect(withMinWarmup(x, DEFAULT_LOAD_RULES)).toBe(x);
  });

  it("nella proposta i minuti della settimana restano quelli decisi: li cedono le sedute facili", () => {
    const list = [w("2027-01-04", short()), w("2027-01-06", [st("steady", 2, 50)]), w("2027-01-09", [st("steady", 2, 70)])];
    const base = setup(list, { total: Math.round(total(list) / 5) * 5, long: 70 });
    const r = alignProposal({ ...base, fixed: [], minWarmup: true });
    expect(structureText(r.workouts[0].structure)).toMatch(/^15' Z2/);
    expect(Math.abs(total(r.workouts) - total(list))).toBeLessThan(5);
    expect(r.warnings).toEqual([]);
  });

  it("le sedute gia' in piano le ha viste il coach: con i soli minuti un riscaldamento di 8' resta", () => {
    const list = [w("2027-01-04", short()), ...week().slice(1)];
    const r = minutesOnly(setup(list, { total: Math.round(total(list) / 5) * 5, long: 70 }));
    expect(r.changes.find((c) => c.old.id === "2027-01-04")).toBeUndefined();
  });
});

describe("applicazione", () => {
  it("le settimane si riscrivono nel piano che le descrive, con fase e minuti nuovi", () => {
    const plan = (id: string, created_at: string, over = {}) => ({ id, status: "active", start_date: "2027-01-04", end_date: "2027-01-31", created_at, weeks_meta: [{ week_start: "2027-01-04", label: "Costruzione", is_deload: false, cycle_week: 1, phase: "carico 1 di 3" }], ...over });
    const weeks = planWeeks("2027-01-04", 2, P3);
    const minutes = { running: { total: 190, long: 80, kind: "carico" } };
    const out = updatedWeeks([plan("vecchio", "2026-12-01"), plan("nuovo", "2026-12-20")], weeks, () => minutes);
    expect(out).toEqual([{ plan_id: "nuovo", meta: { week_start: "2027-01-04", label: "Costruzione", is_deload: false, cycle_week: 1, phase: "carico 1 di 3", minutes } }]);
    const race = raceEvents([{ date: "2027-01-10", name: "Dieci", priority: "A", discipline: "running" }]);
    expect(updatedWeeks([plan("nuovo", "2026-12-20")], planWeeks("2027-01-04", 1, P3, null, race), () => null)[0].meta).toEqual({ week_start: "2027-01-04", label: "Gara", phase: "gara", race_date: "2027-01-10", is_deload: true });
  });

  it("al database va solo il contenuto: giorno e disciplina non cambiano", () => {
    const list = week();
    const { changes } = minutesOnly(setup(list, { total: 190, long: 80 }));
    const p = buildUpdatePayload("A", "minutes", null, changes, []);
    expect(p).toMatchObject({ athlete_id: "A", generation_id: null, note: "Minuti ripianificati", weeks: [] });
    expect(Object.keys(p.items[0]).sort()).toEqual(["duration_min", "id", "needs_review", "notes_for_athlete", "objective", "primary_target", "revision", "structure", "title"]);
  });
});

describe("da dove vengono i minuti", () => {
  const why = (weeks: ReturnType<typeof planWeeks>, over = {}) => {
    const table = buildMinutes({ weeks, level: { running: { total: 200, long: 80 }, strength: { total: 90, long: null } }, progression, rules: DEFAULT_LOAD_RULES, ...over });
    return weeks.map((_, index) => explainWeek({ table, weeks, index, progression, rules: DEFAULT_LOAD_RULES }).map((x) => `${x.disciplines.join("+")}: ${x.why}`));
  };
  it("ciclo normale, cella cambiata, rientro, gara", () => {
    expect(why(planWeeks("2027-01-04", 4, P3))).toEqual([
      ["running+strength: il livello che hai deciso"], ["running: +7,5% sul carico prima", "strength: il livello: nuoto e palestra non crescono"],
      ["running: +7,5% sul carico prima", "strength: il livello: nuoto e palestra non crescono"], ["running+strength: −33% sull'ultimo carico"]]);
    expect(why(planWeeks("2027-01-04", 2, P3), { own: { running: { "2027-01-11": { total: 150 } } } })[1][0]).toBe("running: l'hai decisa tu");
    expect(why(planWeeks("2027-01-04", 2, P3), { comeback: true }).map((x) => x[0])).toEqual(["running: −25% sul livello, senza qualità", "running: al massimo +10% sulla settimana prima"]);
    const races = raceEvents([{ date: "2027-01-24", name: "Dieci", priority: "A", discipline: "running" }]);
    expect(why(planWeeks("2027-01-04", 4, P3, null, races), { races }).slice(1).map((x) => x[0])).toEqual(["running+strength: −45% sull'ultimo carico", "running+strength: −55% sull'ultimo carico, gara esclusa", "running+strength: −25% sul carico che verrebbe, senza qualità"]);
  });
});
