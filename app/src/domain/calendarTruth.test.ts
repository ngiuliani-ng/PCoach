// Vale cio' che l'atleta aveva sul calendario (ADR 0090): sedute mai inviate, modifiche non partite, attivita' giusta
// arrivata dopo, eventi rimasti in un giorno che deve venire.
import { describe, expect, it } from "vitest";
import { asAssigned, outdatedIds, type SentRow, type VersionEvent } from "@shared/feedback/assigned.ts";
import { matchedIn, NO_COMPLETION } from "@shared/feedback/completion.ts";
import { matchWeek } from "@shared/feedback/match.ts";
import { normalizeActivities } from "@shared/feedback/normalize.ts";
import { DEFAULT_FEEDBACK_PARAMS } from "@shared/feedback/params.ts";
import type { PlannedWorkout, RawActivity } from "@shared/feedback/types.ts";
import { buildIntervalsEvent, intervalsPayloadHash } from "@shared/workouts/intervals.ts";
import type { IcuCall } from "@shared/workouts/icuClient.ts";
import { leftoverProblem } from "@shared/workouts/sendOnce.ts";
import { classifySyncOp, isLeftover, isRunnable, localSyncState, neverHad, type SyncableWorkout, type SyncRow, wasSent } from "@shared/workouts/sync.ts";

const TODAY = "2026-10-20";
const WINDOW = { start: "2026-10-07", end: TODAY };
const minutes = (m: number) => ({ version: 2 as const, steps: [{ kind: "step" as const, role: "steady" as const, duration: { type: "time" as const, seconds: m * 60 }, target: { zone: 2 } }] });
const wk = (id: string, date: string, m: number, extra: Partial<PlannedWorkout> = {}): PlannedWorkout => ({
  id, revision: 1, planned_date: date, slot: 0, discipline: "running", title: id, objective: "", duration_min: null, structure: minutes(m),
  primary_target: "pace", completed_at: null, remote_event_id: null, ...extra
});
const act = (id: string, date: string, m: number, extra: Partial<RawActivity> = {}): RawActivity => ({
  id, start_date_local: `${date}T18:00:00`, start_date: `${date}T16:00:00Z`, type: "Run", source: "GARMIN_CONNECT", moving_time: m * 60, ...extra
});
const done = (activity: string, date = "2026-10-19", extra: Partial<PlannedWorkout> = {}): Partial<PlannedWorkout> => ({
  completed_at: `${date}T16:00:00Z`, completion_source: "intervals", completed_activity_id: activity, ...extra
});
const sentRow = (over: Partial<SentRow> = {}): SentRow => ({ remote_event_id: 5, synced_revision: 1, synced_date: "2026-10-19", state: "synced", ...over });
const matched = (ws: PlannedWorkout[], as: RawActivity[], window = WINDOW) => matchedIn(ws, as, window, TODAY);

