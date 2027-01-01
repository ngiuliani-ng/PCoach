import { describe, expect, it } from "vitest";
import type { SyncRow } from "@shared/workouts/sync.ts";
import { buildIntervalsEvent, intervalsPayloadHash, remoteEventHash } from "@shared/workouts/intervals.ts";
import { buildSend, heirOf, isApprovable, unsentOf, weeksBetween, type SendableWorkout } from "./sendPlan";

const w = (id: string, over: Partial<SendableWorkout> = {}): SendableWorkout => ({
  id, planned_date: "2027-01-05", discipline: "running", title: id, objective: "", notes_for_athlete: "", duration_min: null,
  structure: { version: 2, steps: [{ kind: "step", role: "steady", duration: { type: "time", seconds: 2700 }, target: { zone: 2 } }] },
  primary_target: "pace", status: "approved", revision: 1, completed_at: null, needs_review: null, superseded_by: null, ...over
} as SendableWorkout);
const row = (x: SendableWorkout, event: number, over: Partial<SyncRow> = {}): SyncRow => ({
  workout_id: x.id, remote_event_id: event, synced_revision: 1, synced_date: x.planned_date, remote_updated: "t1", state: "synced",
  pending_delete: x.status === "superseded" || x.status === "cancelled", create_uncertain: false, last_error: null, last_warning: null,
  synced_hash: intervalsPayloadHash(buildIntervalsEvent(x.id, x)), ...over
});
const run = (workouts: SendableWorkout[], rows: SyncRow[], over: Partial<Parameters<typeof buildSend>[0]> = {}) => {
  const r = buildSend({
    workouts, rows: Object.fromEntries(rows.map((x) => [x.workout_id, x])), alignment: null, from: "2027-01-04", to: "2027-01-17", today: "2027-01-04",
    remote: { events: rows.filter((x) => x.remote_event_id != null).map((x) => ({ id: x.remote_event_id!, updated: "t1" })), missingIds: [] }, ...over
  });
  return { steps: r.steps.map((s) => `${s.week.slice(5)} ${s.op} ${s.workoutId}`), holds: r.holds.map((h) => `${h.reason} ${h.workoutId}`) };
};

