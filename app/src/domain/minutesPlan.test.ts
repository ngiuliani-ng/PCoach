import { describe, expect, it } from "vitest";
import type { Discipline } from "@shared/workouts/structure.ts";
import { workoutTotals } from "@shared/workouts/structure.ts";
import { DEFAULT_LOAD_RULES } from "./loadRules";
import { alignProposal, capNotes, earlierInWeek, emptyTargets, impossibleMinutes, leftInWeek, minutesForPrompt, proposeLevel, runsBefore, sessionsIn, storedMinutes, type LevelInput, type MinutesTargets } from "./minutesPlan";
import { planWeeks, type PlanWithWeeks, type RaceEvent } from "./planWeeks";
import type { TrainingHistory } from "./trainingHistory";
import { buildMinutes } from "./weekMinutes";

const P3 = { load: 3, deload: 1 };
const progression = { increase_min_pct: 5, increase_max_pct: 10, deload_decrease_pct: 33 };
const TODAY = "2026-12-29";
const s = (planned_date: string, minutes: number, zone = 2, discipline: Discipline = "running", over = {}) => ({
  planned_date, discipline, duration_min: discipline === "strength" ? minutes : null, status: "approved", completed_at: null as string | null, title: `${discipline} ${planned_date}`,
  structure: discipline === "strength" ? null : { version: 2 as const, steps: [{ kind: "step" as const, role: "steady" as const, duration: { type: "time" as const, seconds: minutes * 60 }, target: { zone } }] }, ...over
});
/** Settimane concluse dal 2 novembre, poi quella in corso: [minuti, lungo, svolte, previste] o null se mancante. */
const history = (rows: ([number, number, number, number] | null)[], d: Discipline = "running"): TrainingHistory => ({
  source: "intervals",
  weeks: rows.map((r, i) => ({ weekStart: new Date(Date.UTC(2026, 10, 2 + i * 7)).toISOString().slice(0, 10), current: i === 8, missing: !r, disciplines: r ? { [d]: { minutes: r[0], km: null, longest: r[1], done: r[2], planned: r[3] } } : {} })),
  sessions: [{ date: "2026-12-22", discipline: d, minutes: 50 }, { date: "2026-12-26", discipline: d, minutes: 90 }, { date: "2026-12-27", discipline: d, minutes: 40 }]
});
const input = (over: Partial<LevelInput> = {}): LevelInput => ({ replan: false, weeks: planWeeks("2027-01-04", 4, P3), disciplines: ["running"], plans: [], workouts: [], history: null, progression, afterRaceA: false, today: TODAY, ...over });
const plan = (weeks_meta: PlanWithWeeks["weeks_meta"], over = {}): PlanWithWeeks => ({ status: "active", start_date: "2026-11-30", end_date: "2027-01-03", created_at: "2026-11-29T10:00:00Z", weeks_meta, ...over });
const meta = (week_start: string, cycle_week: number, total: number, long: number) => ({ week_start, label: "", is_deload: cycle_week === 4, cycle_week, minutes: { running: { total, long, kind: cycle_week === 4 ? "scarico" : "carico" } } });

