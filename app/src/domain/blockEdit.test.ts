import { describe, expect, it } from "vitest";
import type { WorkoutStep, WorkoutStructure } from "@shared/workouts/structure.ts";
import { parseValue,
  addBlock, addPart, blockKeys, bumpValue, changeUnit, duplicateBlock, firstKey, followTitle, moveBlock, movePart, removeBlock, removePart, seriesOf,
  setValue, shortLength, shownUnit, stepAt, valueIn, withRange, withSweetSpot, withZone
} from "./blockEdit";

const time = (role: WorkoutStep["role"], zone: number, seconds: number): WorkoutStep => ({ kind: "step", role, duration: { type: "time", seconds }, target: { zone } });
const vo2 = (): WorkoutStructure => ({ version: 2, steps: [
  time("warmup", 2, 900),
  { kind: "repeat", count: 5, steps: [time("work", 5, 240), time("recovery", 1, 180)] },
  time("cooldown", 1, 600)
] });

describe("quale blocco", () => {
  it("si apre sul lavoro della prima ripetuta, o sul primo blocco", () => {
    expect(firstKey(vo2())).toBe("1.0");
    expect(firstKey({ version: 2, steps: [time("steady", 2, 600)] })).toBe("0");
    expect(firstKey({ version: 2, steps: [] })).toBe("");
    expect(blockKeys(vo2())).toEqual(["0", "1.0", "1.1", "2"]);
  });
  it("una chiave che non c'e' piu' non rompe nulla", () => {
    expect(stepAt(vo2(), "7")).toBeNull();
    expect(stepAt(vo2(), "1.9")).toBeNull();
    expect(stepAt(vo2(), "")).toBeNull();
  });
});

describe("zona", () => {
  it("un tocco sceglie una zona sola, anche uscendo dallo Sweet Spot", () => {
    expect(withZone({ zone: 2 }, 4)).toEqual({ zone: 4 });
    expect(withZone(null, 4)).toEqual({ zone: 4 });
    expect(withZone(withSweetSpot(true), 2)).toEqual({ zone: 2 });
  });
  it("con un intervallo il tocco lo allarga o lo stringe", () => {
    expect(withZone({ zone: 2, zone_to: 3 }, 5)).toEqual({ zone: 2, zone_to: 5 });
    expect(withZone({ zone: 2, zone_to: 3 }, 1)).toEqual({ zone: 1, zone_to: 3 });
    expect(withZone({ zone: 1, zone_to: 5 }, 2)).toEqual({ zone: 2, zone_to: 5 });
    expect(withZone({ zone: 2, zone_to: 3 }, 2)).toEqual({ zone: 2, zone_to: 3 });
    expect(withZone({ zone: 2, zone_to: 3 }, 3)).toEqual({ zone: 2, zone_to: 3 });
  });
  it("l'intervallo resta dentro le zone dell'atleta", () => {
    expect(withRange({ zone: 5 }, true, 5)).toEqual({ zone: 4, zone_to: 5 });
    expect(withRange({ zone: 2, zone_to: 4 }, false, 7)).toEqual({ zone: 2 });
    expect(withSweetSpot(false)).toEqual({ zone: 3 });
  });
});

describe("durata", () => {
  it("un campo svuotato tiene l'unita' scelta", () => {
    const s = time("work", 5, 90);
    setValue(s, NaN, "s");
    expect(s.duration).toEqual({ type: "time", seconds: 0 });
    expect(shownUnit(s, "s")).toBe("s");
    expect(shownUnit(s, "km")).toBe("min");
  });
  it("gli scatti seguono la lunghezza e non scendono a zero", () => {
    const at = (seconds: number, dir: 1 | -1) => { const s = time("work", 3, seconds); bumpValue(s, dir, "min"); return valueIn(s, "min"); };
    expect(at(240, 1)).toBe(5);
    expect(at(1200, 1)).toBe(25);
    expect(at(1200, -1)).toBe(19);
    expect(at(1320, -1)).toBe(20);
    expect(at(60, -1)).toBe(1);
    const s = time("work", 5, 60);
    bumpValue(s, 1, "s");
    expect(valueIn(s, "s")).toBe(75);
  });
  it("da minuti a chilometri e ritorno il tempo resta circa quello", () => {
    const s = time("steady", 2, 1800);
    changeUnit(s, "km", "running", null);
    expect(s.duration.type).toBe("distance");
    changeUnit(s, "min", "running", null);
    expect(Math.abs(valueIn(s, "min") - 30)).toBeLessThanOrEqual(2);
  });
  it("la durata breve", () => {
    expect([30, 90, 240, 270, 3600].map((x) => shortLength(time("work", 5, x)))).toEqual(['30"', '90"', "4'", "4'30\"", "60'"]);
  });
});

