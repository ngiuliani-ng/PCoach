import { describe, expect, it } from "vitest";
import { byWeek, filterHistory, outcomeOptions, type HistoryItem } from "./historyWeeks";

const item = (id: string, date: string, group: string | null, more: Partial<HistoryItem> = {}): HistoryItem => ({
  id, date, week: "", discipline: "running", plan: "p1", status: group ? "approved" : "superseded", needsReview: false, sync: "synced", now: group ? { group: group as never, word: "" } : null, ...more
});
const items = [
  item("a", "2026-10-05", "done"), item("b", "2026-10-07", "done", { now: { group: "done", word: "più dura del previsto" }, discipline: "cycling" }), item("c", "2026-10-06", "missing", { plan: "p0" }),
  item("d", "2026-10-13", null), item("e", "2026-10-14", "unsent", { status: "draft", sync: "none" })
];
const none = { sport: null, outcome: null, plan: null };

describe("Storico (ADR 0093)", () => {
  it("annullate e sostituite si vedono, e si cercano", () => {
    expect(filterHistory(items, none)).toHaveLength(5);
    expect(filterHistory(items, { ...none, outcome: "chiuse" }).map((i) => i.id)).toEqual(["d"]);
  });

  it("i filtri si sommano", () => {
    expect(filterHistory(items, { sport: "running", outcome: "svolte", plan: "p1" }).map((i) => i.id)).toEqual(["a"]);
    expect(filterHistory(items, { ...none, outcome: "diverse" }).map((i) => i.id)).toEqual(["b"]);
    // Una bozza passata l'atleta non l'ha mai avuta, come dice la sua riga; e resta fra le bozze.
    expect([filterHistory(items, { ...none, outcome: "mai-inviate" }).length, filterHistory(items, { ...none, outcome: "bozze" }).length]).toEqual([1, 1]);
  });

  it("gli esiti rari ci sono solo se servono, con il conto giusto per gli altri filtri", () => {
    const keys = outcomeOptions(items, { ...none, sport: "cycling" });
    expect(keys.find((k) => k.key === "svolte")!.count).toBe(1);
    expect(keys.map((k) => k.key)).not.toContain("bozze");
    expect(keys.map((k) => k.key)).toContain("chiuse");
    expect(outcomeOptions(items, { ...none, sport: "cycling", outcome: "bozze" }).map((k) => k.key)).toContain("bozze");
  });

  it("una settimana per riga, dalla più recente, con i giorni in ordine", () => {
    expect(byWeek(items).map((w) => [w.week, w.items.map((i) => i.id).join("")])).toEqual([["2026-10-12", "de"], ["2026-10-05", "acb"]]);
  });
});
