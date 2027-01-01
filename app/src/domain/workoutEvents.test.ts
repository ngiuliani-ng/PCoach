import { describe, expect, it } from "vitest";
import { eventDetail, eventLabel, eventNote } from "./workoutEvents";

const ev = (type: string, extra = {}) => ({ type, before: null, after: null, note: null, ...extra });
const text = (e: ReturnType<typeof ev>) => eventLabel(e) + eventDetail(e) + (eventNote(e) ? `. ${eventNote(e)}` : "");
const act = (minutes: number | null, ...activity_ids: string[]) => ({ activity_ids, minutes });

describe("cronologia della seduta", () => {
  it("scelta delle attività, con quelle di prima (ADR 0069)", () => {
    expect(text(ev("activities_chosen", { before: act(4, "a"), after: act(45, "b", "c") }))).toBe("Attività scelte dal coach: 2 attività, 45 min (prima 4 min)");
    expect(text(ev("activities_chosen", { after: act(40, "b") }))).toBe("Attività scelta dal coach: 40 min");
    expect(text(ev("activities_removed", { before: act(45, "b", "c") }))).toBe("Nessuna attività, scelta dal coach (prima 2 attività, 45 min)");
    expect(text(ev("activities_automatic", { before: act(45, "b", "c"), after: act(4, "a") }))).toBe("Tornata all'abbinamento automatico: 4 min (prima 2 attività, 45 min)");
    expect(text(ev("activities_automatic"))).toBe("Tornata all'abbinamento automatico");
    expect(text(ev("activities_corrected", { before: act(4, "a"), after: act(45, "b") }))).toBe("Attività corretta da PCoach: 45 min (prima 4 min)");
  });
  it("l'origine dell'esecuzione è nel nome, non come nota", () => {
    expect(text(ev("completed", { note: "intervals" }))).toBe("Svolta su Intervals.icu");
    expect(text(ev("completed", { note: "manual" }))).toBe("Segnata come svolta a mano");
    expect(text(ev("completed", { note: "athlete" }))).toBe("L'ha segnata svolta l'atleta");
  });
  it("modifiche del contenuto e note", () => {
    expect(text(ev("moved", { before: { planned_date: "2026-10-13", title: "A" }, after: { planned_date: "2026-10-14", title: "A" } }))).toMatch(/^Spostata: data dal 13 ott.* al 14 ott/);
    expect(text(ev("edited", { before: { title: "A", duration_min: 40 }, after: { title: "B", duration_min: 50 }, note: "Più lunga" }))).toBe("Modificata: nome, durata. Più lunga");
  });
});
