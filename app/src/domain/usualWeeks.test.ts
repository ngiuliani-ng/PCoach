import { describe, expect, it } from "vitest";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import { ownCard } from "@shared/access/proposals.ts";
import type { PlanWithWeeks, StoredWeekMeta } from "@shared/workouts/planWeek.ts";
import type { Discipline } from "@shared/workouts/structure.ts";
import { blankProfile } from "../constants";
import { buildPlanPrompt } from "../services/planPrompt";
import { absencePlan } from "./absencePlan";
import { availabilityIssues, planningCalendar, rulesByDay } from "./availability";
import { DEFAULT_LOAD_RULES } from "./loadRules";
import { emptyTargets, impossibleMinutes, minutesForPrompt, proposeLevel, sessionsIn, storedMinutes, type MinutesTargets } from "./minutesPlan";
import { weeklyNotes } from "./planChecks";
import { planWeeks, withPhases, type PlanWeek } from "./planWeeks";
import { unfitWorkouts } from "./profileWarnings";
import { applyProposal } from "./proposals";
import { addSecondWeek, isFullFor, proposeUsual, removeWeek, sportPart, sportsOfText, usualFinder, usualFromSessions, usualLongDay, usualNames, usualWeeks, type Constraints, type UsualWeek } from "./usualWeeks";
import { buildMinutes, explainWeek } from "./weekMinutes";

const DAYS = ["lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato", "domenica"] as const;
const list = (texts: string[], max = 150) => DAYS.map((day, i) => ({ day, active: !!texts[i], fixed_activity: texts[i], ...(texts[i] ? { max_duration_minutes: max } : {}) }));
const BOTH = ["Bici Easy / Corsa Easy", "", "Bici Qualità / Corsa Qualità", "Palestra", "Bici Qualità / Corsa Media", "", "Bici Fondo"];
/** Bici lunedì, mercoledì, venerdì e domenica; oppure corsa, con il lungo in bici. */
function two(): Constraints {
  const c: Constraints = { days_available: list(BOTH), sessions_per_week_target: 5 };
  addSecondWeek(c);
  c.week_name = "Bici"; c.second_week!.name = "Corsa";
  return c;
}
const U = usualWeeks(two())!;
const P = { increase_min_pct: 5, increase_max_pct: 10, deload_decrease_pct: 33 };
const START = "2027-01-25";
const weeksOf = (types: UsualWeek[], from = START): PlanWeek[] => planWeeks(from, types.length, { load: 3, deload: 1 }).map((w, i) => ({ ...w, usual: types[i] }));
const targets = (over: Partial<MinutesTargets> = {}): MinutesTargets => ({
  ...emptyTargets(), level: { cycling: { total: 440, long: 180 }, running: { total: 170, long: 65 }, strength: { total: 55, long: null } },
  sessions: { cycling: 4, running: 3, strength: 1 }, longDay: { cycling: 6, running: 4 }, ...over
});
const table = (weeks: PlanWeek[], t = targets(), over = {}) => buildMinutes({ weeks, level: t.level, own: t.own, sessions: t.sessions, longDay: t.longDay, progression: P, rules: DEFAULT_LOAD_RULES, usual: U, ...over });
const totals = (weeks: PlanWeek[], d: Discipline, t = targets(), over = {}) => table(weeks, t, over).map((w) => w.cells[d]?.total);
let n = 0;
const session = (date: string, discipline: Discipline, minutes: number, over = {}) => ({
  id: `w${++n}`, planned_date: date, discipline, title: "", objective: "", notes_for_athlete: "", primary_target: "auto" as const, status: "approved", completed_at: null, needs_review: null, duration_min: discipline === "strength" ? minutes : null,
  structure: discipline === "strength" ? null : { version: 2 as const, steps: [{ kind: "step" as const, role: "steady" as const, duration: { type: "time" as const, seconds: minutes * 60 }, target: { zone: 2 as const } }] }, ...over
});
const BIKE = (monday: string, k = 1) => [session(monday, "cycling", 80 * k), session(addDaysISO(monday, 2), "cycling", 90 * k), session(addDaysISO(monday, 3), "strength", 55), session(addDaysISO(monday, 4), "cycling", 90 * k), session(addDaysISO(monday, 6), "cycling", 180 * k)];
const RUN = (monday: string, k = 1) => [session(monday, "running", 50 * k), session(addDaysISO(monday, 2), "running", 55 * k), session(addDaysISO(monday, 3), "strength", 55), session(addDaysISO(monday, 4), "running", 65 * k), session(addDaysISO(monday, 6), "cycling", 180 * k)];
const plan = (start: string, metas: Partial<StoredWeekMeta>[]): PlanWithWeeks => ({
  status: "active", start_date: start, end_date: addDaysISO(start, metas.length * 7 - 1), created_at: "2026-12-28T10:00:00Z",
  weeks_meta: metas.map((m, i) => ({ week_start: addDaysISO(start, i * 7), label: "", is_deload: i === 3, cycle_week: i + 1, ...m }))
});

