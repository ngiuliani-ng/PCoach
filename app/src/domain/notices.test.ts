import { describe, expect, it } from "vitest";
import { buildNotices, timeToLive, unsentDay, type NoticeFacts, type PendingWorkout } from "@shared/push/notices.ts";

const today = "2026-10-10"; // sabato
const facts = (o: Partial<NoticeFacts> = {}): NoticeFacts => ({ today, hour: 7, feedbackHour: null, names: { a: "Giulia", b: "Marco", c: "Elena" }, unsent: [], reviews: [], plans: [], invalidKeys: [], unsureKeys: [], told: new Set(), ...o });
const titles = (o: Partial<NoticeFacts>) => buildNotices(facts(o)).notices.map((n) => n.title);

describe("notifiche al coach: che cosa e quando", () => {
  it("senza niente da dire non arriva niente", () => expect(titles({})).toEqual([]));

  it("una seduta non partita suona subito, una volta per atleta e giorno", () => {
    const unsent = [{ athlete_id: "a", date: "2026-10-11", missing: true }, { athlete_id: "a", date: "2026-10-11", missing: false }, { athlete_id: "b", date: today, missing: false }];
    const first = buildNotices(facts({ unsent }));
    expect(first.notices.map((n) => n.title)).toEqual(["Marco: calendario di oggi da aggiornare", "Giulia: seduta di domani non partita"]);
    expect(first.notices[1].url).toBe("#/atleta/a/piano?settimana=2026-10-05");
    expect(titles({ unsent, told: new Set(first.notices.flatMap((n) => n.keys)) })).toEqual([]);
  });

  it("una segnalazione per oggi o domani suona subito, senza il motivo (ADR 0103)", () => {
    const report = (id: string, athlete_id: string, from_day: string, o: object = {}) => ({ id, athlete_id, reason: "ill" as const, from_day, to_day: from_day, state: "open" as const, words: "febbre", ...o }) as never;
    const reports = [report("1", "b", "2026-10-11", { reason: "cannot" }), report("2", "a", today), report("3", "a", today, { reason: "low_energy" }), report("4", "c", "2026-10-13"), report("5", "c", today, { state: "answered" })];
    const first = buildNotices(facts({ hour: 15, reports })).notices;
    expect(first.map((n) => [n.title, n.body, n.keys.length])).toEqual([["Giulia: segnalazione per oggi", "", 2], ["Marco: segnalazione per domani", "", 1]]);
    expect(JSON.stringify(first)).not.toMatch(/febbre|ill|malat/);
    expect(titles({ hour: 15, reports, told: new Set(first.flatMap((n) => n.keys)) })).toEqual([]);
    expect(titles({ hour: 22, reports })).toEqual([]);
  });

  it("dalle 21 alle 7 non suona niente; alle 7 arriva ciò che vale ancora", () => {
    const unsent = [{ athlete_id: "a", date: today, missing: true }];
    for (const hour of [21, 23, 0, 6]) expect(titles({ hour, unsent, invalidKeys: ["b"] })).toEqual([]);
    expect(titles({ hour: 7, unsent, invalidKeys: ["b"] })).toEqual(["Giulia: seduta di oggi non partita", "Chiave di Intervals.icu non valida: Marco"]);
  });

  it("un riepilogo solo al giorno, con ciò che è nuovo", () => {
    const o = { reviews: [{ id: "r1", athlete_id: "a", state: "ready" as const }, { id: "r2", athlete_id: "b", state: "ready" as const }, { id: "r3", athlete_id: "c", state: "failed" as const }], plans: [{ athlete_id: "b", end_date: "2026-10-17" }, { athlete_id: "c", end_date: "2026-10-18" }], invalidKeys: ["c"] };
    const [n, ...rest] = buildNotices(facts(o)).notices;
    expect(rest).toEqual([]);
    expect([n.title, n.body]).toEqual(["2 feedback da leggere", "Feedback non riuscito: Elena\nFinisce il piano di Marco\nChiave di Intervals.icu non valida: Elena"]);
    expect(n.url).toBe("#/");
    // Lo stesso giorno non ne arriva un altro; il giorno dopo solo il piano che nel frattempo e' entrato nei sette giorni.
    expect(titles({ ...o, told: new Set(n.keys), plans: [...o.plans, { athlete_id: "a", end_date: today }] })).toEqual([]);
    const later = new Set(n.keys.filter((k) => !k.startsWith("summary:")));
    expect(titles({ ...o, today: "2026-10-11", told: later })).toEqual(["Finisce il piano di Elena"]);
  });

  it("un piano già finito non si annuncia", () => expect(titles({ plans: [{ athlete_id: "a", end_date: "2026-10-09" }] })).toEqual([]));

  it("il giorno del feedback il riepilogo aspetta che siano pronti, ma non per sempre", () => {
    const day = (hour: number, reviews: NoticeFacts["reviews"]) => titles({ hour, feedbackHour: 8, reviews, invalidKeys: ["b"] });
    const ready = { id: "r1", athlete_id: "a", state: "ready" as const };
    expect(day(7, [])).toEqual([]);
    expect(day(8, [ready, { id: "r2", athlete_id: "b", state: "working" }])).toEqual([]);
    expect(day(8, [ready])).toEqual(["1 feedback da leggere"]);
    expect(day(11, [ready, { id: "r2", athlete_id: "b", state: "working" }])).toEqual(["1 feedback da leggere"]);
    expect(day(11, [])).toEqual(["Chiave di Intervals.icu non valida: Marco"]);
    expect(day(12, [ready])).toEqual([]);
  });

  it("il riepilogo è quello delle 7: ciò che succede dopo aspetta domani", () => {
    for (const hour of [8, 15, 20]) expect(titles({ hour, invalidKeys: ["b"] })).toEqual([]);
    expect(titles({ hour: 7, invalidKeys: ["b"] })).toHaveLength(1);
  });

  it("una chiave tornata valida si può ridire se si rompe ancora", () => {
    const told = new Set(["key:a", "key:b", "plan:a:2026-10-12"]);
    expect(buildNotices(facts({ told, invalidKeys: ["b"] })).forget).toEqual(["key:a"]);
    expect(buildNotices(facts({ told, invalidKeys: ["b"], hour: 23 })).forget).toEqual(["key:a"]);
    // Intervals.icu non ha risposto: della chiave non si sa, e non si ridice domani.
    expect(buildNotices(facts({ told, invalidKeys: ["b"], unsureKeys: ["a"] })).forget).toEqual([]);
  });

  it("non resta in attesa oltre le 21", () => {
    expect(timeToLive(7, 0)).toBe(14 * 3600);
    expect(timeToLive(20, 30)).toBe(1800);
  });
});

