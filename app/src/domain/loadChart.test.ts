// Grafico Carico e forma: periodo e asse y (ADR 0055).
import { describe, expect, it } from "vitest";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import { chartScale, chartWindow, LOAD_CHART_DAYS } from "./loadChart";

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
