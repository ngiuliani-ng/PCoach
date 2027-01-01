import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../services/supabase", async () => (await import("./fakeDb")).fakeSupabase);
import { db } from "./fakeDb";
import { blankProfile } from "../constants";
import { useZoneChange } from "../composables/useZoneChange";
import type { AthleteTrainingProfile } from "../schema/types.generated";
import { useAthletesStore } from "./athletes";

const profile = (id: string, nome: string): AthleteTrainingProfile => {
  const p = blankProfile();
  p.meta.athlete_id = id;
  p.identity.nome = nome;
  p.disciplines = [{ sport: "running", level: "intermedio" }] as never;
  p.goals.target_events = [{ name: "Maratona", date: "2027-04-11", discipline: "running", priority: "A" }] as never;
  return p;
};
/** Trattiene le scritture finche' non si chiama la funzione restituita. */
const hold = () => { let free = () => {}; db.gate = new Promise<void>((r) => { free = () => { db.gate = null; r(); }; }); return () => free(); };
const row = (id: string) => db.rows.athletes.find((r) => r.id === id)!.data as AthleteTrainingProfile;

describe("salvataggio della scheda (ADR 0095)", () => {
  beforeEach(async () => {
    db.reset();
    db.rows.athletes = ["A", "B"].map((id) => ({ id, data: profile(id, id === "A" ? "Anna" : "Bea"), updated_at: "2027-01-01T08:00:00Z" }));
    setActivePinia(createPinia());
    const s = useAthletesStore();
    await s.loadAthletesFromSupabase();
    s.dbAvailable = true;
    s.openAthlete("A");
  });

  it("due «Salva» di fila scrivono una volta sola", async () => {
    const s = useAthletesStore();
    s.currentProfile!.notes_free_text = "uno";
    const free = hold();
    const both = [s.saveCurrent(), s.saveCurrent()];
    free();
    expect((await Promise.all(both)).map((r) => r.ok)).toEqual([true, true]);
    expect(db.writes).toHaveLength(1);
  });

  it("«Salva e continua» mentre un salvataggio è in corso scrive anche ciò che si è aggiunto", async () => {
    const s = useAthletesStore();
    s.currentProfile!.notes_free_text = "uno";
    const free = hold();
    const a = s.saveCurrent();
    s.currentProfile!.notes_free_text = "uno e due";
    const b = s.saveCurrent();
    free();
    await Promise.all([a, b]);
    expect(row("A").notes_free_text).toBe("uno e due");
    expect(s.isDirty).toBe(false);
  });

  it("aperto un altro atleta durante il salvataggio, il suo «Salva» scrive lui", async () => {
    const s = useAthletesStore();
    s.currentProfile!.notes_free_text = "di Anna";
    const free = hold();
    const a = s.saveCurrent();
    s.openAthlete("B");
    s.currentProfile!.notes_free_text = "di Bea";
    const b = s.saveCurrent();
    free();
    await Promise.all([a, b]);
    expect([row("A").notes_free_text, row("B").notes_free_text]).toEqual(["di Anna", "di Bea"]);
  });

  it("una gara che cambia posto si riordina solo a salvataggio riuscito", async () => {
    const s = useAthletesStore();
    s.currentProfile!.goals.target_events!.push({ name: "Mezza", date: "2027-02-14", discipline: "running", priority: "B" } as never);
    const names = () => s.currentProfile!.goals.target_events!.map((e) => e.name);
    db.down.add("athletes");
    expect((await s.saveCurrent()).ok).toBe(false);
    expect(names()).toEqual(["Maratona", "Mezza"]);
    db.down.clear();
    expect((await s.saveCurrent()).ok).toBe(true);
    expect(names()).toEqual(["Mezza", "Maratona"]);
    expect(row("A").goals.target_events!.map((e) => e.name)).toEqual(["Mezza", "Maratona"]);
    expect(s.isDirty).toBe(false);
  });

  it("un valore tolto e rimesso non è una modifica, qualunque sia l'ordine delle chiavi", () => {
    const s = useAthletesStore();
    const race = s.currentProfile!.goals.target_events![0] as Record<string, unknown>;
    const name = race.name;
    delete race.name;
    expect(s.isDirty).toBe(true);
    race.name = name;
    expect(s.isDirty).toBe(false);
  });

  it("le sedute non segnate restano da segnare anche dopo un altro salvataggio", async () => {
    const s = useAthletesStore();
    const { saveProfile, retryMarks, unmarked } = useZoneChange();
    s.currentProfile!.physiological_thresholds!.running!.zone_system = "5-zone";
    await s.saveCurrent();
    db.rows.workouts = [];
    s.currentProfile!.physiological_thresholds!.running!.zone_system = "7-zone";
    // Le sedute si leggono, ma segnarle non riesce.
    const { useWorkoutsStore } = await import("./workouts");
    const w = useWorkoutsStore();
    w.loadedFor = "A";
    const markForReview = vi.spyOn(w, "markForReview").mockResolvedValue({ ok: false, message: "rete" } as never);
    expect((await saveProfile(true)).ok).toBe(false);
    expect(unmarked.value.A).toBeTruthy();
    s.currentProfile!.notes_free_text = "una nota";
    expect((await saveProfile()).ok).toBe(false);
    expect(unmarked.value.A).toBeTruthy();
    markForReview.mockResolvedValue({ ok: true, value: 2 } as never);
    expect((await retryMarks("A"))?.message).toContain("2 sedute sono da verificare");
    expect(unmarked.value.A).toBeUndefined();
  });
});

