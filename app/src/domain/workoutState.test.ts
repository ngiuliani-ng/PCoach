import { describe, expect, it } from "vitest";
import { MINI_BAR_MIN_SECONDS, miniBarScaleSeconds, STATE_LABELS, versionLabel } from "./workoutState";

describe("glossario degli stati (D-03)", () => {
  it("un nome per concetto, senza parole con la stessa radice su assi diversi", () => {
    const labels = [...Object.values(STATE_LABELS), versionLabel(1)];
    expect(new Set(labels).size).toBe(labels.length);
    for (const stem of ["revision", "rived"]) expect(labels.filter((l) => l.toLowerCase().includes(stem))).toEqual([]);
    expect(labels.filter((l) => l.toLowerCase().includes("verific"))).toHaveLength(1);
  });
});

describe("scala della barra mini (ADR 0055)", () => {
  const step = (seconds: number) => ({ kind: "step" as const, role: "steady" as const, duration: { type: "time" as const, seconds }, target: { zone: 2 } });
  const run = (minutes: number) => ({ discipline: "running" as const, duration_min: null, structure: { version: 2 as const, steps: [step(minutes * 60)] } });

  it("la seduta più lunga della lista è il riferimento", () => {
    expect(miniBarScaleSeconds([run(45), run(65), run(45)])).toBe(65 * 60);
  });

  it("almeno 60 minuti, così una lista di sedute brevi non riempie la barra", () => {
    expect(miniBarScaleSeconds([run(30), run(20)])).toBe(MINI_BAR_MIN_SECONDS);
    expect(miniBarScaleSeconds([])).toBe(MINI_BAR_MIN_SECONDS);
  });

  it("le sedute senza struttura (palestra) non hanno la barra e non contano", () => {
    expect(miniBarScaleSeconds([run(45), { discipline: "strength", duration_min: 120, structure: null }])).toBe(MINI_BAR_MIN_SECONDS);
  });
});