describe("che cosa aveva l'atleta sul calendario", () => {
  it("mai inviata: nessun evento, o tolta; un invio senza risposta non conta, un evento tolto dall'atleta sì", () => {
    expect(wasSent(null)).toBe(false);
    expect(wasSent({ remote_event_id: null, synced_revision: 0, state: "error" })).toBe(false);
    expect(wasSent({ remote_event_id: null, synced_revision: 2, state: "removed" })).toBe(false);
    expect(wasSent({ remote_event_id: null, synced_revision: 2, state: "error" })).toBe(true);
    expect(wasSent({ remote_event_id: 5, synced_revision: 1, state: "synced" })).toBe(true);
  });

  it("fuori dai conti solo se approvata, passata e senza esito", () => {
    const w = { status: "approved" as const, planned_date: "2026-10-19", completed_at: null };
    expect(neverHad(w, null, TODAY)).toBe(true);
    expect(neverHad(w, sentRow(), TODAY)).toBe(false);
    expect(neverHad({ ...w, planned_date: TODAY }, null, TODAY)).toBe(false);
    expect(neverHad({ ...w, completed_at: "2026-10-19T16:00:00Z" }, null, TODAY)).toBe(false);
    expect(neverHad({ ...w, status: "draft" }, null, TODAY)).toBe(false);
    // Anticipata in PCoach senza inviarla: sul calendario e' ancora venerdi'.
    expect(neverHad(w, sentRow({ synced_date: "2026-10-23" }), TODAY)).toBe(true);
    // Spostata in avanti senza inviarla: l'atleta l'aveva il giorno prima.
    expect(neverHad(w, sentRow({ synced_date: "2026-10-18" }), TODAY)).toBe(false);
  });

  it("con una modifica non inviata vale la versione inviata, nel giorno in cui era sul calendario", () => {
    const now = wk("w", "2026-10-17", 90, { revision: 3 });
    const versions: VersionEvent[] = [
      { workout_id: "w", revision: 1, at: "2026-10-12T08:00:00Z", after: { planned_date: "2026-10-15", title: "com'era", discipline: "running", structure: minutes(45), duration_min: null, objective: "", primary_target: "pace" } },
      { workout_id: "w", revision: 3, at: "2026-10-14T08:00:00Z", after: { planned_date: "2026-10-17", title: "nuova", structure: minutes(90) } }
    ];
    const row = sentRow({ synced_date: "2026-10-15" });
    expect(outdatedIds([now], () => row)).toEqual(["w"]);
    expect(asAssigned([now], () => row, versions, WINDOW, TODAY)[0]).toMatchObject({ title: "com'era", planned_date: "2026-10-15", structure: minutes(45), remote_event_id: 5, not_on_calendar: false, revision: 3 });
    // Il giorno inviato e' di un'altra settimana: resta quello di PCoach, il contenuto e' comunque quello inviato.
    expect(asAssigned([now], () => row, versions, { start: "2026-10-16", end: "2026-10-22" }, TODAY)[0]).toMatchObject({ title: "com'era", planned_date: "2026-10-17" });
    expect(asAssigned([now], () => row, versions, WINDOW, TODAY)[0].other_day).toBe("2026-10-17");
    // Versione non trovata, o niente da inviare: quella di adesso.
    expect(asAssigned([now], () => row, [], WINDOW, TODAY)[0]).toMatchObject({ title: "w", planned_date: "2026-10-17" });
    expect(outdatedIds([{ ...now, revision: 1 }], () => row)).toEqual([]);
    expect(outdatedIds([now], () => null)).toEqual([]);
  });
});

describe("abbinamento", () => {
  const week = (ws: PlannedWorkout[], as: RawActivity[]) => matchWeek({ workouts: ws, activities: normalizeActivities(as, WINDOW), today: TODAY, params: DEFAULT_FEEDBACK_PARAMS, inPlan: () => true });

  it("una seduta mai avuta non prende l'attività del giorno e non è mancata; se la sceglie il coach conta", () => {
    const hidden = wk("w", "2026-10-15", 45, { not_on_calendar: true });
    const r = week([hidden], [act("a", "2026-10-15", 45)]);
    expect(r).toMatchObject({ sessions: [], neverSent: ["w"] });
    expect(r.activities[0].classification).not.toBe("matched");
    const chosen = week([{ ...hidden, activity_choice: { included: ["a"], excluded: [] } }], [act("a", "2026-10-15", 45)]);
    expect(chosen.neverSent).toEqual([]);
    expect(chosen.sessions[0]).toMatchObject({ method: "coach_choice", outcome: "completed" });
    // Quella di oggi non e' ancora passata: resta in programma.
    expect(week([{ ...hidden, planned_date: TODAY }], [])).toMatchObject({ neverSent: [], sessions: [{ outcome: "pending" }] });
  });

  it("la seduta mai avuta non toglie l'attività a quella che l'atleta aveva", () => {
    const r = week([wk("vera", "2026-10-15", 45), wk("mai", "2026-10-15", 45, { slot: 1, not_on_calendar: true })], [act("a", "2026-10-15", 45)]);
    expect(r.sessions.map((s) => [s.workout_id, s.activity_ids])).toEqual([["vera", ["a"]]]);
    expect(r.neverSent).toEqual(["mai"]);
  });

  it("la seduta mai avuta non impedisce di riconoscere quella giusta fra due attività", () => {
    const r = week([wk("vera", "2026-10-15", 45), wk("mai", "2026-10-15", 45, { slot: 1, not_on_calendar: true })], [act("breve", "2026-10-15", 5), act("giusta", "2026-10-15", 44)]);
    expect(r.sessions).toMatchObject([{ workout_id: "vera", activity_ids: ["giusta"], confidence: "high" }]);
  });

  it("due attività lo stesso giorno: quella fra l'80 e il 120% è la seduta, l'altra è in più", () => {
    const two = [act("breve", "2026-10-15", 20), act("giusta", "2026-10-15", 50)];
    expect(week([wk("w", "2026-10-15", 55)], two).sessions[0]).toMatchObject({ activity_ids: ["giusta"], confidence: "high" });
    // Vale anche se Intervals.icu ha abbinato l'evento alla prima arrivata.
    const paired = [act("breve", "2026-10-15", 20, { paired_event_id: 5 }), two[1]];
    expect(week([wk("w", "2026-10-15", 55, { remote_event_id: 5 })], paired).sessions[0].activity_ids).toEqual(["giusta"]);
    // Tutte e due plausibili, o nessuna: non si sceglie da soli.
    expect(week([wk("w", "2026-10-15", 55)], [act("a", "2026-10-15", 50), act("b", "2026-10-15", 58)]).sessions[0].confidence).not.toBe("high");
    expect(week([wk("w", "2026-10-15", 90)], two).sessions[0].confidence).not.toBe("high");
  });
});

