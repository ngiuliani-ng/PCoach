import { describe, expect, it } from "vitest";
import { DEFAULT_METHODOLOGY, hasOwnMethodology, methodologyOf, resolveMethodology, validateMethodology, withMethodology } from "@shared/workouts/methodology.ts";

const general = { ...DEFAULT_METHODOLOGY, load_deload_pattern: "2:1", deload_decrease_pct: 40 };

describe("metodologia per tutti, con l'eccezione nella scheda", () => {
  it("chi ha ancora i valori di partenza segue le Impostazioni, anche con le percentuali vuote", () => {
    for (const own of [{ ...DEFAULT_METHODOLOGY }, { intensity_distribution_model: "polarizzato_80_20", load_deload_pattern: "3:1" }, { ...DEFAULT_METHODOLOGY, load_increase_min_pct: "" }, null, undefined]) {
      expect(hasOwnMethodology(own as never)).toBe(false);
      expect(methodologyOf(own as never, general)).toEqual(general);
    }
  });
  it("chi aveva cambiato un valore tiene i suoi, anche se le Impostazioni cambiano", () => {
    const own = { ...DEFAULT_METHODOLOGY, load_increase_max_pct: 8 };
    expect(hasOwnMethodology(own)).toBe(true);
    expect(methodologyOf(own, general)).toEqual(own);
  });
  it("la scelta scritta nella scheda vince sui valori", () => {
    expect(methodologyOf({ ...DEFAULT_METHODOLOGY, custom: true }, general)).toEqual(DEFAULT_METHODOLOGY);
    expect(methodologyOf({ ...DEFAULT_METHODOLOGY, load_deload_pattern: "4:1", custom: false }, general)).toEqual(general);
  });
  it("un ciclo suo che non si legge resta com'e' scritto: lo segnala la scheda", () => {
    expect(methodologyOf({ ...DEFAULT_METHODOLOGY, load_deload_pattern: "3-1" }, general).load_deload_pattern).toBe("3-1");
  });
  it("`custom` non esce: la scheda va a Claude", () => {
    const p = withMethodology({ nome: "x", methodology_preferences: { ...DEFAULT_METHODOLOGY, custom: true } }, general);
    expect(p).toEqual({ nome: "x", methodology_preferences: DEFAULT_METHODOLOGY });
  });
  it("valori salvati non validi tornano a quelli di partenza, uno per uno", () => {
    expect(resolveMethodology(null)).toEqual(DEFAULT_METHODOLOGY);
    expect(resolveMethodology({ load_deload_pattern: "9:1", deload_decrease_pct: 50, load_increase_min_pct: 20 })).toEqual({ ...DEFAULT_METHODOLOGY, deload_decrease_pct: 50, load_increase_min_pct: 10, load_increase_max_pct: 20 });
  });
  it("dice che cosa correggere", () => {
    expect(validateMethodology(DEFAULT_METHODOLOGY)).toEqual({});
    expect(Object.keys(validateMethodology({ ...DEFAULT_METHODOLOGY, load_increase_min_pct: 12, deload_decrease_pct: 90, load_deload_pattern: "" }))).toEqual(["load_deload_pattern", "deload_decrease_pct", "load_increase_min_pct"]);
  });
});
