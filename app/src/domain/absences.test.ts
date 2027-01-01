import { describe, expect, it } from "vitest";
import { absenceOn, awayDays, isAway, pausesIn, timeOn, type Absence, type Limit, type TimeOff } from "@shared/workouts/absences.ts";
import { absenceItems, absenceRows, applyChoice, daysSpan, limitText, limitWhen, lostMinutes, minutesAfter, racesInside, restoredMinutes, restoreRows, returnQuestion, returnRows, returnToConfirm, type AbsenceWorkout } from "./absenceChanges";
import { availabilityIssues, isDayIssue, planningCalendar } from "./availability";
import { DEFAULT_LOAD_RULES as rules } from "./loadRules";

const absence = (from: string, to: string, over: Partial<Absence> = {}): Absence => ({ id: `${from}-${to}`, kind: "away", start_date: from, end_date: to, max_minutes: null, ...over });
const limit = (from: string, to: string, over: Partial<Limit> = {}): Limit => ({ id: `l${from}`, disciplines: ["running"], avoid: null, start_date: from, end_date: to, ...over });
const off = (absences: Absence[] = [], limits: Limit[] = []): TimeOff => ({ absences, limits });
const time = (min: number, zone: number, role = "steady") => ({ kind: "step" as const, role: role as "steady", duration: { type: "time" as const, seconds: min * 60 }, target: { zone } });
let n = 0;
const session = (date: string, min: number, over: Partial<AbsenceWorkout> = {}): AbsenceWorkout => ({
  id: `w${++n}`, revision: 1, completed_at: null, locked: false, needs_review: null, status: "approved", planned_date: date, discipline: "running", title: "Corsa", objective: "",
  notes_for_athlete: "", duration_min: null, primary_target: null, structure: { version: 2, steps: [time(min, 2)] }, ...over
} as AbsenceWorkout);
const hard = (date: string, reps: number, over: Partial<AbsenceWorkout> = {}) => session(date, 0, {
  title: "Soglia", structure: { version: 2, steps: [time(15, 2, "warmup"), { kind: "repeat", count: reps, steps: [time(10, 4, "work"), time(2, 1, "recovery")] }, time(10, 1, "cooldown")] } as AbsenceWorkout["structure"], ...over
});

describe("quanto tempo c'è in un giorno", () => {
  it("vale il più stretto fra settimana tipo e assenze; un giorno chiuso lo apre solo una gara", () => {
    const o = off([absence("2027-01-04", "2027-01-08", { max_minutes: 45 }), absence("2027-01-06", "2027-01-06")]);
    expect(timeOn(o, "2027-01-04", { available: true, maxMinutes: 60 })).toEqual({ available: true, maxMinutes: 45 });
    expect(timeOn(o, "2027-01-05", { available: true, maxMinutes: 30 })).toEqual({ available: true, maxMinutes: 30 });
    expect(timeOn(o, "2027-01-06", undefined).available).toBe(false);
    expect(timeOn(o, "2027-01-06", undefined, true)).toEqual({ available: true, maxMinutes: null });
    expect(timeOn(o, "2027-01-09", { available: false, maxMinutes: null }).available).toBe(false);
    expect(absenceOn(o, "2027-01-06")!.max_minutes).toBeNull();
    expect(awayDays(o, "2027-01-01", "2027-01-31")).toEqual(["2027-01-06"]);
  });
  it("un limite su tutto lo sport vale come un'assenza per quello sport, uno di parte no", () => {
    const o = off([], [limit("2027-01-04", "2027-01-31"), limit("2027-01-04", "2027-01-31", { disciplines: ["cycling"], avoid: "salite ripide" })]);
    expect(isAway(o, "2027-01-10", "running")).toBe(true);
    expect(isAway(o, "2027-01-10", "cycling")).toBe(false);
    expect(isAway(o, "2027-01-10")).toBe(false);
  });
  it("arriva a Claude senza il motivo, e i controlli dicono il giorno", () => {
    const o = off([absence("2027-01-04", "2027-01-05", { kind: "illness" }), absence("2027-01-06", "2027-01-06", { max_minutes: 45 })], [limit("2027-01-07", "2027-01-08"), limit("2027-01-04", "2027-01-31", { avoid: "salite ripide" })]);
    const days = planningCalendar(null, "2027-01-04", "2027-01-07", [], undefined, o);
    expect(days.map((d) => [d.disponibile, d.durata_massima_min])).toEqual([[false, null], [false, null], [true, 45], [true, null]]);
    expect(days[0].evita).toEqual(["corsa: salite ripide"]);
    expect(JSON.stringify(days)).not.toMatch(/illness|malat/i);
    const issues = availabilityIssues([session("2027-01-04", 40), session("2027-01-06", 60), session("2027-01-07", 30), session("2027-01-09", 90)], null, null, o);
    expect([...issues.values()]).toEqual(["L'atleta è assente il 4 gen.", "Poco tempo il 6 gen: l'atleta ha al massimo 45 minuti: le sedute del giorno ne fanno 60.", "Niente corsa fino all'8 gen."]);
    expect([...issues.values()].every(isDayIssue)).toBe(true);
  });
});

