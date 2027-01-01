import { DEFAULT_MEASURES } from "@shared/workouts/measures.ts";
import { describe, expect, it } from "vitest";
import { DEFAULT_LOAD_RULES as RULES } from "./loadRules";
import { noEdits, hasEdits, stayIds, stepMinutes, withEdit, type ProposalEdits } from "./proposalEdit";
import { planWeeks, type RaceEvent } from "./planWeeks";
import { findItem, keptWith, leftBehind, noteText, planCounts, planView, qualityWords, readingOrder, toCheck, updatesView, wasPhase, wasText, type OldSession } from "./planView";
import { parseProposal, regenerationDiff } from "./regeneration";
import { sessionMinutes } from "./sessionMinutes";

// Due settimane dal 19 ottobre: Claude scrive quattro sedute, in piano ce ne sono tre.
const s = (min: number, zone: number, role = "steady") => ({ kind: "step", role, duration_sec: min * 60, zone: `Z${zone}` });
const RAW = {
  workouts: [
    { date: "2026-10-26", day: "lunedi", discipline: "running", title: "Corsa facile", steps: [s(50, 2)] },
    { date: "2026-10-20", day: "martedi", discipline: "cycling", title: "VO2max 3 × 4'", notes: "Sciolto", steps: [s(20, 2, "warmup"), { kind: "repeat", count: 3, steps: [s(4, 5, "work"), s(4, 1, "recovery")] }, s(10, 1, "cooldown")] },
    { date: "2026-10-21", day: "mercoledi", discipline: "running", title: "Medio", steps: [s(40, 3)] },
    { date: "2026-10-22", day: "giovedi", discipline: "running", title: "Corsa facile", steps: [s(45, 2)] }
  ]
};
const old = (id: string, date: string, over: Partial<OldSession> = {}): OldSession & { revision: number; locked: boolean } => ({
  id, planned_date: date, slot: 0, status: "approved", revision: 1, locked: false, completed_at: null, discipline: "running", title: id, objective: "", notes_for_athlete: "", duration_min: null,
  structure: { version: 2, steps: [{ kind: "step", role: "steady", duration: { type: "time", seconds: 3000 }, target: { zone: 2 } }] }, primary_target: "pace", ...over
} as never);
const PLAN = [old("corsa di martedì", "2026-10-20"), old("lungo", "2026-10-25"), old("corsa di lunedì", "2026-10-26", { title: "Corsa facile" })];
const RACE: RaceEvent = { date: "2026-10-22", name: "Dieci km", priority: "B" } as RaceEvent;

function read(edits: ProposalEdits = noEdits(), races: RaceEvent[] = []) {
  const proposal = parseProposal(RAW, { fromDate: "2026-10-19", weeks: 2, measures: DEFAULT_MEASURES, edits: { list: edits, rules: RULES } });
  if ("error" in proposal) throw new Error(proposal.error);
  const diff = regenerationDiff(PLAN as never, keptWith([], edits), proposal.workouts);
  const weeks = planView({ weeks: planWeeks("2026-10-19", 2, null), candidates: PLAN, notes: [{ week: "2026-10-19", text: "Settimana del 19 ott: una seduta in meno." }], races, diff, proposal, edits });
  return { proposal, weeks, rows: weeks.flatMap((w) => w.items).map((i) => `${i.key} ${i.date.slice(8)} ${i.kind}`) };
}

describe("avviso dentro la sua settimana", () => {
  it("non ripete quale settimana è, anche l'8 e l'11", () => {
    expect(noteText("Settimana del 19 ott: una seduta in meno.")).toBe("Una seduta in meno.");
    expect(noteText("Settimana dell'11 gen, corsa: 160' invece di 200'.")).toBe("Corsa: 160' invece di 200'.");
    expect(noteText("Settimana dell'8/2 (scarico): volume +10%.")).toBe("Volume +10%.");
  });
});

