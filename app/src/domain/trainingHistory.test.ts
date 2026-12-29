import { describe, expect, it } from "vitest";
import type { RawActivity } from "@shared/feedback/types.ts";
import { activitiesFromIntervals, activitiesFromReviews, historyForPrompt, historyStart, trainingHistory } from "./trainingHistory";

const TODAY = "2026-12-29"; // martedi'
const act = (id: string, start: string, type: string, minutes: number, over: Partial<RawActivity> = {}): RawActivity =>
  ({ id, start_date_local: start, start_date: `${start}Z`, type, source: "GARMIN_CONNECT", moving_time: minutes * 60, ...over });
const wk = (planned_date: string, discipline: string, done = false, status = "approved") => ({ planned_date, discipline, status, completed_at: done ? `${planned_date}T10:00:00Z` : null });
const history = (raw: RawActivity[], workouts: ReturnType<typeof wk>[] = []) => trainingHistory("intervals", activitiesFromIntervals(raw, TODAY), workouts, TODAY);
const week = (h: ReturnType<typeof history>, start: string) => h!.weeks.find((w) => w.weekStart === start)!;

describe("storico di allenamento (ADR 0074)", () => {
  it("otto settimane concluse piu' quella in corso, con minuti, km, seduta piu' lunga e sedute svolte", () => {
    expect(historyStart(TODAY)).toBe("2026-11-02");
    const h = history([
      act("fuori", "2026-11-01T09:00:00", "Ride", 166),
      act("a", "2026-12-24T13:04:13", "Ride", 143, { distance: 66549 }), act("b", "2026-12-26T09:25:10", "Ride", 143, { distance: 67539 }), act("c", "2026-12-27T08:53:48", "Ride", 177, { distance: 80723 }),
      act("d", "2026-12-28T18:00:00", "Run", 40)
    ], [wk("2026-12-23", "running"), wk("2026-12-24", "cycling"), wk("2026-12-27", "cycling", true), wk("2026-12-26", "cycling", false, "draft"), wk("2026-12-30", "running")]);
    expect(h!.weeks).toHaveLength(9);
    expect(h!.weeks.at(-1)).toMatchObject({ weekStart: "2026-12-28", current: true, disciplines: { running: { minutes: 40, planned: 0 } } });
    expect(week(h, "2026-12-21").disciplines).toEqual({
      cycling: { minutes: 463, km: 214.8, longest: 177, planned: 2, done: 1 },
      running: { minutes: null, km: null, longest: null, planned: 1, done: 0 }
    });
  });

  it("una settimana senza attivita' e' mancante, mai zero; senza nessuna attivita' non c'e' uno storico", () => {
    const h = history([act("a", "2026-12-08T09:38:07", "Ride", 165), act("strava", "2026-12-16T09:00:00", "Ride", 0, { source: "STRAVA", _note: "non disponibile" })], [wk("2026-12-16", "cycling")]);
    expect(week(h, "2026-12-14")).toMatchObject({ missing: true, disciplines: { cycling: { minutes: null, planned: 1, done: 0 } } });
    const text = JSON.stringify(historyForPrompt(h));
    expect(text).toContain('{"settimana":"2026-12-14","dati":"mancanti","cycling":{"sedute_svolte":"0 su 1"}}');
    expect(text).not.toContain('"minuti":0');
    expect(history([], [wk("2026-12-16", "cycling")])).toBeNull();
    expect(historyForPrompt(null)).toBe("nessuno storico disponibile");
  });

  it("unisce le parti di una seduta sotto i 15 minuti di pausa, contando le soste; il resto sono sedute diverse", () => {
    const h = history([
      act("risc", "2026-12-08T18:00:00", "Run", 15), act("lavoro", "2026-12-08T18:20:00", "Run", 30, { elapsed_time: 45 * 60 }), act("def", "2026-12-08T19:15:00", "Run", 10),
      act("sera", "2026-12-08T21:00:00", "Run", 20), act("bici", "2026-12-08T18:16:00", "Ride", 50)
    ]);
    expect(week(h, "2026-12-07").disciplines.running).toMatchObject({ minutes: 75, longest: 55 });
    expect(week(h, "2026-12-07").disciplines.cycling).toMatchObject({ minutes: 50, longest: 50 });
  });

  it("scarta l'attivita' manuale solo se ripete quella del dispositivo: stesso giorno e disciplina, durata simile", () => {
    const h = history([
      act("garmin", "2026-12-08T18:00:00", "Run", 50), act("doppia", "2026-12-08T12:00:00", "Run", 60, { source: "MANUAL" }),
      act("altra", "2026-12-08T07:00:00", "Run", 20, { source: "MANUAL" }), act("palestra", "2026-12-08T12:00:00", "WeightTraining", 55, { source: "MANUAL" }), act("sola", "2026-12-10T12:00:00", "Run", 45, { source: "MANUAL" })
    ]);
    expect(week(h, "2026-12-07").disciplines.running!.minutes).toBe(50 + 20 + 45);
    expect(week(h, "2026-12-07").disciplines.strength!.minutes).toBe(55);
  });

  it("caso reale: dai feedback, quando Intervals.icu non risponde", () => {
    const a = (date: string, discipline: string, minutes: number, classification = "matched") => ({ date, discipline, minutes, classification, source: "GARMIN_CONNECT", start_local: `${date}T09:00:00`, meters: null });
    const reviews = [
      { input: { activities: [a("2026-12-24", "cycling", 143, "substitute"), a("2026-12-26", "cycling", 143, "extra"), a("2026-12-27", "cycling", 177)] } },
      { input: { activities: [] } },
      { input: { activities: [a("2026-12-08", "cycling", 165, "extra"), a("2026-12-10", "strength", 35), a("2026-12-11", "running", 50), a("2026-12-13", "cycling", 103), a("2026-12-13", "cycling", 103, "duplicate")] } },
      { input: { activities: [a("2026-12-06", "cycling", 158)] } },
      { input: {} }, { input: null }
    ];
    const h = trainingHistory("feedback", activitiesFromReviews(reviews, TODAY), [], TODAY)!;
    expect(h.weeks.slice(4, 8).map((w) => w.disciplines.cycling?.minutes ?? null)).toEqual([158, 268, null, 463]);
    expect(historyForPrompt(h)).toMatchObject({ fonte: "attività salvate con i feedback settimanali" });
  });
});