describe("«Applica e invia» (ADR 0082)", () => {
  it("settimane di un periodo che comincia a metà settimana", () => {
    expect(weeksBetween("2027-01-06", "2027-01-17")).toEqual(["2027-01-04", "2027-01-11"]);
  });

  it("si approvano solo le bozze senza nulla da verificare", () => {
    expect(isApprovable(w("a", { status: "draft" }))).toBe(true);
    expect(isApprovable(w("a", { status: "draft", needs_review: "Troppo lunga" }))).toBe(false);
    expect(isApprovable(w("a"))).toBe(false);
  });

  it("settimana per settimana, le rimozioni dopo gli invii; ciò che è fuori dal periodo non si tocca", () => {
    const old = w("vecchia", { status: "superseded", superseded_by: "nuova" });
    const list = [w("dopo", { planned_date: "2027-01-12" }), old, w("nuova", { planned_date: "2027-01-07" }), w("prima", { planned_date: "2027-01-03" }), w("lontana", { planned_date: "2027-01-18" })];
    expect(run(list, [row(old, 1)])).toEqual({ steps: ["01-04 create nuova", "01-04 delete vecchia", "01-11 create dopo"], holds: [] });
  });

  it("la vecchia resta se la sostituta è da verificare o bloccata, anche solo per lo Sweet Spot", () => {
    const old = w("vecchia", { status: "superseded", superseded_by: "nuova" });
    expect(run([old, w("nuova", { status: "draft", needs_review: "Troppo lunga" })], [row(old, 1)])).toEqual({ steps: [], holds: ["review nuova", "waiting vecchia"] });
    const ss = w("nuova", { discipline: "cycling", primary_target: "power", structure: { version: 2, steps: [{ kind: "step", role: "work", duration: { type: "time", seconds: 600 }, target: { zone: 3, sweet_spot: true } }] } } as never);
    const sweetSpot = run([old, ss], [row(old, 1)], { alignment: { read: true, missing: [], diffs: [{ discipline: "cycling", value: "sweet_spot", metric: "power", name: "Sweet Spot", pcoach: "84-97%", intervals: "88-94%", take: null, shared: true, locked: null }] } });
    expect(sweetSpot.steps.filter((s) => s.includes("vecchia"))).toEqual([]);
    expect(sweetSpot.holds).toContain("waiting vecchia");
  });

  it("più ripianificazioni prima di inviare: conta l'ultima sostituta", () => {
    const a = w("a", { status: "superseded", superseded_by: "b" });
    const b = w("b", { status: "superseded", superseded_by: "c" });
    expect(run([a, b, w("c")], [row(a, 1)]).steps).toEqual(["01-04 create c", "01-04 delete a"]);
    expect(run([a, b, w("c", { status: "draft" })], [row(a, 1)]).holds).toEqual(["draft c", "waiting a"]);
    expect(heirOf(a, () => a)).toBeNull(); // una catena che gira su se stessa non blocca
  });

  it("tolta senza sostituta, o con la sostituta annullata: si rimuove subito", () => {
    const gone = w("tolta", { status: "superseded" });
    const orphan = w("orfana", { status: "superseded", superseded_by: "annullata" });
    expect(run([gone, orphan, w("annullata", { status: "cancelled" })], [row(gone, 1), row(orphan, 2)]).steps).toEqual(["01-04 delete tolta", "01-04 delete orfana"]);
  });

  it("sostituta spostata: già sul calendario non si aspetta, nella settimana dopo la rimozione parte con lei", () => {
    const old = w("vecchia", { status: "superseded", superseded_by: "nuova" });
    const next = w("nuova", { planned_date: "2027-01-20" });
    expect(run([old, next], [row(old, 1), row(next, 2)]).steps).toEqual(["01-04 delete vecchia"]);
    expect(run([old, next], [row(old, 1)]).holds).toEqual(["waiting vecchia"]);
    expect(run([old, w("nuova", { planned_date: "2027-01-12" })], [row(old, 1)]).steps).toEqual(["01-11 create nuova", "01-11 delete vecchia"]);
  });

  it("evento cambiato a mano: non si sovrascrive e non si cancella; tolto da Intervals.icu: non si ricrea", () => {
    const edited = w("modificata", { revision: 2 });
    const old = w("vecchia", { status: "superseded" });
    const events = { events: [{ id: 1, updated: "t9" }, { id: 2, updated: "t9" }], missingIds: [] };
    expect(run([edited, old], [row(edited, 1), row(old, 2)], { remote: events })).toEqual({ steps: [], holds: ["changed modificata", "changed vecchia"] });
    const gone = w("sparita");
    expect(run([gone], [row(gone, 3)], { remote: { events: [], missingIds: [3] } }).holds).toEqual(["missing sparita"]);
  });

  it("una soglia nuova su Intervals.icu cambia `updated` ma non l'evento: non è una modifica a mano", () => {
    const sent = { name: "Lungo", description: "Piano\n\n- 45m Z2 Pace", start_date_local: "2027-01-05T00:00:00", type: "Run" };
    const w1 = w("aggiorna", { revision: 2 });
    const old = w("vecchia", { status: "superseded" });
    const rows = [row(w1, 1, { remote_hash: remoteEventHash(sent) }), row(old, 2, { remote_hash: remoteEventHash(sent) })];
    const remote = (e: typeof sent) => ({ events: [1, 2].map((id) => ({ id, updated: "t9", hash: remoteEventHash(e) })), missingIds: [] });
    expect(run([w1, old], rows, { remote: remote({ ...sent, description: sent.description + "\r\n" }) }).steps).toEqual(["01-04 update aggiorna", "01-04 delete vecchia"]);
    expect(run([w1, old], rows, { remote: remote({ ...sent, description: "Oggi riposo" }) }).holds).toEqual(["changed aggiorna", "changed vecchia"]);
    expect(run([w1, old], rows, { remote: remote({ ...sent, start_date_local: "2027-01-06T00:00:00" }) }).steps).toEqual([]);
  });

  it("già svolta, ma ancora sul calendario in un giorno che deve venire: non si toglie da sola (ADR 0090)", () => {
    const early = w("anticipata", { planned_date: "2027-01-06", completed_at: "2027-01-04T10:00:00Z" });
    const remote = { events: [{ id: 1, updated: "t1", date: "2027-01-06", paired: false }], missingIds: [] };
    expect(run([early], [row(early, 1)], { remote })).toEqual({ steps: [], holds: ["leftover anticipata"] });
  });

  it("svolte e invariate: nulla da fare", () => {
    const same = w("uguale");
    expect(run([same, w("svolta", { completed_at: "2027-01-05T10:00:00Z" })], [row(same, 1)])).toEqual({ steps: [], holds: [] });
  });

  it("«Da fare»: mai inviate, da aggiornare e da rimuovere; non quelle che aspettano la sostituta", () => {
    const changed = w("cambiata", { revision: 2 });
    const removed = w("tolta", { status: "superseded" });
    const waiting = w("in attesa", { status: "superseded", superseded_by: "bozza" });
    const rows = Object.fromEntries([row(changed, 1), row(removed, 2), row(waiting, 3)].map((x) => [x.workout_id, x]));
    const r = unsentOf([w("mai"), changed, w("verificare", { needs_review: "x" }), w("lontana", { planned_date: "2027-02-05" })], [removed, waiting], rows, "2027-01-04", "2027-01-18");
    expect([r.create.map((x) => x.id), r.update.map((x) => x.id), r.remove]).toEqual([["mai"], ["cambiata"], ["tolta"]]);
  });
});

describe("«Toglila» nel riepilogo (ADR 0094)", () => {
  it("la vecchia si toglie subito anche se la nuova è da verificare; quella cambiata a mano no", () => {
    const old = w("vecchia", { status: "superseded", superseded_by: "nuova" });
    const list = [old, w("nuova", { status: "draft", needs_review: "Troppo lunga" })];
    expect(run(list, [row(old, 1)], { removeNow: ["vecchia"] })).toEqual({ steps: ["01-04 delete vecchia"], holds: ["review nuova"] });
    const remote = { events: [{ id: 1, updated: "t2" }], missingIds: [] };
    expect(run(list, [row(old, 1, { synced_hash: null } as never)], { removeNow: ["vecchia"], remote }).steps).toEqual([]);
  });
});
