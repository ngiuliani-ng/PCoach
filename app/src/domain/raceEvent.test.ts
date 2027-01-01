import { describe, expect, it } from "vitest";
import { buildRaceEvent, foundRaces, movedRaces, raceHash, raceId, raceTasks, removeRace, sameRace, sendRace, triedDays, triedHash, undecided, type FoundRace, type Race, type RaceRow } from "@shared/workouts/raceEvent.ts";
import { pushProblems, watchOf } from "@shared/workouts/watch.ts";
import type { IcuResult } from "@shared/workouts/icuClient.ts";

const today = "2026-10-10";
const race = (o: Partial<Race> = {}): Race => ({ id: "g1", name: "Maratona dei Colli", date: "2026-11-29", discipline: "running", distance_or_duration: "42,2 km", priority: "A", ...o });
const row = (o: Partial<RaceRow> = {}): RaceRow => ({ athlete_id: "A", race_id: "g1", name: "Maratona dei Colli", race_date: "2026-11-29", remote_event_id: 7, remote_hash: raceHash(race()), sync_state: "synced", last_error: null, adopted: false, ...o });
type Event = { id: number; category: string; name: string; type?: string; external_id?: string | null; start_date_local: string };
const event = (o: Partial<Event> = {}): Event => ({ id: 30, category: "RACE_B", name: "La mia gara", type: "Run", external_id: null, start_date_local: "2026-11-28T09:30:00", ...o });
const ok = (data: unknown): IcuResult => ({ ok: true, status: 200, data });
const ko = (status: number, uncertain = false): IcuResult => ({ ok: false, status, error: `errore ${status}`, uncertain });
/** Un calendario finto, che tiene il conto delle scritture. */
function calendar(events: Event[] = [], o: { post?: (body: Record<string, unknown>) => IcuResult | null; dropExternal?: boolean } = {}) {
  const calls: string[] = [];
  const icu = async (method: string, path: string, body?: unknown): Promise<IcuResult> => {
    if (method !== "GET") calls.push(`${method} ${JSON.stringify(body ?? null)}`);
    const id = Number(/\/events\/(\d+)/.exec(path)?.[1]);
    const at = events.findIndex((e) => e.id === id);
    if (id && at < 0) return ko(404);
    if (method === "GET") return ok(id ? events[at] : events.filter((e) => { const d = e.start_date_local.slice(0, 10); return d >= /oldest=([\d-]+)/.exec(path)![1] && d <= /newest=([\d-]+)/.exec(path)![1]; }));
    if (method === "DELETE") { events.splice(at, 1); return ok(null); }
    if (method === "PUT") return ok(events[at] = { ...events[at], ...(body as Event) });
    const refused = o.post?.(body as Record<string, unknown>);
    if (refused && !refused.ok && !refused.uncertain) return refused;
    const made = { ...(body as Event), id: 50 + events.length, ...(o.dropExternal ? { external_id: null } : {}) };
    events.push(made);
    return refused ?? ok(made);
  };
  return { icu, calls, events };
}
const now = async () => undefined;

describe("che cosa manca sul calendario", () => {
  const tasks = (races: Race[], rows: RaceRow[] = []) => raceTasks(races, rows, today).map((t) => [t.id, t.op, t.before, t.date]);
  it("una gara nuova va mandata; già uguale, passata, senza nome o senza giorno no", () => {
    expect(tasks([race()])).toEqual([["g1", "create", null, "2026-11-29"]]);
    expect(tasks([race()], [row()])).toEqual([]);
    for (const o of [{ date: "2026-10-09" }, { name: " " }, { date: "" }, { date: "2026-13-40" }]) expect(tasks([race(o)])).toEqual([]);
  });
  it("cambia solo ciò che si vede sul calendario: l'obiettivo e il tapering restano qui", () => {
    expect(tasks([race({ date: "2026-12-06" })], [row()])).toEqual([["g1", "update", "2026-11-29", "2026-12-06"]]);
    expect(tasks([race({ priority: "B" })], [row()])).toHaveLength(1);
    expect(tasks([{ ...race(), target_result: "sub 3h", taper_weeks: 2 } as Race], [row()])).toEqual([]);
  });
  it("tolta dalla scheda, senza più un giorno, o spostata nel passato: si toglie", () => {
    for (const races of [[], [race({ date: "" })], [race({ date: "2026-10-01" })]]) expect(tasks(races, [row()])).toEqual([["g1", "delete", "2026-11-29", null]]);
    expect(tasks([], [row({ race_date: "2026-10-09" })])).toEqual([]);
    expect(tasks([], [row({ adopted: true })])).toEqual([]);
    // Di una creazione senza risposta non si sa: si controlla anche per toglierla.
    expect(tasks([], [row({ remote_event_id: null, sync_state: "error" })])).toHaveLength(1);
  });
  it("le gare scritte prima hanno un identificativo ricavato, sempre uguale", () => {
    const old = race({ id: undefined });
    expect(raceId(old)).toBe(raceId({ ...old, priority: "C" }));
    expect(raceId(old)).not.toBe(raceId({ ...old, date: "2026-11-30" }));
    expect(tasks([old, { ...old }])).toHaveLength(1);
  });
});

