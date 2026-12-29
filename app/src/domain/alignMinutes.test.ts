import { describe, expect, it } from "vitest";
import type { Discipline, WorkoutBlock, WorkoutStep } from "@shared/workouts/structure.ts";
import { workoutTotals } from "@shared/workouts/structure.ts";
import { alignStrength, alignWorkouts, isEasy, type Planned } from "./alignMinutes";
import { DEFAULT_LOAD_RULES } from "./loadRules";

const st = (role: WorkoutStep["role"], min: number, zone: number): WorkoutStep => ({ kind: "step", role, duration: { type: "time", seconds: min * 60 }, target: { zone } });
const wk = (planned_date: string, steps: WorkoutBlock[], discipline: Discipline = "running"): Planned => ({ planned_date, discipline, duration_min: null, structure: { version: 2, steps } });
const easy = (date: string, min: number, d?: Discipline) => wk(date, [st("steady", min, 2)], d);
const quality = (date: string, warm: number, n: number, work: number, d?: Discipline) => wk(date, [st("warmup", warm, 2), { kind: "repeat", count: n, steps: [st("work", work, 4), st("recovery", 2, 1)] }, st("cooldown", 10, 1)], d);
const min = (w: Planned) => Math.round(workoutTotals(w).seconds / 60);
const run = (ws: Planned[], total: number, long: number | null, over: Partial<Parameters<typeof alignWorkouts>[1]> = {}) => {
  const o = alignWorkouts(ws, { weeks: [{ weekStart: "2027-01-04" }], rules: DEFAULT_LOAD_RULES, target: (_w, d) => (d === ws[0].discipline ? { total, long } : null), longDay: () => 6, ...over });
  return { minutes: o.workouts.map(min), issues: o.issues.map((i) => i.reasons.join()), out: o };
};