describe("pause e rientro", () => {
  const range = { from: "2027-01-01", to: "2027-01-31" };
  it("si accende dopo 7 giorni, 4 con malattia o infortunio", () => {
    const at = (a: Absence) => pausesIn({ ...range, off: off([a]) })[0];
    expect(at(absence("2027-01-04", "2027-01-09"))).toMatchObject({ days: 6, prudent: false, back: "2027-01-10" });
    expect(at(absence("2027-01-04", "2027-01-10"))).toMatchObject({ days: 7, prudent: true, back: "2027-01-11" });
    expect(at(absence("2027-01-04", "2027-01-06", { kind: "illness" })).prudent).toBe(false);
    expect(at(absence("2027-01-04", "2027-01-07", { kind: "injury" })).prudent).toBe(true);
    expect(at(absence("2027-01-04", "2027-01-31")).long).toBe(true);
  });
  it("riposi e gare non la spezzano, un'attività sì", () => {
    const o = off([absence("2027-01-04", "2027-01-08"), absence("2027-01-10", "2027-01-12")]);
    const rest = (d: string) => d === "2027-01-09";
    expect(pausesIn({ ...range, off: o, isRest: rest })).toMatchObject([{ from: "2027-01-04", to: "2027-01-12", days: 8, back: "2027-01-13", prudent: true }]);
    expect(pausesIn({ ...range, off: o }).map((p) => p.days)).toEqual([5, 3]);
    expect(pausesIn({ ...range, off: o, isRest: rest, trained: new Set(["2027-01-06"]) }).map((p) => [p.days, p.back])).toEqual([[2, "2027-01-06"], [5, "2027-01-13"]]);
  });
  it("per uno sport si sommano assenze e limiti; i giorni con poco tempo non contano", () => {
    const o = off([absence("2027-01-04", "2027-01-07"), absence("2027-01-20", "2027-01-30", { max_minutes: 30 })], [limit("2027-01-08", "2027-01-11")]);
    expect(pausesIn({ ...range, off: o, discipline: "running" })).toMatchObject([{ days: 8, prudent: true }]);
    expect(pausesIn({ ...range, off: o, discipline: "cycling" })).toMatchObject([{ days: 4, prudent: false }]);
  });
});

