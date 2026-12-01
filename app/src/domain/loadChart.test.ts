// Grafico Carico e forma: periodo e asse y (ADR 0055).
import { describe, expect, it } from "vitest";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import { chartDomain, chartScale, chartWindow, dateRatio, eventsInDomain, latestLoad, LOAD_CHART_DAYS } from "./loadChart";

describe("asse y del grafico del carico", () => {
  it("stretto sui dati: da −20 a 61 l'asse va da −20 a 80, non da −50 a 100", () => {
    expect(chartScale([-20, 35, 61])).toEqual({ min: -20, max: 80, ticks: [-20, 0, 20, 40, 60, 80] });
  });

  it("lo zero resta sempre incluso, anche con valori tutti positivi", () => {
    const s = chartScale([42, 55, 61]);
    expect(s.min).toBe(0);
    expect(s.ticks).toContain(0);
    expect(s.max).toBeGreaterThanOrEqual(61);
  });

  it("mai più di 6 tacche, sempre intere, e i dati sempre dentro", () => {
    const cases = [[-5, 95], [-3, 61], [0, 10], [-40, 130], [-12, 8], [0, 4], [-60, 180]];
    for (const values of cases) {
      const s = chartScale(values);
      expect(s.ticks.length, values.join("…")).toBeLessThanOrEqual(6);
      expect(s.ticks.every(Number.isInteger), values.join("…")).toBe(true);
      expect(s.min).toBeLessThanOrEqual(Math.min(...values));
      expect(s.max).toBeGreaterThanOrEqual(Math.max(...values));
    }
  });

  it("con un passo da 25 quando 20 darebbe troppe tacche: da −5 a 95", () => {
    expect(chartScale([-5, 95]).ticks).toEqual([-25, 0, 25, 50, 75, 100]);
  });

  it("senza valori, un asse da −10 a 10", () => {
    const s = chartScale([]);
    expect(s.min).toBe(-10);
    expect(s.max).toBe(10);
  });
});

describe("periodo del grafico del carico", () => {
  const log = (days: number, last = "2026-10-10") =>
    Array.from({ length: days }, (_, i) => ({ date: addDaysISO(last, -(days - 1 - i)), ctl: i }));

  it("gli ultimi 90 giorni fino all'ultima voce, in ordine di data", () => {
    const w = chartWindow([...log(400)].reverse());
    expect(w).toHaveLength(LOAD_CHART_DAYS);
    expect(w[0].date).toBe("2026-07-13");
    expect(w.at(-1)!.date).toBe("2026-10-10");
  });

  it("un log più corto resta intero", () => {
    expect(chartWindow(log(14))).toHaveLength(14);
  });

  it("le voci senza data non entrano; un log vuoto dà un grafico vuoto", () => {
    expect(chartWindow([{ ctl: 3 }, { date: "2026-10-10", ctl: 4 }])).toEqual([{ date: "2026-10-10", ctl: 4 }]);
    expect(chartWindow([])).toEqual([]);
  });
});

describe("asse del tempo del grafico del carico: oggi e gare (ADR 0055)", () => {
  const log = (days: number, last: string) =>
    Array.from({ length: days }, (_, i) => ({ date: addDaysISO(last, -(days - 1 - i)), ctl: i }));

  it("con il log aggiornato, il grafico finisce all'ultima voce, che è oggi", () => {
    const entries = chartWindow(log(120, "2026-10-10"), LOAD_CHART_DAYS, "2026-10-10");
    expect(chartDomain(entries, "2026-10-10")).toEqual({ start: "2026-07-13", end: "2026-10-10" });
  });

  it("le voci dopo oggi (proiezioni di Intervals.icu) non si mostrano", () => {
    const entries = chartWindow(log(120, "2026-10-11"), LOAD_CHART_DAYS, "2026-10-10");
    expect(entries.at(-1)!.date).toBe("2026-10-10");
    expect(chartDomain(entries, "2026-10-10")).toEqual({ start: "2026-07-13", end: "2026-10-10" });
  });

  it("con il log fermo da giorni, il grafico arriva fino a oggi e i 90 giorni finiscono oggi", () => {
    const entries = chartWindow(log(120, "2026-10-01"), LOAD_CHART_DAYS, "2026-10-10");
    expect(entries[0].date).toBe("2026-07-13");
    expect(entries.at(-1)!.date).toBe("2026-10-01");
    const d = chartDomain(entries, "2026-10-10")!;
    expect(d).toEqual({ start: "2026-07-13", end: "2026-10-10" });
    expect(dateRatio("2026-10-10", d)).toBe(1);
    expect(dateRatio("2026-07-13", d)).toBe(0);
    expect(dateRatio("2026-10-01", d)).toBeCloseTo(80 / 89);
  });

  it("le gare dentro il periodo, non quelle future o troppo vecchie", () => {
    const d = { start: "2026-07-13", end: "2026-10-10" };
    const events = [{ date: "2026-06-01", name: "vecchia" }, { date: "2026-09-20", name: "mezza" }, { date: "2026-11-29", name: "maratona" }];
    expect(eventsInDomain(events, d).map((e) => e.name)).toEqual(["mezza"]);
  });

  it("un solo giorno sta al centro; senza voci non c'è asse", () => {
    expect(dateRatio("2026-10-10", { start: "2026-10-10", end: "2026-10-10" })).toBe(0.5);
    expect(chartDomain([], "2026-10-10")).toBeNull();
  });
});

describe("ultima forma nota (ADR 0057)", () => {
  it("la voce più recente con il TSB, anche se il log non è in ordine", () => {
    const log = [{ date: "2026-10-09", tsb: -5 }, { date: "2026-10-10", tsb: null }, { date: "2026-10-08", tsb: 3 }, { tsb: 9 }];
    expect(latestLoad(log, "2026-10-10")).toEqual({ date: "2026-10-09", tsb: -5 });
    expect(latestLoad([], "2026-10-10")).toBeNull();
    expect(latestLoad(undefined, "2026-10-10")).toBeNull();
  });

  it("la voce di domani è una proiezione: la forma è quella di oggi", () => {
    const log = [{ date: "2026-10-10", tsb: -5 }, { date: "2026-10-11", tsb: -2 }];
    expect(latestLoad(log, "2026-10-10")).toEqual({ date: "2026-10-10", tsb: -5 });
  });
});
