import { describe, expect, it } from "vitest";
import type { Absence, TimeOff } from "@shared/workouts/absences.ts";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import type { StoredWeekMeta } from "@shared/workouts/planWeek.ts";
import type { Discipline } from "@shared/workouts/structure.ts";
import { absencePlan, usualDays, weekLoss, type AbsencePlanInput } from "./absencePlan";
import { DEFAULT_LOAD_RULES } from "./loadRules";
import { minutesForPrompt, proposeLevel, sessionsIn, storedMinutes } from "./minutesPlan";
import { cycleAnchor, planWeeks, withPhases, type RaceEvent } from "./planWeeks";
import { buildMinutes, explainWeek, isEasySport, isEasyWeek } from "./weekMinutes";

const PROGRESSION = { increase_min_pct: 5, increase_max_pct: 10, deload_decrease_pct: 40 } as never;
// Settimana di carico del 4 gennaio 2027: sei corse, 300 minuti; sabato 45 e domenica il lungo da 90.
const LOAD = "2027-01-04";
const RUNS: [number, number][] = [[0, 40], [1, 45], [2, 40], [3, 40], [5, 45], [6, 90]];
const week = (monday: string, discipline: Discipline = "running", list = RUNS) => list.map(([i, minutes]) => ({
  planned_date: addDaysISO(monday, i), discipline, status: "approved", completed_at: null as string | null, duration_min: null,
  structure: { version: 2 as const, steps: [{ kind: "step" as const, role: "steady" as const, duration: { type: "time" as const, seconds: minutes * 60 }, target: { zone: 2 } }] }
}));
const meta = (week_start: string, cycle_week: number, over: Partial<StoredWeekMeta> = {}): StoredWeekMeta => ({
  week_start, label: "", is_deload: false, cycle_week, phase: `carico ${cycle_week} di 3`, minutes: { running: { total: 300, long: 90, kind: "carico" } }, ...over
});
const plan = (weeks_meta: StoredWeekMeta[]) => [{ status: "active", start_date: weeks_meta[0].week_start, end_date: addDaysISO(weeks_meta.at(-1)!.week_start, 6), created_at: "2027-01-01T10:00:00Z", weeks_meta }];
const away = (start_date: string, end_date: string, over: Partial<Absence> = {}): TimeOff => ({ limits: [], absences: [{ id: start_date, kind: "away", start_date, end_date, max_minutes: null, ...over }] });
const input = (off: TimeOff, over: Partial<AbsencePlanInput> = {}): AbsencePlanInput => ({
  off, plans: plan([meta(LOAD, 1)]), workouts: week(LOAD), disciplines: ["running"], fromDate: "2027-01-11", endDate: "2027-02-07", activeDays: [0, 1, 2, 3, 4, 5, 6], rules: DEFAULT_LOAD_RULES, ...over
});
const table = (o: AbsencePlanInput, over: { comeback?: boolean; cycle?: number } = {}) => {
  const a = absencePlan(o);
  const weeks = planWeeks(o.fromDate, 4, { load: 3, deload: 1 }, { weekStart: LOAD, cycleWeek: over.cycle ?? 1 }, [], a.pauses);
  return { a, weeks, rows: buildMinutes({
    weeks, level: { running: { total: 300, long: 90 } }, progression: PROGRESSION, rules: DEFAULT_LOAD_RULES, activeDays: o.activeDays,
    comeback: over.comeback ?? a.prudent, returns: Object.fromEntries(Object.entries(a.returns).map(([d, r]) => [d, r.map((x) => x.back)])), losses: a.losses
  }) };
};
const totals = (rows: ReturnType<typeof buildMinutes>) => rows.map((r) => r.cells.running?.total);

