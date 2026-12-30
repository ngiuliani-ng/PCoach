import { describe, expect, it } from "vitest";
import { continueFromDate, cycleAnchor, DEFAULT_TAPER_WEEKS, parseLoadPattern, periodEnd, phaseLevel, planWeeks, raceEvents, replanPeriod, restartChanges, withPhases, type PlanWithWeeks, type StoredWeekMeta } from "./planWeeks";
import { weekMetaOf } from "@shared/workouts/planWeek.ts";
import { planningCalendar } from "./availability";
import { loadProgressionOf } from "@shared/feedback/params.ts";

const pattern = parseLoadPattern("3:1");
const plan = (weeks_meta: StoredWeekMeta[], over: Partial<PlanWithWeeks> = {}): PlanWithWeeks => ({ status: "active", start_date: "2026-09-01", end_date: null, created_at: "2026-08-31T10:00:00Z", weeks_meta, ...over });

describe("settimane del piano", () => {
  it("interpreta lo schema di carico e scarico scritto dal coach", () => {
    expect(pattern).toEqual({ load: 3, deload: 1 });
    expect(parseLoadPattern("2/1")).toEqual({ load: 2, deload: 1 });
    expect(parseLoadPattern("a sensazione")).toBeNull();
  });

  it("da lunedi', senza piano precedente: il ciclo 3:1 parte dalla settimana 1", () => {
    const weeks = planWeeks("2026-10-12", 4, pattern);
    expect(weeks.map((w) => w.phase)).toEqual(["carico 1 di 3", "carico 2 di 3", "carico 3 di 3", "scarico"]);
    expect(weeks[3]).toMatchObject({ number: 4, weekStart: "2026-11-02", from: "2026-11-02", to: "2026-11-08", isDeload: true, cycleWeek: 4 });
  });

  it("da domenica: il primo giorno e' un raccordo fuori dal ciclo", () => {
    const weeks = planWeeks("2026-10-11", 4, pattern);
    expect(weeks.map((w) => [w.number, w.phase, w.cycleWeek])).toEqual([
      [0, "raccordo", null], [1, "carico 1 di 3", 1], [2, "carico 2 di 3", 2], [3, "carico 3 di 3", 3]
    ]);
    expect(weeks.at(-1)).toMatchObject({ from: "2026-10-26", to: "2026-11-01" });
  });

  it("da mercoledi': la settimana in corso e' la 1", () => {
    const weeks = planWeeks("2026-10-14", 2, null);
    expect(weeks.map((w) => [w.number, w.from, w.to, w.phase])).toEqual([
      [1, "2026-10-14", "2026-10-18", ""],
      [2, "2026-10-19", "2026-10-25", ""]
    ]);
  });

  it("il periodo finisce sempre di domenica, contando la settimana di partenza (ADR 0073)", () => {
    expect(["2026-10-12", "2026-10-14", "2026-10-18"].map((d) => periodEnd(d, 2))).toEqual(["2026-10-25", "2026-10-25", "2026-10-25"]);
    expect(periodEnd("2026-10-18", 1)).toBe("2026-10-18");
  });

  it("«Ripianifica» propone dal lunedi' prossimo alla fine del piano, al massimo 4 settimane (ADR 0073)", () => {
    expect(replanPeriod("2026-10-25", [], "2026-10-07")).toEqual({ fromDate: "2026-10-12", weeks: 2, planOver: false });
    expect(replanPeriod("2026-12-31", [], "2026-10-07")).toEqual({ fromDate: "2026-10-12", weeks: 4, planOver: false });
    // Una seduta oltre la fine del piano conta; di domenica il lunedi' prossimo e' domani.
    expect(replanPeriod("2026-10-11", ["2026-10-14"], "2026-10-11")).toEqual({ fromDate: "2026-10-12", weeks: 1, planOver: false });
    expect(replanPeriod("2026-10-11", ["2026-10-09"], "2026-10-07")).toEqual({ fromDate: "2026-10-08", weeks: 1, planOver: true });
    expect(replanPeriod(null, [], "2026-10-07").planOver).toBe(true);
    // Primo giorno indicato da un link (ADR 0088): la settimana in corso, o la prima con una gara cambiata.
    expect(replanPeriod("2026-11-08", [], "2026-10-12", "2026-10-12")).toEqual({ fromDate: "2026-10-12", weeks: 4, planOver: false });
    expect(replanPeriod("2026-11-22", [], "2026-10-12", "2026-11-09")).toEqual({ fromDate: "2026-11-09", weeks: 2, planOver: false });
    // Passato o oltre la fine del piano: vale il periodo di sempre.
    expect(replanPeriod("2026-10-25", [], "2026-10-07", "2026-10-01").fromDate).toBe("2026-10-12");
    expect(replanPeriod("2026-10-25", [], "2026-10-07", "2026-11-02").fromDate).toBe("2026-10-12");
  });
});

