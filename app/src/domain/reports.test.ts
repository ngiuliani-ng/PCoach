import { describe, expect, it } from "vitest";
import { asksBetter, closedByGood, countsAsDone, isOpen, isSoon, lowStreak, readReport, readSaid, type MoodDay, type OpenSession, type Report, type SessionSaid } from "@shared/access/reports.ts";

const TODAY = "2027-01-10";
const report = (x: Partial<Report> = {}): Report => ({
  id: "1", reason: "cannot", from_day: TODAY, to_day: TODAY, discipline: null, workout_ids: [], can_train: null, words: null, from_mood: false, state: "open", ...x
});
const moods = (...list: [string, MoodDay["mood"]][]): MoodDay[] => list.map(([day, mood]) => ({ day: `2027-01-${day}`, mood }));
const only = (day: string): Partial<Report> => ({ from_day: day, to_day: day });

describe("quanto vale una segnalazione", () => {
  it("scade dopo l'ultimo giorno", () => {
    expect(isOpen(report(), TODAY)).toBe(true);
    expect(isOpen(report({ from_day: "2027-01-08", to_day: "2027-01-09" }), TODAY)).toBe(false);
  });
  it("malattia e dolore restano finché il coach risponde o l'atleta dice «Bene»", () => {
    const ill = report({ reason: "ill", ...only("2027-01-05") });
    expect(isOpen(ill, TODAY)).toBe(true);
    expect(isOpen({ ...ill, state: "answered" }, TODAY)).toBe(false);
    expect(closedByGood([ill, report({ id: "2" }), report({ id: "3", reason: "pain" })], TODAY)).toEqual([ill]);
  });
  it("viene prima quella di oggi o domani", () => {
    expect(isSoon(report({ from_day: "2027-01-11", to_day: "2027-01-12" }), TODAY)).toBe(true);
    expect(isSoon(report(only("2027-01-12")), TODAY)).toBe(false);
  });
});

describe("come sta", () => {
  it("«Va meglio?» il giorno dopo «Male» e con una malattia o un dolore aperti", () => {
    expect(asksBetter(moods(["09", "bad"]), [], TODAY)).toBe(true);
    expect(asksBetter(moods(["08", "bad"]), [], TODAY)).toBe(false);
    expect(asksBetter([], [report({ reason: "pain", ...only("2027-01-07") })], TODAY)).toBe(true);
  });
  it("conta i giorni di fila da tre in su; un giorno senza risposta li interrompe", () => {
    expect(lowStreak(moods(["08", "so_so"], ["09", "bad"], ["10", "so_so"]), TODAY)).toBe(3);
    expect(lowStreak(moods(["07", "so_so"], ["08", "so_so"], ["09", "so_so"]), TODAY)).toBe(3);
    expect(lowStreak(moods(["07", "so_so"], ["09", "so_so"], ["10", "so_so"]), TODAY)).toBe(0);
    expect(lowStreak(moods(["07", "so_so"], ["08", "so_so"], ["09", "so_so"], ["10", "good"]), TODAY)).toBe(0);
  });
});

describe("readReport", () => {
  const sessions: OpenSession[] = [
    { id: "a", planned_date: TODAY, discipline: "running", done: null }, { id: "b", planned_date: TODAY, discipline: "cycling", done: null },
    { id: "c", planned_date: TODAY, discipline: "running", done: {} }, { id: "d", planned_date: "2027-01-12", discipline: "running", done: null }
  ];
  const read = (body: Record<string, unknown>) => readReport(body, sessions, TODAY);
  const value = (body: Record<string, unknown>) => { const r = read(body); return r.ok ? r.value : null; };
  it("trova da sola le sedute ancora da fare di quei giorni", () => {
    expect(value({ reason: "cannot", from_day: TODAY })?.workout_ids).toEqual(["a", "b"]);
    expect(value({ reason: "cannot", from_day: TODAY, to_day: "2027-01-12", discipline: "running" })?.workout_ids).toEqual(["a", "d"]);
    expect(value({ reason: "cannot", from_day: TODAY, discipline: "rowing" })).toMatchObject({ discipline: null, workout_ids: ["a", "b"] });
  });
  it("«Male» vale oggi, e le parole si accorciano", () => {
    const ill = value({ reason: "ill", from_mood: true, can_train: false, from_day: "2027-03-01", words: `  due \n parole ${"x".repeat(300)}` });
    expect(ill).toMatchObject({ ...only(TODAY), can_train: false, from_mood: true });
    expect(ill?.words).toHaveLength(200);
    expect(ill?.words?.startsWith("due parole")).toBe(true);
  });
  it("le poche energie valgono un giorno solo", () => expect(value({ reason: "low_energy", from_day: TODAY, to_day: "2027-01-12" })?.to_day).toBe(TODAY));
  it.each([
    [{}], [{ reason: "x" }], [{ reason: "ill", from_day: TODAY }], [{ reason: "ill", from_mood: true }], [{ reason: "cannot", from_mood: true, can_train: true }],
    [{ reason: "cannot", from_day: "2027-01-09" }], [{ reason: "cannot", from_day: TODAY, to_day: "2027-01-09" }], [{ reason: "cannot", from_day: "2027-02-31" }],
    [{ reason: "cannot", from_day: TODAY, to_day: "2027-06-01" }]
  ])("rifiuta %j", (body) => expect(read(body).ok).toBe(false));
});

describe("readSaid", () => {
  const read = (body: Record<string, unknown>, recorded = false, day = TODAY) => readSaid(body, { planned_date: day }, recorded, TODAY);
  const said = (...a: Parameters<typeof read>): SessionSaid => { const r = read(...a); if (!r.ok) throw new Error(r.error); return r.value; };
  it("«L'ho fatta» basta con durata e sforzo", () => {
    expect(countsAsDone(said({ said: "done", minutes: 45, rpe: 6 }))).toBe(true);
    expect(countsAsDone(said({ said: "done" }))).toBe(false);
    expect(countsAsDone(said({ said: "not_done", minutes: 45, rpe: 6 }))).toBe(false);
  });
  it("con l'attività si dice solo lo sforzo", () => {
    expect(said({ said: "done", rpe: 7, minutes: 45 }, true).minutes).toBeNull();
    expect(read({ said: "done" }, true).ok).toBe(false);
    expect(read({ said: "not_done" }, true).ok).toBe(false);
  });
  it.each([[{ rpe: 0 }], [{ rpe: 11 }], [{ rpe: 6.5 }], [{ rpe: "6" }], [{ minutes: 4 }], [{ minutes: 901 }], [{ minutes: 30.5 }]])("rifiuta %j", (x) => expect(read({ said: "done", ...x }).ok).toBe(false));
  it("non di una seduta che deve arrivare", () => expect(read({ said: "done" }, false, "2027-01-11").ok).toBe(false));
});
