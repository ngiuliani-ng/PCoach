import { describe, expect, it } from "vitest";
import type { RemoteEventState, SyncRow } from "@shared/workouts/sync.ts";
import { buildIntervalsEvent, intervalsPayloadHash, remoteEventHash } from "@shared/workouts/intervals.ts";
import { contentOf, sweetSpotTarget, type WorkoutContent, type WorkoutStep } from "@shared/workouts/structure.ts";
import type { Alignment, IcuDiff } from "@shared/workouts/icuDiff.ts";
import type { SendableWorkout } from "./sendPlan";
import { buildReview, reviewAfterFixes, reviewSignature, reviewWeeks, type ReviewInput } from "./sendReview";
import { dayText, hoursText, mainWork, versionChanges } from "./sessionText";

const step = (role: WorkoutStep["role"], min: number, zone: number): WorkoutStep => ({ kind: "step", role, duration: { type: "time", seconds: min * 60 }, target: { zone } });
const w = (id: string, over: Partial<SendableWorkout> = {}): SendableWorkout => ({
  id, planned_date: "2027-01-07", discipline: "running", title: id, objective: "", notes_for_athlete: "", duration_min: null,
  structure: { version: 2, steps: [step("steady", 45, 2)] }, primary_target: "pace", status: "approved", revision: 1, completed_at: null, needs_review: null, superseded_by: null, ...over
} as SendableWorkout);
const hash = (x: SendableWorkout, day = x.planned_date) => remoteEventHash({ ...buildIntervalsEvent(x.id, x), start_date_local: day });
const row = (x: SendableWorkout, event: number, over: Partial<SyncRow> = {}): SyncRow => ({
  workout_id: x.id, remote_event_id: event, synced_revision: 1, synced_date: x.planned_date, remote_updated: "t1", state: "synced",
  pending_delete: x.status === "superseded" || x.status === "cancelled", create_uncertain: false, last_error: null, last_warning: null,
  synced_hash: intervalsPayloadHash(buildIntervalsEvent(x.id, x)), remote_hash: hash(x), ...over
});
function review(workouts: SendableWorkout[], rows: SyncRow[] = [], over: Partial<ReviewInput> & { events?: Record<number, Partial<RemoteEventState>> } = {}) {
  const { events = {}, ...input } = over;
  return buildReview({
    workouts, rows: Object.fromEntries(rows.map((x) => [x.workout_id, x])), sent: {}, alignment: null, from: "2027-01-04", to: "2027-01-10", today: "2027-01-05",
    remote: { events: rows.filter((r) => r.remote_event_id != null).map((r) => ({ id: r.remote_event_id!, updated: "t1", hash: r.remote_hash ?? null, date: r.synced_date, ...events[r.remote_event_id!] }) as RemoteEventState), missingIds: [] },
    ...input
  });
}
const brief = (r: ReturnType<typeof review>) => ({ rows: r.rows.map((x) => `${x.kind} ${x.workoutId}`), decisions: r.decisions.map((x) => `${x.kind} ${x.workoutId}: ${x.choices.join()}`), holds: r.holds.map((x) => `${x.reason} ${x.workoutId}`) });

