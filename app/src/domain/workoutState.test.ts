import { describe, expect, it } from "vitest";
import { execBadgeText, execState, executionTally, tallyDetail, MINI_BAR_MIN_SECONDS, miniBarScaleSeconds, STATE_LABELS, versionLabel } from "./workoutState";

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

describe("esito delle sedute nelle righe (ADR 0056)", () => {
  const today = "2026-10-10";
  const w = (over: Record<string, unknown> = {}) => ({ status: "approved", planned_date: "2026-10-07", completed_at: null as string | null, ...over });
  const done = (over: Record<string, unknown> = {}) => w({ completed_at: "2026-10-07T18:00:00Z", ...over });

  it("svolta, con i minuti svolti su quelli previsti", () => {
    expect(execBadgeText(done({ activity_minutes: 42 }), today, 49 * 60)).toBe("Svolta 42/49 min");
    expect(execBadgeText(done({ activity_minutes: 20, completion_outcome: "partial" }), today, 49 * 60)).toBe("Svolta in parte 20/49 min");
    expect(execBadgeText(done({ activity_minutes: 92 }), today, 100 * 60)).toBe("Svolta 1 h 32/1 h 40");
    expect(execBadgeText(done({ activity_minutes: 45 }), today, 65 * 60)).toBe("Svolta 45 min/1 h 05");
  });

  it("segnata a mano (senza minuti), nel pannello, o senza durata prevista", () => {
    expect(execBadgeText(done({ completion_source: "manual" }), today, 45 * 60)).toBe("Svolta");
    expect(execBadgeText(done({ activity_minutes: 42 }), today)).toBe("Svolta");
    expect(execBadgeText(done({ activity_minutes: 42 }), today, 0)).toBe("Svolta 42 min");
  });

  it("non registrata se la data è passata; nessun esito oggi, nel futuro o se annullata", () => {
    expect(execBadgeText(w(), today, 2700)).toBe("Non registrata");
    expect(execBadgeText(w({ planned_date: today }), today, 2700)).toBeNull();
    expect(execBadgeText(w({ planned_date: "2026-10-12" }), today, 2700)).toBeNull();
    expect(execBadgeText(w({ status: "cancelled" }), today, 2700)).toBeNull();
  });

  it("svolte, in parte e senza attività contate a parte; oggi non è una mancanza, futuro e annullate non contano (ADR 0088)", () => {
    const list = [done(), done({ planned_date: today }), done({ completion_outcome: "partial" }), done({ completion_outcome: "short" }), w(), w({ planned_date: today }), w({ planned_date: "2026-10-12" }), w({ status: "cancelled" })];
    const t = executionTally(list, today);
    expect(t).toEqual({ done: 2, partial: 2, missing: 1, due: 5, today: 1, unsent: 0 });
    expect(tallyDetail(t)).toBe("2 in parte, 1 senza attività, oggi: 1 in programma");
    expect(tallyDetail(executionTally([done()], today))).toBe("");
    // Una bozza passata non è mai arrivata all'atleta: non è una seduta mancata.
    expect(executionTally([done(), w({ status: "draft" })], today)).toMatchObject({ done: 1, missing: 0, due: 1 });
    expect(executionTally([], today)).toEqual({ done: 0, partial: 0, missing: 0, due: 0, today: 0, unsent: 0 });
  });
  it("mai inviata: fuori dal totale, ma detta (ADR 0090)", () => {
    const t = executionTally([done(), w({ id: "mai" }), w({ id: "saltata" })], today, (x) => (x as { id?: string }).id === "mai");
    expect(t).toMatchObject({ done: 1, missing: 1, due: 2, unsent: 1 });
    expect(tallyDetail(t)).toBe("1 senza attività, 1 mai inviata");
    expect(execBadgeText(w(), today, undefined, true)).toBe("Mai inviata");
    expect(execBadgeText(w(), today)).toBe("Non registrata");
    // Una seduta svolta resta svolta.
    expect(execState(done(), today, true)).toBe("done");
  });
});
