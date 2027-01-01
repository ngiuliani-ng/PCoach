import { describe, expect, it } from "vitest";
import { blankProfile } from "../constants";
import { changedRows, partOfError, partOfSection, raceOfPart, setObjective, sportOfPart, sportsWithThreshold, thresholdCell, withPart } from "./profileView";

const TODAY = "2026-10-10";
const profile = () => {
  const p = blankProfile();
  p.disciplines = [{ sport: "running", level: "intermedio" }, { sport: "strength", level: "intermedio" }];
  p.physiological_thresholds!.running!.thresholds_log = [{ date: "2026-09-12", source: "manual", threshold_pace_per_km: "4:10" }, { date: "2026-05-02", source: "manual", threshold_pace_per_km: "4:21" }] as never;
  return p;
};

describe("la Scheda da leggere (ADR 0095)", () => {
  it("la soglia di oggi è la più recente, con quella di prima; una vecchia dice quanti mesi ha", () => {
    expect(thresholdCell(profile(), "running", TODAY)).toMatchObject({ value: "4:10", note: "12 set, era 4:21", strong: false });
    expect(thresholdCell(profile(), "running", "2027-03-12")).toMatchObject({ value: "4:10", note: "di 6 mesi fa", strong: true });
  });
  it("senza FTP la bici va in frequenza cardiaca; senza passo o CSS la soglia manca", () => {
    expect(thresholdCell(profile(), "cycling", TODAY)).toMatchObject({ value: null, note: "manca anche la FC di soglia", strong: false });
    const p = profile();
    p.physiological_thresholds!.cycling!.thresholds_log = [{ date: TODAY, source: "manual", lthr_bpm: 160 }] as never;
    expect(thresholdCell(p, "cycling", TODAY)).toMatchObject({ value: null, note: "a frequenza, FC di soglia 160" });
    expect(thresholdCell(profile(), "swimming", TODAY)).toMatchObject({ value: null, strong: true });
  });
  it("un passo scritto male in una scheda vecchia si vede: le sedute sono ferme", () => {
    const p = profile();
    p.physiological_thresholds!.running!.thresholds_log = [{ date: TODAY, source: "manual", threshold_pace_per_km: "4.05" }] as never;
    expect(thresholdCell(p, "running", TODAY)).toMatchObject({ value: "4.05", note: "non si legge: scrivi minuti e secondi", strong: true });
  });
  it("le soglie sono degli sport che pratica, e di quelli che hanno già una rilevazione", () => {
    const p = profile();
    expect(sportsWithThreshold(p)).toEqual(["running"]);
    p.physiological_thresholds!.cycling!.thresholds_log = [{ date: TODAY, source: "manual", ftp_watts: 240 }] as never;
    expect(sportsWithThreshold(p)).toEqual(["running", "cycling"]);
  });
  it("i link di prima e gli errori aprono la parte giusta", () => {
    expect(partOfSection("sec-soglie", "swimming", ["running"])).toBe("soglia-swimming");
    expect(partOfSection("sec-soglie", undefined, ["cycling"])).toBe("soglia-cycling");
    expect(partOfSection("sec-intervals", undefined, [])).toBe("intervals");
    expect(partOfSection("altro", undefined, [])).toBeNull();
    expect(withPart({ sezione: "sec-soglie", disciplina: "cycling" })).toMatchObject({ parte: "soglia-cycling" });
    expect(withPart({ parte: "giorni", sezione: "sec-note" })).toMatchObject({ parte: "giorni" });
    expect(["thresholds.cycling.2.date", "races.3.taper_weeks", "days.1.max_duration_minutes", "sessions", "disciplines.0.practicing_since", "method.deload_decrease_pct", "identity.email"].map(partOfError))
      .toEqual(["soglia-cycling", "gara-3", "giorni", "giorni", "discipline", "metodologia", "dati"]);
    expect([sportOfPart("soglia-running"), sportOfPart("soglia-strength"), raceOfPart("gara-12"), raceOfPart("gara-x")]).toEqual(["running", null, 12, null]);
  });
  it("«da salvare» solo dove qualcosa è cambiato: un campo svuotato e l'ordine delle date non contano", () => {
    const saved = profile(), now = profile();
    now.identity.email = "";
    now.physiological_thresholds!.running!.thresholds_log!.reverse();
    expect([...changedRows(now, saved)]).toEqual([]);
    now.identity.weight_kg = 60;
    now.goals.target_events = [{ name: "Mezza", date: "", discipline: "running", priority: "A" }] as never;
    expect([...changedRows(now, saved)]).toEqual(["gare", "dati"]);
    expect([...changedRows(now, null)]).toEqual([]);
  });
  it("l'obiettivo decide la periodizzazione, e il secondario non lo ripete", () => {
    const p = profile();
    p.goals.secondary_objective = "miglioramento_ftp";
    setObjective(p, "miglioramento_ftp");
    expect(p.goals.secondary_objective).toBe("");
    setObjective(p, "preparazione_gara");
    expect(p.goals).toMatchObject({ primary_objective: "preparazione_gara", periodization_model: "race_peak_taper" });
    setObjective(p, "forma_fisica_generale");
    expect(p.goals.periodization_model).toBe("continuous_improvement");
  });
});