describe("livello proposto (ADR 0077)", () => {
  const metas = [meta("2026-12-07", 1, 200, 80), meta("2026-12-14", 2, 215, 85), meta("2026-12-21", 3, 230, 90), meta("2026-12-28", 4, 155, 60)];
  const rows = (last: number): ([number, number, number, number] | null)[] => [null, null, null, null, null, [200, 80, 3, 3], [215, 85, 3, 3], [last, 90, 3, 3], [60, 60, 1, 3]];

  it("con almeno l'80% dei minuti svolti continua la tabella del piano; l'ultimo carico resta la base", () => {
    const r = proposeLevel(input({ plans: [plan(metas)], history: history(rows(225)) }));
    expect(r.targets.level.running).toEqual({ total: 215, long: 85 });
    expect(r.lastLoad.running).toMatchObject({ total: 230, long: 90 });
    expect(r.notes).toEqual(["Corsa: svolto il 99% del previsto, continua dal piano."]);
  });

  it("sotto l'80% riparte dalla media delle settimane svolte", () => {
    const low: ([number, number, number, number] | null)[] = [null, null, null, [120, 50, 2, 3], [130, 55, 2, 3], [140, 60, 2, 3], [100, 50, 1, 3], null, [60, 60, 1, 3]];
    const r = proposeLevel(input({ plans: [plan(metas)], history: history(low) }));
    expect(r.targets.level.running).toEqual({ total: 130, long: 60 });
    expect(r.lastLoad.running).toBeUndefined();
    expect(r.notes).toEqual(["Corsa: media di 3 settimane svolte."]);
  });

  it("senza due settimane valide resta vuoto, con i numeri", () => {
    const r = proposeLevel(input({ history: history([null, null, null, null, null, null, null, [55, 55, 1, 1], null]) }));
    expect(r.targets).toEqual({ level: {}, sessions: {}, longDay: {} });
    expect(r.notes).toEqual(["Corsa: svolti 55' nella settimana del 21 dic: troppo poco per proporre un livello."]);
    expect(proposeLevel(input()).notes).toEqual(["Corsa: nessun minuto registrato nelle ultime 4 settimane."]);
  });

  it("una disciplina fuori dal piano di quelle settimane non diventa settimanale; senza un piano bastano le attivita'", () => {
    const h = history([null, null, null, null, [50, 50, 0, 0], [60, 60, 0, 0], [70, 70, 0, 0], [80, 80, 0, 0], null]);
    expect(proposeLevel(input({ history: h })).targets.level.running).toEqual({ total: 65, long: 65 });
    for (const w of h.weeks) if (!w.missing) w.disciplines.cycling = { minutes: 100, km: null, longest: 100, planned: 2, done: 2 };
    expect(proposeLevel(input({ history: h })).targets.level.running).toBeUndefined();
  });

  it("sedute e giorno del lungo: dall'ultima settimana di carico in piano, o dalle ultime svolte", () => {
    const workouts = [s("2026-12-22", 60), s("2026-12-24", 50), s("2026-12-26", 90), s("2026-12-29", 40)];
    const r = proposeLevel(input({ plans: [plan(metas)], workouts, history: history(rows(225)) }));
    expect(r.targets).toMatchObject({ sessions: { running: 3 }, longDay: { running: 5 } });
    const free = proposeLevel(input({ history: history([null, null, null, null, null, null, [100, 60, 0, 0], [180, 90, 0, 0], null]) }));
    expect(free.targets).toMatchObject({ sessions: { running: 3 }, longDay: { running: 5 } });
  });

  it("sedute senza una durata calcolabile non propongono zero minuti", () => {
    const lesson = { ...s("2027-01-05", 0, 2, "swimming"), structure: null };
    expect(proposeLevel(input({ replan: true, disciplines: ["swimming"], workouts: [lesson] })).targets.level).toEqual({});
  });

  it("una frase sola per le discipline con la stessa spiegazione; a pari durata il lungo e' l'ultimo", () => {
    const workouts = [s("2027-01-05", 60), s("2027-01-10", 60), s("2027-01-06", 90, 2, "cycling"), s("2027-01-07", 50, 2, "strength")];
    const r = proposeLevel(input({ replan: true, disciplines: ["running", "cycling", "strength"], workouts }));
    expect(r.notes).toEqual(["Corsa, bici e palestra: i minuti già in piano."]);
    expect(r.targets.longDay.running).toBe(6);
  });

  it("«Ripianifica»: i minuti gia' in piano per la prima settimana di carico del periodo", () => {
    const workouts = [s("2027-01-05", 60), s("2027-01-07", 45), s("2027-01-10", 85), s("2027-01-06", 55, 2, "strength")];
    const r = proposeLevel(input({ replan: true, disciplines: ["running", "strength"], workouts, history: history(rows(225)) }));
    expect(r.targets).toEqual({ level: { running: { total: 190, long: 85 }, strength: { total: 55, long: null } }, sessions: { running: 3, strength: 1 }, longDay: { running: 6 } });
  });
});