describe("spostata in PCoach senza inviarla", () => {
  const after = (day: string) => ({ planned_date: day, title: "w", structure: minutes(45), discipline: "running" as const, duration_min: null, objective: "", primary_target: "pace" as const });
  const moved = (from: string, to: string, at: string): VersionEvent[] => [
    { workout_id: "w", revision: 1, at: "2026-10-05T08:00:00Z", after: after(from) },
    { workout_id: "w", revision: 2, at, after: after(to) }
  ];
  const run = (from: string, to: string, at: string, as: RawActivity[], others: PlannedWorkout[] = []) => {
    const ws = asAssigned([wk("w", to, 45, { revision: 2 }), ...others], (id) => (id === "w" ? sentRow({ synced_date: from }) : sentRow({ remote_event_id: 6, synced_date: others[0]?.planned_date })), moved(from, to, at), WINDOW, TODAY);
    return matchWeek({ workouts: ws, activities: normalizeActivities(as, WINDOW), today: TODAY, params: DEFAULT_FEEDBACK_PARAMS, inPlan: () => true });
  };

  it("messa dal coach nel giorno in cui è stata fatta, dopo o prima di quello inviato: vale quel giorno", () => {
    expect(run("2026-10-14", "2026-10-16", "2026-10-17T08:00:00Z", [act("a", "2026-10-16", 45)]).sessions[0]).toMatchObject({ outcome: "completed", activity_ids: ["a"], date: "2026-10-16" });
    // Sul calendario e' ancora venerdi' 23: fatta il 19, il coach l'ha segnata il 20.
    expect(run("2026-10-23", "2026-10-19", "2026-10-20T08:00:00Z", [act("a", "2026-10-19", 45)])).toMatchObject({ neverSent: [], sessions: [{ outcome: "completed", activity_ids: ["a"] }] });
  });

  it("spostata prima e mai inviata: vale il giorno inviato; se lì non c'è nulla si guarda l'altro", () => {
    const early = "2026-10-12T08:00:00Z";
    const both = [act("inviato", "2026-10-14", 45), act("nuovo", "2026-10-16", 45)];
    expect(run("2026-10-14", "2026-10-16", early, both).sessions[0].activity_ids).toEqual(["inviato"]);
    expect(run("2026-10-14", "2026-10-16", early, [both[1]]).sessions[0]).toMatchObject({ activity_ids: ["nuovo"], date: "2026-10-16" });
    expect(run("2026-10-14", "2026-10-16", early, []).sessions[0]).toMatchObject({ outcome: "not_recorded", date: "2026-10-14" });
    // Anticipata senza inviarla e senza dirlo a cose fatte: l'atleta non l'ha mai avuta per quel giorno.
    expect(run("2026-10-23", "2026-10-19", early, [act("a", "2026-10-19", 45)])).toMatchObject({ neverSent: ["w"], sessions: [] });
  });

  it("nell'altro giorno viene prima la seduta che l'atleta aveva davvero", () => {
    const r = run("2026-10-14", "2026-10-16", "2026-10-12T08:00:00Z", [act("a", "2026-10-16", 45)], [wk("vera", "2026-10-16", 45)]);
    expect(r.sessions.map((s) => [s.workout_id, s.outcome])).toEqual([["w", "not_recorded"], ["vera", "completed"]]);
  });
});