describe("l'atleta scrive i suoi dati mentre la scheda è aperta (ADR 0104)", () => {
  beforeEach(async () => {
    db.reset();
    db.rows.athletes = [{ id: "A", data: profile("A", "Anna"), updated_at: "2027-01-01T08:00:00Z" }];
    setActivePinia(createPinia());
    const s = useAthletesStore();
    await s.loadAthletesFromSupabase();
    s.dbAvailable = true;
    s.openAthlete("A");
  });
  const writes = (change: (p: AthleteTrainingProfile) => void, at = "2027-01-01T09:00:00Z") => { const r = db.rows.athletes[0]; change(r.data as AthleteTrainingProfile); r.updated_at = at; };

  it("le modifiche del coach restano, e i campi dell'atleta si aggiornano", async () => {
    const s = useAthletesStore();
    s.currentProfile!.notes_free_text = "del coach";
    writes((p) => { p.identity.weight_kg = 61; p.identity.nome = "Anna Maria"; });
    await s.loadAthletesFromSupabase();
    expect([s.hasRemoteUpdate, s.isDirty, s.currentProfile!.identity.weight_kg, s.currentProfile!.identity.nome, s.currentProfile!.notes_free_text]).toEqual([false, true, 61, "Anna Maria", "del coach"]);
    expect((await s.saveCurrent()).ok).toBe(true);
    expect(row("A")).toMatchObject({ notes_free_text: "del coach", identity: { weight_kg: 61, nome: "Anna Maria" } });
  });
  it("lo stesso campo cambiato da tutti e due: vale quello del coach, da salvare", async () => {
    const s = useAthletesStore();
    s.currentProfile!.identity.weight_kg = 60;
    writes((p) => { p.identity.weight_kg = 61; });
    await s.loadAthletesFromSupabase();
    expect([s.currentProfile!.identity.weight_kg, s.isDirty, s.hasRemoteUpdate]).toEqual([60, true, false]);
  });
  it("riaperto il salvataggio: la versione scritta qui e quella riletta dal database sono la stessa", async () => {
    const s = useAthletesStore();
    s.currentProfile!.notes_free_text = "del coach";
    await s.saveCurrent();
    // Il database scrive lo stesso istante in un altro modo.
    db.rows.athletes[0].updated_at = String(db.rows.athletes[0].updated_at).replace("Z", "+00:00");
    await s.loadAthletesFromSupabase();
    writes((p) => { p.identity.weight_kg = 61; }, "2027-02-01T09:00:00Z");
    await s.loadAthletesFromSupabase();
    expect([s.hasRemoteUpdate, s.currentProfile!.identity.weight_kg]).toEqual([false, 61]);
  });
  it("«Annulla», poi l'atleta scrive, poi «Rimetti»: la scheda vecchia non copre ciò che ha scritto", async () => {
    const s = useAthletesStore();
    s.currentProfile!.notes_free_text = "del coach";
    const [kept, version] = [JSON.parse(JSON.stringify(s.currentProfile)), s.currentBaseVersion];
    s.discardChanges();
    writes((p) => { p.identity.weight_kg = 61; });
    await s.loadAthletesFromSupabase();
    Object.assign(s, { currentProfile: kept, currentBaseVersion: version });
    expect(s.hasRemoteUpdate).toBe(true);
    // Anche se l'atleta scrive ancora, o si riprova a salvare.
    writes((p) => { p.identity.nome = "Anna Maria"; }, "2027-01-01T10:00:00Z");
    await s.loadAthletesFromSupabase();
    expect([(await s.saveCurrent()).ok, s.hasRemoteUpdate]).toEqual([false, true]);
    expect(row("A").identity).toMatchObject({ weight_kg: 61, nome: "Anna Maria" });
  });
  it("le letture di Intervals.icu portano qui ciò che ha scritto l'atleta: non risulta «modificata altrove»", async () => {
    const s = useAthletesStore();
    s.currentProfile!.notes_free_text = "del coach";
    writes((p) => { p.identity.weight_kg = 61; });
    await s.syncLoadMetrics([{ date: "2027-01-01", source: "intervals_icu_sync", ctl: 40 }] as never);
    expect([s.hasRemoteUpdate, s.currentProfile!.identity.weight_kg, s.isDirty]).toEqual([false, 61, true]);
  });
  it("una versione nuova senza niente di suo è di un altro dispositivo", async () => {
    const s = useAthletesStore();
    s.currentProfile!.notes_free_text = "del coach";
    writes(() => {});
    await s.loadAthletesFromSupabase();
    expect(s.hasRemoteUpdate).toBe(true);
  });
  it("scritto un attimo prima di «Salva»: si salva lo stesso, senza coprirlo", async () => {
    const s = useAthletesStore();
    s.currentProfile!.notes_free_text = "del coach";
    writes((p) => { p.identity.weight_kg = 61; });
    expect((await s.saveCurrent()).ok).toBe(true);
    expect(row("A")).toMatchObject({ notes_free_text: "del coach", identity: { weight_kg: 61 } });
  });
  it("cambiato altro, da un altro dispositivo del coach: si avvisa e non si copre", async () => {
    const s = useAthletesStore();
    s.currentProfile!.notes_free_text = "qui";
    writes((p) => { p.identity.weight_kg = 61; p.notes_free_text = "di là"; });
    const r = await s.saveCurrent();
    expect([r.ok, s.hasRemoteUpdate, s.currentProfile!.identity.weight_kg, row("A").notes_free_text]).toEqual([false, true, undefined, "di là"]);
  });
});