describe("le due settimane tipo nella scheda", () => {
  it("«Bici / Corsa» si divide, il resto si copia", () => {
    const c = two();
    expect(c.days_available.map((d) => d.fixed_activity)).toEqual(["Bici Easy", "", "Bici Qualità", "Palestra", "Bici Qualità", "", "Bici Fondo"]);
    expect(c.second_week!.days_available.map((d) => d.fixed_activity)).toEqual(["Corsa Easy", "", "Corsa Qualità", "Palestra", "Corsa Media", "", "Bici Fondo"]);
    expect(c.second_week!.days_available.map((d) => d.active)).toEqual(c.days_available.map((d) => d.active));
  });
  it("senza giorni da dividere è una copia, e cambiarla non tocca la prima", () => {
    const c: Constraints = { days_available: list(["Corsa Easy / Stretching", "Palestra", "", "", "", "", "Corsa Lunga"]) };
    addSecondWeek(c);
    expect(usualNames(c)).toEqual({ 1: "Settimana A", 2: "Settimana B" });
    c.second_week!.name = " Turno di notte ";
    expect(usualNames(c)).toEqual({ 1: "Settimana A", 2: "Turno di notte" });
    c.second_week!.days_available[0].active = false;
    expect(c.days_available[0]).toMatchObject({ active: true, fixed_activity: "Corsa Easy / Stretching" });
  });
  it("togliendone una resta l'altra", () => {
    const c = two();
    removeWeek(c, 1);
    expect(c).toEqual({ days_available: two().second_week!.days_available, sessions_per_week_target: 5 });
    expect(usualWeeks(c)).toBeNull();
  });
  it("riconosce gli sport scritti a mano", () => {
    expect(["Rulli Z1-Z2 + Stretching", "Nuoto (Lezione Privata) + Palestra", "Corsa Easy (Running Club)", "Padel", ""].map(sportsOfText)).toEqual([["cycling"], ["swimming", "strength"], ["running"], [], []]);
  });
  it("di uno sport si sa se la settimana è piena, e dove va il lungo", () => {
    expect(sportPart(U, 1, "cycling", 6)).toBeNull();
    expect(sportPart(U, 2, "cycling", 6)).toEqual({ days: [6], full: 4, long: true });
    expect(sportPart(U, 1, "running", 4)).toEqual({ days: [], full: 3, long: false });
    expect(sportPart(U, 2, "strength")).toBeNull();
    expect(isFullFor(U, null, "strength")).toBe(true);
    expect(isFullFor(U, null, "running")).toBe(false);
    expect(isFullFor(null, null, "running")).toBe(true);
    // Il giorno scelto non c'è in quella settimana: vale quello scritto.
    expect(usualLongDay(U, 2, "cycling", 2)).toBe(6);
  });
});

