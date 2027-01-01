import { describe, expect, it } from "vitest";
import { contentOf, type Discipline, type WorkoutBlock, type WorkoutStep } from "@shared/workouts/structure.ts";
import type { StoredWeekMeta } from "@shared/workouts/planWeek.ts";
import { DEFAULT_LOAD_RULES } from "./loadRules";
import { proposeLevel } from "./minutesPlan";
import { planWeeks } from "./planWeeks";
import { updatedWeeks } from "./replanScope";
import { structureText } from "./qualityGuide";
import { NO_TIME_OFF } from "@shared/workouts/absences.ts";
import { reducedNote, reducePayload, reduceWeek, restorePayload, restoreWeek, saysReduced, weekAhead, withNote, withoutNote, type WeekWorkout } from "./reduceWeek";

const START = "2027-01-04";
const st = (role: WorkoutStep["role"], zone: number, minutes: number): WorkoutStep => ({ kind: "step", role, duration: { type: "time", seconds: minutes * 60 }, target: { zone } });
const w = (id: string, planned_date: string, steps: WorkoutBlock[], over: Partial<WeekWorkout> = {}): WeekWorkout => ({
  id, revision: 2, planned_date, discipline: "running" as Discipline, title: id, objective: "Obiettivo", notes_for_athlete: "Nota", duration_min: null, primary_target: "pace",
  completed_at: null, locked: false, needs_review: null, status: "approved", activity_minutes: null, structure: { version: 2, steps }, ...over
});
const quality = () => w("ripetute", "2027-01-05", [st("warmup", 2, 20), { kind: "repeat", count: 4, steps: [st("work", 4, 5), st("recovery", 1, 2)] }, st("cooldown", 1, 12)]); // 60'
const easy = () => w("facile", "2027-01-07", [st("steady", 2, 40)]);
const long = () => w("lungo", "2027-01-10", [st("steady", 2, 80)]);
const gym = () => w("palestra", "2027-01-06", [], { discipline: "strength", structure: null, duration_min: 50, primary_target: "none" });
const plans = (over: Partial<StoredWeekMeta> = {}, next: Partial<StoredWeekMeta> = {}) => [{
  id: "p1", status: "active", start_date: START, end_date: "2027-01-31", created_at: "2027-01-01T10:00:00Z",
  weeks_meta: [{ week_start: START, label: "Carico 2", is_deload: false, cycle_week: 2, phase: "carico 2 di 3", minutes: { running: { total: 180, long: 80, kind: "carico" } }, ...over }, { week_start: "2027-01-11", label: "", is_deload: false, phase: "carico 3 di 3", ...next }]
}];
const reduce = (workouts: WeekWorkout[], over: { today?: string; keep?: boolean; plans?: ReturnType<typeof plans> } = {}) => {
  const today = over.today ?? START;
  const week = weekAhead({ plans: over.plans ?? plans(), workouts, start: START, today });
  return { week, ...reduceWeek({ week, workouts, keepQuality: !!over.keep, rules: DEFAULT_LOAD_RULES, today }) };
};
const after = (r: ReturnType<typeof reduce>) => Object.fromEntries(r.changes.map((c) => [c.old.id, c.after]));

