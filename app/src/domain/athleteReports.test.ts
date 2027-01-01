import { describe, expect, it } from "vitest";
import type { SessionBefore } from "@shared/access/reports.ts";
import { absenceKindOf, answerFor, type CoachReport, fullAnswer, isFree, lowText, type Now, openReports, reportDetail, reportFor, reportShort, reportTitle, saidText, toldBefore } from "./athleteReports";
import { buildSquad, squadAction, type SquadInput } from "./squad";
import { buildIntervalsEvent, intervalsPayloadHash } from "@shared/workouts/intervals.ts";

const T = "2026-10-10"; // sabato
const steps = (minutes: number, zone = 2) => ({ version: 2 as const, steps: [{ kind: "step" as const, role: "steady" as const, duration: { type: "time" as const, seconds: minutes * 60 }, target: { zone } }] });
const before = (id: string, planned_date: string, minutes = 60): SessionBefore => ({ id, planned_date, discipline: "running", title: "Soglia", duration_min: null, structure: steps(minutes) as never, primary_target: "pace" });
const report = (b: SessionBefore[], x: Partial<CoachReport> = {}): CoachReport => ({
  id: "r", athlete_id: "A", reason: "cannot", from_day: T, to_day: T, discipline: null, workout_ids: b.map((s) => s.id), before: b, can_train: null, words: null, from_mood: false, state: "open",
  answer: null, answered_at: null, seen_at: null, created_at: `${T}T08:00:00Z`, ...x
});
const workout = (b: SessionBefore, x: object = {}) => ({ ...b, objective: "", notes_for_athlete: "", status: "approved", revision: 1, completed_at: null, needs_review: null, ...x }) as never;
const row = (b: SessionBefore, x: object = {}) => ({ workout_id: b.id, remote_event_id: 1, synced_revision: 1, synced_date: b.planned_date, state: "synced", pending_delete: false, ...x }) as never;
/** Le sedute in `rows` sono arrivate come sono adesso. */
function now(workouts: never[], rows: Record<string, never> = {}, x: Partial<Now> = {}): Now {
  const hashed = Object.entries(rows).map(([id, r]) => { const w = (workouts as { id: string }[]).find((y) => y.id === id); return [id, { ...(r as object), synced_hash: w && intervalsPayloadHash(buildIntervalsEvent(id, w as never)) }]; });
  return { workouts, rows: Object.fromEntries(hashed), absences: [], today: T, ...x };
}
const a = before("a", T), b = before("b", "2026-10-11");
const same = { a: row(a), b: row(b) };

describe("le parole per il coach", () => {
  it("in Squadra due parole, con il giorno", () => {
    expect(reportShort(report([], { reason: "ill", from_mood: true }), T)).toBe("Malattia, oggi");
    expect(reportShort(report([], { from_day: "2026-10-11", to_day: "2026-10-15" }), T)).toBe("Non riesce, da domani");
    expect(reportTitle(report([], { from_day: "2026-10-11", to_day: "2026-10-15" }), T)).toBe("Non riesce, da domani a giovedì 15");
    expect(reportTitle(report([], { reason: "pain", from_mood: true, from_day: "2026-10-08", to_day: "2026-10-08" }), T)).toBe("Dolore, da giovedì 8");
    expect(reportTitle(report([], { reason: "low_energy", from_mood: true }), T)).toBe("Molta stanchezza, oggi");
  });
  it("se riesce ad allenarsi, e le sue parole", () => {
    expect(reportDetail(report([], { can_train: false, words: "febbre" }))).toBe("Non riesce ad allenarsi. «febbre»");
    expect(reportDetail(report([]))).toBe("");
    expect([absenceKindOf(report([], { reason: "ill" })), absenceKindOf(report([], { reason: "pain" })), absenceKindOf(report([]))]).toEqual(["illness", "injury", "away"]);
  });
  it("com'è andata", () => {
    const said = { said: "done" as const, minutes: null, rpe: 7, words: "gambe vuote" };
    expect(saidText(said, true)).toBe("Ha scritto: «gambe vuote»");
    expect(saidText({ ...said, words: null }, true)).toBe("");
    expect(saidText({ ...said, said: "not_done", words: null }, false)).toBe("Ha scritto che non l'ha fatta.");
    expect(saidText(null, false)).toBe("");
  });
  it("«così così» solo da tre giorni di fila", () => {
    const days = (moods: string[]) => moods.map((mood, i) => ({ day: `2026-10-${String(11 - moods.length + i).padStart(2, "0")}`, mood })) as never;
    expect(lowText(days(["so_so", "so_so"]), T)).toBe("");
    expect(lowText(days(["good", "so_so", "so_so", "so_so"]), T)).toBe("così così da 3 giorni");
    expect(lowText(days(["so_so", "bad", "so_so"]), T)).toBe("non sta bene da 3 giorni");
  });
});