describe("quale settimana tipo era, e quale si propone", () => {
  it("la dicono le sedute, anche spostate o annullate; a metà fra le due non si sa", () => {
    expect(usualFromSessions(U, BIKE("2027-01-04"))).toBe(1);
    expect(usualFromSessions(U, RUN("2027-01-04"))).toBe(2);
    expect(usualFromSessions(U, [])).toBeNull();
    const moved = [session("2026-12-29", "cycling", 60), session("2026-12-30", "running", 50), session("2026-12-31", "strength", 50), session("2027-01-01", "cycling", 60), session("2027-01-03", "cycling", 150, { status: "cancelled" })];
    expect(usualFinder(two(), [], moved)("2026-12-28")).toBe(1);
    expect(usualFinder(two(), [], moved.map((w) => ({ ...w, status: "superseded" })))("2026-12-28")).toBeNull();
  });
  it("quella scelta nel piano vale più delle sedute; con una settimana sola non c'è", () => {
    expect(usualFinder(two(), [plan("2027-01-04", [{ usual_week: 2 }])], BIKE("2027-01-04"))("2027-01-04")).toBe(2);
    expect(usualFinder({ days_available: list(BOTH) }, [], BIKE("2027-01-04"))("2027-01-04")).toBeNull();
  });
  it("si propone come nel ciclo prima: tre in bici, lo scarico di corsa", () => {
    const before = plan("2026-12-28", [{}, {}, {}, {}]);
    const done = [...BIKE("2026-12-28"), ...BIKE("2027-01-04"), ...BIKE("2027-01-11"), ...RUN("2027-01-18")];
    const of = usualFinder(two(), [before], done);
    expect([...proposeUsual(weeksOf([1, 1, 1, 1]), before.weeks_meta!, of).values()]).toEqual([1, 1, 1, 2]);
    // Ripianificando vale quella che la settimana ha già.
    expect([...proposeUsual(weeksOf([1, 1], "2027-01-11"), before.weeks_meta!, of).values()]).toEqual([1, 2]);
    expect([...proposeUsual(weeksOf([1, 1]), [], () => null).values()]).toEqual([1, 1]);
  });
  it("resta scritta nelle settimane del piano", () => {
    expect(withPhases([], weeksOf([1, 2])).map((m) => m.usual_week)).toEqual([1, 2]);
    expect("usual_week" in withPhases([], planWeeks(START, 1, null))[0]).toBe(false);
  });
});