describe("mandare una gara", () => {
  const send = (c: ReturnType<typeof calendar>, r: Race, o: RaceRow | null = null, ignored: number[] = []) => sendRace(c.icu, r, o, [r], o ? [o] : [], today, { ignored, sleep: now });
  const lost = (...days: string[]) => row({ remote_event_id: null, sync_state: "error", race_date: days.at(-1), remote_hash: days.reduce<string>((h, d) => triedHash(row({ remote_event_id: null, sync_state: "error", remote_hash: h, race_date: days[0] }), d), "") });
  it("nome, giorno, priorità, sport e distanza; mai l'obiettivo", async () => {
    expect(buildRaceEvent({ ...race(), target_result: "sub 3h" } as Race)).toEqual({ category: "RACE_A", start_date_local: "2026-11-29T00:00:00", name: "Maratona dei Colli", type: "Run", description: "42,2 km", external_id: "pcoach:race:g1" });
    const c = calendar();
    expect(await send(c, race())).toEqual({ ok: true, id: 50, date: "2026-11-29" });
    expect(await send(c, race())).toEqual({ ok: true, id: 50, date: "2026-11-29" });
    expect(c.events).toHaveLength(1);
  });
  it("risposta persa: si riconosce subito, anche senza identificativo", async () => {
    const c = calendar([], { post: () => ko(0, true), dropExternal: true });
    expect(await send(c, race())).toMatchObject({ ok: true, id: 50 });
    expect(c.events).toHaveLength(1);
  });
  it("risposta persa, poi cambia il giorno: si cerca in tutti i giorni provati", async () => {
    expect(triedDays(lost("2026-11-29", "2026-12-20"))).toEqual(["2026-11-29", "2026-12-20"]);
    expect(triedDays(row({ remote_event_id: null, sync_state: "error", remote_hash: null }))).toEqual(["2026-11-29"]);
    expect(triedDays(row())).toEqual([]);
    const there = () => calendar([event({ id: 7, name: "Maratona dei Colli", external_id: "pcoach:race:g1", start_date_local: "2026-11-29T00:00:00" })]);
    const c = there();
    expect(await send(c, race({ date: "2026-12-20" }), lost("2026-11-29", "2026-12-20"))).toEqual({ ok: true, id: 7, date: "2026-12-20" });
    expect(c.events).toHaveLength(1);
    const gone = there();
    expect(await removeRace(gone.icu, lost("2026-11-29", "2026-12-20"))).toEqual({ ok: true });
    expect(gone.events).toEqual([]);
  });
  it("con lo stesso nome e giorno può averla scritta l'atleta: si chiede, e non si toglie mai", async () => {
    const theirs = event({ name: "Maratona dei Colli", start_date_local: "2026-11-29T09:00:00" });
    const c = calendar([theirs]);
    for (const r of [null, lost("2026-11-29")]) expect(await send(c, race(), r)).toMatchObject({ ok: false, ask: { id: 30 } });
    expect(await removeRace(c.icu, lost("2026-11-29"))).toEqual({ ok: true });
    expect(c.calls).toEqual([]);
    expect(c.events).toEqual([theirs]);
  });
  it("che l'esito non si sa si segna solo subito prima di creare", async () => {
    const marks: string[] = [];
    const o = { sleep: now, beforeCreate: async () => { marks.push("segnata"); return true; } };
    const down = async (): Promise<IcuResult> => ko(503);
    expect(await sendRace(down, race(), null, [race()], [], today, o)).toMatchObject({ ok: false, uncertain: false });
    expect(marks).toEqual([]);
    expect(await sendRace(calendar([], { post: () => ko(422) }).icu, race(), null, [race()], [], today, o)).toMatchObject({ ok: false, uncertain: false });
    expect(marks).toHaveLength(1);
    const c = calendar();
    expect(await sendRace(c.icu, race(), null, [race()], [], today, { sleep: now, beforeCreate: async () => false })).toMatchObject({ ok: false });
    expect(c.events).toEqual([]);
  });
  it("l'atleta l'ha spostata: non si rimette il giorno di prima senza chiedere", async () => {
    const c = calendar([event({ id: 7, start_date_local: "2026-12-06T09:00:00" })]);
    expect(await send(c, race({ priority: "B" }), row({ adopted: true }))).toMatchObject({ ok: false, ask: { id: 7, race: "g1", date: "2026-12-06" } });
    expect(c.calls).toEqual([]);
    // Il coach ha visto il giorno nuovo e vuole il suo; oppure ha scelto proprio quello dell'atleta.
    expect(await send(c, race({ priority: "B" }), row({ adopted: true, race_date: "2026-12-06" }))).toMatchObject({ ok: true, date: "2026-11-29" });
    expect(await send(calendar([event({ id: 7, start_date_local: "2026-12-06T09:00:00" })]), race({ date: "2026-12-06" }), row({ adopted: true }))).toMatchObject({ ok: true, date: "2026-12-06" });
  });
  it("se l'atleta ne ha già scritta una simile non si scrive niente, e si chiede", async () => {
    const c = calendar([event()]);
    expect(await send(c, race())).toMatchObject({ ok: false, ask: { id: 30, name: "La mia gara", date: "2026-11-28", priority: "B" } });
    expect(c.calls).toEqual([]);
    expect(await send(c, race(), null, [30])).toMatchObject({ ok: true });
    for (const o of [{ type: "Ride" }, { start_date_local: "2026-11-26T00:00:00" }]) expect(await send(calendar([event(o)]), race())).toMatchObject({ ok: true });
  });
  it("è la stessa: si tiene il suo evento, con il suo nome e la sua ora", async () => {
    const c = calendar([event({ start_date_local: "2026-11-29T09:30:00" })]);
    expect(await send(c, race({ intervals_event_id: 30 }))).toEqual({ ok: true, id: 30, date: "2026-11-29" });
    expect(c.events).toEqual([{ ...event(), category: "RACE_A", start_date_local: "2026-11-29T09:30:00" }]);
    // L'atleta l'ha tolta dopo: il coach la manda, e ne nasce una sola.
    const gone = calendar();
    expect(await send(gone, race({ intervals_event_id: 30 }))).toMatchObject({ ok: true, id: 50 });
  });
  it("spostata: è sempre lo stesso evento", async () => {
    const c = calendar([event({ id: 7, name: "Maratona dei Colli", external_id: "pcoach:race:g1", start_date_local: "2026-11-29T00:00:00" })]);
    expect(await send(c, race({ date: "2026-12-06" }), row())).toEqual({ ok: true, id: 7, date: "2026-12-06" });
    expect(c.events).toHaveLength(1);
    expect(await send(calendar(), race({ date: "2026-12-06" }), row())).toMatchObject({ ok: false, missing: true });
  });
  it("un tipo non accettato si scrive senza tipo", async () => {
    const c = calendar([], { post: (b) => (b.type === "Other" ? ko(422) : null) });
    expect(await send(c, race({ discipline: "triathlon" }))).toMatchObject({ ok: true });
    expect(c.calls).toHaveLength(2);
  });
  it("si toglie solo un evento di PCoach", async () => {
    const c = calendar([event({ id: 7 })]);
    expect(await removeRace(c.icu, row({ adopted: true }))).toEqual({ ok: true });
    expect(c.events).toHaveLength(1);
    expect(await removeRace(c.icu, row())).toEqual({ ok: true });
    expect(await removeRace(c.icu, row())).toEqual({ ok: true });
    expect(c.events).toHaveLength(0);
  });
});