describe("che cosa cambia", () => {
  const rows = (a: Partial<Absence>, workouts: AbsenceWorkout[], over: object = {}) => absenceRows({
    absence: { ...absence("2027-01-06", "2027-01-08"), ...a }, workouts, today: "2027-01-05", off: off(), isOpen: () => true, rules, ...over
  });
  it("giorno assente: si toglie, e si può spostare nella stessa settimana", () => {
    const [r, ...rest] = rows({}, [session("2027-01-07", 50), session("2027-01-09", 60), session("2027-01-06", 40, { status: "cancelled" })], { isOpen: (d: string) => d !== "2027-01-10", off: off([absence("2027-01-09", "2027-01-09")]) });
    expect(rest).toEqual([]);
    expect([r.choice, r.before, minutesAfter(r), r.moveTo]).toEqual(["remove", 50, 0, ["2027-01-05"]]);
    expect(applyChoice(r, "remove", rules)).toBeNull();
    expect(applyChoice(r, { move: "2027-01-05" }, rules)!.planned_date).toBe("2027-01-05");
    expect(lostMinutes([r])).toBe(50);
    expect(lostMinutes([{ ...r, choice: { move: "2027-01-05" } }])).toBe(0);
  });
  it("già svolta: resta, e i giorni passati non si toccano", () => {
    const r = rows({ start_date: "2027-01-04" }, [session("2027-01-05", 50, { completed_at: "2027-01-05T07:00:00Z" }), session("2027-01-04", 30)]);
    expect(r.map((x) => [x.done, minutesAfter(x)])).toEqual([[true, 50]]);
  });
  it("poco tempo: si accorcia; se ci sta già non cambia niente", () => {
    const r = rows({ max_minutes: 45 }, [session("2027-01-06", 70), session("2027-01-07", 40)]);
    expect(r.map((x) => [x.choice, minutesAfter(x)])).toEqual([["shorten", 45]]);
    expect(applyChoice(r[0], "shorten", rules)!.structure!.steps).toHaveLength(1);
  });
  it("qualità che non ci sta: facile; con malattia o infortunio sempre facile", () => {
    const [fits] = rows({ max_minutes: 60 }, [hard("2027-01-06", 3)]);
    expect(fits.before).toBe(61);
    const [no] = rows({ max_minutes: 30 }, [hard("2027-01-06", 3)]);
    expect([no.choice, no.shortTo, no.easyTo]).toEqual(["easy", null, 30]);
    const [ill] = rows({ max_minutes: 90, kind: "illness" }, [hard("2027-01-06", 3)]);
    expect([ill.choice, ill.easyTo]).toEqual(["easy", 61]);
    const neu = applyChoice(ill, "easy", rules)!;
    expect([neu.title, neu.objective, neu.structure!.steps.length]).toEqual(["Corsa facile", "Volume facile, senza lavoro intenso.", 1]);
  });
  it("due sedute con poco tempo: resta quella di qualità, o la più lunga; la palestra cambia solo la durata", () => {
    const r = rows({ max_minutes: 40 }, [session("2027-01-06", 50), session("2027-01-06", 35), hard("2027-01-07", 1), session("2027-01-07", 80)]);
    expect(r.map((x) => [x.before, x.choice])).toEqual([[50, "shorten"], [35, "remove"], [80, "remove"]]);
    const gym = session("2027-01-08", 0, { discipline: "strength", structure: null, duration_min: 60 });
    const [g] = rows({ max_minutes: 40, kind: "illness" }, [gym]);
    expect([g.choice, applyChoice(g, "shorten", rules)!.duration_min]).toEqual(["shorten", 40]);
  });
  it("un limite su uno sport tocca solo quello, e le gare restano", () => {
    const r = rows({ disciplines: ["running"] } as Partial<Absence>, [session("2027-01-06", 40), session("2027-01-06", 60, { discipline: "cycling" })]);
    expect(r.map((x) => x.workout.discipline)).toEqual(["running"]);
    expect(racesInside([{ date: "2027-01-07" }, { date: "2027-01-12" }], absence("2027-01-06", "2027-01-08"), "2027-01-05")).toHaveLength(1);
  });
});

