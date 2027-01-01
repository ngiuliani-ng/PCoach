import { DEFAULT_MEASURES } from "@shared/workouts/measures.ts";
import { describe, expect, it } from "vitest";
import type { ExistingForRegen } from "./regeneration";
import { buildApplyPayload, changedAfterRequest, parseProposal, regenerationCandidates, regenerationDiff, workoutsAfterPeriod } from "./regeneration";
import type { PlanWithWeeks } from "./planWeeks";

describe("proposta di Claude", () => {
  const raw = {
    plan_name: "Ripresa",
    weeks: [{ week_start: "2026-10-14", label: "Ripresa", is_deload: false }],
    workouts: [
      { date: "2026-10-13", discipline: "running", title: "Prima della data", steps: [] },
      { date: "2026-10-14", discipline: "running", title: "Corsa facile", objective: "Riattivare", steps: [{ kind: "step", role: "steady", duration_sec: 2100, zone: "Z2" }] },
      { date: "2026-10-15", discipline: "cycling", title: "Ripetute", steps: [
        { kind: "repeat", count: 4, label: "Serie", steps: [{ kind: "step", role: "work", duration_sec: 240, zone: "Z5" }, { kind: "step", role: "recovery", duration_sec: 240, zone: "Z1" }] }
      ] },
      { date: "2026-10-16", discipline: "strength", title: "Stabilità", duration_min: 40 },
      { date: "2026-10-30", discipline: "running", title: "Oltre la fine" },
      { date: "2026-10-17", discipline: "yoga", title: "Disciplina non gestita" }
    ]
  };

  it("tiene solo il periodo richiesto, in bozza, con la metrica per disciplina", () => {
    const p = parseProposal(raw, { fromDate: "2026-10-14", weeks: 2, measures: { cycling: "hr", running: "pace" } });
    if ("error" in p) throw new Error(p.error);
    expect(p.workouts.map((w) => w.title)).toEqual(["Corsa facile", "Ripetute", "Stabilità"]);
    expect(p.workouts.every((w) => w.status === "draft")).toBe(true);
    expect(p.workouts[1].primary_target).toBe("hr");
    expect(p.workouts[1].structure?.steps[0]).toMatchObject({ kind: "repeat", count: 4 });
    expect(p.workouts[2]).toMatchObject({ structure: null, duration_min: 40 });
    expect(p.weeksMeta[0].week_start).toBe("2026-10-12");
    expect(p.warnings).toHaveLength(2);
  });

  it("segna da verificare le sedute con zone oltre il sistema dell'atleta (D-UX-3)", () => {
    const p = parseProposal(raw, { fromDate: "2026-10-14", weeks: 2, measures: { cycling: "hr", running: "pace" }, zoneLimits: { running: 7, cycling: 3, swimming: 7 } });
    if ("error" in p) throw new Error(p.error);
    expect(p.workouts[0].needs_review).toBeNull();
    expect(p.workouts[1].needs_review).toBe("Usa la zona Z5, oltre le 3 zone impostate per la bici.");
    expect(p.warnings.some((w) => w.includes("zone oltre il sistema"))).toBe(true);
  });

  it("rifiuta una risposta senza elenco di sedute", () => {
    expect(parseProposal({ weeks: [] }, { fromDate: "2026-10-14", weeks: 1, measures: DEFAULT_MEASURES })).toHaveProperty("error");
  });
});