describe("gare scritte dall'atleta", () => {
  it("si segnalano quelle che PCoach non ha", () => {
    const mine = { ...event(), id: 7, external_id: "pcoach:race:g1" };
    const found = (events: Event[], races: Race[] = [], rows: RaceRow[] = [], ignored: number[] = []) => foundRaces(events, races, rows, ignored, today).map((f) => f.id);
    expect(found([event(), mine, event({ id: 31, start_date_local: "2026-10-01T00:00:00" }), event({ id: 32, category: "WORKOUT" })])).toEqual([30]);
    expect(found([event()], [race({ intervals_event_id: 30 })])).toEqual([]);
    expect(found([event()], [race()], [row({ remote_event_id: 30, adopted: true })])).toEqual([]);
    expect(found([event()], [], [], [30])).toEqual([]);
    // Tolta dalla scheda dopo averla presa dal calendario: torna fra quelle da decidere.
    expect(found([event()], [], [row({ remote_event_id: 30, adopted: true })])).toEqual([30]);
  });
  it("quelle che ha spostato o tolto si segnalano, finché non si decide", async () => {
    const at = (day: string) => event({ id: 7, external_id: "pcoach:race:g1", start_date_local: `${day}T00:00:00` });
    const moved = async (events: Event[], r = race(), rw = row(), ignored: number[] = [], all = events) => movedRaces(calendar(all).icu, events, [r], [rw], ignored, today, "2027-10-10");
    expect(await moved([at("2026-11-29")])).toEqual([]);
    const [f] = await moved([at("2026-12-06")]);
    expect(f).toEqual({ id: 7, name: "Maratona dei Colli", date: "2026-12-06", priority: "A", discipline: "running", distance: "", race: "g1" });
    // Il coach l'ha gia' spostata li': resta solo da aggiornare.
    expect(await moved([at("2026-12-06")], race({ date: "2026-12-06" }))).toEqual([]);
    expect(await moved([])).toMatchObject([{ id: 7, gone: true, race: "g1" }]);
    expect(await moved([], race(), row(), [7])).toEqual([]);
    // Fuori dall'elenco ma c'e' ancora: si legge da sola.
    expect(await moved([], race(), row(), [], [at("2028-01-10")])).toMatchObject([{ date: "2028-01-10" }]);
    expect(await moved([], race(), row({ race_date: "2026-10-01" }))).toEqual([]);

    const open = (x: FoundRace, r: Race[], rows: RaceRow[]) => undecided([x], r, rows).length;
    expect(open(f, [race()], [row()])).toBe(1);
    expect(open(f, [race({ date: "2026-12-06" })], [row()])).toBe(0);
    expect(open(f, [race()], [row({ race_date: "2026-12-06", remote_hash: null })])).toBe(0);
    expect(open(f, [], [row()])).toBe(0);
    expect(open({ ...f, gone: true }, [race()], [row()])).toBe(1);
    expect(open({ ...f, gone: true }, [race()], [row({ remote_event_id: 9 })])).toBe(0);
  });
  it("«È la stessa?» solo con stesso sport e al massimo due giorni, la più vicina", () => {
    const f = { date: "2026-11-28", discipline: "running" };
    expect(sameRace(f, [race({ id: "a", date: "2026-11-26" }), race({ id: "b" })], [])?.id).toBe("b");
    expect(sameRace(f, [race({ date: "2026-12-01" }), race({ id: "x", discipline: "cycling" })], [])).toBeNull();
    expect(sameRace(f, [race()], [row()])).toBeNull();
    expect(sameRace({ ...f, discipline: "other" }, [race({ discipline: "triathlon" })], [])?.id).toBe("g1");
  });
});