describe("che cosa si salva", () => {
  type Stored = AbsenceWorkout & { slot: number };
  const stored = (date: string, min: number, over: Partial<Stored> = {}) => ({ ...session(date, min), slot: 0, ...over }) as Stored;
  const items = (workouts: Stored[], choices: Record<string, "keep" | "remove" | { move: string }> = {}, restores: Parameters<typeof absenceItems>[0]["restores"] = []) => absenceItems({
    absenceId: "abs", restores, rules, freeSlot: () => 1, isDayIssue, wasSent: (id) => id === "sent",
    rows: (absenceRows({ absence: { ...absence("2027-01-06", "2027-01-08"), id: "abs" }, workouts, today: "2027-01-05", off: off(), isOpen: () => true, rules }) as Parameters<typeof absenceItems>[0]["rows"]).map((r) => ({ ...r, choice: choices[r.workout.id] ?? r.choice }))
  });

  it("tolta e tenuta ricordano l'assenza, spostata no; svolta non cambia", () => {
    const [a, b, c, d] = [stored("2027-01-06", 40), stored("2027-01-07", 40), stored("2027-01-08", 40), stored("2027-01-08", 40, { completed_at: "2027-01-08T08:00:00Z" } as never)];
    expect(items([a, b, c, d], { [b.id]: "keep", [c.id]: { move: "2027-01-09" } }).map((i) => [i.id, i.status, i.planned_date, i.slot, i.absence_id])).toEqual([
      [a.id, "cancelled", "2027-01-06", 0, "abs"], [b.id, "approved", "2027-01-07", 0, "abs"], [c.id, "approved", "2027-01-09", 1, null]
    ]);
  });

  it("già tenuta: riaprendo l'assenza resta tenuta e non si salva di nuovo", () => {
    const again = (wasMax: number | null, max: number | null, min: number) => absenceRows({ absence: { ...absence("2027-01-06", "2027-01-08", { max_minutes: max }), id: "abs", wasMax }, workouts: [stored("2027-01-07", min, { absence_id: "abs" })], today: "2027-01-05", off: off(), isOpen: () => true, rules }).map((r) => r.choice);
    expect([again(null, null, 40), again(null, 30, 40)]).toEqual([["keep"], ["keep"]]);
    // «Poco»: tenuta intera resta tenuta; accorciata, se il tempo cala si accorcia ancora, e se l'atleta non c'e' piu' si toglie.
    expect([again(45, 45, 70), again(45, 30, 45), again(45, null, 45)]).toEqual([["keep"], ["shorten"], ["remove"]]);
    expect(items([stored("2027-01-07", 40, { absence_id: "abs" })], { [`w${n}`]: "keep" })).toEqual([]);
  });

  it("due sedute spostate nello stesso giorno prendono due posti, e ognuna dice com'era", () => {
    const [a, b] = [stored("2027-01-06", 40), stored("2027-01-07", 40, { status: "draft" })];
    const list = absenceItems({
      absenceId: "abs", restores: [], rules, freeSlot: (_d, _id, given) => [1, 2, 3].find((s) => !given.has(s))!, isDayIssue, wasSent: () => false,
      rows: (absenceRows({ absence: absence("2027-01-06", "2027-01-08"), workouts: [a, b], today: "2027-01-05", off: off(), isOpen: () => true, rules }) as Parameters<typeof absenceItems>[0]["rows"]).map((r) => ({ ...r, choice: { move: "2027-01-09" } }))
    });
    expect(list.map((i) => [i.slot, i.was])).toEqual([[1, "approved"], [2, "draft"]]);
  });

  it("settimana ridotta dopo aver tolto la seduta: si propone la versione corta; tolta dopo, com'era", () => {
    const gone = { ...stored("2027-01-07", 80, { status: "cancelled", absence_id: "abs" }), updated_at: "2027-01-05T10:00:00Z" };
    const row = (on: string) => restoreRows({ absence: { id: "abs", kind: "away" }, now: null, workouts: [gone], today: "2027-01-05", off: off(), rules, reducedOn: () => ({ on, kept_quality: false }) })[0];
    expect([row("2027-01-05").choice, row("2027-01-04").choice]).toEqual(["short", "restore"]);
    expect(restoredMinutes(row("2027-01-05"))).toBeLessThan(80);
    expect(items([], {}, [row("2027-01-05") as never])[0].structure!.steps).toHaveLength(1);
  });

  it("«Rimetti» solo dove il giorno è libero e senza lo stesso sport; dopo una malattia decide il coach", () => {
    const gone = (date: string, over: Partial<Stored> = {}) => stored(date, 40, { status: "cancelled", absence_id: "abs", ...over });
    const list = [gone("2027-01-06"), gone("2027-01-07"), gone("2027-01-08"), gone("2027-01-04"), gone("2027-01-08", { absence_id: null, discipline: "cycling" }), stored("2027-01-07", 30)];
    const rows = (kind: "away" | "illness", now: { start_date: string; end_date: string } | null) => restoreRows({ absence: { id: "abs", kind }, now, workouts: list, today: "2027-01-05", off: off(), rules }).map((r) => [r.workout.planned_date, r.choice]);
    expect(rows("away", { start_date: "2027-01-06", end_date: "2027-01-06" })).toEqual([["2027-01-08", "restore"]]);
    expect(rows("illness", null)).toEqual([["2027-01-06", "leave"], ["2027-01-08", "leave"]]);
    const back = restoreRows({ absence: { id: "abs", kind: "away" }, now: null, workouts: [gone("2027-01-06", { id: "sent" }), gone("2027-01-08", { id: "new" })], today: "2027-01-05", off: off(), rules });
    expect(items([], {}, back).map((i) => [i.id, i.status, i.absence_id])).toEqual([["sent", "approved", null], ["new", "draft", null]]);
  });
});

