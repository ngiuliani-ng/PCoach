// Ripetute lette dal file dell'attivita' (ADR 0084): sedute simulate, con la potenza che oscilla come dal vero.
import { describe, expect, it } from "vitest";
import { buildTrace, findReps, measureReps, plannedReps, type RepsContext } from "@shared/feedback/reps.ts";
import { judgeSession } from "@shared/feedback/verdict.ts";
import { DEFAULT_FEEDBACK_PARAMS } from "@shared/feedback/params.ts";
import { defaultZoneModels } from "@shared/workouts/zoneModels.ts";
import type { PlannedWorkout, RawStream, SessionResult } from "@shared/feedback/types.ts";
import type { WorkoutBlock, WorkoutStep } from "@shared/workouts/structure.ts";

const models = defaultZoneModels();
const FTP = 300;
const ctx: RepsContext = { models, zones: 7, ftp: FTP, pace: { running: { secondsPerMeter: 0.24, bounds: models.running_pace[7]!.bounds } } }; // soglia 4:00/km
const st = (role: WorkoutStep["role"], seconds: number, zone: number, over = {}): WorkoutStep => ({ kind: "step", role, duration: { type: "time", seconds }, target: { zone }, ...over });
const session = (n: number, work: WorkoutStep, rest = 180): WorkoutBlock[] => [st("warmup", 900, 2), { kind: "repeat", count: n, steps: [work, st("recovery", rest, 1)] }, st("cooldown", 600, 1)];
const ride = (steps: WorkoutBlock[], over: Partial<PlannedWorkout> = {}): PlannedWorkout => ({
  id: "w", revision: 1, planned_date: "2026-12-22", slot: 0, discipline: "cycling", title: "Seduta", objective: "", duration_min: null,
  structure: { version: 2, steps }, primary_target: "power", completed_at: null, remote_event_id: null, ...over
});
const run = (steps: WorkoutBlock[]) => ride(steps, { discipline: "running", primary_target: "pace" });

/** Potenza o velocita' a blocchi, con oscillazione ripetibile e un po' di memoria. */
function noisy(blocks: [number, number][], cv: number): number[] {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let e = 0;
  return blocks.flatMap(([sec, mean]) => Array.from({ length: sec }, () => {
    e = 0.7 * e + 0.71 * Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
    return Math.max(0, mean * (1 + cv * e));
  }));
}
const powerFile = (watts: number[]): RawStream[] => [{ type: "time", data: watts.map((_, i) => i) }, { type: "watts", data: watts }];
const paceFile = (speed: number[]): RawStream[] => { let m = 0; return [{ type: "time", data: speed.map((_, i) => i) }, { type: "distance", data: speed.map((v) => (m += v)) }]; };
const blocks = (n: number, sec: number, watts: number | number[], rest: number, warm = 900): [number, number][] =>
  [[warm, 190], ...Array.from({ length: n }, (_, i): [number, number][] => [[sec, Array.isArray(watts) ? watts[i] : watts], [rest, 140]]).flat(), [600, 140]];

describe("quali ripetute si misurano", () => {
  it("almeno due, di almeno un minuto, in bici con la potenza o di corsa con il passo", () => {
    expect(plannedReps(ride(session(3, st("work", 600, 4))))).toHaveLength(3);
    expect(plannedReps(ride(session(1, st("work", 2400, 3))))).toEqual([]);
    expect(plannedReps(ride(session(10, st("work", 40, 6))))).toEqual([]);
    expect(plannedReps(ride(session(3, st("work", 600, 4)), { primary_target: "hr" }))).toEqual([]);
    expect(plannedReps(ride(session(3, st("work", 600, 4)), { discipline: "swimming", primary_target: "pace" }))).toEqual([]);
    expect(plannedReps(run(session(6, st("work", 0, 5, { duration: { type: "distance", meters: 100 } }))))).toEqual([]);
  });
});