describe("invio all'orologio", () => {
  const uploads = { icu_garmin_upload_workouts: false, suunto_upload_workouts: false };
  it("acceso, spento, o non si sa", () => {
    expect(watchOf({ ...uploads, icu_garmin_upload_workouts: true, email: "x", icu_api_key: "segreta" }, { garmin_training_connected: true })).toEqual({ state: "on", service: "Garmin" });
    expect(watchOf(uploads, { garmin_training_connected: true })).toEqual({ state: "off", service: "Garmin" });
    expect(watchOf(uploads, {})).toEqual({ state: "off", service: null });
    // Acceso ma scollegato non arriva niente; con un Polar non lo dice nessuno.
    expect(watchOf({ ...uploads, icu_garmin_upload_workouts: true }, { garmin_training_connected: false }).state).toBe("off");
    expect(watchOf(uploads, { polar_connected: true }).state).toBe("unknown");
    for (const [a, c] of [[null, {}], [uploads, null], [{}, {}]]) expect(watchOf(a, c).state).toBe("unknown");
  });
  it("le sedute non arrivate, con l'ultimo errore", () => {
    expect(pushProblems([{ id: 1, push_errors: [{ service: "GARMIN", message: "vecchio" }, { service: "GARMIN", message: "non valida" }] }, { id: 2, push_errors: [] }, { id: 3 }])).toEqual([{ event_id: 1, service: "Garmin", message: "non valida" }]);
    expect(pushProblems(null)).toEqual([]);
  });
});
