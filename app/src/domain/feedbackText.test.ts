// Dati fissi della sintesi per il coach (ADR 0045) e riga dell'aderenza per l'atleta.
import { describe, expect, it } from "vitest";
import { coachKpis, minutesByDiscipline, bodyChanges, reviewStatusLabel, trendText, verdictOf, volumeSummary, weekHeadline, weekOutcome, weekSignals, wellnessSummary } from "./feedbackText";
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

describe("titolo, minuti e segnali (ADR 0083)", () => {
  const run = (id: string, over = {}) => ({ workout_id: id, discipline: "running", outcome: "completed", activity_ids: [id], easy: true, key_session: false, quality: null, ...over });
  const input = (list: unknown[], rpe: Record<string, number>, counts: Record<string, number>, over = {}) => ({
    metrics: { sessions: sessions(counts), completion_rate: rate(1), by_discipline: { running: { planned_min: 135, matched_min: 141, volume_ratio: 1.04 }, strength: { planned_min: 0, matched_min: 50, volume_ratio: null } } },
    sessions: list, activities: Object.entries(rpe).map(([activity_id, r]) => ({ activity_id, minutes: 40, rpe: r })), response: null, ...over
  }) as never;
  it("conta le svolte e dice solo ciò che non è andato come previsto", () => {
    const list = [run("a"), run("b"), run("c", { easy: false, key_session: true, quality: { from_zone: 4, planned_min: 24, done_min: 12, ratio: 0.5 } })];
    expect(weekHeadline(input(list, { a: 6, b: 3 }, { assigned: 4, past: 4, completed: 3 }))).toBe("3 sedute su 4, una facile troppo dura, una di qualità sotto il previsto");
    expect(weekHeadline(input(list.slice(0, 2), { a: 6, b: 7 }, { assigned: 2, past: 2, completed: 2 }))).toBe("2 sedute su 2, 2 facili troppo dure");
    expect(weekHeadline(input([], {}, { assigned: 2, pending: 2 }))).toBe("Nessuna seduta ancora da valutare");
    expect(weekHeadline(null)).toBe("");
  });
  it("il giudizio salvato vale così com'è", () => {
    expect(verdictOf(run("a", { verdict: null }) as never, input([], { a: 9 }, {}))).toBeNull();
    expect(verdictOf(run("a") as never, input([], { a: 9 }, {}))?.kind).toBe("harder");
  });
  it("minuti per disciplina prevista; segnali come fatti", () => {
    expect(minutesByDiscipline(input([], {}, {}), (d) => d)).toEqual([{ label: "running", text: "141 su 135 min" }]);
    const well = { response: { wellness: { sleep_hours: { change_pct: -8 }, hrv: { change_pct: null } } } };
    expect(weekSignals(input([run("a")], { a: 6 }, { assigned: 2, past: 2, completed: 1, not_recorded: 1 }, well))).toEqual(["1 seduta senza attività", "Una facile più dura del previsto", "Sonno −8% sulla media di 28 giorni"]);
  });
});

describe("riga dell'aderenza per l'atleta", () => {
  it("percentuale, oppure non calcolabile con il motivo in parole semplici", () => {
    expect(athleteAdherenceLine(adherenceOf({ sessions: sessions({ past: 5 }), completion_rate: rate(0) } as never))).toBe("- Aderenza: 0%");
    expect(athleteAdherenceLine(adherenceOf({ sessions: sessions({}), completion_rate: rate(null, false) } as never))).toBe("- Aderenza: non calcolabile, nessuna seduta passata da valutare");
    expect(athleteAdherenceLine(adherenceOf({ sessions: sessions({ past: 4, unknown: 3 }), completion_rate: rate(1, false) } as never))).toBe("- Aderenza: non calcolabile, troppi dati mancanti");
  });
});

describe("widget e riepiloghi della settimana (ADR 0046)", () => {
  const input = {
    metrics: {
      sessions: sessions({ assigned: 4, past: 4, completed: 3, not_recorded: 1, extra: 1 }),
      completion_rate: rate(0.75, true, 4),
      trend: { comparable: true, comparison_reason: "", endurance_minutes: { current: 273, previous: 250, change_pct: 9 }, expected_change_pct: null },
      by_discipline: { running: { planned_min: 135, matched_min: 141, volume_ratio: 1.04 }, cycling: { planned_min: 210, matched_min: 92, volume_ratio: 0.44 }, strength: { planned_min: 0, matched_min: 0, volume_ratio: null } },
      load_status: { ctl_end: 43.5 }
    },
    response: { wellness: { hrv: { change_pct: 3 }, resting_hr: { change_pct: -2 }, sleep_hours: null } }
  };

  it("tre numeri chiave con didascalie brevi: aderenza, sedute svolte, volume sulla settimana prima (ADR 0059)", () => {
    expect(coachKpis(input as never)).toEqual([
      { label: "Aderenza", value: "75%", detail: "su 4 valutabili" },
      { label: "Sedute svolte", value: "3 su 4", detail: "1 senza attività, 1 extra" },
      { label: "Volume", value: "+9%", detail: "273 contro 250 min" }
    ]);
    const noTrend = { ...input, metrics: { ...input.metrics, completion_rate: rate(null, false), trend: { ...input.metrics.trend, comparable: false } } };
    expect(coachKpis({ ...noTrend, metrics: { ...noTrend.metrics, sessions: sessions({ assigned: 2, pending: 2 }) } } as never).map((k) => k.value)).toEqual(["n.c.", "0 su 2", "—"]);
    expect(coachKpis(null)).toEqual([]);
    // Con una sostituita da un altro sport non sono «tutte svolte» (ADR 0093).
    const swapped = { metrics: { ...input.metrics, sessions: sessions({ assigned: 4, past: 4, completed: 3, substituted: 1 }) } };
    expect(coachKpis(swapped as never)[1]).toEqual({ label: "Sedute svolte", value: "3 su 4", detail: "1 con un altro sport" });
  });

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

  it("riepiloghi dei dettagli da chiusi", () => {
    expect(volumeSummary(input as never, (d) => ({ running: "Corsa", cycling: "Bici" })[d] ?? d)).toBe("Corsa 104%, Bici 44%");
    expect(wellnessSummary(input as never)).toBe("HRV +3%, riposo −2%, CTL 43,5");
    expect(volumeSummary(null, (d) => d)).toBe("");
  });

  it("intestazione di una settimana: aderenza e sedute svolte, in due colonne (ADR 0059, 0062)", () => {
    expect(weekOutcome(input as never)).toEqual({ adherence: "Aderenza 75%", done: "3 su 4 svolte" });
    expect(weekOutcome({ metrics: { sessions: sessions({ assigned: 2, pending: 2 }), completion_rate: rate(null, false) } } as never)).toEqual({ adherence: "Aderenza n.c.", done: "0 su 2 svolte" });
    expect(weekOutcome(null)).toBeNull();
  });

  it("stato di una settimana come lo legge il coach", () => {
    expect(reviewStatusLabel({ status: "draft" })).toBe("Da approvare");
    expect(reviewStatusLabel({ status: "approved" })).toBe("Approvato");
    expect(reviewStatusLabel({ status: "generation_failed" })).toBe("Non riuscito");
  });
});
