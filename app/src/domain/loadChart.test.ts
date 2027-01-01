// Grafico del carico: periodo e assi (ADR 0055, 0108).
import { describe, expect, it } from "vitest";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import { chartDomain, chartScale, chartWindow, dateRatio, eventsInDomain, latestLoad, LOAD_CHART_DAYS, monthStarts } from "./loadChart";

describe("asse di fitness e fatica", () => {
  it("stretto sui valori, senza partire da zero: da 65 a 88 l'asse va da 60 a 90", () => {
    expect(chartScale([65, 78, 88])).toEqual({ min: 60, max: 90, ticks: [60, 70, 80, 90] });
  });

  it("valori quasi fermi non sembrano salti: almeno dieci punti fra il fondo e la cima", () => {
    expect(chartScale([40, 42]).ticks).toEqual([40, 50]);
    expect(chartScale([40]).ticks).toEqual([40, 50]);
    expect(chartScale([0, 0]).ticks).toEqual([0, 10]);
  });

  it("mai più di 6 tacche, sempre intere, e i dati sempre dentro", () => {
    for (const values of [[3, 61], [0, 10], [12, 130], [0, 4], [20, 180], [5, 995]]) {
      const s = chartScale(values);
      expect(s.ticks.length, values.join("…")).toBeLessThanOrEqual(6);
      expect(s.ticks.every(Number.isInteger), values.join("…")).toBe(true);
      expect(s.min).toBeLessThanOrEqual(Math.min(...values));
      expect(s.max).toBeGreaterThanOrEqual(Math.max(...values));
    }
  });

  it("senza valori, un asse da 0 a 10", () => {
    expect(chartScale([])).toEqual({ min: 0, max: 10, ticks: [0, 10] });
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

  it("le gare dei prossimi 90 giorni allungano il grafico; quelle più lontane e quelle vecchie restano fuori", () => {
    const entries = chartWindow(log(120, "2026-10-10"), LOAD_CHART_DAYS, "2026-10-10");
    const events = [{ date: "2026-06-01", name: "vecchia" }, { date: "2026-09-20", name: "mezza" }, { date: "2026-11-29", name: "maratona" }, { date: "2027-04-11", name: "primavera" }];
    const d = chartDomain(entries, "2026-10-10", events)!;
    expect(d).toEqual({ start: "2026-07-13", end: "2026-11-29" });
    expect(eventsInDomain(events, d).map((e) => e.name)).toEqual(["mezza", "maratona"]);
  });

  it("sotto il grafico il primo di ogni mese, e l'inizio solo se c'è posto prima del mese dopo", () => {
    const d = { start: "2026-07-13", end: "2026-10-10" };
    expect(monthStarts(d, 0.1)).toEqual(["2026-07-13", "2026-08-01", "2026-09-01", "2026-10-01"]);
    expect(monthStarts({ start: "2026-07-28", end: "2026-10-10" }, 0.1)).toEqual(["2026-08-01", "2026-09-01", "2026-10-01"]);
    expect(monthStarts({ start: "2026-10-01", end: "2026-10-10" }, 0.1)).toEqual(["2026-10-01"]);
    expect(monthStarts({ start: "2026-10-05", end: "2026-10-10" }, 0.1)).toEqual(["2026-10-05"]);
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