describe("ciclo ancorato al piano attivo", () => {
  const stored = withPhases([{ week_start: "2026-10-12", label: "Base", is_deload: false }], planWeeks("2026-10-12", 4, pattern));

  it("salva scarico e settimana del ciclo calcolati da PCoach", () => {
    expect(stored.map((m) => [m.week_start, m.label, m.is_deload, m.cycle_week])).toEqual([
      ["2026-10-12", "Base", false, 1], ["2026-10-19", "Carico 2 di 3", false, 2], ["2026-10-26", "Carico 3 di 3", false, 3], ["2026-11-02", "Scarico", true, 4]
    ]);
  });

  it("la finestra successiva prosegue il ciclo", () => {
    const next = planWeeks("2026-11-09", 4, pattern, cycleAnchor([plan(stored)], "2026-11-09"));
    expect(next.map((w) => w.phase)).toEqual(["carico 1 di 3", "carico 2 di 3", "carico 3 di 3", "scarico"]);
  });

  it("una ripianificazione a meta' ciclo riparte dalla settimana in corso, non da carico 1", () => {
    const anchor = cycleAnchor([plan(stored)], "2026-10-28");
    expect(anchor).toEqual({ weekStart: "2026-10-26", cycleWeek: 3 });
    expect(planWeeks("2026-10-28", 2, pattern, anchor).map((w) => w.phase)).toEqual(["carico 3 di 3", "scarico"]);
  });

  it("dopo «Prosegui» la settimana in corso sta nel piano chiuso: lo scarico resta scarico (ADR 0073)", () => {
    const future = plan(withPhases([], planWeeks("2026-11-09", 4, pattern)), { start_date: "2026-11-09", end_date: "2026-12-06", created_at: "2026-11-01T10:00:00Z" });
    const plans = [future, plan(stored, { status: "ended", end_date: "2026-11-08" })];
    expect(planWeeks("2026-11-04", 2, pattern, cycleAnchor(plans, "2026-11-04")).map((w) => w.phase)).toEqual(["scarico", "carico 1 di 3"]);
  });

  it("fra i piani non archiviati che contengono la settimana vale l'ultimo creato (ADR 0073)", () => {
    const week = (label: string): StoredWeekMeta[] => [{ week_start: "2026-11-09", label, is_deload: false, cycle_week: 1 }];
    // Piano futuro chiuso da una ripianificazione: la funzione SQL lo fa finire nel suo primo giorno.
    const wrongEnd = plan(week("futuro chiuso"), { status: "ended", start_date: "2026-11-09", end_date: "2026-11-09", created_at: "2026-11-01T10:00:00Z" });
    const last = plan(week("ultimo creato"), { start_date: "2026-11-04", end_date: "2026-12-06", created_at: "2026-11-03T10:00:00Z" });
    const archived = plan(week("archiviato"), { status: "archived", created_at: "2026-11-05T10:00:00Z" });
    const closedBefore = plan(week("chiuso prima"), { status: "ended", end_date: "2026-11-08", created_at: "2026-11-06T10:00:00Z" });
    for (const plans of [[wrongEnd, last, archived, closedBefore], [closedBefore, archived, last, wrongEnd]]) expect(weekMetaOf(plans, "2026-11-09")?.label).toBe("ultimo creato");
    expect(weekMetaOf([archived, closedBefore], "2026-11-09")).toBeNull();
  });

  it("con un ancora il raccordo di fine settimana segue la fase di quella settimana", () => {
    const weeks = planWeeks("2026-11-08", 2, pattern, cycleAnchor([plan(stored)], "2026-11-08"));
    expect(weeks.map((w) => [w.number, w.phase])).toEqual([[0, "scarico"], [1, "carico 1 di 3"]]);
  });
});