describe("rigenerazione da una data", () => {
  const ex = (id: string, date: string, over: Partial<ExistingForRegen> = {}): ExistingForRegen => ({
    id, planned_date: date, slot: 0, status: "approved", revision: 1, discipline: "running", title: id, locked: false, completed_at: null, ...over
  });
  const existing = [
    ex("passata", "2026-10-10"),
    ex("svolta", "2026-10-12", { completed_at: "2026-10-12T07:00:00Z" }),
    ex("bloccata", "2026-10-13", { locked: true }),
    ex("da-sostituire", "2026-10-14", { discipline: "cycling" }),
    ex("da-togliere", "2026-10-16"),
    ex("annullata", "2026-10-15", { status: "cancelled" })
  ];
  const proposal = parseProposal({
    workouts: [
      { date: "2026-10-12", discipline: "cycling", title: "Nuova del 12", steps: [{ kind: "step", duration_sec: 1800, zone: "Z2" }] },
      { date: "2026-10-14", discipline: "cycling", title: "Nuova del 14", steps: [{ kind: "step", duration_sec: 1800, zone: "Z2" }] },
      { date: "2026-10-15", discipline: "running", title: "Nuova del 15", steps: [{ kind: "step", duration_sec: 1800, zone: "Z2" }] }
    ]
  }, { fromDate: "2026-10-12", weeks: 1, measures: DEFAULT_MEASURES });
  if ("error" in proposal) throw new Error(proposal.error);

  it("non tocca nulla prima della data e ignora le sedute non attive", () => {
    expect(regenerationCandidates(existing, "2026-10-12", 1).map((w) => w.id)).toEqual(["svolta", "bloccata", "da-sostituire", "da-togliere"]);
  });

  it("mantiene svolte e scelte del coach, sostituisce, aggiunge e toglie il resto", () => {
    const cands = regenerationCandidates(existing, "2026-10-12", 1);
    const diff = regenerationDiff(cands, new Set(["bloccata"]), proposal.workouts);
    const count = (kind: string) => diff.flatMap((d) => d.items).filter((i) => i.kind === kind).length;
    expect(["keep", "replace", "add", "remove"].map(count)).toEqual([2, 1, 2, 1]);
    const day14 = diff.find((d) => d.date === "2026-10-14")!;
    expect(day14.items[0]).toMatchObject({ kind: "replace", old: { id: "da-sostituire" } });
  });

  it("la svolta resta anche se il coach non la seleziona", () => {
    const cands = regenerationCandidates(existing, "2026-10-12", 1);
    const diff = regenerationDiff(cands, new Set(), proposal.workouts);
    expect(diff.flatMap((d) => d.items).filter((i) => i.kind === "keep").map((i) => (i as { old: { id: string } }).old.id)).toEqual(["svolta"]);
  });

  it("costruisce il payload transazionale senza slot duplicati", () => {
    const cands = regenerationCandidates(existing, "2026-10-12", 1);
    const diff = regenerationDiff(cands, new Set(["bloccata"]), proposal.workouts);
    const payload = buildApplyPayload({ generationId: "g1", athleteId: "A1", fromDate: "2026-10-12", weeks: 1, proposal, diff, after: [], plans: [] });
    expect(payload.keep.map((k) => k.id).sort()).toEqual(["bloccata", "svolta"]);
    expect(payload.supersede.map((k) => k.id).sort()).toEqual(["da-sostituire", "da-togliere"]);
    const day12 = payload.insert.find((i) => i.planned_date === "2026-10-12")!;
    expect(day12.slot).toBe(1); // lo slot 0 e' della seduta svolta mantenuta
    expect(payload.insert.find((i) => i.planned_date === "2026-10-14")).toMatchObject({ slot: 0, replaces: "da-sostituire" });
    expect(payload.plan).toMatchObject({ start_date: "2026-10-12", end_date: "2026-10-18" });
  });

  it("le sedute dopo il periodo restano, con le loro settimane e la fine del piano (ADR 0073)", () => {
    const all = [...existing, ex("dopo", "2026-10-20", { revision: 3 }), ex("dopo-annullata", "2026-10-21", { status: "cancelled" })];
    const week = (week_start: string, label: string, cycle_week: number) => ({ week_start, label, is_deload: false, cycle_week });
    const plans: PlanWithWeeks[] = [{ status: "active", start_date: "2026-10-05", end_date: "2026-11-01", created_at: "2026-10-01T10:00:00Z",
      weeks_meta: [week("2026-10-05", "Prima", 1), week("2026-10-12", "Rifatta", 2), week("2026-10-19", "Dopo", 3), week("2026-10-26", "Ultima", 4)] }];
    const cands = regenerationCandidates(all, "2026-10-12", 1);
    const after = workoutsAfterPeriod(all, "2026-10-12", 1);
    expect(cands.map((w) => w.id)).not.toContain("dopo");
    expect(after.map((w) => w.id)).toEqual(["dopo"]);
    const diff = regenerationDiff(cands, new Set(), proposal.workouts);
    const withWeek = { ...proposal, weeksMeta: [week("2026-10-12", "Nuova", 1)] };
    const payload = buildApplyPayload({ generationId: "g1", athleteId: "A1", fromDate: "2026-10-12", weeks: 1, proposal: withWeek, diff, after, plans });
    expect(payload.keep).toContainEqual({ id: "dopo", revision: 3 });
    expect(payload.supersede.map((k) => k.id)).not.toContain("dopo");
    expect(payload.plan.end_date).toBe("2026-11-01");
    expect(payload.plan.weeks_meta.map((m) => m.label)).toEqual(["Nuova", "Dopo", "Ultima"]);
    // Ogni seduta attiva dalla data in poi e' classificata, come chiede la funzione SQL.
    const active = all.filter((w) => w.status === "approved" && w.planned_date >= "2026-10-12").map((w) => w.id).sort();
    expect([...payload.keep, ...payload.supersede].map((k) => k.id).sort()).toEqual(active);
    // Senza sedute dopo il periodo il piano finisce con il periodo.
    expect(buildApplyPayload({ generationId: "g1", athleteId: "A1", fromDate: "2026-10-12", weeks: 1, proposal: withWeek, diff, after: [], plans }).plan).toMatchObject({ end_date: "2026-10-18", weeks_meta: [{ label: "Nuova" }] });
  });

  it("riprendendo una proposta riconosce le sedute bloccate, aggiunte o spostate dopo la richiesta (ADR 0073)", () => {
    const list = ["bloccata", "sbloccata", "aggiunta", "ripristinata", "spostata", "spostata-e-corretta", "corretta", "ferma"].map((id) => ex(id, "2026-10-14", { locked: id === "bloccata" }));
    const change = (workout_id: string, type: string, from = "2026-10-14", to = "2026-10-14") => ({ workout_id, type, before: { planned_date: from }, after: { planned_date: to } });
    const changes = [
      change("bloccata", "locked"), change("sbloccata", "locked"), change("aggiunta", "created"), change("ripristinata", "restored"),
      change("spostata", "moved", "2026-10-13"), change("spostata-e-corretta", "edited", "2026-10-13"), change("corretta", "edited")
    ];
    expect(changedAfterRequest(list, changes).map((w) => w.id)).toEqual(["bloccata", "aggiunta", "ripristinata", "spostata", "spostata-e-corretta"]);
  });
});