describe("rientro e parole", () => {
  it("si chiede da due giorni prima a sette dopo; per le ferie solo da una settimana in su", () => {
    const at = (today: string, over: object = {}) => returnToConfirm({ ...absence("2027-01-04", "2027-01-08", { kind: "illness" }), ...over }, today, []);
    expect(["2027-01-06", "2027-01-07", "2027-01-16", "2027-01-17"].map((d) => at(d))).toEqual([null, "2027-01-09", "2027-01-09", null]);
    expect([at("2027-01-09", { kind: "away" }), at("2027-01-09", { kind: "away", start_date: "2027-01-02" }), at("2027-01-09", { return_checked_at: "x" }), at("2027-01-09", { kind: null })]).toEqual([null, "2027-01-09", null, null]);
    // Due assenze attaccate si chiedono una volta sola, dopo l'ultima, e contano insieme.
    const [a, b] = [absence("2027-01-01", "2027-01-05"), absence("2027-01-06", "2027-01-08")];
    expect([returnToConfirm(a, "2027-01-05", [a, b]), returnToConfirm(b, "2027-01-08", [a, b]), returnToConfirm(b, "2027-01-08", [b])]).toEqual([null, "2027-01-09", null]);
    expect([returnQuestion("2027-01-18", "2027-01-16"), returnQuestion("2027-01-18", "2027-01-18")]).toEqual(["Rientra lunedì 18?", "Si allena di nuovo da lunedì 18?"]);
  });
  it("i primi tre giorni: la qualità si propone facile dopo una malattia, non dopo le ferie", () => {
    const list = [hard("2027-01-09", 4), session("2027-01-11", 40), hard("2027-01-12", 4)];
    const choices = (kind: "away" | "illness") => returnRows({ kind, back: "2027-01-09", workouts: list, today: "2027-01-08" }).map((r) => r.choice);
    expect([choices("illness"), choices("away")]).toEqual([["easy", "keep"], ["keep", "keep"]]);
  });
  it("giorni e limiti in poche parole", () => {
    expect([daysSpan("2027-01-12", "2027-01-16"), daysSpan("2027-01-30", "2027-02-02"), daysSpan("2027-01-12", "2027-01-12")]).toEqual(["12–16 gen", "30 gen–2 feb", "12 gen"]);
    expect([limitText({ disciplines: ["running", "swimming"], avoid: null }), limitText({ disciplines: ["running"], avoid: "salite ripide" })]).toEqual(["Niente corsa e nuoto", "Corsa: evita salite ripide"]);
    expect([limitWhen({ start_date: "2027-01-04", end_date: "2027-01-31" }, "2027-01-05"), limitWhen({ start_date: "2027-01-12", end_date: "2027-01-16" }, "2027-01-05")]).toEqual(["fino al 31 gen", "12–16 gen"]);
  });
});
