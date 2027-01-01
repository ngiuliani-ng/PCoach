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