describe("i minuti con due settimane tipo", () => {
  it("nella settimana di corsa resta il lungo in bici, e la corsa non entra in quelle di bici", () => {
    const weeks = weeksOf([1, 1, 1, 2]), t = targets(), rows = table(weeks);
    expect(rows.map((w) => w.cells.cycling?.total)).toEqual([440, 475, 510, 140]);
    expect(rows[3].cells.cycling).toMatchObject({ total: 140, long: 140, part: true });
    expect(rows.map((w) => w.cells.running?.total)).toEqual([0, 0, 0, 115]);
    expect(rows.map((w) => w.cells.strength?.total)).toEqual([55, 55, 55, 35]);
    const count = (d: Discipline) => weeks.map((w) => sessionsIn(t, w, d, rows));
    expect([count("cycling"), count("running"), count("strength")]).toEqual([[4, 4, 4, 1], [0, 0, 0, 3], [1, 1, 1, 1]]);
    expect(impossibleMinutes(t, weeks, rows, () => [150, 150, 150])).toEqual([]);
  });
  it("una e una: ogni sport cresce solo nelle sue settimane", () => {
    const weeks = weeksOf([1, 2, 1, 2]);
    expect(totals(weeks, "cycling")).toEqual([440, 195, 475, 130]);
    expect(totals(weeks, "running")).toEqual([0, 170, 0, 115]);
  });
  it("con una settimana tipo sola, o senza sapere quale, tutto resta com'era", () => {
    const plain = planWeeks(START, 4, { load: 3, deload: 1 });
    expect(table(plain)).toEqual(table(plain, targets(), { usual: null }));
    expect(table(plain)[0].cells.running?.total).toBe(170);
  });
  it("una cella fissata dal coach vale comunque, e non dice quante sedute", () => {
    const weeks = weeksOf([1, 1, 1, 2]), t = targets({ own: { running: { [START]: { total: 40 } } } }), rows = table(weeks, t);
    expect(rows[0].cells.running).toMatchObject({ total: 40, own: true });
    expect(sessionsIn(t, weeks[0], "running", rows)).toBeNull();
    expect(rows[3].cells.running?.total).toBe(115);
  });
  it("una settimana iniziata conta i giorni di quello sport", () => {
    const weeks = weeksOf([1, 1], "2027-01-28"); // da giovedì: restano venerdì e domenica
    expect(table(weeks)[0].cells.cycling).toMatchObject({ kind: "iniziata", total: 220 });
  });
  it("Claude legge minuti, sedute e giorno del lungo di ogni settimana", () => {
    const weeks = weeksOf([1, 2]), t = targets();
    expect(minutesForPrompt(t, weeks, table(weeks), U)).toEqual({
      settimane: [
        { settimana: START, cycling: { minuti: 440, lungo_min: 180, sedute: 4 }, running: { minuti: 0, sedute: 0 }, strength: { minuti: 55, sedute: 1 } },
        { settimana: "2027-02-01", cycling: { minuti: 195, lungo_min: 195, sedute: 1 }, running: { minuti: 170, lungo_min: 65, sedute: 3 }, strength: { minuti: 55, sedute: 1 } }
      ],
      giorno_del_lungo: { cycling: "domenica", running: "venerdì" }
    });
  });
  it("se il lungo cambia giorno lo dice settimana per settimana", () => {
    const c: Constraints = { days_available: list(["Corsa", "", "Corsa", "", "", "", "Corsa Lunga"]), second_week: { name: "Turno", days_available: list(["", "Corsa", "", "Corsa", "", "Corsa Lunga", ""]) } };
    const u = usualWeeks(c)!, weeks = weeksOf([1, 2]), t = targets({ level: { running: { total: 170, long: 80 } }, longDay: { running: 6 } });
    const asked = minutesForPrompt(t, weeks, buildMinutes({ weeks, level: t.level, sessions: t.sessions, longDay: t.longDay, progression: P, rules: DEFAULT_LOAD_RULES, usual: u }), u);
    expect(asked.settimane.map((w) => (w as { running?: { giorno_del_lungo?: string } }).running?.giorno_del_lungo)).toEqual(["domenica", "sabato"]);
    expect(asked.giorno_del_lungo).toEqual({});
  });
  it("spiega perché", () => {
    const weeks = weeksOf([1, 2]);
    const why = (index: number) => explainWeek({ table: table(weeks), weeks, index, progression: P, rules: DEFAULT_LOAD_RULES });
    expect(why(0).find((x) => x.disciplines.includes("running"))?.why).toBe("niente, in questa settimana tipo");
    expect(why(1).find((x) => x.disciplines.includes("cycling"))?.why).toBe("solo le sedute di questa settimana tipo");
  });
  it("fra due settimane diverse il volume non si confronta", () => {
    const sessions = [...BIKE(START), ...RUN("2027-02-01")];
    expect(weeklyNotes(weeksOf([1, 2]), sessions, 5, P)).toEqual([]);
    expect(weeklyNotes(planWeeks(START, 2, { load: 3, deload: 1 }), sessions, 5, P)).toHaveLength(1);
  });
});

