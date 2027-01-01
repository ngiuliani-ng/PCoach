import { describe, expect, it } from "vitest";
import { absenceHash, absenceToSend, attemptHash, buildAbsenceEvent, foundAbsences, removeAbsence, sendAbsence, type AbsenceRow, type RemoteAbsence } from "@shared/workouts/absenceEvent.ts";
import type { IcuResult } from "@shared/workouts/icuClient.ts";

const row = (over: Partial<AbsenceRow> = {}): AbsenceRow => ({
  id: "a1", athlete_id: "A", kind: "illness", start_date: "2027-01-06", end_date: "2027-01-10", max_minutes: null, return_checked_at: null, remote_event_id: null, remote_hash: null,
  sync_state: null, last_error: null, adopted: false, pending_delete: false, ...over
});
const ok = (data: unknown): IcuResult => ({ ok: true, status: 200, data });
const ko = (status: number, uncertain = false): IcuResult => ({ ok: false, status, error: `errore ${status}`, uncertain });
/** Un calendario finto: risponde come Intervals.icu e tiene il conto delle chiamate. */
function calendar(events: RemoteAbsence[] = [], over: { post?: () => IcuResult; get?: () => IcuResult; dropExternal?: boolean } = {}) {
  const calls: string[] = [];
  const icu = async (method: string, path: string, body?: unknown): Promise<IcuResult> => {
    calls.push(`${method} ${path.split("?")[0]}`);
    const id = Number(/\/events\/(\d+)/.exec(path)?.[1]);
    const at = events.findIndex((e) => e.id === id);
    if (method === "GET") return over.get?.() ?? ok(events);
    if (method === "DELETE") return at < 0 ? ko(404) : (events.splice(at, 1), ok(null));
    if (method === "PUT") return at < 0 ? ko(404) : ok(events[at] = { ...events[at], ...(body as RemoteAbsence) });
    const made = { ...(body as RemoteAbsence), id: 50 + events.length, ...(over.dropExternal ? { external_id: null } : {}) };
    events.push(made);
    return over.post?.() ?? ok(made);
  };
  return { icu, calls, events };
}
const now = async () => undefined;