describe("misura dalla traccia", () => {
  const twoByTwenty = ride(session(2, st("work", 1200, 4), 300));

  it("una seduta fatta bene con la potenza che oscilla molto è riuscita, anche se metà dei secondi è sotto la zona", () => {
    const watts = noisy(blocks(2, 1200, 282, 300), 0.15);
    expect(watts.filter((v) => v >= 270).length / 60).toBeLessThan(32); // minuti in zona, su 40
    const r = measureReps(twoByTwenty, [powerFile(watts)], ctx)!;
    expect(r).toMatchObject({ unit: "W", planned: 2, done: 2, above: 0, from: [270, 270] });
    for (const a of r.averages) expect(Math.abs(a - 282)).toBeLessThan(6);
  });

  it("trova le ripetute anche se cominciano molto più tardi; la quarta mollata non conta", () => {
    const w = ride(session(4, st("work", 480, 4)));
    const r = measureReps(w, [powerFile(noisy(blocks(4, 480, [292, 288, 284, 230], 180, 1700), 0.1))], ctx)!;
    expect(r.done).toBe(3);
    expect(Math.abs(r.averages[3] - 230)).toBeLessThan(8);
  });

  it("solo due ripetute su quattro, e una seduta tutta facile", () => {
    const w = ride(session(4, st("work", 480, 4)));
    expect(measureReps(w, [powerFile(noisy([...blocks(2, 480, 290, 180), [1500, 190]], 0.1))], ctx)!.done).toBe(2);
    expect(measureReps(w, [powerFile(noisy([[4800, 200]], 0.1))], ctx)).toMatchObject({ done: 0, planned: 4 });
  });

  it("più forte del previsto: vale come fatta e si conta a parte; Sweet Spot con i suoi limiti", () => {
    const w = ride(session(3, st("work", 600, 4)));
    expect(measureReps(w, [powerFile(noisy(blocks(3, 600, 340, 180), 0.05))], ctx)).toMatchObject({ done: 3, above: 3 });
    const ss = ride(session(3, st("work", 600, 3, { target: { zone: 3, zone_to: 4, sweet_spot: true } })));
    expect(measureReps(ss, [powerFile(noisy(blocks(3, 600, 270, 180), 0.05))], ctx)).toMatchObject({ done: 3, above: 0, from: [252, 252, 252] });
  });

  it("corsa a distanza: il passo di ogni ripetuta; il lungo facile al posto delle ripetute dà zero", () => {
    const w = run(session(4, st("work", 0, 4, { duration: { type: "distance", meters: 2000 } }), 150));
    const good = noisy([[900, 2.8], ...Array.from({ length: 4 }, (): [number, number][] => [[494, 4.05], [150, 2.3]]).flat(), [600, 2.5]], 0.04);
    const r = measureReps(w, [paceFile(good)], ctx)!;
    expect(r).toMatchObject({ unit: "s/km", planned: 4, done: 4, above: 0, from: [255, 255, 255, 255] });
    for (const a of r.averages) expect(Math.abs(a - 247)).toBeLessThan(5);
    expect(measureReps(w, [paceFile(noisy([[4800, 3.15]], 0.04))], ctx)).toMatchObject({ done: 0 });
  });

  it("registrazione non ogni secondo, pause, valori mancanti e seduta in due attività", () => {
    const every5 = Array.from({ length: 200 }, (_, i) => i * 5);
    const t = buildTrace([[{ type: "time", data: every5 }, { type: "watts", data: every5.map(() => 200) }]], "watts")!;
    expect(t.value.length).toBe(997);
    // Fermo 300 s fra i due tratti: non entra nella traccia.
    const time = [...Array.from({ length: 61 }, (_, i) => i), ...Array.from({ length: 61 }, (_, i) => 360 + i)];
    const paused = buildTrace([[{ type: "time", data: time }, { type: "distance", data: time.map((_, i) => Math.min(i, 60) * 3 + Math.max(0, i - 61) * 3) }]], "distance")!;
    expect(paused.value.length).toBeLessThan(125);
    expect(buildTrace([[{ type: "time", data: [0, 1] }, { type: "watts", data: [null, null] }]], "watts")).toBeNull();
    expect(buildTrace([powerFile([200, 200]), powerFile([200, 200])], "watts")!.value.at(-1)).toBe(800);
    expect(findReps(buildTrace([powerFile(Array(100).fill(200))], "watts")!, [{ seconds: 80, meters: null, gap: 0 }, { seconds: 80, meters: null, gap: 0 }])).toBeNull();
  });

  it("senza soglia non si misura", () => {
    expect(measureReps(twoByTwenty, [powerFile(noisy(blocks(2, 1200, 282, 300), 0.1))], { ...ctx, ftp: null })).toBeNull();
  });

  it("quattro ore con venti ripetute in un attimo", () => {
    const w = ride(session(20, st("work", 180, 5)));
    const start = performance.now();
    expect(measureReps(w, [powerFile(noisy([[1000, 200], ...blocks(20, 180, 340, 180), [6000, 190]], 0.1))], ctx)!.done).toBe(20);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("giudizio", () => {
  const judge = (quality: Partial<NonNullable<SessionResult["quality"]>>, metric: "power" | "pace" = "power") => judgeSession({
    outcome: "completed", discipline: metric === "power" ? "cycling" : "running", easy: false, key_session: true,
    quality: { metric, from_zone: 4, planned_min: 40, done_min: 26, ratio: 0.65, ...quality }
  } as SessionResult, 6, DEFAULT_FEEDBACK_PARAMS);
  const reps = (averages: number[], done: number, over = {}) => ({ reps: { unit: "W" as const, planned: averages.length, done, above: 0, averages, from: averages.map(() => 270), ...over } });

  it("dalle ripetute: 4 su 5 bastano, 3 su 4 no", () => {
    expect(judge(reps([285, 279], 2))).toEqual({ kind: "good", text: "2 ripetute su 2 in zona, media 282 W" });
    expect(judge(reps([285, 280, 280, 280, 240], 4))?.kind).toBe("good");
    expect(judge(reps([292, 288, 284, 230], 3))).toEqual({ kind: "low", text: "3 ripetute su 4 in zona, medie 292, 288, 284, 230 W (previste da 270 W)" });
    expect(judge(reps([200, 201, 202, 203, 204, 205, 290], 1))?.text).toBe("1 ripetuta su 7 in zona, medie da 200 W a 290 W (previste da 270 W)");
  });

  it("di corsa con il passo; più forte o più lunga del previsto", () => {
    expect(judge(reps([317, 318], 0, { unit: "s/km", from: [255, 255] }), "pace")?.text).toBe("0 ripetute su 2 in zona, medie 5:17, 5:18 al km (previste da 4:15/km)");
    expect(judge(reps([340, 342], 2, { above: 2 }))).toEqual({ kind: "too_much", text: "2 ripetute su 2 in zona, media 341 W: più forte del previsto" });
    expect(judge({ ...reps([285, 279], 2), done_min: 60, ratio: 1.5 })).toMatchObject({ kind: "too_much", text: "2 ripetute su 2 in zona, ma 60 minuti in zona su 40: più del previsto" });
  });

  it("file non leggibile o pochi minuti di potenza senza ripetute: nessun giudizio", () => {
    expect(judge({ reps: null })).toEqual({ kind: "not_judged", text: "26 minuti in zona su 40, file dell'attività non leggibile" });
    expect(judge({})).toEqual({ kind: "not_judged", text: "26 minuti in zona su 40, senza giudizio" });
    expect(judge({ done_min: 38, ratio: 0.95 })?.kind).toBe("good");
    expect(judge({}, "pace")?.kind).toBe("low");
  });
});
