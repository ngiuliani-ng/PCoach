import { describe, expect, it } from "vitest";
import { blankProfile } from "../constants";
import { isPastEvent, sortTargetEvents } from "./athlete";

describe("gare degli obiettivi", () => {
  it("in ordine di data, stabile; quelle senza una data valida in fondo, nell'ordine in cui sono", () => {
    const p = blankProfile();
    p.goals.target_events = [
      { name: "Senza data", date: "", discipline: "running", priority: "C" },
      { name: "Maratona", date: "2027-04-11", discipline: "running", priority: "A" },
      { name: "Data a metà", date: "0202-01-01x", discipline: "running", priority: "C" },
      { name: "Mezza", date: "2026-11-15", discipline: "running", priority: "B" },
      { name: "Diecimila", date: "2026-11-15", discipline: "running", priority: "C" },
      { name: "Cross", date: "2026-09-20", discipline: "running", priority: "C" }
    ];
    const events = p.goals.target_events;
    sortTargetEvents(p);
    expect(p.goals.target_events).toBe(events);
    expect(events.map((e) => e.name)).toEqual(["Cross", "Mezza", "Diecimila", "Maratona", "Senza data", "Data a metà"]);
  });

  it("passata se la data valida è prima di oggi", () => {
    const today = "2026-10-10";
    expect(isPastEvent({ date: "2026-10-09" }, today)).toBe(true);
    expect(isPastEvent({ date: today }, today)).toBe(false);
    expect(isPastEvent({ date: "" }, today)).toBe(false);
    expect(isPastEvent({}, today)).toBe(false);
  });
});
