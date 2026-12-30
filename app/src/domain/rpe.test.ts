// Scala dell'RPE con le parole di Garmin e messaggio per l'atleta (ADR 0087).
import { describe, expect, it } from "vitest";
import { RPE_ATHLETE_MESSAGE, RPE_SCALE, rpeFeel, rpeLabel } from "./rpe";

describe("scala dell'RPE", () => {
  it("copre ogni valore da 1 a 10 una volta sola", () => {
    const values = RPE_SCALE.flatMap((l) => Array.from({ length: l.to - l.from + 1 }, (_, i) => l.from + i));
    expect(values).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("usa le parole di Garmin", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(rpeLabel)).toEqual([
      "Molto leggero", "Leggero", "Moderato", "Abbastanza duro", "Difficile", "Difficile", "Molto difficile", "Molto difficile", "Estremamente duro", "Massimo"
    ]);
    expect([rpeLabel(0), rpeFeel(11)]).toEqual(["", ""]);
  });

  it("il messaggio per l'atleta ha una riga per livello e dice dove votare e che lo 0 non e' un voto", () => {
    for (const l of RPE_SCALE) expect(RPE_ATHLETE_MESSAGE).toContain(` ${l.label}: ${l.feel}\n`);
    expect(RPE_ATHLETE_MESSAGE).toContain("\n5-6 Difficile: ");
    expect(RPE_ATHLETE_MESSAGE).toMatch(/^Vota sull'orologio appena finisci, prima di salvare/);
    expect(RPE_ATHLETE_MESSAGE).toContain("Non lasciare 0");
  });
});