describe("il coach fa ripartire il ciclo (ADR 0067)", () => {
  // Piano finito su «carico 3»: proseguendo, la settimana dopo e' di scarico.
  const anchor = cycleAnchor([plan([{ week_start: "2026-12-21", label: "Carico 3", is_deload: false, cycle_week: 3 }])], "2026-12-28");
  const continued = planWeeks("2026-12-28", 4, pattern, anchor);
  const restarted = planWeeks("2026-12-28", 4, pattern, null);

  it("senza ancora le fasi ripartono da carico 1, e cosi' si salvano nel piano", () => {
    expect(continued.map((w) => w.phase)).toEqual(["scarico", "carico 1 di 3", "carico 2 di 3", "carico 3 di 3"]);
    expect(restarted.map((w) => w.phase)).toEqual(["carico 1 di 3", "carico 2 di 3", "carico 3 di 3", "scarico"]);
    expect(withPhases([], restarted).map((m) => m.cycle_week)).toEqual([1, 2, 3, 4]);
  });

  it("la scelta c'e' solo se cambia almeno una fase", () => {
    expect(restartChanges(continued, restarted)).toBe(true);
    expect(restartChanges(restarted, restarted)).toBe(false);
    expect(restartChanges(planWeeks("2026-12-28", 4, null, anchor), planWeeks("2026-12-28", 4, null))).toBe(false);
  });
});

describe("altezza delle fasi nel profilo del ciclo (ADR 0070)", () => {
  it("i carichi salgono fino a 1, lo scarico sta sotto il primo carico", () => {
    const [c1, c2, c3, down] = planWeeks("2026-12-28", 4, pattern, null).map((w) => phaseLevel(w, pattern));
    expect(c1).toBeLessThan(c2);
    expect(c2).toBeLessThan(c3);
    expect(c3).toBeCloseTo(1);
    expect(down).toBeLessThan(c1);
  });

  it("il tapering scende verso la gara, sotto ogni carico; con un solo carico l'altezza e' piena", () => {
    const race = { date: "2027-01-17", name: "Maratona", priority: "A", taperWeeks: 2, taperDecreasePct: null };
    const weeks = planWeeks("2026-12-28", 3, pattern, null, [race]);
    expect(weeks.map((w) => w.phase)).toEqual(["tapering", "tapering", "gara"]);
    const [t2, t1, raceWeek] = weeks.map((w) => phaseLevel(w, pattern));
    expect(t2).toBeLessThan(0.6);
    expect(t1).toBeLessThan(t2);
    expect(raceWeek).toBeLessThan(t1);
    const single = { load: 1, deload: 1 };
    expect(planWeeks("2026-12-28", 2, single, null).map((w) => phaseLevel(w, single))).toEqual([1, 0.3]);
  });
});

describe("prosecuzione del piano", () => {
  it("parte dal giorno dopo la fine del piano o dell'ultima seduta, mai prima di domani", () => {
    expect(continueFromDate("2026-11-08", ["2026-11-07"], "2026-10-11")).toBe("2026-11-09");
    expect(continueFromDate("2026-11-08", ["2026-11-12"], "2026-10-11")).toBe("2026-11-13");
    expect(continueFromDate("2026-10-04", [], "2026-10-11")).toBe("2026-10-12");
    expect(continueFromDate(null, [], "2026-10-11")).toBe("2026-10-12");
  });
});

