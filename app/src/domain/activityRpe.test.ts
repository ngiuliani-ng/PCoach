// RPE aggiunto a un'attivita' di Intervals.icu che non ce l'ha (ADR 0086).
import { describe, expect, it } from "vitest";
import { icuUrl, isRpe, readRpe, rpeDecision } from "@shared/workouts/activityRpe.ts";
import { lacksRpe } from "./workoutState";

describe("RPE di un'attivita' riconosciuta", () => {
  it("un'attivita' esistente non sta sotto l'atleta: quell'indirizzo risponde sempre 404", () => {
    expect(icuUrl("/activity/i123")).toBe("https://intervals.icu/api/v1/activity/i123");
    expect(icuUrl("/activities/manual")).toBe("https://intervals.icu/api/v1/athlete/0/activities/manual");
    expect(icuUrl("/events/5")).toBe("https://intervals.icu/api/v1/athlete/0/events/5");
  });

  it("si scrive solo dove manca; quello dell'atleta resta; le attivita' di Strava non si toccano", () => {
    expect(rpeDecision({ id: "i1", source: "GARMIN_CONNECT", icu_rpe: null })).toEqual({ kind: "write" });
    expect(rpeDecision({ id: "i1", source: "GARMIN_CONNECT", icu_rpe: 0 })).toEqual({ kind: "write" });
    expect(rpeDecision({ id: "i1", icu_rpe: 6 })).toEqual({ kind: "kept", rpe: 6 });
    expect(rpeDecision({ id: "1", source: "STRAVA" })).toEqual({ kind: "locked" });
    expect(rpeDecision({ id: "1", _note: "STRAVA activities are not available via the API" })).toEqual({ kind: "locked" });
    expect(rpeDecision({})).toEqual({ kind: "locked" });
    expect(rpeDecision(null)).toEqual({ kind: "locked" });
  });

  it("da 1 a 10, senza decimali", () => {
    expect([1, 10].every(isRpe)).toBe(true);
    expect([0, 11, 4.5, "5", null].some(isRpe)).toBe(false);
  });

  it("uno 0 e' un voto mancante: su Garmin il cursore parte da li' (ADR 0087)", () => {
    expect([0, null, undefined, "5", NaN].map(readRpe)).toEqual([null, null, null, null, null]);
    expect([1, 10].map(readRpe)).toEqual([1, 10]);
  });

  it("si puo' aggiungere solo a una seduta riconosciuta da Intervals.icu e senza RPE", () => {
    const w = { completed_at: "2026-10-07T18:00:00Z", completion_source: "intervals", completed_activity_id: "i1", activity_rpe: null };
    expect(lacksRpe(w)).toBe(true);
    expect(lacksRpe({ ...w, activity_rpe: 3 })).toBe(false);
    expect(lacksRpe({ ...w, completion_source: "manual" })).toBe(false);
    expect(lacksRpe({ ...w, completed_at: null })).toBe(false);
    expect(lacksRpe(null)).toBe(false);
  });
});
