import { describe, expect, it } from "vitest";
import { DEFAULT_FEEDBACK_PARAMS } from "@shared/feedback/params.ts";
import { doneText, groupOf, restText, sessionNote, weekMinutes, weekResult, weekWords, type LiveWorkout } from "./weekResult";

const easy = { version: 2, steps: [{ kind: "step", role: "steady", duration: { type: "time", seconds: 2700 }, target: { zone: 2 } }] } as never;
const hard = { version: 2, steps: [{ kind: "step", role: "work", duration: { type: "time", seconds: 1200 }, target: { zone: 4 } }] } as never;
const w = (id: string, date: string, more: Partial<LiveWorkout> = {}): LiveWorkout => ({
  id, status: "approved", planned_date: date, completed_at: null, discipline: "running", title: id, structure: easy, ...more
});
const done = (minutes = 45, more: Partial<LiveWorkout> = {}): Partial<LiveWorkout> => ({
  completed_at: "2026-10-06T08:00:00Z", completion_source: "intervals", completed_activity_id: "a", completion_outcome: "completed", activity_minutes: minutes, activity_rpe: 3, ...more
});
const s = (id: string, date: string, outcome: string, more: Record<string, unknown> = {}) => ({
  workout_id: id, date, discipline: "running", title: id, outcome, activity_ids: [], planned_minutes: 45, done_minutes: null, easy: true, key_session: false, quality: null, rpe: null, ...more
});
const run = (workouts: LiveWorkout[], sessions: unknown[] | null = null, more: { activities?: unknown[]; today?: string; neverSent?: (x: LiveWorkout) => boolean; elsewhere?: LiveWorkout[]; unread?: boolean } = {}) => weekResult({
  workouts, find: more.unread ? null : (id) => [...workouts, ...(more.elsewhere ?? [])].find((x) => x.id === id), period: { start: "2026-10-05", end: "2026-10-11" }, today: more.today ?? "2026-10-14", params: DEFAULT_FEEDBACK_PARAMS, minutesOf: () => 45, neverSent: more.neverSent ?? (() => false),
  input: sessions && ({ sessions, activities: more.activities ?? [], metrics: {}, response: {} } as never)
});
const word = (r: ReturnType<typeof run>, id: string) => r.sessions.find((x) => x.id === id)!.word;