describe("riepilogo prima di inviare (ADR 0092)", () => {
  it("bozze, modifiche e tolte in un elenco solo; ciò che è uguale non compare", () => {
    const [draft, edited, gone, same] = [w("bozza", { status: "draft" }), w("cambiata", { revision: 2 }), w("tolta", { status: "cancelled" }), w("uguale")];
    const r = review([draft, edited, gone, same], [row(edited, 1), row(gone, 2), row(same, 3)]);
    expect(brief(r)).toEqual({ rows: ["removed tolta", "new bozza", "changed cambiata"], decisions: [], holds: [] });
    expect(r.rows.map((x) => x.approve)).toEqual([false, true, false]);
  });

  it("ordine: tolte senza sostituta dal giorno più vicino, poi le altre, per ultima la sostituita", () => {
    const list = [
      w("vecchia", { status: "superseded", superseded_by: "nuova", planned_date: "2027-01-06" }), w("nuova", { status: "draft", planned_date: "2027-01-09" }), w("prima", { planned_date: "2027-01-06" }),
      w("tolta-ven", { status: "cancelled", planned_date: "2027-01-08" }), w("tolta-mer", { status: "cancelled", planned_date: "2027-01-06" })
    ];
    const r = review(list, [row(list[0], 1), row(list[3], 2), row(list[4], 3)]);
    expect(r.rows.map((x) => x.workoutId)).toEqual(["tolta-mer", "tolta-ven", "prima", "nuova", "vecchia"]);
    expect(r.rows[4].after).toBe("nuova");
  });

  it("la vecchia resta se la nuova è da verificare", () => {
    const old = w("vecchia", { status: "superseded", superseded_by: "nuova" });
    const r = review([old, w("nuova", { status: "draft", needs_review: "Supera i 60 minuti del giovedì." })], [row(old, 1)]);
    expect(brief(r)).toEqual({ rows: [], decisions: ["waiting vecchia: remove,leave"], holds: ["review nuova"] });
  });

  it("i giorni passati restano fuori, bozze comprese", () => {
    expect(brief(review([w("ieri", { planned_date: "2027-01-04" }), w("bozza", { planned_date: "2027-01-04", status: "draft" }), w("oggi", { planned_date: "2027-01-05" })])).rows).toEqual(["new oggi"]);
  });

  describe("con valori diversi da Intervals.icu (ADR 0096)", () => {
    const diff = (discipline: IcuDiff["discipline"], value: IcuDiff["value"], over: Partial<IcuDiff> = {}): IcuDiff => ({
      discipline, value, metric: discipline === "cycling" ? "power" : "pace", name: value, pcoach: "a", intervals: "b", take: null, shared: false, locked: null, ...over
    });
    const off = (diffs: IcuDiff[], over: Partial<Alignment> = {}): Alignment => ({ read: true, missing: [], diffs, ...over });
    const ride = (id: string, ss = false) => w(id, { discipline: "cycling", primary_target: "power", structure: { version: 2, steps: [ss ? { ...step("work", 20, 3), target: sweetSpotTarget() } : step("work", 20, 3)] } });
    const gone = w("tolta", { status: "cancelled" });

    it("si fermano solo le sedute che usano quel valore; le tolte partono", () => {
      const r = review([gone, w("corsa"), ride("bici")], [row(gone, 1)], { alignment: off([diff("running", "threshold")]) });
      expect(brief(r)).toEqual({ rows: ["removed tolta", "new bici"], decisions: [], holds: ["blocked corsa"] });
      expect(brief(review([ride("ss", true), ride("facile")], [], { alignment: off([diff("cycling", "sweet_spot")]) }))).toEqual({ rows: ["new facile"], decisions: [], holds: ["blocked ss"] });
    });

    it("aggiornando Intervals.icu partono anche quelle, ognuna per ciò che usa", () => {
      const input = { alignment: off([diff("cycling", "threshold"), diff("cycling", "sweet_spot"), diff("running", "threshold")]) };
      const r = review([ride("ss", true), ride("facile")], [], input);
      expect(r.fixes.map((d) => `${d.discipline} ${d.value}`)).toEqual(["cycling threshold", "cycling sweet_spot"]);
      const all = reviewAfterFixes({ workouts: [ride("ss", true), ride("facile")], rows: {}, sent: {}, remote: { events: [], missingIds: [] }, from: "2027-01-04", to: "2027-01-10", today: "2027-01-05", ...input }, r)!;
      expect(all.rows.map((x) => x.workoutId).sort()).toEqual(["facile", "ss"]);
      expect(all.holds).toEqual([]);
    });

    it("una bozza ferma non si approva da sola: resta fuori finché non si aggiorna", () => {
      const r = review([{ ...w("corsa"), status: "draft" } as SendableWorkout], [], { alignment: off([diff("running", "threshold")]) });
      expect(brief(r)).toEqual({ rows: [], decisions: [], holds: ["blocked corsa"] });
      expect(r.fixes).toHaveLength(1);
    });

    it("ciò che non si può scrivere, una soglia che manca o impostazioni non lette: niente da aggiornare", () => {
      for (const alignment of [off([diff("running", "zones", { locked: "manca la corsa" })]), off([], { missing: ["running"] }), off([], { read: false })]) {
        const r = review([w("corsa")], [], { alignment });
        expect(brief(r).holds).toEqual(["blocked corsa"]);
        expect(r.fixes).toEqual([]);
      }
    });

    it("se un valore cambia fra la lettura e la conferma, la firma è un'altra", () => {
      const sig = (intervals: string) => reviewSignature(review([w("corsa")], [], { alignment: off([diff("running", "threshold", { intervals })]) }), () => 1);
      expect(sig("4:10/km")).not.toBe(sig("4:12/km"));
    });
  });

  it("cambiata dall'atleta: si decide, e si sa se ha spostato solo il giorno", () => {
    const x = w("mossa");
    const sent = { mossa: contentOf(x) as WorkoutContent };
    const moved = review([x], [row(x, 1)], { sent, events: { 1: { updated: "t2", date: "2027-01-08", hash: hash(x, "2027-01-08") } } });
    expect(brief(moved)).toEqual({ rows: [], decisions: ["changed mossa: pcoach,day,leave"], holds: [] });
    expect(moved.decisions[0]).toMatchObject({ onlyDay: true, eventDate: "2027-01-08" });
    const other = review([x], [row(x, 1)], { sent, events: { 1: { updated: "t2", hash: "altro" } } });
    expect(other.decisions[0]).toMatchObject({ choices: ["pcoach", "leave"], onlyDay: false });
    // Senza la versione inviata non si afferma nulla.
    expect(review([x], [row(x, 1)], { events: { 1: { updated: "t2", date: "2027-01-08", hash: hash(x, "2027-01-08") } } }).decisions[0].onlyDay).toBe(false);
  });

  it("tolta dall'atleta: «Rimettila» o «Lasciala tolta»; se la toglie anche il coach non c'è nulla da decidere", () => {
    const x = w("sparita");
    const r = row(x, 1);
    expect(brief(review([x], [r], { remote: { events: [], missingIds: [1] } })).decisions).toEqual(["missing sparita: pcoach,remove"]);
    const gone = w("sparita", { status: "cancelled" });
    expect(brief(review([gone], [row(gone, 1)], { remote: { events: [], missingIds: [1] } }))).toEqual({ rows: ["removed sparita"], decisions: [], holds: [] });
  });

  it("tolta dal coach ma cambiata dall'atleta: decide il coach", () => {
    const x = w("tolta", { status: "cancelled" });
    expect(brief(review([x], [row(x, 1)], { events: { 1: { updated: "t2", hash: "altro" } } })).decisions).toEqual(["removal tolta: remove,leave"]);
  });

  it("«Invia solo questa» non porta con sé le altre", () => {
    expect(brief(review([w("a"), w("b", { status: "draft" })], [], { only: ["b"] })).rows).toEqual(["new b"]);
  });

  it("«Invia solo questa» toglie anche quella che sostituisce, e vale in qualunque settimana", () => {
    const old = w("vecchia", { status: "superseded", superseded_by: "nuova", planned_date: "2027-01-06" });
    const list = [old, w("nuova", { status: "draft", planned_date: "2027-01-14" }), w("altra")];
    const rows = [row(old, 1)];
    expect(brief(review(list, rows, { only: ["nuova"] })).rows).toEqual(["new nuova", "removed vecchia"]);
    const base = { workouts: list, rows: { vecchia: rows[0] }, from: "2027-01-04", to: "2027-01-10" };
    expect(reviewWeeks({ ...base, only: ["nuova"] })).toEqual(["2027-01-04", "2027-01-11"]);
    expect(reviewWeeks(base)).toEqual(["2027-01-04"]);
  });

  it("una seduta svolta non è mai da correggere; «uguali» sono solo quelle sul calendario", () => {
    const [fatta, uguale] = [w("fatta", { completed_at: "2027-01-07T10:00:00Z", needs_review: "Supera i 60 minuti." }), w("uguale")];
    const r = review([fatta, uguale], [row(uguale, 1)]);
    expect(brief(r)).toEqual({ rows: [], decisions: [], holds: [] });
    expect(r.same).toEqual(["uguale"]);
  });

  it("la sostituita di un'altra settimana si toglie con la sua nuova; «Riprova» non aggiunge niente", () => {
    const list = [w("vecchia", { status: "superseded", superseded_by: "nuova", planned_date: "2027-01-14" }), w("nuova")];
    const rows = [row(list[0], 1)];
    expect(brief(review(list, rows)).rows).toEqual(["new nuova", "removed vecchia"]);
    expect(reviewWeeks({ workouts: list, rows: { vecchia: rows[0] }, from: "2027-01-04", to: "2027-01-10" })).toEqual(["2027-01-04", "2027-01-11"]);
    expect(brief(review(list, rows, { only: ["nuova"], exact: true })).rows).toEqual(["new nuova"]);
  });

  it("la firma cambia se l'atleta cambia ancora la stessa seduta", () => {
    const x = w("mossa");
    const read = (hash: string) => reviewSignature(review([x], [row(x, 1)], { events: { 1: { updated: "t2", hash } } }), () => 1);
    expect(read("uno")).toBe(read("uno"));
    expect(read("due")).not.toBe(read("uno"));
  });

  it("dice perché una seduta riparte", () => {
    const x = w("fallita");
    expect(review([x], [row(x, 1, { state: "error" })]).rows[0].why).toBe("retry");
    expect(review([w("nuova")]).rows[0].why).toBeNull();
  });

  it("la firma cambia se cambia una riga letta", () => {
    const r = review([w("a")]);
    expect(reviewSignature(r, () => 1)).toBe(reviewSignature(review([w("a")]), () => 1));
    expect(reviewSignature(r, () => 2)).not.toBe(reviewSignature(r, () => 1));
    expect(reviewSignature(review([w("a"), w("b")]), () => 1)).not.toBe(reviewSignature(r, () => 1));
  });
});