describe("la risposta vale quando è arrivata", () => {
  it("seduta com'era: aspetta il coach", () => {
    const r = report([a]), n = now([workout(a)], same);
    expect(answerFor(a, r, n)).toEqual({ state: "open" });
    expect(reportFor("a", [r], n)).toEqual({ report: r, waiting: false });
    expect(fullAnswer(r, n)).toBeNull();
  });
  it("spostata e non inviata: l'atleta non lo sa ancora", () => {
    const n = now([workout(a, { planned_date: "2026-10-12", revision: 2 })], same);
    expect(reportFor("a", [report([a])], n)?.waiting).toBe(true);
    expect(fullAnswer(report([a]), n)).toBeNull();
  });
  it("spostata, accorciata, cambiata, tolta: partite", () => {
    const sent = (x: object, day = T) => now([workout(a, { revision: 2, ...x })], { a: row(a, { synced_revision: 2, synced_date: day }) });
    const what = (n: Now) => fullAnswer(report([a]), n)?.items.map(({ what, to, shorter }) => ({ what, to, shorter }));
    expect(what(sent({ planned_date: "2026-10-12" }, "2026-10-12"))).toEqual([{ what: "moved", to: "2026-10-12", shorter: undefined }]);
    expect(what(sent({ planned_date: "2026-10-12", structure: steps(40) }, "2026-10-12"))).toEqual([{ what: "moved", to: "2026-10-12", shorter: true }]);
    expect(what(sent({ structure: steps(40) }))).toEqual([{ what: "shorter", to: undefined, shorter: undefined }]);
    expect(what(sent({ structure: steps(60, 1) }))).toEqual([{ what: "changed", to: undefined, shorter: undefined }]);
    expect(what(now([workout(a, { status: "cancelled" })], { a: row(a, { remote_event_id: null, state: "removed" }) }))).toEqual([{ what: "removed", to: undefined, shorter: undefined }]);
    expect(fullAnswer(report([a]), now([workout(a, { status: "cancelled" })], { a: row(a, { pending_delete: true }) }))).toBeNull();
  });
  it("tolta ma ancora sul calendario, o non trovata: non è ancora una risposta", () => {
    const gone = workout(a, { status: "cancelled" });
    for (const rows of [same, {}] as Record<string, never>[]) expect(answerFor(a, report([a]), now([gone], rows))).toEqual({ state: "waiting" });
    expect(answerFor(a, report([a]), now([], same))).toEqual({ state: "open" });
  });
  it("sostituita: conta quella nuova, quando è arrivata", () => {
    const off = row(a, { remote_event_id: null, state: "removed" }), old = workout(a, { status: "superseded", superseded_by: "n" }), fresh = { ...a, id: "n" };
    const what = (w: object, rows: object = {}) => answerFor(a, report([a]), now([old, workout(fresh, w)], { a: off, ...rows }));
    expect(what({ status: "draft" })).toEqual({ state: "waiting" });
    expect(what({})).toEqual({ state: "waiting" });
    expect(what({ needs_review: { reasons: ["zones"] } }, { n: row(fresh) })).toEqual({ state: "waiting" });
    expect(what({}, { n: row(fresh) })).toMatchObject({ state: "settled", item: { what: "changed" } });
    expect(what({ status: "cancelled" })).toMatchObject({ state: "settled", item: { what: "removed" } });
  });
  it("cambiata e mai inviata: il giorno dopo non diventa una risposta", () => {
    for (const x of [{ structure: steps(40) }, { planned_date: "2026-10-09" }])
      expect(answerFor(a, report([a]), now([workout(a, { revision: 2, ...x })], same, { today: "2026-10-12" }))).toEqual({ state: "over" });
    const failed = now([workout(a, { revision: 2, structure: steps(40) })], { a: row(a, { state: "error" }) }, { today: "2026-10-12" });
    expect(answerFor(a, report([a]), failed)).toEqual({ state: "over" });
    // Partita quel giorno, e letta dopo: la risposta c'e'.
    expect(answerFor(a, report([a]), now([workout(a, { revision: 2, structure: steps(40) })], { a: row(a, { synced_revision: 2 }) }, { today: "2026-10-12" }))).toMatchObject({ item: { what: "shorter" } });
  });
  it("cambiato solo il testo per il coach: la risposta manca ancora", () => {
    expect(answerFor(a, report([a]), now([workout(a, { objective: "Altro", revision: 2 })], { a: row(a, { synced_revision: 2 }) })).state).toBe("open");
  });
  it("più sedute: si chiude quando ognuna ha la sua", () => {
    const r = report([a, b], { to_day: "2026-10-11" });
    const moved = now([workout(a, { planned_date: "2026-10-12", revision: 2 }), workout(b)], { ...same, a: row(a, { synced_revision: 2, synced_date: "2026-10-12" }) });
    expect(fullAnswer(r, moved)).toBeNull();
    expect(reportFor("a", [r], moved)).toBeNull();
    expect(reportFor("b", [r], moved)?.waiting).toBe(false);
    const kept = { ...r, answer: { absent: false, items: [{ id: "b", title: "Soglia", day: b.planned_date, what: "kept" as const }] } };
    expect(fullAnswer(kept, moved)?.items.map((i) => i.what)).toEqual(["moved", "kept"]);
  });
  it("svolta lo stesso: non è una risposta", () => {
    const n = now([workout(a, { completed_at: "x" })], same);
    expect([answerFor(a, report([a]), n).state, fullAnswer(report([a]), n), isFree(report([a]), n)]).toEqual(["over", null, true]);
  });
});