describe("«Riduci la settimana» (ADR 0083)", () => {
  it("cala del 25% a passi di 5'; la qualità diventa facile, la palestra resta", () => {
    const r = reduce([quality(), gym(), easy(), long()]);
    expect(after(r)).toEqual({ ripetute: 45, facile: 30, lungo: 60 });
    expect([r.before, r.after]).toEqual([180, 135]);
    const hard = r.changes[0].neu;
    expect([hard.title, structureText(hard.structure)]).toEqual(["Corsa facile", "45' Z2"]);
    expect(r.changes[1].neu).toMatchObject({ title: "facile", notes_for_athlete: "Nota" });
  });

  it("«Tieni la qualità»: le ripetute restano, si accorciano riscaldamento e defaticamento", () => {
    const r = reduce([quality(), easy()], { keep: true });
    const hard = r.changes.find((c) => c.old.id === "ripetute")!;
    expect(hard.neu.structure!.steps[1]).toEqual(quality().structure!.steps[1]);
    expect(hard.neu.title).toBe("ripetute");
    expect(hard.after).toBeLessThan(60);
    expect(structureText(hard.neu.structure)).toBe("15' Z2 + 4x(5' Z4, 2' Z1) + 7' Z1"); // 50' e non 45': di più non si può
  });

  it("mai sotto 20'; svolte, bloccate e giorni passati non si toccano", () => {
    const short = w("breve", "2027-01-08", [st("steady", 2, 20)]);
    const r = reduce([quality(), w("bloccata", "2027-01-07", [st("steady", 2, 60)], { locked: true }), w("svolta", "2027-01-07", [st("steady", 2, 60)], { completed_at: "2027-01-07T10:00:00Z" }), short, w("poco", "2027-01-09", [st("steady", 2, 25)]), long()], { today: "2027-01-07" });
    expect(after(r)).toEqual({ poco: 20, lungo: 60 });
    expect(r.week.from).toBe("2027-01-07");
  });

  it("la settimana del piano è segnata ridotta, con i minuti nuovi e quelli di prima", () => {
    const r = reduce([quality(), easy(), long()]);
    expect(r.meta).toMatchObject({ phase: "carico 2 di 3", reduced: { on: START, kept_quality: false }, minutes: { running: { total: 135, long: 60, kind: "ridotta", full: { total: 180, long: 80 } } } });
    const p = reducePayload("A", r, r.week.planId);
    expect(p).toMatchObject({ athlete_id: "A", generation_id: null, note: "Settimana ridotta", weeks: [{ plan_id: "p1" }] });
    expect(p.items.map((i) => [i.id, i.revision])).toEqual([["ripetute", 2], ["facile", 2], ["lungo", 2]]);
    // Senza minuti decisi si parte dalle sedute in piano.
    expect(reduce([easy(), long()], { plans: plans({ minutes: undefined }) }).meta!.minutes).toEqual({ running: { total: 90, long: 60, kind: "ridotta", full: { total: 120, long: 80 } } });
  });

  it("non si offre in una settimana leggera, già ridotta o senza sedute; avvisa se la prossima è leggera", () => {
    const state = (over: Partial<StoredWeekMeta>, list = [easy()]) => weekAhead({ plans: plans(over), workouts: list, start: START, today: START }).state;
    expect(state({})).toBe("ok");
    expect([state({ is_deload: true, phase: "scarico" }), state({ is_deload: true, phase: "tapering" }), state({ phase: "gara" })]).toEqual(["light", "light", "light"]);
    expect(state({ minutes: { running: { total: 100, long: null, kind: "recupero" } } })).toBe("light");
    expect(state({ reduced: { on: START, kept_quality: true } })).toBe("reduced");
    expect([state({}, []), state({}, [gym()])]).toEqual(["none", "none"]);
    expect(reduce([easy()], { plans: plans({}, { is_deload: true, phase: "scarico" }) }).week.lightNext).toBe("scarico");
  });

  it("avvisa se, riducendo, una corsa dopo supera il 110% della più lunga dei 30 giorni prima", () => {
    const next = w("lungo dopo", "2027-01-17", [st("steady", 2, 85)]);
    expect(reduce([long(), next]).warnings).toEqual(["«lungo dopo» del 17 gen: 85', oltre il 110% della corsa più lunga dei 30 giorni prima (60')."]);
    const done = w("lungo prima", "2026-12-27", [st("steady", 2, 80)], { completed_at: "2026-12-27T10:00:00Z", activity_minutes: 82 });
    expect(reduce([done, long(), next]).warnings).toEqual([]);
  });

  it("il piano dopo riparte dall'ultimo carico pieno, non dalla settimana ridotta", () => {
    const meta = reduce([quality(), easy(), long()]).meta!;
    const level = (first: StoredWeekMeta) => proposeLevel({
      replan: false, weeks: planWeeks("2027-01-11", 1, { load: 3, deload: 1 }, { weekStart: "2027-01-04", cycleWeek: 2 } as never), disciplines: ["running"], afterRaceA: false, today: "2027-01-11", workouts: [],
      history: { source: "intervals", sessions: [], weeks: ["2026-12-28", "2027-01-04"].map((weekStart) => ({ weekStart, current: false, missing: false, disciplines: { running: { minutes: 175, km: null, longest: 75, done: 3, planned: 3 } } })) }, progression: { increase_min_pct: 5, increase_max_pct: 10, deload_decrease_pct: 33 },
      plans: [{ ...plans()[0], start_date: "2026-12-28", weeks_meta: [{ week_start: "2026-12-28", label: "", is_deload: false, cycle_week: 1, minutes: { running: { total: 170, long: 75, kind: "carico" } } }, first] }]
    }).targets.level.running;
    // Con la settimana piena si salirebbe da 180; ridotta, da 170.
    expect(level(meta)!.total).toBeLessThan(level(plans()[0].weeks_meta[0])!.total);
    expect(level(meta)!.total).toBeGreaterThanOrEqual(170);
  });

  it("decidendo di nuovo i minuti la riduzione non vale più; cambiando solo la qualità resta", () => {
    const reduced = plans({ reduced: { on: START, kept_quality: false } });
    const weeks = planWeeks(START, 1, { load: 3, deload: 1 });
    expect(updatedWeeks(reduced, weeks, () => ({ running: { total: 170, long: 80, kind: "carico" } }))[0].meta.reduced).toBeUndefined();
    expect(updatedWeeks(reduced, weeks, () => null)[0].meta.reduced).toBeDefined();
  });

  it("la frase per l'atleta va prima della firma, una volta sola", () => {
    const text = "Ciao Elia,\n\nbella settimana.\n\nCoach";
    const once = withNote(text, false);
    expect(once).toBe(`Ciao Elia,\n\nbella settimana.\n\n${reducedNote(false)}\n\nCoach`);
    expect(withNote(once, false)).toBe(once);
    expect(withNote(once, true)).toContain(reducedNote(true));
    expect(withNote(once, true)).not.toContain(reducedNote(false));
    expect(withoutNote(once)).toBe(text);
    expect(withNote("Senza firma", true)).toBe(`Senza firma\n\n${reducedNote(true)}`);
  });
});