describe("il livello proposto con due settimane tipo", () => {
  const before = plan("2026-12-28", [{}, {}, {}, {}]);
  const done = [...BIKE("2026-12-28"), ...BIKE("2027-01-04"), ...BIKE("2027-01-11"), ...RUN("2027-01-18", 0.67)];
  const history = (weeks: [string, Partial<Record<Discipline, number>>][]) => ({
    source: "intervals" as const,
    weeks: weeks.map(([weekStart, d]) => ({ weekStart, current: false, disciplines: Object.fromEntries(Object.entries(d).map(([k, minutes]) => {
      const planned = done.filter((w) => w.discipline === k && w.planned_date >= weekStart && w.planned_date <= addDaysISO(weekStart, 6)).length;
      return [k, { minutes, longest: minutes, planned, done: minutes ? planned : 0 }];
    })) })),
    sessions: []
  });
  const level = (h: ReturnType<typeof history> | null, over = {}) => proposeLevel({
    replan: false, weeks: weeksOf([1, 1, 1, 2]), disciplines: ["cycling", "running", "strength"], plans: [before], workouts: done as never, history: h as never, progression: P, afterRaceA: false, today: START,
    usual: U, usualOf: usualFinder(two(), [before], done), ...over
  });
  const H = history([["2026-12-28", { cycling: 440 }], ["2027-01-04", { cycling: 440 }], ["2027-01-11", { cycling: 440 }], ["2027-01-18", { cycling: 120, running: 115 }]]);
  it("la bici dalle settimane di bici, la corsa dallo scarico riportato a un carico pieno", () => {
    const p = level(H);
    expect(p.targets.level.cycling?.total).toBe(440);
    expect(p.targets.level.running).toEqual({ total: 170, long: 65 });
    expect(p.targets.sessions).toMatchObject({ running: 3 });
    expect(p.targets.longDay.running).toBe(4);
    expect(p.notes.join(" ")).toContain("Corsa: dallo scarico del 18 gen, riportato a un carico pieno.");
  });
  it("uno scarico non seguito non dice nulla", () => {
    expect(level(history([["2027-01-18", { running: 0 }]])).targets.level.running).toBeUndefined();
  });
  it("una settimana di corsa salvata nel piano non abbassa il livello della bici", () => {
    const weeks = weeksOf([1, 2, 1, 2], "2026-12-28"), rows = table(weeks);
    const saved = plan("2026-12-28", rows.map((row, i) => ({ usual_week: weeks[i].usual, minutes: storedMinutes(row) })));
    const followed = history([["2026-12-28", { cycling: 440 }], ["2027-01-04", { cycling: 195, running: 170 }], ["2027-01-11", { cycling: 475 }], ["2027-01-18", { cycling: 130, running: 115 }]]);
    const p = level(followed, { plans: [saved], workouts: [], usualOf: usualFinder(two(), [saved], []) });
    // Dopo un ciclo cominciato a 440 si riparte un gradino sopra; la corsa idem, dalla sua settimana.
    expect(p.targets.level.cycling).toEqual({ total: 475, long: 195 });
    expect(p.targets.level.running).toEqual({ total: 170, long: 65 });
  });
});

describe("giorni, calendario e assenze", () => {
  const c: Constraints = { days_available: list(["Bici", "", "Bici", "", "", "", "Bici Fondo"], 120), week_name: "Mattina", second_week: { name: "Sera", days_available: list(["", "Corsa", "", "Corsa", "", "", "Bici Fondo"], 60) } };
  const OFF = { absences: [], limits: [] } as never;
  it("ogni settimana ha i suoi giorni; senza sapere quale vale la più larga", () => {
    expect([rulesByDay(c, 1).lunedi?.available, rulesByDay(c, 2).lunedi?.available, rulesByDay(c).lunedi?.available]).toEqual([true, false, true]);
    expect([rulesByDay(c, 1).domenica?.maxMinutes, rulesByDay(c, 2).domenica?.maxMinutes, rulesByDay(c).domenica?.maxMinutes]).toEqual([120, 60, 120]);
    expect(rulesByDay(c).sabato?.available).toBe(false);
    const days = planningCalendar(c, START, "2027-02-07", weeksOf([1, 2]));
    expect([days[0], days[7]].map((d) => [d.disponibile, d.attivita_prevista])).toEqual([[true, "Bici"], [false, ""]]);
  });
  it("una seduta si controlla con la settimana che vale", () => {
    const monday = [session(START, "cycling", 60)];
    expect(availabilityIssues(monday, c, null, OFF, () => 2).get(0)).toContain("Il lunedì non è un giorno disponibile");
    expect([availabilityIssues(monday, c, null, OFF, () => 1).size, availabilityIssues(monday, c, null, OFF).size]).toEqual([0, 0]);
    // Aggiungendo la seconda settimana, le sedute già in piano non diventano da verificare.
    expect(unfitWorkouts({ days_available: c.days_available }, c, monday, START, null, OFF)).toEqual([]);
  });
  it("un'assenza toglie i minuti di quello che si farebbe in quella settimana tipo", () => {
    const plans = [plan("2026-12-28", [{ usual_week: 1 }, { usual_week: 2 }, { usual_week: 1 }])], types: Record<string, UsualWeek> = { "2026-12-28": 1, "2027-01-04": 2, "2027-01-11": 1, [START]: 1, "2027-02-01": 2 };
    const away = { absences: [{ id: "a", kind: "holiday", start_date: "2027-01-27", end_date: "2027-01-27", max_minutes: null }, { id: "b", kind: "holiday", start_date: "2027-02-03", end_date: "2027-02-03", max_minutes: null }], limits: [] } as never;
    const p = absencePlan({ off: away, plans, workouts: [...BIKE("2026-12-28"), ...RUN("2027-01-04"), ...BIKE("2027-01-11")] as never, disciplines: ["cycling", "running"], fromDate: START, endDate: "2027-02-07", activeDays: [0, 2, 3, 4, 6], longDay: { cycling: 6 }, rules: DEFAULT_LOAD_RULES, usual: { weeks: U, of: (m) => types[m] ?? null } });
    const lost = (m: string) => p.losses.get(m)!;
    expect([lost(START).sessions, lost("2027-02-01").sessions]).toEqual([{ cycling: 1 }, { running: 1 }]);
    const weeks = weeksOf([1, 2]), t = targets(), rows = table(weeks, t, { losses: p.losses });
    expect(weeks.map((w) => [sessionsIn(t, w, "cycling", rows), sessionsIn(t, w, "running", rows)])).toEqual([[3, 0], [1, 2]]);
    // Persi più di un quinto dei minuti: il lungo dopo resta allo stesso gradino.
    expect(rows[1].cells.cycling?.total).toBe(180);
  });
});