describe("l'assenza sul calendario", () => {
  it("dice solo «Assente», mai il motivo; la fine è la mezzanotte del giorno dopo", () => {
    const e = buildAbsenceEvent(row());
    expect(e).toEqual({ category: "HOLIDAY", start_date_local: "2027-01-06T00:00:00", end_date_local: "2027-01-11T00:00:00", name: "Assente", training_availability: "UNAVAILABLE", external_id: "pcoach:absence:a1" });
    expect(buildAbsenceEvent(row({ kind: "injury", max_minutes: 45 }))).toMatchObject({ category: "HOLIDAY", name: "Poco tempo: 45 min al giorno", training_availability: "LIMITED" });
  });
  it("si manda da due giorni in su, se non è passata, e solo se è cambiata", () => {
    const t = "2027-01-08";
    expect(absenceToSend(row(), t)).toBe(true);
    expect(absenceToSend(row({ end_date: "2027-01-06", start_date: "2027-01-06" }), "2027-01-05")).toBe(false);
    expect(absenceToSend(row(), "2027-01-11")).toBe(false);
    const sent = row({ remote_event_id: 9, remote_hash: absenceHash(row()) });
    expect(absenceToSend(sent, t)).toBe(false);
    expect(absenceToSend({ ...sent, kind: "away" }, t)).toBe(false);
    expect(absenceToSend({ ...sent, end_date: "2027-01-06" }, t)).toBe(true);
    expect(absenceToSend({ ...sent, pending_delete: true }, t)).toBe(true);
  });
  it("creata una volta sola, anche se la risposta si perde", async () => {
    const c = calendar();
    expect(await sendAbsence(c.icu, row(), now)).toEqual({ ok: true, id: 50 });
    expect(await sendAbsence(c.icu, row(), now)).toEqual({ ok: true, id: 50 });
    expect(c.events).toHaveLength(1);
    const lost = calendar([], { post: () => ko(0, true), dropExternal: true });
    expect(await sendAbsence(lost.icu, row(), now)).toEqual({ ok: true, id: 50 });
    expect(await sendAbsence(lost.icu, row({ sync_state: "error" }), now)).toEqual({ ok: true, id: 50 });
    expect(lost.events).toHaveLength(1);
    const blind = calendar([], { get: () => ko(500) });
    expect((await sendAbsence(blind.icu, row(), now)).ok).toBe(false);
    expect(blind.calls).toEqual(["GET /events"]);
  });
  it("esito incerto: si cerca anche dopo aver cambiato i giorni, e un'assenza diventata di un giorno non ne crea un'altra", async () => {
    const c = calendar([], { post: () => ko(0, true) });
    const first = row();
    const tried = { ...first, remote_hash: attemptHash(first), sync_state: "error" as const };
    c.events.push({ ...buildAbsenceEvent(first), id: 90 });
    const moved = { ...tried, start_date: "2027-01-20", end_date: "2027-01-24" };
    expect(JSON.parse(attemptHash(moved)).slice(0, 2)).toEqual(["2027-01-06", "2027-01-24"]);
    expect(await sendAbsence(c.icu, moved, now)).toEqual({ ok: true, id: 90 });
    expect(c.events).toHaveLength(1);
    const short = { ...tried, end_date: "2027-01-06" };
    expect(absenceToSend(short, "2027-01-05")).toBe(true);
    expect(await sendAbsence(c.icu, short, now)).toEqual({ ok: true, id: 90 });
    const none = calendar();
    expect(await sendAbsence(none.icu, short, now)).toEqual({ ok: true, id: null });
    expect(none.events).toHaveLength(0);
  });
  it("tolta mentre l'esito era incerto: si cerca l'evento e si toglie", async () => {
    const c = calendar([{ ...buildAbsenceEvent(row()), id: 90 }]);
    const gone = row({ sync_state: "error", pending_delete: true });
    expect([absenceToSend(gone, "2027-01-05"), absenceToSend(row({ pending_delete: true }), "2027-01-05")]).toEqual([true, false]);
    expect(await removeAbsence(c.icu, gone)).toEqual({ ok: true, id: null });
    expect(c.events).toHaveLength(0);
  });
  it("se Intervals.icu salva altri giorni lo dice, senza perdere l'evento", async () => {
    const c = calendar([], { post: () => ok({ id: 70, start_date_local: "2027-01-06T00:00:00", end_date_local: "2027-01-10T00:00:00" }) });
    expect(await sendAbsence(c.icu, row(), now)).toMatchObject({ ok: false, id: 70, error: expect.stringContaining("giorni diversi") });
  });
  it("un evento dell'atleta tiene nome e tipo, e non si toglie", async () => {
    const c = calendar([{ id: 7, category: "SICK", name: "Influenza", start_date_local: "2027-01-06T00:00:00", end_date_local: "2027-01-08T00:00:00" }]);
    const mine = row({ remote_event_id: 7, adopted: true });
    expect(await sendAbsence(c.icu, mine, now)).toEqual({ ok: true, id: 7 });
    expect(c.events[0]).toMatchObject({ category: "SICK", name: "Influenza", end_date_local: "2027-01-11T00:00:00" });
    expect(await removeAbsence(c.icu, mine)).toEqual({ ok: true, id: null });
    expect(c.events).toHaveLength(1);
  });
  it("tolta: via l'evento; se non c'è già più va bene lo stesso", async () => {
    const c = calendar([{ id: 7, start_date_local: "2027-01-06T00:00:00" }]);
    expect((await removeAbsence(c.icu, row({ remote_event_id: 7 }))).ok).toBe(true);
    expect((await removeAbsence(c.icu, row({ remote_event_id: 7 }))).ok).toBe(true);
    expect(c.events).toHaveLength(0);
    expect(await sendAbsence(c.icu, row({ remote_event_id: 7 }), now)).toMatchObject({ ok: false, missing: true });
  });
  it("le assenze scritte dall'atleta si trovano, tranne quelle già note o già segnate", () => {
    const ev = (id: number, from: string, to: string | null, over: Partial<RemoteAbsence> = {}): RemoteAbsence => ({ id, category: "HOLIDAY", start_date_local: `${from}T00:00:00`, end_date_local: to && `${to}T00:00:00`, ...over });
    const found = foundAbsences([
      ev(1, "2027-01-20", "2027-01-23", { category: "SICK" }), ev(2, "2027-01-06", "2027-01-08"), ev(3, "2027-01-25", null), ev(4, "2027-01-26", "2027-01-27", { external_id: "pcoach:absence:x" }),
      ev(5, "2027-01-28", "2027-01-29"), ev(6, "2026-12-20", "2026-12-24"), ev(7, "2027-02-01", "2027-02-02", { category: "NOTE" })
    ], [row()], [5], "2027-01-01");
    expect(found).toEqual([{ id: 1, kind: "illness", start_date: "2027-01-20", end_date: "2027-01-22" }, { id: 3, kind: "away", start_date: "2027-01-25", end_date: "2027-01-25" }]);
    // L'atleta ha cambiato le date di un'assenza gia' aggiunta: si dice, se PCoach non ha le sue ancora da inviare.
    const own = row({ remote_event_id: 1, adopted: true });
    const changed = (a: AbsenceRow) => foundAbsences([ev(1, "2027-01-08", "2027-01-15", { category: "SICK" })], [a], [], "2027-01-01").map((f) => f.end_date);
    expect([changed({ ...own, remote_hash: absenceHash(own) }), changed(own), changed({ ...own, adopted: false, remote_hash: absenceHash(own) })]).toEqual([["2027-01-14"], [], []]);
  });
});