describe("«Torna com'era» (ADR 0097)", () => {
  /** La settimana dopo «Riduci», con la cronologia che ne resta. */
  const done = () => {
    const before = [quality(), gym(), easy(), long()];
    const r = reduce(before);
    const changed = new Map(r.changes.map((c) => [c.old.id, c]));
    const now = before.map((x) => { const c = changed.get(x.id); return c ? { ...x, ...c.neu, revision: 3 } as WeekWorkout : x; });
    const events = r.changes.map((c) => ({ workout_id: c.old.id, revision: 3, before: contentOf(c.old) }));
    const mine = plans();
    mine[0].weeks_meta[0] = r.meta as never;
    return { now, events, plans: mine };
  };
  const back = (s: ReturnType<typeof done>, off = NO_TIME_OFF, today = START) => restoreWeek({ week: weekAhead({ plans: s.plans, workouts: s.now, start: START, today }), events: s.events, off });

  it("rimette sedute e minuti com'erano, e la settimana non è più ridotta", () => {
    const r = back(done());
    expect(r.changes.map((c) => [c.neu.title, c.before, c.after])).toEqual([["ripetute", 45, 60], ["facile", 30, 40], ["lungo", 60, 80]]);
    expect(r.kept).toEqual([]);
    expect(r.meta?.reduced).toBeUndefined();
    expect(r.meta?.minutes).toEqual({ running: { total: 180, long: 80, kind: "carico" } });
    const sent = restorePayload("A", r, "p1");
    expect([sent.note, sent.items.length]).toEqual(["Tornata com'era", 3]);
    expect(sent.items[0]).toMatchObject({ id: "ripetute", revision: 3, title: "ripetute" });
  });

  it("una seduta cambiata dopo, svolta o in un giorno assente resta com'è", () => {
    const s = done();
    s.now.find((x) => x.id === "facile")!.revision = 4;
    Object.assign(s.now.find((x) => x.id === "ripetute")!, { completed_at: "2027-01-05T10:00:00Z" });
    const r = back(s);
    expect([r.changes.map((c) => c.old.id), r.kept.map((w) => w.id)]).toEqual([["lungo"], ["facile"]]);
    expect(r.meta?.minutes?.running).toMatchObject({ total: 155, long: 80 });
    const away = back(s, { limits: [], absences: [{ id: "a", kind: "away", start_date: "2027-01-10", end_date: "2027-01-10", max_minutes: null }] });
    expect([away.changes, away.meta, away.kept.map((w) => w.id)]).toEqual([[], null, ["facile", "lungo"]]);
  });

  it("riconosce la frase nel messaggio", () => {
    expect([saysReduced(withNote("Ciao.\n\nCoach", true)), saysReduced("Ciao.")]).toEqual([true, false]);
  });
});
