import { describe, expect, it } from "vitest";
import type { OwnSession, OwnWeek } from "@shared/access/ownView.ts";
import { defaultZoneModels } from "@shared/workouts/zoneModels.ts";
import { inDays, longDay, mainValue, nextSessions, ownParts, ownWord, road, zoneWords } from "./ownSession";
import { zoneScalesOf } from "./zoneTargets";

const scales = zoneScalesOf({ cycling: { zone_system: "7-zone", thresholds_log: [{ date: "2026-01-01", ftp_watts: 275 }] }, running: { zone_system: "7-zone", thresholds_log: [{ date: "2026-01-01", threshold_pace_per_km: "4:05" }] } }, defaultZoneModels());
const step = (seconds: number, zone: number, role = "steady", cue?: string) => ({ kind: "step" as const, role: role as never, duration: { type: "time" as const, seconds }, target: { zone }, cue });
const session = (x: Partial<OwnSession> = {}): OwnSession => ({
  id: "a", slot: 0, planned_date: "2026-10-12", discipline: "cycling", title: "VO2max", notes_for_athlete: "", duration_min: null, primary_target: "power", done: null, said: null,
  structure: { version: 2, steps: [step(1200, 2, "warmup"), { kind: "repeat", count: 5, steps: [step(240, 5, "work", "Agile"), step(150, 1, "recovery")] }, step(3900, 2, "cooldown")] } as never, ...x
});

describe("una seduta come la legge l'atleta", () => {
  it("i passi in ordine, con durata, watt e parole", () => {
    const parts = ownParts(session(), scales);
    expect(parts.map((p) => p.times)).toEqual(["", "5 volte", ""]);
    expect(parts[1].steps[0]).toMatchObject({ long: { number: "4", unit: "min" }, value: { before: "", unit: "W" }, how: "Lavoro, molto forte. Agile", zone: 5 });
    expect(parts[1].steps[1]).toMatchObject({ long: { number: "2:30", unit: "min" }, value: { before: "fino a", unit: "W" } });
    expect(parts[2].steps[0].long).toEqual({ before: "", number: "1 h 05", unit: "" });
  });
  it("il passo al chilometro; senza soglia o con i battiti la zona", () => {
    const run = session({ discipline: "running", primary_target: "pace", structure: { version: 2, steps: [step(3600, 2)] } as never });
    expect(ownParts(run, scales)[0].steps[0].value).toMatchObject({ unit: "al km" });
    expect(ownParts(run, {})[0].steps[0].value).toEqual({ before: "", number: "Z2", unit: "" });
    expect(ownParts({ ...run, primary_target: "hr" }, scales)[0].steps[0].value).toEqual({ before: "", number: "Z2", unit: "dei battiti" });
  });
  it("nella riga il valore del lavoro, o le parole", () => {
    expect(mainValue(session(), scales)).toMatch(/^\d+–\d+ W$/);
    expect(mainValue(session(), {})).toBe("molto forte");
    expect(mainValue(session({ discipline: "strength", structure: null }), scales)).toBe("");
  });
  it("le zone hanno un nome", () => {
    expect([zoneWords({ zone: 1 }), zoneWords({ zone: 2, zone_to: 3 }), zoneWords({ zone: 3, zone_to: 4, sweet_spot: true }), zoneWords(null)]).toEqual(["molto piano", "da facile a medio", "fra medio e forte", ""]);
  });
});

it("giorni, e che cosa viene dopo", () => {
  const list = [session({ id: "x", planned_date: "2026-10-11" }), session(), session({ id: "b", planned_date: "2026-10-14" }), session({ id: "c", planned_date: "2026-10-14", slot: 1 })];
  expect(nextSessions(list, "2026-10-12").map((s) => s.id)).toEqual(["b", "c"]);
  expect([ownWord(list[0], "2026-10-12"), ownWord(list[1], "2026-10-12"), ownWord(session({ done: { minutes: 60, rpe: null, partial: true, mine: false } }), "2026-10-12")]).toEqual(["non arrivata", "", "in parte"]);
  expect([inDays("2026-10-12", "2026-10-12"), inDays("2026-10-13", "2026-10-12"), inDays("2026-11-28", "2026-10-12")]).toEqual(["oggi", "domani", "fra 47 giorni"]);
  expect(longDay("2026-10-13")).toBe("martedì 13 ottobre");
});

it("la strada: fasi in fila e gare al loro posto", () => {
  const weeks: OwnWeek[] = [["2026-09-28", "load"], ["2026-10-05", "load"], ["2026-10-12", "easy"], ["2026-10-19", "race"], ["2026-10-26", "load"], ["2026-11-02", null]].map(([week, phase]) => ({ week, phase }) as OwnWeek);
  const race = { name: "Olimpico", date: "2026-10-25", priority: "B", discipline: "triathlon", distance: null, goal: null };
  const out = road(weeks, [race], "2026-10-07");
  expect(out.map((x) => (x.kind === "phase" ? `${x.name} ${x.weeks.length}` : x.race.name))).toEqual(["Si costruisce 2", "Si recupera 1", "Olimpico", "Si costruisce 1", "Da preparare 1"]);
  expect(out[0]).toMatchObject({ now: true, past: false, from: "2026-09-28", to: "2026-10-11" });
});
