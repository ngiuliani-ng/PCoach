import { describe, expect, it } from "vitest";
import { continueFromDate, cycleAnchor, DEFAULT_TAPER_WEEKS, parseLoadPattern, phaseLevel, planWeeks, raceEvents, restartChanges, withPhases } from "./planWeeks";
import { planningCalendar } from "./availability";
import { loadProgressionOf } from "@shared/feedback/params.ts";

const pattern = parseLoadPattern("3:1");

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
      [0, "raccordo", null], [1, "carico 1 di 3", 1], [2, "carico 2 di 3", 2], [3, "carico 3 di 3", 3], [4, "scarico", 4]
    ]);
    expect(weeks.at(-1)).toMatchObject({ from: "2026-11-02", to: "2026-11-07" });
  });

  it("da mercoledi': la settimana in corso e' la 1", () => {
    const weeks = planWeeks("2026-10-14", 2, null);
    expect(weeks.map((w) => [w.number, w.from, w.to, w.phase])).toEqual([
      [1, "2026-10-14", "2026-10-18", ""],
      [2, "2026-10-19", "2026-10-25", ""],
      [3, "2026-10-26", "2026-10-27", ""]
    ]);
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
    const next = planWeeks("2026-11-09", 4, pattern, cycleAnchor(stored, "2026-11-09"));
    expect(next.map((w) => w.phase)).toEqual(["carico 1 di 3", "carico 2 di 3", "carico 3 di 3", "scarico"]);
  });

  it("una ripianificazione a meta' ciclo riparte dalla settimana in corso, non da carico 1", () => {
    const anchor = cycleAnchor(stored, "2026-10-28");
    expect(anchor).toEqual({ weekStart: "2026-10-26", cycleWeek: 3 });
    expect(planWeeks("2026-10-28", 2, pattern, anchor).map((w) => w.phase)).toEqual(["carico 3 di 3", "scarico", "carico 1 di 3"]);
  });

  it("con un ancora il raccordo di fine settimana segue la fase di quella settimana", () => {
    const weeks = planWeeks("2026-11-08", 1, pattern, cycleAnchor(stored, "2026-11-08"));
    expect(weeks.map((w) => [w.number, w.phase])).toEqual([[0, "scarico"], [1, "carico 1 di 3"]]);
  });
});

describe("il coach fa ripartire il ciclo (ADR 0067)", () => {
  // Piano finito su «carico 3»: proseguendo, la settimana dopo e' di scarico.
  const anchor = cycleAnchor([{ week_start: "2026-12-21", label: "Carico 3", is_deload: false, cycle_week: 3 }], "2026-12-28");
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
    expect(races.map((r) => [r.name, r.taperWeeks, r.taperDecreasePct])).toEqual([["10 km", 0, null], ["Mezza", 1, null], ["Maratona", 2, null], ["Maratona", 3, 40]]);
    expect(DEFAULT_TAPER_WEEKS).toEqual({ A: 2, B: 1, C: 0 });
  });

  it("gara A: tapering, settimana di gara con il ciclo sospeso, poi il ciclo riparte da carico 1", () => {
    const weeks = planWeeks("2026-10-12", 4, pattern, null, raceEvents([maratona]));
    expect(weeks.map((w) => [w.phase, w.cycleWeek, w.isDeload, w.weeksToRace ?? null])).toEqual([
      ["tapering", null, true, 2], ["tapering", null, true, 1], ["gara", null, true, null], ["carico 1 di 3", 1, false, null]
    ]);
    const meta = withPhases([], weeks);
    expect(meta[2]).toEqual({ week_start: "2026-10-26", label: "Gara", is_deload: true });
  });

  it("gara B: il ciclo resta sospeso durante tapering e gara e poi prosegue", () => {
    const weeks = planWeeks("2026-10-12", 4, pattern, null, raceEvents([{ name: "Mezza", date: "2026-10-25", priority: "B" }]));
    expect(weeks.map((w) => w.phase)).toEqual(["tapering", "gara", "carico 1 di 3", "carico 2 di 3"]);
  });

  it("il calendario indica il giorno della gara e la riduzione del tapering", () => {
    const weeks = planWeeks("2026-10-12", 3, pattern, null, raceEvents([{ ...maratona, taper_volume_decrease_pct: 40 }]));
    const cal = planningCalendar(null, "2026-10-12", "2026-11-01", weeks, loadProgressionOf(null));
    expect(cal.find((d) => d.data === "2026-11-01")).toMatchObject({ fase: "gara", gara: "Maratona (priorità A)" });
    expect(cal.find((d) => d.data === "2026-10-31")?.gara).toBeUndefined();
    expect(cal[0].variazione_carico).toBe("tapering: volume −40% rispetto all'ultima settimana di carico, 2 settimane alla settimana della gara «Maratona» (2026-11-01)");
  });

  it("una gara A passata dopo l'ancora fa ripartire il ciclo", () => {
    const anchor = cycleAnchor([{ week_start: "2026-09-28", label: "", is_deload: false, cycle_week: 2 }], "2026-10-19");
    const weeks = planWeeks("2026-10-19", 2, pattern, anchor, raceEvents([{ name: "Gara", date: "2026-10-11", priority: "A" }]));
    expect(weeks.map((w) => w.phase)).toEqual(["carico 2 di 3", "carico 3 di 3"]);
  });
});
