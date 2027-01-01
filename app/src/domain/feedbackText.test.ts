// Dati fissi della sintesi per il coach (ADR 0045) e riga dell'aderenza per l'atleta.
import { describe, expect, it } from "vitest";
import { bodyChanges, reviewStatusLabel, trendText, verdictOf } from "./feedbackText";
import { adherenceOf, athleteAdherenceLine, coachAdherence } from "@shared/feedback/adherence.ts";

const sessions = (over: Record<string, number>) => ({
  assigned: 0, past: 0, pending: 0, completed: 0, partial: 0, moved: 0, substituted: 0, not_recorded: 0,
  data_unavailable: 0, ambiguous: 0, unknown: 0, extra: 0, ...over
});
const rate = (value: number | null, reportable = true, denominator = 0) => ({ numerator: 0, denominator, value, reportable, definition: "" });

describe("aderenza non calcolabile", () => {
  it("lo dice con il motivo", () => {
    const none = { sessions: sessions({ assigned: 3, pending: 3 }), completion_rate: rate(null, false) };
    expect(coachAdherence(adherenceOf(none as never))).toBe("Aderenza non calcolabile (nessuna seduta passata)");
    const unknown = { sessions: sessions({ assigned: 4, past: 4, completed: 1, unknown: 3 }), completion_rate: rate(1, false) };
    expect(coachAdherence(adherenceOf(unknown as never))).toBe("Aderenza non calcolabile (troppe sedute non valutabili)");
  });
});

describe("giudizio di una seduta (ADR 0083)", () => {
  const run = (over = {}) => ({ workout_id: "a", discipline: "running", outcome: "completed", activity_ids: ["a"], easy: true, key_session: false, quality: null, ...over });
  const input = { activities: [{ activity_id: "a", minutes: 40, rpe: 9 }] } as never;
  it("il giudizio salvato vale così com'è", () => {
    expect(verdictOf(run({ verdict: null }) as never, input)).toBeNull();
    expect(verdictOf(run() as never, input)?.kind).toBe("harder");
  });
});

describe("riga dell'aderenza per l'atleta", () => {
  it("percentuale, oppure non calcolabile con il motivo in parole semplici", () => {
    expect(athleteAdherenceLine(adherenceOf({ sessions: sessions({ past: 5 }), completion_rate: rate(0) } as never))).toBe("- Aderenza: 0%");
    expect(athleteAdherenceLine(adherenceOf({ sessions: sessions({}), completion_rate: rate(null, false) } as never))).toBe("- Aderenza: non calcolabile, nessuna seduta passata da valutare");
    expect(athleteAdherenceLine(adherenceOf({ sessions: sessions({ past: 4, unknown: 3 }), completion_rate: rate(1, false) } as never))).toBe("- Aderenza: non calcolabile, troppi dati mancanti");
  });
});

describe("valori della settimana (ADR 0046)", () => {
  it("accanto alla forma solo i valori che si sono mossi davvero (ADR 0093)", () => {
    const w = (sleep: number | null, hrv: number | null, hr: number | null) => ({ response: { wellness: { sleep_hours: { change_pct: sleep }, hrv: hrv === null ? null : { change_pct: hrv }, resting_hr: { change_pct: hr } } } });
    expect(bodyChanges(w(-15, 9, 5) as never)).toEqual([{ name: "sonno", change: "−15%" }, { name: "frequenza a riposo", change: "+5%" }]);
    expect(bodyChanges(w(null, null, 4) as never)).toEqual([]);
    expect(bodyChanges(null)).toEqual([]);
  });

  it("confronto con la settimana prima: il motivo vero quando non si può fare (ADR 0093)", () => {
    const t = (over: Record<string, unknown>) => trendText({ comparable: true, comparison_reason: "due settimane di carico consecutive", endurance_minutes: { current: 273, previous: 250, change_pct: 9 }, expected_change_pct: { min_pct: 5, max_pct: 10 }, ...over } as never);
    expect(t({})).toEqual({ change: "+9%", expected: "atteso da +5% a +10%", reason: "due settimane di carico consecutive" });
    const zero = { comparable: false, endurance_minutes: { current: 273, previous: 0, change_pct: null } };
    expect(t(zero)).toMatchObject({ change: null, reason: "nella settimana prima non risultano attività" });
    expect(t({ ...zero, comparison_reason: "gara in una delle due settimane: confronto non significativo" })!.reason).toBe("gara in una delle due settimane");
    expect(trendText(null)).toBeNull();
  });

  it("stato di una settimana come lo legge il coach", () => {
    expect(reviewStatusLabel({ status: "draft" })).toBe("Da approvare");
    expect(reviewStatusLabel({ status: "approved" })).toBe("Approvato");
    expect(reviewStatusLabel({ status: "generation_failed" })).toBe("Non riuscito");
  });
});
