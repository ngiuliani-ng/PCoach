import { describe, expect, it } from "vitest";
import { blankProfile } from "../constants";
import { profileErrors } from "./profileErrors";

const TODAY = "2026-10-10";
const base = () => {
  const p = blankProfile();
  p.identity.nome = "Giulia";
  p.disciplines = [{ sport: "running", level: "intermedio" }];
  return p;
};
const paths = (now: ReturnType<typeof base>, saved: ReturnType<typeof base> | null = base()) => profileErrors(now, saved, TODAY).map((e) => e.path);

describe("controlli della scheda prima di salvare (ADR 0095)", () => {
  it("il dislivello di una gara è un numero intero di metri, o niente", () => {
    const wrong = (elevation_m: unknown) => {
      const p = blankProfile();
      p.goals.target_events = [{ name: "Granfondo", date: "2027-03-21", discipline: "cycling", priority: "A", elevation_m }] as never;
      return profileErrors(p, null, "2027-01-02").map((e) => e.path);
    };
    expect([wrong(1530), wrong(undefined), wrong(""), wrong("tanto"), wrong(-5), wrong(12.5), wrong(30000)].map((x) => x.length)).toEqual([0, 0, 0, 1, 1, 1, 1]);
    expect(wrong("tanto")).toEqual(["races.0.elevation_m"]);
  });
  it("una scheda vuota non ha niente da correggere", () => expect(profileErrors(base(), null, TODAY)).toEqual([]));

  it("un passo si scrive in minuti e secondi, l'FTP in watt, una data non è nel futuro", () => {
    const p = base();
    p.physiological_thresholds!.running!.thresholds_log = [{ date: "2026-10-11", source: "manual", threshold_pace_per_km: "405", lthr_bpm: 400 }] as never;
    p.physiological_thresholds!.cycling!.thresholds_log = [{ date: "", source: "manual", ftp_watts: 25 }] as never;
    p.physiological_thresholds!.swimming!.thresholds_log = [{ date: TODAY, source: "manual", css_pace_per_100m: "1:32" }] as never;
    expect(paths(p)).toEqual(["thresholds.running.0.threshold_pace_per_km", "thresholds.running.0.date", "thresholds.running.0.lthr_bpm", "thresholds.cycling.0.ftp_watts", "thresholds.cycling.0.date"]);
    expect(profileErrors(p, base(), TODAY)[0]).toMatchObject({ text: "Scrivi minuti e secondi, per esempio 4:05.", message: "Corsa: scrivi minuti e secondi, per esempio 4:05." });
  });

  it("un dato vecchio scritto male non ferma il salvataggio di altro; toccandolo sì", () => {
    const saved = base();
    saved.identity.weight_kg = 12;
    saved.physiological_thresholds!.running!.thresholds_log = [{ date: "", source: "manual", threshold_pace_per_km: "abc" }] as never;
    saved.goals.target_events = [{ name: "Mezza", date: "2026-11-15", discipline: "running", priority: "A", taper_weeks: 9 }] as never;
    const p = structuredClone(saved);
    p.identity.birth_year = 1990;
    expect(paths(p, saved)).toEqual([]);
    p.identity.weight_kg = 13;
    p.goals.target_events![0].name = "Mezza dei Colli";
    (p.physiological_thresholds!.running!.thresholds_log![0] as { note?: string }).note = "pista";
    expect(paths(p, saved)).toEqual(["identity.weight_kg", "thresholds.running.0.threshold_pace_per_km", "thresholds.running.0.date", "races.0.taper_weeks"]);
  });

  it("un campo svuotato vuol dire «nessun valore»; un testo al posto di un numero no", () => {
    const p = base();
    Object.assign(p.identity, { birth_year: "", weight_kg: "sessanta" });
    Object.assign(p.constraints.days_available[0], { max_duration_minutes: "" });
    Object.assign(p.constraints.days_available[1], { max_duration_minutes: 0 });
    Object.assign(p.constraints.days_available[2], { max_duration_minutes: 5 });
    expect(paths(p)).toEqual(["identity.weight_kg", "days.2.max_duration_minutes"]);
  });

  it("un testo lasciato in un giorno spento si corregge quando il giorno torna", () => {
    const saved = base();
    Object.assign(saved.constraints.days_available[2], { active: false, max_duration_minutes: "un'ora" });
    const p = structuredClone(saved);
    expect(paths(p, saved)).toEqual([]);
    p.constraints.days_available[2].active = true;
    expect(paths(p, saved)).toEqual(["days.2.max_duration_minutes"]);
  });

  it("la metodologia si controlla solo se è sua", () => {
    const p = base();
    Object.assign(p.methodology_preferences, { load_increase_min_pct: 20, load_increase_max_pct: 10, custom: false });
    expect(paths(p)).toEqual([]);
    Object.assign(p.methodology_preferences, { custom: true });
    expect(paths(p)).toEqual(["method.load_increase_min_pct"]);
  });
});