describe("esiti di una settimana (ADR 0093)", () => {
  it("senza feedback conta le sedute come sono adesso", () => {
    const r = run([w("a", "2026-10-05", done()), w("b", "2026-10-06", done(20, { completion_outcome: "partial" })), w("c", "2026-10-07"), w("d", "2026-10-08")], null, { neverSent: (x) => x.id === "d" });
    expect(r.counts).toEqual({ done: 1, partial: 1, missing: 1, nodata: 0, pending: 0, unsent: 1 });
    expect([doneText(r), restText(r.counts)]).toEqual(["1 di 3 svolte", "1 in parte, 1 senza attività, 1 mai inviata"]);
    expect([r.minutes, r.planned, r.adherence]).toEqual([65, 135, 33]);
  });

  it("in un giorno assente la seduta non conta, e la settimana dice quanti giorni (ADR 0097)", () => {
    const o = { workouts: [w("a", "2026-10-05", done()), w("b", "2026-10-06"), w("c", "2026-10-07")], find: () => undefined, period: { start: "2026-10-05", end: "2026-10-11" }, today: "2026-10-14", params: DEFAULT_FEEDBACK_PARAMS, minutesOf: () => 45, neverSent: () => false };
    const r = weekResult({ ...o, away: (x) => x.id === "c", daysAway: 2 });
    expect([doneText(r), restText(r.counts), r.planned, word(r, "c")]).toEqual(["1 di 2 svolte", "1 senza attività, 2 giorni assente", 90, "assente"]);
    expect(restText(weekResult({ ...o, workouts: [], daysAway: 7 }).counts)).toBe("assente tutta la settimana");
    // Il feedback diceva «senza attività»; l'assenza scritta dopo cambia il conto, un dato che non si legge resta com'e'.
    expect(groupOf(w("c", "2026-10-07"), { outcome: "not_recorded", confidence: null }, "2026-10-14", false, true)).toEqual({ group: "away", asJudged: false });
    expect(groupOf(w("c", "2026-10-07"), { outcome: "data_unavailable", confidence: null }, "2026-10-14", false, true).group).toBe("nodata");
  });

  it("una sola parola per seduta: più lunga e più dura insieme, RPE che manca, bozza passata", () => {
    const r = run([
      w("lunga", "2026-10-05", done(70, { completion_outcome: "over", activity_rpe: 6 })), w("senza", "2026-10-06", done(45, { activity_rpe: null })),
      w("bozza", "2026-10-07", { status: "draft" }), w("bene", "2026-10-08", done()), w("mano", "2026-10-09", done(45, { completion_source: "manual", completed_activity_id: null, activity_minutes: null, activity_rpe: 7 }))
    ]);
    expect(["lunga", "senza", "bozza", "bene", "mano"].map((id) => word(r, id))).toEqual(["più lunga e più dura del previsto", "RPE mancante", "mai inviata", "", ""]);
    // Segnata a mano senza minuti: vale il previsto.
    expect(r.minutes).toBe(70 + 45 + 45 + 45);
  });

  it("il feedback dice perché non c'è un'attività, e la sostituita non è «svolta»", () => {
    const r = run([w("a", "2026-10-05"), w("b", "2026-10-06"), w("c", "2026-10-07", done())], [s("a", "2026-10-05", "substituted"), s("b", "2026-10-06", "data_unavailable"), s("c", "2026-10-07", "completed", { done_minutes: 46, rpe: 3, verdict: { kind: "good", text: "Facile come previsto, RPE 3" } })],
      { activities: [{ activity_id: "x", date: "2026-10-05", discipline: "cycling", minutes: 80, classification: "substitute", substitutes: "a" }, { activity_id: "y", date: "2026-10-09", discipline: "other", minutes: 30, classification: "other" }] });
    expect([word(r, "a"), word(r, "b"), word(r, "c")]).toEqual(["fatta bici, 1 h 20", "senza dati", ""]);
    expect(restText(r.counts)).toBe("1 senza attività, 1 senza dati");
    // Una su tre senza dati: troppo per dire una percentuale.
    expect(r.adherence).toBeNull();
    expect(r.extras).toEqual([{ id: "y", date: "2026-10-09", discipline: "other", label: "Altra attività", minutes: 30 }]);
    expect(r.changed).toEqual([]);
  });

  it("svolta dopo il feedback: i numeri cambiano subito, e «cambiata» solo se rigenerare servirebbe", () => {
    const judged = [s("a", "2026-10-05", "not_recorded"), s("b", "2026-10-06", "not_recorded"), s("c", "2026-10-11", "not_recorded")];
    const r = run([w("a", "2026-10-05", { ...done(), structure: hard }), w("b", "2026-10-06", done(45, { completion_source: "manual", completed_activity_id: null })), w("c", "2026-10-11", done(45, { completed_at: "2026-10-12T08:00:00Z" }))], judged);
    expect(r.counts.done).toBe(3);
    // La seconda e' segnata a mano senza attivita', la terza e' stata fatta di lunedi': il server non le vedrebbe.
    expect(r.changed.map((x) => x.id)).toEqual(["a"]);
    expect(word(r, "a")).toBe("senza giudizio");
  });

  it("l'RPE arrivato dopo dà il giudizio subito", () => {
    const judged = [s("a", "2026-10-05", "completed", { done_minutes: 46, verdict: { kind: "no_rpe", text: "RPE mancante" } })];
    const r = run([w("a", "2026-10-05", done(46, { activity_rpe: 6 }))], judged);
    expect(word(r, "a")).toBe("più dura del previsto");
    expect(r.changed).toHaveLength(1);
    expect(word(run([w("a", "2026-10-05", done(46, { activity_rpe: null }))], judged), "a")).toBe("RPE mancante");
  });

  it("più lunga e senza RPE: si dice che è più lunga, e l'RPE si può ancora aggiungere", () => {
    const judged = [s("a", "2026-10-05", "over", { done_minutes: 70, verdict: { kind: "no_rpe", text: "RPE mancante" } })];
    const before = run([w("a", "2026-10-05", done(70, { completion_outcome: "over", activity_rpe: null }))], judged);
    expect(before.sessions[0]).toMatchObject({ word: "più lunga del previsto", noRpe: true, changed: false });
    const after = run([w("a", "2026-10-05", done(70, { completion_outcome: "over", activity_rpe: 8 }))], judged);
    expect(after.sessions[0]).toMatchObject({ word: "più lunga e più dura del previsto", noRpe: false, changed: true });
  });

  it("abbinata senza certezza: vale il feedback, finché la seduta non dice altro", () => {
    const judged = [s("due-file", "2026-10-05", "completed", { done_minutes: 44, confidence: "medium", method: "split" }), s("corta", "2026-10-06", "short", { done_minutes: 15, confidence: "medium" }), s("incerta", "2026-10-07", "ambiguous")];
    const r = run([w("due-file", "2026-10-05"), w("corta", "2026-10-06"), w("incerta", "2026-10-07")], judged);
    expect([doneText(r), restText(r.counts), r.minutes]).toEqual(["1 di 2 svolte", "1 in parte, 1 senza dati", 59]);
    expect(r.changed).toEqual([]);
    // Squadra e Settimana usano la stessa regola su una seduta sola.
    const today = "2026-10-14";
    expect(groupOf(w("x", "2026-10-05"), { outcome: "completed", confidence: "medium" }, today, false)).toEqual({ group: "done", asJudged: true });
    expect(groupOf(w("x", "2026-10-05"), { outcome: "completed", confidence: "high" }, today, false)).toEqual({ group: "missing", asJudged: false });
    expect(groupOf(w("x", "2026-10-05"), null, today, true)).toEqual({ group: "unsent", asJudged: false });
  });

  it("segnata «non svolta», tolta o spostata altrove dopo il feedback", () => {
    const judged = [
      s("a", "2026-10-05", "completed", { done_minutes: 46, rpe: 3, confidence: "high" }), s("via", "2026-10-07", "not_recorded"), s("tolta", "2026-10-08", "not_recorded"), s("persa", "2026-10-09", "not_recorded")
    ];
    const r = run([w("a", "2026-10-05"), w("tolta", "2026-10-08", { status: "cancelled" })], judged, { elsewhere: [w("via", "2026-10-12", done())] });
    expect(word(r, "a")).toBe("senza attività");
    // Nella settimana non ci sono piu': non contano, ma il messaggio ne parla ancora.
    expect([r.sessions.length, r.due]).toEqual([1, 1]);
    expect(r.changed.map((x) => [x.id, x.word])).toEqual([["a", "senza attività"], ["via", "spostata a lun 12"], ["tolta", "tolta"], ["persa", "eliminata"]]);
  });

  it("accanto alla parola i numeri, senza ripeterla e senza l'RPE, che ha la sua colonna", () => {
    const note = (detail: string) => sessionNote({ detail });
    expect(note("Più dura del previsto, RPE 6, 12 minuti oltre la Z2")).toBe("12 minuti oltre la Z2");
    expect(note("4 ripetute su 5 in zona, media 251 W")).toBe("4 ripetute su 5 in zona, media 251 W");
    expect(note("RPE 7, 10 minuti in zona su 150: a battiti si guarda l'RPE")).toBe("10 minuti in zona su 150: a battiti si guarda l'RPE");
    expect([note("RPE mancante"), note("RPE 6"), note("Segnata a mano")]).toEqual(["", "", "Segnata a mano"]);
  });

  it("senza sedute lette vale il feedback; una settimana in corso non conta le future", () => {
    expect(run([], [s("a", "2026-10-05", "completed", { done_minutes: 46, rpe: 6 })], { unread: true })).toMatchObject({ due: 1, minutes: 46, changed: [] });
    const r = run([w("a", "2026-10-05", done()), w("b", "2026-10-09"), w("c", "2026-10-10")], null, { today: "2026-10-09" });
    expect([doneText(r), restText(r.counts), r.planned]).toEqual(["1 di 1 svolte", "2 in programma", 45]);
    expect(doneText(run([]))).toBe("");
    // Le barre mostrano anche cio' che resta da fare.
    expect(weekMinutes(r)).toEqual({ planned: 135, done: 45 });
  });

  it("la riga dello Storico dice solo ciò che non è andato", () => {
    expect(weekWords(run([w("a", "2026-10-05", done(45, { activity_rpe: 7 })), w("b", "2026-10-06"), w("c", "2026-10-07", done())]))).toBe("1 senza attività, 1 diversa dal previsto");
    // Ciò che resta da fare non è andato storto.
    expect(weekWords(run([w("a", "2026-10-05", done()), w("b", "2026-10-11")], null, { today: "2026-10-10" }))).toBe("");
  });
});