describe("Assenze e minuti (ADR 0097)", () => {
  it("la settimana perde i minuti che di solito cadono in quei giorni: 300, sabato 45 e domenica 90, restano 165", () => {
    const { a, rows, weeks } = table(input(away("2027-01-16", "2027-01-17")));
    expect(a.losses.get("2027-01-11")).toMatchObject({ days: 2, sessions: { running: 2 }, noLong: ["running"] });
    expect(rows[0].cells.running).toMatchObject({ total: 165, long: null, kind: "carico", cut: expect.any(Number), full: { total: 300, long: 90 } });
    // Sei corse, assente sabato e domenica: quattro.
    const t = { level: { running: { total: 300, long: 90 } }, sessions: { running: 6 }, longDay: {}, own: {}, comeback: false };
    expect([sessionsIn(t, weeks[0], "running", rows), sessionsIn(t, weeks[1], "running", rows)]).toEqual([4, 6]);
    // Persi piu' del 20%: il carico dopo ripete lo stesso gradino invece di crescere.
    expect(rows[1].cells.running).toMatchObject({ total: 300, kind: "carico" });
  });

  it("sotto il 20% il carico dopo cresce come sempre", () => {
    const { rows } = table(input(away("2027-01-12", "2027-01-12")));
    expect(totals(rows).slice(0, 2)).toEqual([255, 325]);
  });

  it("un giorno corto perde solo i minuti oltre il suo massimo", () => {
    const usual = usualDays(input(away("2027-01-17", "2027-01-17")));
    const loss = weekLoss("2027-01-11", usual, input(away("2027-01-16", "2027-01-17", { max_minutes: 60 })))!;
    expect([loss.days, Math.round(loss.share.running! * 300), loss.sessions, loss.noLong]).toEqual([0, 30, {}, ["running"]]);
  });

  it("senza una settimana di riferimento si va in proporzione ai giorni", () => {
    const loss = weekLoss("2027-01-11", {}, input(away("2027-01-11", "2027-01-13"), { activeDays: [0, 1, 2, 3, 4, 5] }))!;
    expect(loss.share.running).toBeCloseTo(0.5);
  });

  it("quattro giorni e più di metà dei minuti: la settimana è una pausa e si riparte da carico 1", () => {
    const { a, weeks, rows } = table(input(away("2027-01-14", "2027-01-17")));
    expect(a.pauses).toEqual(["2027-01-11"]);
    expect(weeks.map((w) => w.phase)).toEqual(["pausa", "carico 1 di 3", "carico 2 di 3", "carico 3 di 3"]);
    expect(rows[0].cells.running?.kind).toBe("pausa");
    // Tre giorni bastano a perdere meta' dei minuti, ma non a fermare il ciclo.
    expect(absencePlan(input(away("2027-01-15", "2027-01-17"))).pauses).toEqual([]);
  });

  it("ripianificando da dopo la pausa il ciclo riparte, finché non è già ripartito o il coach non ha scelto «Prosegue»", () => {
    const off = away("2027-01-11", "2027-01-17");
    const phases = (after: Partial<StoredWeekMeta>[], fromDate = "2027-01-18") => {
      const plans = plan([meta(LOAD, 1), meta("2027-01-11", 2), ...after.map((m, i) => meta(addDaysISO("2027-01-18", 7 * i), 3, m))]);
      const o = input(off, { plans, fromDate, endDate: "2027-02-14" });
      return planWeeks(fromDate, 2, { load: 3, deload: 1 }, cycleAnchor(plans, fromDate), [], absencePlan(o).pauses).map((w) => w.phase);
    };
    // La settimana da rifare era «carico 3», scritta prima dell'assenza.
    expect(phases([{}])).toEqual(["carico 1 di 3", "carico 2 di 3"]);
    expect(phases([{ went_on: true }])).toEqual(["carico 3 di 3", "scarico"]);
    // Una settimana svolta dopo la pausa e' gia' il primo carico del ciclo nuovo.
    expect(phases([{}, { cycle_week: 4, is_deload: true }], "2027-01-25")).toEqual(["carico 2 di 3", "carico 3 di 3"]);
    expect(phases([{ cycle_week: 1 }, { cycle_week: 2 }], "2027-01-25")).toEqual(["carico 2 di 3", "carico 3 di 3"]);
  });

  it("dopo sette giorni di ferie si riparte dal 75% senza qualità, poi al massimo +10%", () => {
    const { a, rows } = table(input(away("2027-01-11", "2027-01-17")));
    expect([a.returns.running, a.prudent]).toEqual([[{ back: "2027-01-18", days: 7, long: false }], true]);
    expect(rows.map((r) => [r.cells.running?.total, r.cells.running?.kind, isEasySport(r, "running")])).toEqual([[0, "pausa", false], [225, "rientro", true], [250, "rientro", false], [270, "rientro", false]]);
  });

  it("malattia e infortunio: bastano quattro giorni; tornando a metà settimana il gradino non si consuma", () => {
    const care = (kind: Absence["kind"]) => absencePlan(input(away("2027-01-11", "2027-01-14", { kind }))).returns.running?.[0].back;
    expect([care("illness"), care("away")]).toEqual(["2027-01-15", undefined]);
    const { rows } = table(input(away("2027-01-11", "2027-01-14", { kind: "illness" })));
    expect(rows.slice(0, 2).map((r) => [r.cells.running?.total, isEasySport(r, "running")])).toEqual([[100, true], [225, true]]);
  });

  it("il rientro già cominciato conta i gradini fatti, e poi finisce", () => {
    const off = away("2027-01-04", "2027-01-10");
    const at = (fromDate: string, endDate: string) => absencePlan(input(off, { fromDate, endDate, plans: plan([meta("2026-12-28", 1), meta(LOAD, 2)]), workouts: week("2026-12-28") }));
    expect(at("2027-01-18", "2027-02-14").returns.running?.[0].back).toBe("2027-01-11");
    expect(at("2027-02-08", "2027-03-07").returns).toEqual({});
    const weeks = planWeeks("2027-01-18", 2, { load: 3, deload: 1 });
    const rows = buildMinutes({ weeks, level: { running: { total: 300, long: 90 } }, progression: PROGRESSION, rules: DEFAULT_LOAD_RULES, comeback: true, returns: { running: ["2027-01-11"] } });
    expect(totals(rows)).toEqual([250, 270]);
  });

  it("solo lo sport fermo riparte piano, e la palestra mai", () => {
    const off: TimeOff = { absences: [], limits: [{ id: "l", disciplines: ["running"], avoid: null, start_date: "2027-01-11", end_date: "2027-01-20" }] };
    const a = absencePlan(input(off, { disciplines: ["running", "cycling", "strength"] }));
    expect(Object.keys(a.returns)).toEqual(["running"]);
    expect(a.pauses).toEqual([]);
  });

  it("ferie in una settimana già di scarico: il rientro non si accende da solo", () => {
    const o = input(away("2027-01-11", "2027-01-17"), { plans: plan([meta(LOAD, 3), meta("2027-01-11", 4, { is_deload: true, phase: "scarico" })]) });
    expect([absencePlan(o).prudent, absencePlan({ ...o, off: away("2027-01-11", "2027-01-17", { kind: "illness" }) }).prudent]).toEqual([false, true]);
  });

  it("il livello non viene dalla settimana con l'assenza, e dopo una pausa è il primo carico del ciclo", () => {
    const known = plan([meta("2026-12-28", 1, { minutes: { running: { total: 280, long: 80, kind: "carico" } } }), meta(LOAD, 2)]);
    const off = away("2027-01-04", "2027-01-09", { kind: "illness" });
    const o = input(off, { plans: known, workouts: week("2026-12-28") });
    const propose = (absent = absencePlan(o)) => proposeLevel({
      replan: false, weeks: planWeeks("2027-01-11", 4, { load: 3, deload: 1 }, { weekStart: "2026-12-28", cycleWeek: 1 }, [], absent.pauses), disciplines: ["running"], plans: known, workouts: week("2026-12-28") as never,
      history: { weeks: [{ weekStart: "2026-12-28", current: false, disciplines: { running: { minutes: 280, planned: 6, done: 6 } } }], sessions: [] } as never,
      progression: PROGRESSION, afterRaceA: false, today: "2027-01-10", absent
    });
    expect(propose().targets.level.running).toEqual({ total: 280, long: 80 });
    expect(propose().notes).toEqual(["Corsa: dal primo carico del ciclo interrotto."]);
  });

  it("da quattro settimane ferme il livello lo sceglie il coach", () => {
    const o = input(away("2026-12-10", "2027-01-10"));
    const absent = absencePlan(o);
    expect(absent.returns.running?.[0].long).toBe(true);
    const r = proposeLevel({ replan: false, weeks: planWeeks("2027-01-11", 4, { load: 3, deload: 1 }), disciplines: ["running"], plans: o.plans, workouts: o.workouts as never, history: null, progression: PROGRESSION, afterRaceA: false, today: "2027-01-10", absent });
    expect([r.targets.level, r.notes]).toEqual([{}, ["Corsa: pausa lunga, scegli il livello."]]);
    // Scelto una volta, ripianificando resta: lo ricordano le settimane di rientro.
    const plans = plan([meta("2027-01-11", 1, { minutes: { running: { total: 150, long: 45, kind: "rientro", level: { total: 200, long: 60 } } } })]);
    const again = (replan: boolean, from: string) => proposeLevel({ replan, weeks: planWeeks(from, 4, { load: 3, deload: 1 }, cycleAnchor(plans, from)), disciplines: ["running"], plans, workouts: week("2027-01-11") as never, history: null, progression: PROGRESSION, afterRaceA: false, today: "2027-01-10", absent });
    expect([again(true, "2027-01-11").targets.level.running, again(false, "2027-01-18").targets.level.running]).toEqual([{ total: 200, long: 60 }, { total: 200, long: 60 }]);
    // Una pausa lunga piu' avanti non cancella i minuti di adesso.
    const later = absencePlan(input(away("2027-02-01", "2027-02-28"), { endDate: "2027-03-28" }));
    const r2 = proposeLevel({ replan: false, weeks: planWeeks("2027-01-11", 11, { load: 3, deload: 1 }, cycleAnchor(o.plans, "2027-01-11")), disciplines: ["running"], plans: o.plans, workouts: week(LOAD) as never, history: null, progression: PROGRESSION, afterRaceA: false, today: "2027-01-10", absent: later });
    expect(r2.targets.level.running?.total).toBeGreaterThan(0);
  });

  it("assenza nella prima settimana da rifare: i minuti vengono dalle sedute di prima, comprese quelle tolte", () => {
    const plans = plan([meta(LOAD, 1, { minutes: undefined }), meta("2027-01-11", 2, { minutes: undefined })]);
    const now = week("2027-01-11").map((w) => (w.planned_date >= "2027-01-16" ? { ...w, status: "cancelled", absence_id: "a" } : w));
    const o = input(away("2027-01-16", "2027-01-17"), { plans, workouts: now });
    const p = proposeLevel({ replan: true, weeks: planWeeks("2027-01-11", 2, { load: 3, deload: 1 }, cycleAnchor(plans, "2027-01-11")), disciplines: ["running"], plans, workouts: now as never, history: null, progression: PROGRESSION, afterRaceA: false, today: "2027-01-10", absent: absencePlan(o) });
    expect(p.targets).toEqual({ level: { running: { total: 300, long: 90 } }, sessions: { running: 6 }, longDay: { running: 6 } });
    expect(p.notes).toEqual(["Corsa: i minuti già in piano, senza contare l'assenza."]);
  });

  it("ripianificare durante il rientro non riduce di nuovo: vale il carico a cui sta tornando", () => {
    const off = away("2027-01-11", "2027-01-17");
    const { rows } = table(input(off));
    const saved = rows.slice(1).map((r, i) => meta(r.weekStart, i + 1, { minutes: storedMinutes(r) }));
    expect(saved[0].minutes!.running).toEqual({ total: 225, long: expect.any(Number), kind: "rientro", level: { total: 300, long: 90 } });
    const plans = plan([meta(LOAD, 1), ...saved]);
    for (const [from, total] of [["2027-01-18", 225], ["2027-01-25", 250]] as const) {
      const small = [LOAD, ...saved.map((m) => m.week_start)].flatMap((m) => week(m, "running", m === LOAD ? RUNS : [[1, 60], [3, 60], [6, 70]]));
      const o = input(off, { plans, fromDate: from, endDate: "2027-02-14", workouts: small });
      const a = absencePlan(o);
      const weeks = planWeeks(from, 3, { load: 3, deload: 1 }, cycleAnchor(plans, from), [], a.pauses);
      const p = proposeLevel({ replan: true, weeks, disciplines: ["running"], plans, workouts: small as never, history: null, progression: PROGRESSION, afterRaceA: false, today: from, absent: a });
      expect([p.targets.level.running, p.notes]).toEqual([{ total: 300, long: 90 }, ["Corsa: il livello a cui sta tornando."]]);
      expect(buildMinutes({ weeks, level: p.targets.level, lastLoad: p.lastLoad, progression: PROGRESSION, rules: DEFAULT_LOAD_RULES, comeback: a.prudent, returns: { running: a.returns.running!.map((x) => x.back) }, losses: a.losses })[0].cells.running?.total).toBe(total);
    }
  });

  it("una seconda pausa non cancella il rientro già cominciato, e dopo ricomincia", () => {
    const off: TimeOff = { limits: [], absences: [...away("2027-01-04", "2027-01-10").absences, ...away("2027-02-01", "2027-02-07").absences] };
    const o = input(off, { plans: plan([meta("2026-12-28", 1), meta(LOAD, 2)]), workouts: week("2026-12-28"), endDate: "2027-02-28" });
    const a = absencePlan(o);
    expect(a.returns.running?.map((r) => r.back)).toEqual(["2027-01-11", "2027-02-08"]);
    const weeks = planWeeks("2027-01-11", 7, { load: 3, deload: 1 }, cycleAnchor(o.plans, "2027-01-11"), [], a.pauses);
    const rows = buildMinutes({ weeks, level: { running: { total: 300, long: 90 } }, progression: PROGRESSION, rules: DEFAULT_LOAD_RULES, comeback: true, returns: { running: a.returns.running!.map((r) => r.back) }, losses: a.losses });
    expect(rows.map((r) => [r.cells.running?.kind, r.cells.running?.total])).toEqual([["rientro", 225], ["rientro", 250], ["rientro", 270], ["pausa", 0], ["rientro", 225], ["rientro", 250], ["rientro", 270]]);
  });

  it("il rientro di uno sport non toglie la qualità agli altri, nemmeno verso Claude", () => {
    const off: TimeOff = { absences: [], limits: [{ id: "l", disciplines: ["running"], avoid: null, start_date: "2027-01-04", end_date: "2027-01-10" }] };
    const o = input(off, { disciplines: ["running", "cycling"], workouts: [...week("2026-12-28"), ...week("2026-12-28", "cycling")], plans: plan([meta("2026-12-28", 1), meta(LOAD, 2)]) });
    const a = absencePlan(o);
    const weeks = planWeeks("2027-01-11", 2, { load: 3, deload: 1 });
    const level = { running: { total: 300, long: 90 }, cycling: { total: 200, long: 100 } };
    const rows = buildMinutes({ weeks, level, progression: PROGRESSION, rules: DEFAULT_LOAD_RULES, comeback: a.prudent, returns: { running: a.returns.running!.map((r) => r.back) } });
    expect([isEasySport(rows[0], "running"), isEasySport(rows[0], "cycling"), isEasyWeek(rows[0]), rows[0].cells.cycling?.total]).toEqual([true, false, false, 200]);
    const [first] = minutesForPrompt({ level, sessions: {}, longDay: {}, own: {}, comeback: true }, weeks, rows).settimane as unknown as Record<string, { senza_qualita?: boolean }>[];
    expect([first.senza_qualita, first.running.senza_qualita, first.cycling.senza_qualita]).toEqual([undefined, true, undefined]);
  });

  it("settimana già iniziata e senza sedute rimaste: contano solo i giorni liberi", () => {
    // Da martedi' a domenica sono sei giorni, tre assenti: ne restano tre su sette.
    const a = absencePlan(input(away("2027-01-15", "2027-01-17"), { fromDate: "2027-01-12" }));
    const weeks = planWeeks("2027-01-12", 1, { load: 3, deload: 1 });
    const rows = buildMinutes({ weeks, level: { running: { total: 350, long: 90 } }, progression: PROGRESSION, rules: DEFAULT_LOAD_RULES, activeDays: [0, 1, 2, 3, 4, 5, 6], losses: a.losses });
    expect(rows[0].cells.running).toMatchObject({ kind: "iniziata", total: 150 });
  });

  it("gara nel giorno del lungo, assente: il lungo si toglie una volta sola", () => {
    const race = (priority: "B" | "C") => [{ name: "Gara", date: "2027-01-17", discipline: "running", priority, taperWeeks: 0, taperDecreasePct: null }] as unknown as RaceEvent[];
    const a = absencePlan(input(away("2027-01-16", "2027-01-17"), { races: race("C") }));
    for (const p of ["C", "B"] as const) {
      const weeks = planWeeks("2027-01-11", 2, { load: 3, deload: 1 }, { weekStart: LOAD, cycleWeek: 1 }, race(p));
      const rows = buildMinutes({ weeks, level: { running: { total: 300, long: 90 } }, progression: PROGRESSION, rules: DEFAULT_LOAD_RULES, races: race(p), losses: a.losses });
      // 300 meno il lungo di 90, che e' la gara, meno i 45 del sabato: 165, quattro sedute.
      expect(rows[0].cells.running).toMatchObject({ total: 165, long: null });
      expect(sessionsIn({ level: { running: { total: 300, long: 90 } }, sessions: { running: 6 }, longDay: {}, own: {}, comeback: false }, weeks[0], "running", rows)).toBe(4);
    }
  });

  it("una gara A o B già corsa dopo la pausa chiude il rientro, una C no", () => {
    const returns = (priority: string) => absencePlan(input(away("2027-01-04", "2027-01-10"), { fromDate: "2027-01-25", endDate: "2027-02-21", races: [{ date: "2027-01-17", priority }] as never })).returns.running?.length;
    expect([returns("A"), returns("B"), returns("C")]).toEqual([undefined, undefined, 1]);
  });

  it("senza uno storico calano anche le sedute, in proporzione", () => {
    const o = input(away("2027-01-14", "2027-01-17"), { workouts: [], plans: [] });
    const a = absencePlan(o);
    const weeks = planWeeks("2027-01-11", 1, { load: 3, deload: 1 });
    const rows = buildMinutes({ weeks, level: { running: { total: 280, long: 90 } }, progression: PROGRESSION, rules: DEFAULT_LOAD_RULES, losses: a.losses });
    expect([rows[0].cells.running?.total, sessionsIn({ level: { running: { total: 280, long: 90 } }, sessions: { running: 5 }, longDay: {}, own: {}, comeback: false }, weeks[0], "running", rows)]).toEqual([120, 2]);
  });

  it("una pausa fuori dai piani conta lo stesso: dopo, il primo carico del ciclo e non un gradino in più", () => {
    const plans = plan([meta("2026-12-21", 1, { minutes: { running: { total: 280, long: 80, kind: "carico" } } }), meta("2026-12-28", 2)]);
    const o = input(away("2027-01-04", "2027-01-10"), { plans, workouts: week("2026-12-28") });
    const absent = absencePlan(o);
    const p = proposeLevel({ replan: false, weeks: planWeeks("2027-01-11", 4, { load: 3, deload: 1 }, cycleAnchor(plans, "2027-01-11"), [], absent.pauses), disciplines: ["running"], plans, workouts: week("2026-12-28") as never, history: null, progression: PROGRESSION, afterRaceA: false, today: "2026-12-22", absent });
    expect(p.targets.level.running?.total).toBe(280);
  });

  it("ferie in uno scarico: salvate e ripianificate, il rientro resta spento", () => {
    const o = input(away("2027-01-25", "2027-01-31"), { plans: plan([meta(LOAD, 1)]), fromDate: "2027-01-11", endDate: "2027-02-14" });
    const weeks = planWeeks(o.fromDate, 5, { load: 3, deload: 1 }, { weekStart: LOAD, cycleWeek: 2 }, [], absencePlan(o).pauses);
    expect(weeks.map((w) => w.phase)).toEqual(["carico 3 di 3", "scarico", "pausa", "carico 1 di 3", "carico 2 di 3"]);
    const shifted = planWeeks(o.fromDate, 5, { load: 3, deload: 1 }, { weekStart: LOAD, cycleWeek: 1 }, [], absencePlan(o).pauses);
    expect(shifted[2].phase).toBe("pausa");
    const saved = [weeks, shifted].map((x) => withPhases([], x).find((m) => m.week_start === "2027-01-25")!.is_deload);
    expect(saved).toEqual([false, true]);
    expect(absencePlan({ ...o, plans: plan([meta(LOAD, 1), ...withPhases([], shifted)]) }).prudent).toBe(false);
  });

  it("«Prosegue» vale per la sua pausa: una dopo si chiede di nuovo", () => {
    const plans = plan([meta(LOAD, 1), meta("2027-01-11", 2), meta("2027-01-18", 3, { went_on: true }), meta("2027-01-25", 4)]);
    const off: TimeOff = { limits: [], absences: [...away("2027-01-11", "2027-01-17").absences, ...away("2027-01-25", "2027-01-31").absences] };
    expect(absencePlan(input(off, { plans, fromDate: "2027-02-01", endDate: "2027-02-28" })).pauses).toEqual(["2027-01-25"]);
  });

  it("accanto ai minuti c'è il perché giusto", () => {
    const why = (off: TimeOff, over: Parameters<typeof table>[1] = {}) => { const t = table(input(off), over); return t.weeks.map((_, index) => explainWeek({ table: t.rows, weeks: t.weeks, index, progression: PROGRESSION, rules: DEFAULT_LOAD_RULES })[0]?.why); };
    // Persi piu' di un quinto dei minuti: la settimana dopo ripete il carico.
    expect(why(away("2027-01-16", "2027-01-17"))[1]).toBe("come il carico prima, in cui si è perso più di un quinto dei minuti");
    // Rientro a meta' piano: il primo passo e' un calo, non una crescita.
    const mid = why(away("2027-01-18", "2027-01-24"));
    expect(mid.slice(0, 1).concat(mid.slice(2))).toEqual(["il livello che hai deciso", "−25% sul carico che verrebbe, senza qualità", "al massimo +10% sulla settimana prima"]);
    expect(why(away("2027-01-18", "2027-01-24"), { comeback: false })[2]).toBe("come il primo carico del ciclo interrotto dalla pausa");
  });
});