describe("il nome segue la serie che cita", () => {
  const b = (count: number, seconds: number) => seriesOf({ kind: "repeat", count, steps: [time("work", 5, seconds)] });
  it("ripetizioni e durata insieme", () => {
    expect(followTitle("VO2max 5 × 4'", b(5, 240), b(6, 240))).toBe("VO2max 6 × 4'");
    expect(followTitle("VO2max 5 × 4'", b(5, 240), b(5, 270))).toBe("VO2max 5 × 4'30\"");
    expect(followTitle("5x4’ in salita", b(5, 240), b(4, 240))).toBe("4x4' in salita");
  });
  it("se cita altro resta com'e'", () => {
    expect(followTitle("Soglia 3 × 10'", b(5, 240), b(6, 240))).toBe("Soglia 3 × 10'");
    expect(followTitle("Medio", b(5, 240), b(6, 240))).toBe("Medio");
    expect(followTitle("VO2max 15 × 4'", b(5, 240), b(6, 240))).toBe("VO2max 15 × 4'");
    expect(followTitle("VO2max 5 × 4'", b(5, 240), b(5, 0))).toBe("VO2max 5 × 4'");
  });
});

describe("aggiungere, spostare, togliere", () => {
  it("dopo il defaticamento non si aggiunge nulla: il nuovo blocco va prima", () => {
    const s = vo2();
    expect(addBlock(s, "step", "2")).toBe("2");
    expect(s.steps.map((x) => (x.kind === "step" ? x.role : "repeat"))).toEqual(["warmup", "repeat", "steady", "cooldown"]);
    expect(addBlock(s, "repeat", "0")).toBe("1.0");
    expect(addBlock({ version: 2, steps: [] }, "step", "")).toBe("0");
  });
  it("il blocco scelto si segue", () => {
    const s = vo2();
    expect(moveBlock(s, "1.1", -1)).toBe("0.1");
    expect(moveBlock(s, "0.1", -1)).toBe("0.1");
    expect(duplicateBlock(s, "0.1")).toBe("1.1");
    (s.steps[1] as { count: number }).count = 2;
    expect((s.steps[0] as { count: number }).count).toBe(5);
    expect(removeBlock(s, "3")).toBe("2");
    expect(removeBlock({ version: 2, steps: [time("steady", 2, 60)] }, "0")).toBe("");
  });
  it("le parti di una ripetuta", () => {
    const s = vo2();
    expect(addPart(s, "1.0")).toBe("1.2");
    expect(movePart(s, "1.2", -1)).toBe("1.1");
    expect(removePart(s, "1.1")).toBe("1.1");
    expect(removePart(s, "1.1")).toBe("1.0");
    expect(removePart(s, "1.0")).toBe("1.0");
    expect(addPart(s, "0")).toBe("0");
  });

  it("numeri scritti a mano: virgola, minuti e secondi, migliaia", () => {
    expect(["4", "4,5", "1:30", "0:45"].map((t) => parseValue(t, "min"))).toEqual([4, 4.5, 1.5, 0.75]);
    expect(parseValue("1:30", "s")).toBe(90);
    expect(["1.200", "400"].map((t) => parseValue(t, "m"))).toEqual([1200, 400]);
    expect(parseValue("1.2", "km")).toBe(1.2);
    expect(["", ",", "abc", "1:99"].map((t) => parseValue(t, "min"))).toEqual([NaN, NaN, NaN, NaN]);
  });
});