describe("«Segna assente»", () => {
  const away = (x: object = {}) => ({ id: "x", athlete_id: "A", kind: null, start_date: T, end_date: "2026-10-11", max_minutes: null, pending_delete: false, days_at: `${T}T09:00:00Z`, ...x }) as never;
  const gone = [workout(a, { status: "cancelled" }), workout(b, { planned_date: "2026-10-13", revision: 2 })] as never[];
  const r = report([a, b], { to_day: "2026-10-11" });
  it("si dicono l'assenza e le sedute che restano", () => {
    expect(fullAnswer(r, now(gone, { a: row(a, { remote_event_id: null, state: "removed" }), b: row(b, { synced_revision: 2, synced_date: "2026-10-13" }) }, { absences: [away()] })))
      .toEqual({ absent: true, items: [{ id: "b", title: "Soglia", day: "2026-10-11", what: "moved", to: "2026-10-13" }] });
  });
  it("aspetta le sedute ancora da togliere dal calendario, e quelle non ancora rilette", () => {
    expect(fullAnswer(r, now(gone, { a: row(a, { pending_delete: true }), b: row(b, { synced_revision: 2, synced_date: "2026-10-13" }) }, { absences: [away()] }))).toBeNull();
    expect(fullAnswer(r, now([workout(a), workout(b)], same, { absences: [away()] }))).toBeNull();
    expect(fullAnswer(r, now([workout(a, { absence_id: "x" }), workout(b, { absence_id: "x" })], same, { absences: [away()] }))?.items.map((i) => i.what)).toEqual(["kept", "kept"]);
    // «Tenuta» in un'assenza di prima non risponde a questa.
    expect(fullAnswer(r, now([workout(a, { absence_id: "prima" }), workout(b, { absence_id: "x" })], same, { absences: [away()] }))).toBeNull();
  });
  it("scaduta: un'assenza di dopo non c'entra; una malattia aspetta ancora", () => {
    const later = { absences: [away({ start_date: "2026-10-01", end_date: "2026-10-20", days_at: "2026-10-15T09:00:00Z" })], today: "2026-10-15" };
    expect(fullAnswer(report([a]), now([workout(a)], same, later))).toBeNull();
    expect(fullAnswer(report([], { reason: "ill", from_mood: true }), now([], {}, later))).toEqual({ absent: true, items: [] });
  });
  it("senza sedute basta l'assenza; una di prima o troppo corta no", () => {
    const ill = report([], { reason: "ill", from_mood: true });
    expect(fullAnswer(ill, now([], {}, { absences: [away()] }))).toEqual({ absent: true, items: [] });
    expect(fullAnswer(ill, now([], {}, { absences: [away({ days_at: `${T}T07:00:00Z`, updated_at: `${T}T11:00:00Z` })] }))).toBeNull();
    expect(fullAnswer(ill, now([], {}, { absences: [away({ max_minutes: 45 })] }))).toBeNull();
    expect(fullAnswer(report([], { to_day: "2026-10-12" }), now([], {}, { absences: [away()] }))).toBeNull();
  });
});