describe("ritocchi alla proposta (ADR 0094)", () => {
  it("una seduta si riconosce dal suo posto nella risposta, anche dopo l'ordinamento", () => {
    expect(read().rows).toEqual(["n1 20 replace", "n2 21 add", "n3 22 add", "olungo 25 remove", "n0 26 replace"]);
  });

  it("giorno, durata e nota cambiano solo quella seduta; «com'era» toglie il ritocco", () => {
    let e = withEdit(noEdits(), 1, { date: "2026-10-23", minutes: 59, notes: "Piano" });
    const { proposal } = read(e);
    const w = proposal.workouts.find((x) => x.title.startsWith("VO2max"))!;
    expect([w.planned_date, w.notes_for_athlete, sessionMinutes(w)]).toEqual(["2026-10-23", "Piano", 59]);
    expect(proposal.written.get(1)!.planned_date).toBe("2026-10-20");
    expect(proposal.workouts.map((x) => x.title).sort()).toEqual(["Corsa facile", "Corsa facile", "Medio", "VO2max 3 × 4'"]);
    e = withEdit(e, 1, { date: undefined, minutes: undefined, notes: undefined });
    expect(e).toEqual(noEdits());
    expect(hasEdits(e)).toBe(false);
  });

  it("− e + contano da com'è scritta: tornando lì il ritocco sparisce", () => {
    const w = read().proposal.written.get(3)!;
    const up = stepMinutes(w, undefined, 1, RULES)!;
    expect(up.minutes).toBe(50);
    expect(stepMinutes(w, up.minutes, -1, RULES)).toEqual({ minutes: undefined });
    expect(stepMinutes({ ...w, discipline: "strength", structure: null, duration_min: 45 }, undefined, -1, RULES)).toEqual({ minutes: 40 });
  });

  it("«Tieni quella di ora»: la seduta in piano resta e quella di Claude si può rimettere", () => {
    const e = withEdit(noEdits(), 1, { out: "corsa di martedì" });
    const { weeks, rows } = read(e);
    expect(rows).toContain("ocorsa di martedì 20 keep");
    const row = findItem(weeks, "n1")!;
    expect([row.key, row.index, row.aside?.title]).toEqual(["ocorsa di martedì", 1, "VO2max 3 × 4'"]);
    expect(stayIds(e)).toEqual(["corsa di martedì"]);
    // Rimessa, la riga torna quella di prima anche con l'indirizzo di mezzo.
    expect(findItem(read().weeks, "ocorsa di martedì")!.key).toBe("n1");
  });

  it("una seduta nuova esclusa resta in elenco e non conta; una tolta si può tenere", () => {
    const e = { ...withEdit(noEdits(), 2, { out: "" }), stay: ["lungo"] };
    const { weeks, rows, proposal } = read(e);
    expect(rows).toEqual(["n1 20 replace", "n2 21 out", "n3 22 add", "olungo 25 keep", "n0 26 replace"]);
    expect(proposal.workouts).toHaveLength(3);
    expect(findItem(weeks, "olungo")!.stayed).toBe(true);
    expect(planCounts(weeks)).toEqual({ total: 4, added: 1, changed: 2, removed: 0, kept: 1, held: 0 });
  });
});

describe("la proposta, settimana per settimana (ADR 0094)", () => {
  it("minuti prima e dopo, qualità a parole, avvisi senza ripetere la settimana", () => {
    const [first, second] = read().weeks;
    expect([first.before, first.after, second.before, second.after]).toEqual([100, 139, 50, 50]);
    expect(qualityWords(first).map((q) => `${q.day} ${q.title}`)).toEqual(["mar VO2max 3 × 4'", "mer Medio"]);
    expect(first.notes).toEqual(["Una seduta in meno."]);
    expect(noteText("Bici: fermata a 2 h.")).toBe("Bici: fermata a 2 h.");
  });

  it("da guardare: le settimane con un avviso e le sedute in un giorno di gara", () => {
    const { weeks } = read(noEdits(), [RACE]);
    expect(toCheck(weeks)).toEqual(["w2026-10-19", "n3"]);
    expect(findItem(weeks, "n3")!.issue).toBe("Quel giorno c'è «Dieci km».");
  });

  it("si legge prima la qualità, poi il resto; una riga sconosciuta non c'è", () => {
    const { weeks } = read();
    const order = readingOrder(weeks);
    expect([order.quality.map((i) => i.key), order.rest.map((i) => i.key)]).toEqual([["n1", "n2"], ["n3", "olungo", "n0"]]);
    expect(findItem(weeks, "n9")).toBeNull();
    expect(findItem(weeks, null)).toBeNull();
  });

  it("la vecchia resta sul calendario solo se la nuova è da verificare e quella era arrivata", () => {
    const { weeks } = read();
    findItem(weeks, "n1")!.neu!.needs_review = "Troppo lunga";
    expect(leftBehind(weeks, () => true).map((w) => w.id)).toEqual(["corsa di martedì"]);
    expect(leftBehind(weeks, () => false)).toEqual([]);
    expect(planCounts(weeks).held).toBe(1);
  });

  it("«Solo i minuti»: le sedute cambiano sul posto, quelle lasciate restano com'erano", () => {
    const neu = { ...PLAN[1], needs_review: null, title: "lungo", structure: { version: 2, steps: [{ kind: "step", role: "steady", duration: { type: "time", seconds: 4500 }, target: { zone: 2 } }] } };
    const view = (skipped: string[]) => updatesView({ weeks: planWeeks("2026-10-19", 2, null), candidates: PLAN, notes: [], races: [], changes: [{ old: PLAN[1], neu }] as never, skipped });
    expect(view([])[0]).toMatchObject({ before: 100, after: 125 });
    expect(view(["lungo"])[0]).toMatchObject({ before: 100, after: 100 });
    expect(findItem(view(["lungo"]), "olungo")).toMatchObject({ kind: "keep", aside: { title: "lungo" } });
  });

  it("com'era: il nome, poi la durata, poi il lavoro; niente se non si nota", () => {
    const a = PLAN[0];
    expect(wasText(a, { ...a, title: "Altro" })).toBe("era corsa di martedì");
    expect(wasText(a, { ...a, structure: { version: 2, steps: [{ kind: "step", role: "steady", duration: { type: "time", seconds: 3600 }, target: { zone: 2 } }] } } as never)).toBe("era 50 min");
    expect(wasText(a, a)).toBe("");
    expect([wasPhase("carico 3 di 3", "scarico"), wasPhase("carico 1 di 3", "carico 1 di 2"), wasPhase(undefined, "scarico")]).toEqual(["era carico 3", "", ""]);
  });
});
