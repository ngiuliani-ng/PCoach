import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../services/supabase", async () => (await import("./fakeDb")).fakeSupabase);
import { db } from "./fakeDb";
import { useSettingsStore } from "./settings";

const METHOD = { intensity_distribution_model: "piramidale", load_deload_pattern: "2:1", load_increase_min_pct: 4, load_increase_max_pct: 8, deload_decrease_pct: 40 };

describe("Impostazioni: lettura e salvataggio (ADR 0095)", () => {
  beforeEach(() => {
    db.reset();
    db.rows.app_settings = [{ id: 1, weekly_feedback_time: "08:00", weekly_feedback_timezone: "Europe/Rome", load_rules: { taper_pct: 50, methodology: METHOD } }];
    setActivePinia(createPinia());
    vi.useFakeTimers();
  });
  afterEach(() => { useSettingsStore().forget(); vi.useRealTimers(); });

  it("senza sessione nessuna riga non vale come «mai salvate»: le predefinite non si salvano sopra le vere", async () => {
    const s = useSettingsStore();
    db.signedIn = false;
    await s.load();
    expect(s.loaded).toBe(false);
    expect(s.loadError).not.toBe("");
    expect((await s.save()).ok).toBe(false);
    expect(db.writes).toEqual([]);
    db.signedIn = true;
    await vi.advanceTimersByTimeAsync(15_001);
    expect(s.loaded).toBe(true);
    expect(s.savedMethodology.load_deload_pattern).toBe("2:1");
  });

  it("dopo «Esci» nessuna lettura di prima riparte", async () => {
    const s = useSettingsStore();
    db.down.add("app_settings");
    await s.load();
    s.forget();
    db.down.clear();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.loaded).toBe(false);
  });

  it("la chiave di Claude non verificabile è una lettura non riuscita, non «manca la chiave»", async () => {
    const s = useSettingsStore();
    db.claudeKey = null;
    await s.load();
    expect(s.loaded).toBe(false);
    db.claudeKey = true;
    await s.load();
    expect([s.loaded, s.hasClaudeKey, s.loadError]).toEqual([true, true, ""]);
  });

  it("si scrive solo ciò che è cambiato: il resto può averlo salvato un'altra finestra", async () => {
    const s = useSettingsStore();
    await s.load();
    db.rows.app_settings[0].load_rules = { taper_pct: 60, methodology: METHOD };
    s.settings.weekly_feedback_time = "09:00";
    expect((await s.save()).ok).toBe(true);
    expect(Object.keys(db.writes[0].row).sort()).toEqual(["weekly_feedback_day", "weekly_feedback_time"]);
    expect(db.rows.app_settings[0]).toMatchObject({ weekly_feedback_time: "09:00", load_rules: { taper_pct: 60 } });
    s.settings.methodology.load_deload_pattern = "3:1";
    await s.save();
    expect(db.writes[1].row.load_rules).toMatchObject({ taper_pct: 50, methodology: { load_deload_pattern: "3:1" } });
    expect(s.isDirty).toBe(false);
  });

  it("due «Salva» di fila scrivono una volta; una chiave di soli spazi non resta da salvare", async () => {
    const s = useSettingsStore();
    await s.load();
    s.settings.claude_api_key = "  ";
    s.settings.weekly_feedback_time = "10:00";
    const [a, b] = await Promise.all([s.save(), s.save()]);
    expect([a.ok, b.ok, db.writes.length, s.isDirty]).toEqual([true, true, 1, false]);
    expect(db.writes[0].row.claude_api_key).toBeUndefined();
  });

  it("senza risposta dal server le modifiche restano", async () => {
    const s = useSettingsStore();
    await s.load();
    s.settings.weekly_feedback_time = "10:00";
    db.down.add("app_settings");
    expect((await s.save()).ok).toBe(false);
    expect(s.isDirty).toBe(true);
  });
});
