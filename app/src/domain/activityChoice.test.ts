import { describe, expect, it } from "vitest";
import type { RawActivity } from "@shared/feedback/types.ts";
import { activityOptions, choiceTotals } from "./activityChoice";

const act = (id: string, local: string, type: string, minutes: number, extra: Partial<RawActivity> = {}): RawActivity =>
  ({ id, start_date_local: local, start_date: local + "Z", type, source: "GARMIN_CONNECT", moving_time: minutes * 60, ...extra });
const w = (id: string, extra = {}) => ({
  id, title: id, planned_date: "2026-10-20", discipline: "running", status: "approved",
  completed_at: null as string | null, completed_activity_id: null as string | null, completion_source: null as string | null, activity_choice: null, ...extra
});
const done = (activity: string) => ({ completed_at: "2026-10-20T18:00:00Z", completed_activity_id: activity, completion_source: "intervals" });

describe("elenco delle attività di una seduta (ADR 0066)", () => {
  it("mostra quelle del giorno nella disciplina, con le attuali spuntate", () => {
    const raw = [act("b", "2026-10-20T20:15:00", "Run", 55, { distance: 11680 }), act("a", "2026-10-20T20:04:00", "Run", 10), act("bici", "2026-10-20T08:00:00", "Ride", 60), act("ieri", "2026-10-19T08:00:00", "Run", 40)];
    const r = activityOptions(w("x", done("b")), [], raw);
    expect(r.options.map((o) => [o.id, o.time])).toEqual([["a", "20:04"], ["b", "20:15"]]);
    expect(r.selected).toEqual(["b"]);
    expect(choiceTotals(r.options, ["a", "b"])).toEqual({ minutes: 65, meters: 11680 });
  });

  it("tiene l'attività abbinata anche se è di un altro giorno, e segnala quella eliminata", () => {
    const raw = [act("domani", "2026-10-21T08:00:00", "Run", 40)];
    expect(activityOptions(w("x", done("domani")), [], raw)).toMatchObject({ selected: ["domani"], missing: 0 });
    expect(activityOptions(w("x", done("via")), [], raw)).toMatchObject({ options: [], selected: [], missing: 1 });
  });

  it("segnala le attività di un'altra seduta e quelle senza dati", () => {
    const raw = [act("a", "2026-10-20T08:00:00", "Run", 40), { id: "s", start_date_local: "2026-10-20T09:00:00", source: "STRAVA", _note: "non disponibile" }];
    const r = activityOptions(w("x"), [w("x"), w("Altra", done("a"))], raw);
    expect(r.options).toMatchObject([{ id: "a", usedBy: "Altra" }]);
    expect(r.unavailable).toBe(1);
  });
});