describe("parole di una seduta", () => {
  const vo2 = (n: number, over: Partial<WorkoutContent> = {}): WorkoutContent => ({ ...contentOf(w("VO2max")), structure: { version: 2, steps: [step("warmup", 20, 2), { kind: "repeat", count: n, steps: [step("work", 4, 5), step("recovery", 4, 1)] }] }, ...over });
  it("giorno, durata e lavoro principale", () => {
    expect(dayText("2027-01-07")).toBe("gio 7");
    expect([45, 60, 64, 125].map(hoursText)).toEqual(["45 min", "1 h", "1 h 04", "2 h 05"]);
    expect(mainWork(vo2(5))).toBe("20 min in Z5");
    expect(mainWork(contentOf(w("facile")))).toBe("");
    const km: WorkoutContent = { ...contentOf(w("tempo")), structure: { version: 2, steps: [{ ...step("work", 0, 4), duration: { type: "distance", meters: 6000 } }] } };
    expect(mainWork(km)).toBe("6 km in Z4");
    const strides: WorkoutContent = { ...contentOf(w("allunghi")), structure: { version: 2, steps: [step("steady", 40, 2), { kind: "repeat", count: 6, steps: [{ ...step("work", 0, 6), duration: { type: "distance", meters: 80 } }] }] } };
    expect(mainWork(strides)).toBe("");
  });
  it("prima e dopo: solo ciò che cambia", () => {
    expect(versionChanges(vo2(5), vo2(5))).toEqual([]);
    expect(versionChanges(vo2(5), vo2(3, { planned_date: "2027-01-08" }))).toEqual([
      { key: "day", from: "gio 7", to: "ven 8" }, { key: "minutes", from: "1 h", to: "44 min" }, { key: "work", from: "20 min in Z5", to: "12 min in Z5" }
    ]);
    expect(versionChanges(vo2(5), vo2(5, { notes_for_athlete: "Al fresco" }))).toEqual([{ key: "text", to: "testo cambiato" }]);
    expect(versionChanges(vo2(5), vo2(5, { primary_target: "hr" }))).toEqual([{ key: "blocks", to: "blocchi cambiati" }]);
  });
});