describe("riallineamento ai minuti decisi (ADR 0077)", () => {
  it("il lungo e' la seduta del suo giorno; il resto va sulle facili, la qualita' non cambia", () => {
    const ws = [easy("2027-01-05", 45), quality("2027-01-08", 20, 5, 5), easy("2027-01-10", 60)];
    const r = run(ws, 200, 80);
    expect(r.minutes[2]).toBe(80);
    expect(r.minutes.reduce((a, b) => a + b)).toBe(200);
    expect(r.issues).toEqual([]);
    expect(r.out.workouts[1].structure!.steps.filter((s) => s.kind === "repeat")).toEqual(ws[1].structure!.steps.filter((s) => s.kind === "repeat"));
    expect(min(ws[2])).toBe(60); // la proposta originale non si tocca
  });

  it("sotto i 5 minuti di scarto non tocca nulla", () => {
    expect(run([easy("2027-01-05", 42), easy("2027-01-10", 80)], 125, 80).out.changes).toEqual([]);
  });

  it("rispetta la durata massima del giorno e dice perche' i minuti non tornano", () => {
    const max: Record<string, number> = { "2027-01-06": 45, "2027-01-10": 70 };
    const r = run([easy("2027-01-06", 40), easy("2027-01-10", 60)], 200, 80, { dayMax: (d) => max[d] ?? null });
    expect(r.minutes).toEqual([45, 70]);
    expect(r.issues[0]).toContain("durata massima del giorno");
    expect(run([easy("2027-01-06", 40), easy("2027-01-10", 60)], 200, 80, { sessions: () => 3 }).issues[0]).toBe("manca una seduta");
  });

  it("riscaldamento della qualita' fino al massimo delle Impostazioni, defaticamento mai in aumento", () => {
    const warm = (rules = DEFAULT_LOAD_RULES) => run([quality("2027-01-05", 15, 4, 4), easy("2027-01-10", 80)], 240, 80, { rules }).out.workouts[0].structure!.steps as WorkoutStep[];
    expect(warm()[0].duration).toEqual({ type: "time", seconds: 30 * 60 });
    expect(warm({ ...DEFAULT_LOAD_RULES, warmup_max_running: 20 })[0].duration).toEqual({ type: "time", seconds: 20 * 60 });
    expect(warm()[2].duration).toEqual({ type: "time", seconds: 10 * 60 });
  });

  it("le sedute mantenute contano e non si toccano; un lungo abbassato dal tetto si rispetta al minuto", () => {
    const r = run([easy("2027-01-05", 60), easy("2027-01-10", 70)], 160, 66, { fixed: [easy("2027-01-07", 40)], target: () => ({ total: 160, long: 66, sessionMax: 66, exactLong: true }) });
    expect(r.minutes[1]).toBe(66);
    expect(r.minutes[0] + 66 + 40).toBeGreaterThanOrEqual(155);
  });

  it("gli allunghi non fanno di una corsa facile una seduta di qualita'", () => {
    const strides = wk("2027-01-05", [st("steady", 40, 2), { kind: "repeat", count: 4, steps: [{ kind: "step", role: "work", duration: { type: "distance", meters: 100 }, target: { zone: 5 } }, st("recovery", 1, 1)] }]);
    expect(isEasy(strides)).toBe(true);
    expect(isEasy({ ...strides, discipline: "cycling" })).toBe(false);
    // In bici gli allunghi sono a tempo, fino a 30".
    const sprints = (seconds: number, d: Discipline = "cycling") => wk("2027-01-05", [st("steady", 40, 2), { kind: "repeat", count: 4, steps: [{ kind: "step", role: "work", duration: { type: "time", seconds }, target: { zone: 5 } }, st("recovery", 2, 1)] }], d);
    expect([isEasy(sprints(30)), isEasy(sprints(31)), isEasy(sprints(0)), isEasy(sprints(30, "swimming"))]).toEqual([true, false, false, false]);
  });

  it("caso reale: i minuti in piu' si tolgono dal giro facile con gli allunghi, non dal riscaldamento della qualita'", () => {
    const ride = (date: string, steps: WorkoutBlock[]) => wk(date, steps, "cycling");
    const ws = [
      ride("2027-01-04", [st("warmup", 15, 1), st("steady", 45, 2), { kind: "repeat", count: 4, steps: [{ kind: "step", role: "work", duration: { type: "time", seconds: 30 }, target: { zone: 5 } }, { kind: "step", role: "recovery", duration: { type: "time", seconds: 150 }, target: { zone: 1 } }] }, st("steady", 15, 2), st("cooldown", 10, 1)]),
      ride("2027-01-06", [st("warmup", 15, 1), st("steady", 10, 2), { kind: "repeat", count: 3, steps: [st("work", 12, 4), st("recovery", 5, 1)] }, st("steady", 10, 2), st("cooldown", 10, 1)]),
      ride("2027-01-08", [st("warmup", 15, 1), st("steady", 5, 2), { kind: "repeat", count: 3, steps: [st("work", 12, 4), st("recovery", 5, 1)] }, st("steady", 10, 2), st("cooldown", 10, 1)]),
      ride("2027-01-10", [st("steady", 180, 2)])
    ];
    expect(ws.map(min)).toEqual([97, 96, 91, 180]);
    const r = run(ws, 440, 180);
    expect(r.minutes).toEqual([72, 96, 91, 180]);
    expect(r.issues).toEqual([]);
  });

  it("2000 settimane a caso: qualita' identica, e il lungo e' giusto o c'e' un avviso", () => {
    let seed = 5;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const pick = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    let silent = 0;
    for (let i = 0; i < 2000; i++) {
      const ws = [easy("2027-01-05", pick(6, 12) * 5), quality("2027-01-07", pick(2, 5) * 5, pick(3, 6), pick(3, 7)), ...(rnd() < 0.5 ? [easy("2027-01-08", pick(5, 10) * 5)] : []), easy("2027-01-10", pick(8, 20) * 5)];
      const now = ws.reduce((t, w) => t + min(w), 0);
      const long = Math.round((now * (0.35 + rnd() * 0.15)) / 5) * 5;
      const r = run(ws, Math.round((now * (0.9 + rnd() * 0.2)) / 5) * 5, long);
      expect(r.out.workouts[1].structure!.steps[1]).toEqual(ws[1].structure!.steps[1]);
      const last = r.minutes.at(-1)!;
      if (!(Math.abs(last - long) <= 5 && Math.max(...r.minutes) <= last + 5) && !r.issues.length) silent++;
    }
    expect(silent).toBeLessThan(20);
  });

  it("palestra: cambia la durata in proporzione, mai sotto i 20' ne' oltre il giorno", () => {
    const gym = (date: string, duration_min: number) => ({ planned_date: date, discipline: "strength" as const, structure: null, duration_min });
    expect(alignStrength([gym("a", 60), gym("b", 30)], 60).workouts.map((w) => w.duration_min)).toEqual([40, 20]);
    expect(alignStrength([gym("a", 40)], 90, () => 60)).toMatchObject({ got: 60, off: true });
  });
});