describe("correzione di una seduta riconosciuta da sola", () => {
  const D = "2026-10-19";

  it("arriva l'attività giusta: si passa a quella", () => {
    const r = matched([wk("w", D, 45, done("breve"))], [act("breve", D, 5), act("giusta", D, 44)]);
    expect(r.completions).toEqual([]);
    expect(r.corrections).toMatchObject([{ workout_id: "w", from: "breve", completion: { activity_id: "giusta", outcome: "completed", snapshot: { activity_minutes: 44 } } }]);
  });

  it("la stessa attività, o un abbinamento diventato incerto: resta com'è", () => {
    expect(matched([wk("w", D, 45, done("a"))], [act("a", D, 44)]).corrections).toEqual([]);
    expect(matched([wk("w", D, 45, done("a"))], [act("a", D, 44), act("b", D, 46)]).corrections).toEqual([]);
    expect(matched([wk("w", D, 45, done("a"))], []).corrections).toEqual([]);
  });

  it("mai se ha scelto il coach o se è segnata a mano", () => {
    const as = [act("breve", D, 5), act("giusta", D, 44)];
    expect(matched([wk("w", D, 45, done("breve", D, { activity_choice: { included: ["breve"], excluded: [] } }))], as).corrections).toEqual([]);
    expect(matched([wk("w", D, 45, done("breve", D, { completion_source: "manual" }))], as).corrections).toEqual([]);
  });

  it("la sua attività è con certezza di un'altra seduta: torna senza", () => {
    const ws = [wk("vecchia", "2026-10-18", 45, done("a")), wk("nuova", D, 45, { remote_event_id: 9 })];
    const r = matched(ws, [act("a", D, 44, { paired_event_id: 9 })]);
    expect(r.corrections).toEqual([{ workout_id: "vecchia", from: "a", completion: null }]);
    expect(r.completions).toMatchObject([{ workout_id: "nuova", activity_id: "a" }]);
    expect(Object.values(NO_COMPLETION).every((v) => v === null)).toBe(true);
  });

  it("l'attività registrata è fuori dai giorni letti: non si sa nulla e non si tocca", () => {
    const week = { start: D, end: TODAY };
    const w = wk("w", D, 45, done("altrove", "2026-10-15"));
    expect(matched([w], [act("altra", D, 44)], week).corrections).toEqual([]);
    // Eliminata dall'atleta nei giorni letti: vale quella che c'e'.
    expect(matched([wk("w", "2026-10-15", 45, done("eliminata", "2026-10-15"))], [act("altra", "2026-10-15", 44)]).corrections).toMatchObject([{ from: "eliminata", completion: { activity_id: "altra" } }]);
  });

  it("l'attività abbinata a una seduta di un altro periodo resta sua: chi guarda giorni diversi non la rimbalza", () => {
    // La seduta di domenica 18, fatta lunedi' 19 e abbinata a mano; lunedi' c'e' un'altra corsa in programma.
    const ws = [wk("domenica", "2026-10-18", 45, { remote_event_id: 9 }), wk("lunedi", D, 45, { remote_event_id: 5 })];
    const as = [act("a", D, 44, { paired_event_id: 9 })];
    const card = matched(ws, as);
    expect(card.completions).toMatchObject([{ workout_id: "domenica", activity_id: "a" }]);
    expect(matched(ws, as, { start: D, end: TODAY })).toEqual({ completions: [], corrections: [] });
    // E al contrario: la settimana prima non ridà l'attività di martedi' alla seduta di domenica.
    const back = [wk("domenica", "2026-10-18", 45), wk("martedi", TODAY, 45, { remote_event_id: 9 })];
    expect(matched(back, [act("x", "2026-10-18", 44, { paired_event_id: 9 })], { start: "2026-10-12", end: "2026-10-18" })).toEqual({ completions: [], corrections: [] });
    // Scelta dal coach per una seduta di un altro periodo: lo stesso.
    const chosen = [wk("domenica", "2026-10-18", 45, done("a", D, { activity_choice: { included: ["a"], excluded: [] } })), ws[1]];
    expect(matched(chosen, [act("a", D, 44)], { start: D, end: TODAY }).completions).toEqual([]);
  });

  it("applicata una volta, la seconda non trova più nulla da correggere", () => {
    const as = [act("breve", D, 5), act("giusta", D, 44)];
    const c = matched([wk("w", D, 45, done("breve"))], as).corrections[0].completion!;
    expect(matched([wk("w", D, 45, done(c.activity_id))], as)).toEqual({ completions: [], corrections: [] });
  });
});