describe("gare e tapering (D-03)", () => {
  const maratona = { name: "Maratona", date: "2026-11-01", priority: "A" as const };

  it("tapering predefinito per priorita', o quello indicato per la gara", () => {
    const races = raceEvents([maratona, { name: "Mezza", date: "2026-10-25", priority: "B" }, { name: "10 km", date: "2026-10-18", priority: "C" }, { name: "Senza data", priority: "A" }, { ...maratona, taper_weeks: 3, taper_volume_decrease_pct: 40 }]);
    expect(races.map((r) => [r.name, r.taperWeeks, r.taperDecreasePct])).toEqual([["10 km", 0, null], ["Mezza", 0, null], ["Maratona", 1, null], ["Maratona", 3, 40]]);
    expect(DEFAULT_TAPER_WEEKS).toEqual({ A: 1, B: 0, C: 0 });
  });

  it("gara A: tapering, settimana di gara con il ciclo sospeso, poi il ciclo riparte da carico 1", () => {
    const weeks = planWeeks("2026-10-12", 4, pattern, null, raceEvents([maratona]));
    expect(weeks.map((w) => [w.phase, w.cycleWeek, w.isDeload, w.weeksToRace ?? null])).toEqual([
      ["carico 1 di 3", 1, false, null], ["tapering", null, true, 1], ["gara", null, true, null], ["carico 1 di 3", 1, false, null]
    ]);
    const meta = withPhases([], weeks);
    expect(meta[2]).toEqual({ week_start: "2026-10-26", label: "Gara", phase: "gara", race_date: "2026-11-01", is_deload: true });
    expect(meta[1]).toEqual({ week_start: "2026-10-19", label: "Tapering", phase: "tapering", is_deload: true });
  });

  it("gara C: la settimana tiene la sua fase e il ciclo non si ferma, salvo un tapering scritto dal coach (ADR 0075)", () => {
    const c = { name: "10 km", date: "2026-10-25", priority: "C" };
    const weeks = planWeeks("2026-10-12", 4, pattern, null, raceEvents([c]));
    expect(weeks.map((w) => w.phase)).toEqual(["carico 1 di 3", "carico 2 di 3", "carico 3 di 3", "scarico"]);
    expect(withPhases([], weeks)[1]).toEqual({ week_start: "2026-10-19", label: "Carico 2 di 3", phase: "carico 2 di 3", race_date: "2026-10-25", is_deload: false, cycle_week: 2 });
    const cal = planningCalendar(null, "2026-10-19", "2026-10-25", weeks, loadProgressionOf(null));
    expect(cal.at(-1)).toMatchObject({ fase: "carico 2 di 3", gara: "10 km (priorità C)" });
    expect(cal[0].gara).toBeUndefined();
    expect(planWeeks("2026-10-12", 4, pattern, null, raceEvents([{ ...c, taper_weeks: 1 }])).map((w) => w.phase)).toEqual(["tapering", "gara", "carico 1 di 3", "carico 2 di 3"]);
  });

  it("una C nel tapering di una A non lo interrompe; nella stessa settimana conta la gara piu' importante (ADR 0075)", () => {
    const races = raceEvents([maratona, { name: "Test", date: "2026-10-25", priority: "C" }, { name: "Staffetta", date: "2026-10-28", priority: "B" }]);
    const weeks = planWeeks("2026-10-12", 4, pattern, null, races);
    expect(weeks.map((w) => [w.phase, w.race?.name ?? null])).toEqual([["carico 1 di 3", null], ["tapering", "Maratona"], ["gara", "Maratona"], ["carico 1 di 3", null]]);
    const cal = planningCalendar(null, "2026-10-12", "2026-11-08", weeks, loadProgressionOf(null));
    expect(cal.filter((d) => d.gara).map((d) => d.gara)).toEqual(["Test (priorità C)", "Staffetta (priorità B)", "Maratona (priorità A)"]);
  });

  it("gara B: il ciclo resta sospeso nella settimana di gara e poi prosegue", () => {
    const weeks = planWeeks("2026-10-12", 4, pattern, null, raceEvents([{ name: "Mezza", date: "2026-10-25", priority: "B" }]));
    expect(weeks.map((w) => w.phase)).toEqual(["carico 1 di 3", "gara", "carico 2 di 3", "carico 3 di 3"]);
  });

  it("il calendario indica il giorno della gara e la riduzione del tapering", () => {
    const weeks = planWeeks("2026-10-12", 3, pattern, null, raceEvents([{ ...maratona, taper_weeks: 2, taper_volume_decrease_pct: 40 }]));
    const cal = planningCalendar(null, "2026-10-12", "2026-11-01", weeks, loadProgressionOf(null));
    expect(cal.find((d) => d.data === "2026-11-01")).toMatchObject({ fase: "gara", gara: "Maratona (priorità A)" });
    expect(cal.find((d) => d.data === "2026-10-31")?.gara).toBeUndefined();
    expect(cal[0].variazione_carico).toBe("tapering: volume −40% rispetto all'ultima settimana di carico, 2 settimane alla settimana della gara «Maratona» (2026-11-01)");
  });

  it("una gara A passata dopo l'ancora fa ripartire il ciclo", () => {
    const anchor = cycleAnchor([plan([{ week_start: "2026-09-28", label: "", is_deload: false, cycle_week: 2 }])], "2026-10-19");
    const weeks = planWeeks("2026-10-19", 2, pattern, anchor, raceEvents([{ name: "Gara", date: "2026-10-11", priority: "A" }]));
    expect(weeks.map((w) => w.phase)).toEqual(["carico 2 di 3", "carico 3 di 3"]);
  });
});