describe("seduta di oggi o domani non arrivata", () => {
  const now = new Date("2026-10-10T10:00:00Z");
  const synced = { state: "synced", remote_event_id: 5, synced_revision: 2, synced_date: "2026-10-11", pending_delete: false };
  const w = (o: Partial<PendingWorkout> = {}): PendingWorkout => ({ athlete_id: "a", status: "approved", planned_date: "2026-10-11", updated_at: "2026-10-10T08:00:00Z", revision: 2, completed_at: null, needs_review: null, sync: synced, ...o });
  const day = (o: Partial<PendingWorkout>) => unsentDay(w(o), today, now);

  it("a posto, bozza, da verificare, svolta, lontana o appena cambiata: niente", () => {
    for (const o of [{}, { status: "draft", sync: null }, { needs_review: "zone", sync: null }, { completed_at: "2026-10-10T07:00:00Z", sync: null }, { planned_date: "2026-10-12", sync: null }, { sync: null, updated_at: "2026-10-10T09:30:00Z" }, { sync: { ...synced, state: "unlinked" } }]) expect(day(o)).toBeNull();
  });
  it("mai arrivata, o tolta e rimessa", () => {
    expect(day({ sync: null })).toEqual({ date: "2026-10-11", missing: true });
    expect(day({ sync: { ...synced, remote_event_id: null, state: "error" } })).toEqual({ date: "2026-10-11", missing: true });
    expect(day({ sync: { ...synced, state: "removed" } })).toEqual({ date: "2026-10-11", missing: true });
  });
  it("cambiata, spostata o non riuscita: il calendario è da aggiornare", () => {
    expect(day({ revision: 3 })).toEqual({ date: "2026-10-11", missing: false });
    expect(day({ sync: { ...synced, state: "error" } })).toEqual({ date: "2026-10-11", missing: false });
    // Spostata a giovedi', ma sul calendario e' ancora domani.
    expect(day({ planned_date: "2026-10-15", revision: 3 })).toEqual({ date: "2026-10-11", missing: false });
  });
  it("tolta in PCoach e ancora sul calendario", () => {
    expect(day({ status: "cancelled", sync: { ...synced, pending_delete: true } })).toEqual({ date: "2026-10-11", missing: false });
    expect(day({ status: "cancelled", sync: { ...synced, pending_delete: true, synced_date: "2026-10-14" } })).toBeNull();
    expect(day({ status: "superseded", sync: synced })).toBeNull();
  });
});