describe("dopo, e in Squadra", () => {
  it("passata senza risposta: si legge che l'aveva scritto", () => {
    const old = report([before("v", "2026-10-08")], { from_day: "2026-10-08", to_day: "2026-10-08" });
    expect(toldBefore({ id: "v", planned_date: "2026-10-08", completed_at: null }, [old], T)).toBe(old);
    expect(toldBefore({ id: "v", planned_date: "2026-10-08", completed_at: "x" }, [old], T)).toBeNull();
    expect(openReports([old], "A", T)).toEqual([]);
    expect(openReports([{ ...old, reason: "ill" }], "A", T)).toHaveLength(1);
  });
  it("oggi e domani davanti a tutto, più in là con il resto", () => {
    const input = (reports: CoachReport[]): SquadInput => ({ athletes: [{ id: "A", name: "Giulia Ferri", profile: { identity: { nome: "Giulia" }, integrations: { intervals_icu_api_key: "k" } } as never }], workouts: [], syncErrors: new Set(), reviews: [], today: T, lastWeek: null, reports } as never);
    const [item] = buildSquad(input([report([b], { from_day: "2026-10-11", to_day: "2026-10-11", words: "trasferta" })]))[0].items;
    expect(item).toMatchObject({ short: "Non riesce, domani", detail: "«trasferta»", verb: "Rispondi a Giulia", rank: 1, to: { query: { settimana: "2026-10-05", seduta: "b" } } });
    const review = { id: "f", athlete_id: "A", period_start: "2026-09-28", revision: 1, status: "draft", error: null } as never;
    expect(squadAction(buildSquad({ ...input([report([b], { from_day: "2026-10-11", to_day: "2026-10-11" })]), reviews: [review] }))?.text).toBe("Rispondi a Giulia");
    expect(squadAction(buildSquad({ ...input([report([], { from_day: "2026-10-20", to_day: "2026-10-20" })]), reviews: [review] }))?.text).toBe("Leggi il feedback");
    expect(buildSquad(input([report([], { from_day: "2026-10-20", to_day: "2026-10-20" })]))[0].items[0].rank).toBe(3);
    expect(buildSquad(input([report([a], { state: "answered" })]))[0].items).toEqual([]);
  });
});