describe("minuti decisi: richiesta, proposta e piano salvato (ADR 0077)", () => {
  const targets = (over: Partial<MinutesTargets> = {}): MinutesTargets => ({ ...emptyTargets(), level: { running: { total: 200, long: 80 } }, sessions: { running: 3 }, longDay: { running: 6 }, ...over });
  const setup = (from: string, n: number, t: MinutesTargets, races: RaceEvent[] = [], runs: { date: string; minutes: number }[] = []) => {
    const weeks = planWeeks(from, n, P3, null, races);
    return { targets: t, weeks, runs, table: buildMinutes({ weeks, level: t.level, own: t.own, comeback: t.comeback, progression, rules: DEFAULT_LOAD_RULES, races, runs }), rules: DEFAULT_LOAD_RULES, fixed: [], dayMax: () => null };
  };
  const race = (date: string, priority: string): RaceEvent => ({ date, name: "Gara", priority, discipline: "running", taperWeeks: 0, taperDecreasePct: null });

  it("a Claude vanno minuti, lungo, sedute e giorno del lungo; la gara conta come una seduta", () => {
    const o = setup("2027-01-04", 2, targets(), [race("2027-01-17", "B")]);
    expect(minutesForPrompt(o.targets, o.weeks, o.table)).toEqual({
      settimane: [{ settimana: "2027-01-04", running: { minuti: 200, lungo_min: 80, sedute: 3 } }, { settimana: "2027-01-11", running: { minuti: 120, sedute: 2 } }],
      giorno_del_lungo: { running: "domenica" }
    });
    const back = setup("2027-01-06", 2, targets({ comeback: true }));
    const prompt = minutesForPrompt(back.targets, back.weeks, back.table);
    expect(prompt.settimane.map((w) => ("senza_qualita" in w ? w.senza_qualita : false))).toEqual([true, true]);
    expect(sessionsIn(back.targets, back.weeks[0], "running", back.table)).toBeNull(); // settimana iniziata: non si chiede
  });

  it("la proposta va ai minuti decisi, con prima e dopo; gli avvisi dicono dove non ci riesce", () => {
    const o = setup("2027-01-04", 1, targets());
    const ws = [s("2027-01-05", 45), s("2027-01-07", 50), s("2027-01-10", 60)];
    const r = alignProposal({ ...o, workouts: ws });
    expect(r.workouts.map((w) => Math.round(workoutTotals(w).seconds / 60)).reduce((a, b) => a + b)).toBe(200);
    expect(r.before.get(r.workouts[2])).toBe(60);
    expect(r.warnings).toEqual([]);
    expect(alignProposal({ ...o, workouts: ws.slice(1) }).warnings).toEqual(["Settimana del 4 gen, corsa: 160' invece di 200': manca una seduta."]);
    // Nessuna seduta: un avviso solo, in ordine di settimana.
    const two = setup("2027-01-04", 2, targets({ level: { running: { total: 200, long: 80 }, strength: { total: 50, long: null } }, sessions: { running: 3, strength: 1 } }));
    expect(alignProposal({ ...two, workouts: ws }).warnings).toEqual([
      "Settimana del 4 gen, palestra: 0' invece di 50': nessuna seduta in settimana.",
      "Settimana del 11 gen, corsa: 0' invece di 215': nessuna seduta in settimana.",
      "Settimana del 11 gen, palestra: 0' invece di 50': nessuna seduta in settimana."
    ]);
    expect(alignProposal({ ...o, workouts: [...ws, s("2027-01-08", 30)] }).warnings).toContain("Settimana del 4 gen, corsa: 4 sedute invece di 3.");
  });

  it("controlli finali: qualita' dove non ci va e corsa oltre il 110%", () => {
    const back = setup("2027-01-04", 1, targets({ comeback: true }));
    expect(alignProposal({ ...back, workouts: [s("2027-01-05", 45), s("2027-01-07", 45, 4), s("2027-01-10", 60)] }).warnings.join()).toContain("è una settimana senza qualità, ma «running 2027-01-07» ha lavoro oltre la Z2.");
    const high = setup("2027-01-04", 1, targets(), [], [{ date: "2026-12-27", minutes: 60 }]);
    const r = alignProposal({ ...high, workouts: [s("2027-01-05", 60), s("2027-01-07", 60), s("2027-01-10", 80)] });
    expect(r.warnings).toEqual(["10 gen, «running 2027-01-10»: 80', oltre il 110% della corsa più lunga dei 30 giorni prima (60')."]);
    expect(capNotes(high.table, true, true)[0]).toContain("L'hai deciso tu");
    expect(capNotes(high.table, false, true)).toEqual(["Nessuna corsa nei 30 giorni prima: il lungo non ha un tetto."]);
  });

  it("palestra: durata portata ai minuti decisi, sedute mantenute comprese", () => {
    const o = setup("2027-01-04", 1, { ...emptyTargets(), level: { strength: { total: 90, long: null } }, sessions: { strength: 2 } });
    const r = alignProposal({ ...o, fixed: [s("2027-01-04", 40, 2, "strength")], workouts: [s("2027-01-07", 60, 2, "strength")] });
    expect(r.workouts[0].duration_min).toBe(50);
    expect(r.warnings).toEqual([]);
  });

  it("minuti impossibili detti prima di generare", () => {
    const o = setup("2027-01-04", 2, targets({ sessions: { running: 2 } }));
    expect(impossibleMinutes(o.targets, o.weeks, o.table, () => [])).toEqual(["Settimana del 4 gen, corsa: con 2 sedute e un lungo di 80' si arriva a 160', non a 200'. Aggiungi una seduta o allunga il lungo."]);
  });

  it("settimana iniziata: rimasto dal piano, svolto gia' contato in cio' che si salva; corse prima del periodo", () => {
    const workouts = [s("2026-12-28", 40, 2, "running", { completed_at: "x" }), s("2026-12-30", 50), s("2027-01-03", 70), s("2026-12-31", 45, 2, "strength")];
    expect(leftInWeek("2026-12-30", workouts)).toEqual({ running: { total: 120, long: 70 }, strength: { total: 45, long: null } });
    expect(leftInWeek("2027-01-04", workouts)).toBeNull();
    const h = history([null]);
    h.sessions = [{ date: "2026-12-28", discipline: "running", minutes: 42 }];
    const earlier = earlierInWeek("2026-12-31", TODAY, h, workouts);
    expect(earlier).toEqual({ running: 92 }); // 42 svolti e 50 in programma il 30
    expect(runsBefore("2026-12-31", TODAY, h, workouts)).toEqual([{ date: "2026-12-28", minutes: 42 }, { date: "2026-12-30", minutes: 50 }]);
    const o = setup("2026-12-31", 1, targets());
    expect(storedMinutes(o.table[0], earlier).running).toMatchObject({ kind: "iniziata", total: o.table[0].cells.running!.total + 92 });
  });
});