describe("evento rimasto in un giorno che deve venire", () => {
  const base = (over: Partial<SyncableWorkout> = {}): SyncableWorkout => ({
    id: "w", planned_date: "2026-10-19", discipline: "running", title: "Corsa", objective: "", notes_for_athlete: "", duration_min: null, structure: minutes(45),
    primary_target: "pace", status: "approved", revision: 2, completed_at: null, needs_review: null, ...over
  });
  const row = (over: Partial<SyncRow> = {}): SyncRow => ({
    workout_id: "w", remote_event_id: 100, synced_revision: 1, synced_date: "2026-10-23", remote_updated: "t1", state: "synced", pending_delete: false,
    create_uncertain: false, last_error: null, last_warning: null, synced_hash: intervalsPayloadHash(buildIntervalsEvent("w", base())), ...over
  });
  const remote = (date: string, paired?: boolean | null) => ({ events: [{ id: 100, updated: "t1", date, ...(paired === undefined ? {} : { paired }) }], missingIds: [] });
  const op = (w: SyncableWorkout, date: string, paired?: boolean | null, r = row()) => classifySyncOp(w, r, remote(date, paired), null, null, TODAY);
  const DONE = { completed_at: "2026-10-19T16:00:00Z" };

  it("già svolta: si propone di toglierla, mai se l'evento è abbinato all'attività o non si è potuto controllare", () => {
    expect(op(base(DONE), "2026-10-23", false)).toMatchObject({ kind: "delete", detail: "done", selected: true });
    expect(op(base(DONE), "2026-10-23", true)).toMatchObject({ kind: "same", detail: "completed" });
    expect(op(base(DONE), "2026-10-23", null)?.kind).toBe("same");
    expect(op(base(DONE), "2026-10-19", false)?.kind).toBe("same");
  });

  it("giorno passato e non svolta: si propone di toglierla; tolta, non si rimanda", () => {
    expect(op(base(), "2026-10-23", false)).toMatchObject({ kind: "delete", detail: "past" });
    // L'atleta l'ha fatta e l'ha abbinata a mano, o non si e' potuto controllare: resta dov'e'.
    expect(op(base(), "2026-10-23", true)?.kind).toBe("skip_past");
    expect(op(base(), "2026-10-23", null)?.kind).toBe("skip_past");
    expect(op(base(), "2026-10-23")?.kind).toBe("skip_past");
    const gone = classifySyncOp(base(), row({ state: "removed", remote_event_id: null }), { events: [], missingIds: [] }, null, null, TODAY)!;
    expect(gone.kind).toBe("skip_past");
    expect(isRunnable(gone)).toBe(false);
  });

  it("un giorno passato non si invia più: mai inviata, modificata, sparita o cambiata a mano", () => {
    const none = { events: [], missingIds: [] };
    const past = (r: SyncRow | null, snapshot: Parameters<typeof classifySyncOp>[2]) => classifySyncOp(base(), r, snapshot, null, null, TODAY)?.kind;
    const there = row({ synced_date: "2026-10-19" });
    expect(past(null, none)).toBe("skip_past");
    expect(past(there, remote("2026-10-19"))).toBe("skip_past");
    expect(past(there, { events: [], missingIds: [100] })).toBe("skip_past");
    expect(past(there, { events: [{ id: 100, updated: "t9", date: "2026-10-19" }], missingIds: [] })).toBe("skip_past");
    expect(past(row({ synced_date: "2026-10-19", synced_revision: 2 }), remote("2026-10-19"))).toBe("same");
    // Oggi e domani si inviano come sempre.
    expect(classifySyncOp(base({ planned_date: TODAY }), null, none, null, null, TODAY)?.kind).toBe("create");
  });

  it("nei badge una passata non è più da aggiornare né da riprovare; se è rimasta più avanti è da togliere", () => {
    const local = (r: SyncRow | null, over: Partial<SyncableWorkout> = {}) => localSyncState(base(over), r, TODAY);
    expect(local(row({ synced_date: "2026-10-19" }))).toBe("synced");
    expect(local(row({ synced_date: "2026-10-19", state: "error" }))).toBe("synced");
    expect(local(row({ remote_event_id: null, synced_revision: 0, state: "error" }))).toBe("none");
    expect(local(row())).toBe("pending_delete");
    expect(local(row({ synced_date: TODAY }), { planned_date: TODAY })).toBe("outdated");
  });

  it("una seduta ancora da fare non si propone mai, e senza il giorno dell'evento nemmeno", () => {
    expect(op(base({ planned_date: "2026-10-22" }), "2026-10-23")?.kind).toBe("update");
    expect(isLeftover(base(DONE), null, TODAY)).toBe(false);
    // Svolta oggi e prevista oggi: il suo evento di oggi resta.
    expect(isLeftover(base({ planned_date: TODAY, completed_at: `${TODAY}T07:00:00Z` }), TODAY, TODAY)).toBe(false);
  });

  it("prima di togliere si ricontrolla: giorno, attività abbinata, lettura non riuscita", async () => {
    const icu = (event: Awaited<ReturnType<IcuCall>>, one?: Awaited<ReturnType<IcuCall>>, recent: Awaited<ReturnType<IcuCall>> = ok([])): IcuCall =>
      async (_m, path) => (path.startsWith("/events/") ? event : path.startsWith("/activities?") ? recent : one!);
    const ok = (data: unknown) => ({ ok: true as const, status: 200, data });
    const ko = (status: number) => ({ ok: false as const, status, error: "no", uncertain: false });
    const w = { status: "approved" as const, planned_date: "2026-10-19", completed_at: DONE.completed_at, completed_activity_id: "i1" };
    const future = ok({ id: 100, start_date_local: "2026-10-23T00:00:00" });
    expect(await leftoverProblem(icu(future, ok({ id: "i1", paired_event_id: null })), w, 100, TODAY)).toBeNull();
    expect(await leftoverProblem(icu(future, ok({ id: "i1", paired_event_id: 100 })), w, 100, TODAY)).toMatchObject({ changed: true });
    expect(await leftoverProblem(icu(future, ko(500)), w, 100, TODAY)).toMatchObject({ changed: false });
    expect(await leftoverProblem(icu(ok({ id: 100, start_date_local: "2026-10-19T00:00:00" })), w, 100, TODAY)).toMatchObject({ changed: true });
    expect(await leftoverProblem(icu(ko(404)), w, 100, TODAY)).toBeNull();
    // Non ancora riconosciuta come svolta: basta che un'attivita' recente sia abbinata a quell'evento.
    const open = { ...w, completed_at: null, completed_activity_id: null };
    expect(await leftoverProblem(icu(future), open, 100, TODAY)).toBeNull();
    expect(await leftoverProblem(icu(future, undefined, ok([{ id: "i9", paired_event_id: 100 }])), open, 100, TODAY)).toMatchObject({ changed: true });
    expect(await leftoverProblem(icu(future, undefined, ko(500)), open, 100, TODAY)).toMatchObject({ changed: false });
    // Fra piu' attivita' scelte dal coach contano tutte, non solo la piu' lunga.
    const several = { ...w, activity_choice: { included: ["i1", "i2"] } };
    const byId: IcuCall = async (_m, path) => (path.startsWith("/events/") ? future : path.startsWith("/activities?") ? ok([{ id: "i1", paired_event_id: null }]) : ok({ id: "i2", paired_event_id: 100 }));
    expect(await leftoverProblem(byId, several, 100, TODAY)).toMatchObject({ changed: true });
  });
});