describe("che cosa arriva a Claude e all'atleta", () => {
  const profile = () => { const p = blankProfile(); p.constraints = two(); return p; };
  const ask = (p = profile(), weeks = weeksOf([1, 2])) => buildPlanPrompt(p, { weeks: 2, fromDate: START, planWeeks: weeks, reason: "", fixed: [], recent: [] }, "").user;
  it("Claude legge le settimane scelte, e nel calendario solo lo sport che vale", () => {
    const user = ask();
    expect(user).toContain('[{"settimana":"2027-01-25","tipo":"Bici"},{"settimana":"2027-02-01","tipo":"Corsa"}]');
    expect(user).toContain('"settimane_tipo"');
    expect(user).not.toContain("second_week");
    expect(user).not.toContain("days_available");
    expect(user.indexOf("Bici Easy")).toBeLessThan(user.indexOf("Corsa Easy"));
    expect(user).not.toContain(" / Corsa");
  });
  it("con una settimana sola la richiesta è quella di prima", () => {
    const p = blankProfile(); p.constraints = { days_available: list(BOTH) };
    const user = ask(p, planWeeks(START, 2, { load: 3, deload: 1 }));
    expect(user).toContain("days_available");
    expect(user).not.toContain("ettimane tipo");
    expect(user).toContain("Bici Easy / Corsa Easy");
  });
  it("l'atleta vede un elenco solo, e ciò che chiede vale in tutte e due", () => {
    const p = profile();
    p.constraints.second_week!.days_available[0].max_duration_minutes = 60;
    p.constraints.second_week!.days_available[3].active = false;
    const days = ownCard(p as never).days;
    expect(days[0]).toEqual({ day: "lunedi", active: true, minutes: 150, usual: "Bici Easy / Corsa Easy" });
    expect(days[3]).toEqual({ day: "giovedi", active: true, minutes: 150, usual: "Palestra" });
    const was = days.map(({ day, active, minutes }) => ({ day, active, minutes }));
    const value = was.map((d) => (d.day === "martedi" ? { ...d, active: true, minutes: 45 } : d.day === "venerdi" ? { ...d, active: false } : d.day === "giovedi" ? { ...d, minutes: 90 } : d));
    applyProposal(p, { kind: "days", race_id: null, value, was } as never);
    const of = (i: number) => [p.constraints.days_available[i], p.constraints.second_week!.days_available[i]].map((d) => [d.active, d.max_duration_minutes]);
    expect([of(0), of(1), of(4)]).toEqual([[[true, 150], [true, 60]], [[true, 45], [true, 45]], [[false, 150], [false, 150]]]);
    // Un giorno chiuso in una delle due resta chiuso lì.
    expect(of(3)).toEqual([[true, 90], [false, 150]]);
  });
});
