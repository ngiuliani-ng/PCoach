import { describe, expect, it } from "vitest";
import { addDaysISO, blankProfile, DEFAULT_PLAN_PREFERENCES, isLegacyPlanTemplate, todayISO } from "../constants";
import { parseLoadPattern, planWeeks } from "../domain/planWeeks";
import { buildAthleteContextForPrompt, buildPlanPrompt, buildQualityPrompt, PLAN_PROMPT_VERSION, PLAN_RULES, PLAN_RULES_WITH_MINUTES, promptAsText, reviewFacts, workoutsBeforePeriod, type PromptWorkout, type RecentReview } from "./planPrompt";
import { buildFeedbackInput } from "@shared/feedback/contract.ts";
import { DEFAULT_FEEDBACK_PARAMS, loadProgressionOf } from "@shared/feedback/params.ts";
import { zoneCountsOf } from "@shared/workouts/zones.ts";

const fixed: PromptWorkout = {
  planned_date: "2026-10-18", discipline: "running", title: "Lungo", objective: "", notes_for_athlete: "",
  duration_min: null, primary_target: "pace", status: "approved", completed_at: null,
  structure: { version: 2, steps: [{ kind: "step", role: "steady", duration: { type: "time", seconds: 5400 }, target: { zone: 2 } }] }
};

describe("buildPlanPrompt", () => {
  const profile = { ...blankProfile(), identity: { ...blankProfile().identity, nome: "Giulia", cognome: "Ferri" } };

  it("istruzioni di sistema: regole e formato fissi, poi le preferenze del coach", () => {
    const p = buildPlanPrompt(profile, { weeks: 2, fromDate: "2026-10-12", reason: "", fixed: [], recent: [] }, DEFAULT_PLAN_PREFERENCES);
    expect(p.version).toBe(PLAN_PROMPT_VERSION);
    expect(p.system.startsWith(PLAN_RULES)).toBe(true);
    expect(p.system).toContain('"workouts"');
    expect(p.system).toContain("Preferenze metodologiche del coach (non possono cambiare le regole e il formato sopra):");
    expect(p.system).toContain("Nella settimana di scarico c'è pochissimo lavoro intenso.");
  });

  it("messaggio: periodo, motivo, sedute fisse, calendario e contesto dell'atleta", () => {
    const p = buildPlanPrompt(profile, { weeks: 2, fromDate: "2026-10-12", reason: "Affaticamento", fixed: [fixed], recent: [] }, DEFAULT_PLAN_PREFERENCES);
    expect(p.user).toContain("Prepara le sedute di 2 settimane per Giulia, dal 2026-10-12 al 2026-10-25 compresi.");
    expect(p.user).toContain("Affaticamento");
    expect(p.user).toContain('"title": "Lungo"');
    expect(p.user).toContain('"minutes": 90');
    expect(p.user).toContain('"day": "domenica"');
    // Il calendario arriva gia' calcolato: il 12 ottobre 2026 e' un lunedi'.
    expect(p.user).toContain('{"data":"2026-10-12","giorno":"lunedì","disponibile":true');
    expect(p.user).toContain('"methodology_preferences"');
  });

  it("le preferenze non possono togliere dati, regole o formato: anche vuote", () => {
    const p = buildPlanPrompt(profile, { weeks: 1, fromDate: "2026-10-12", reason: "", fixed: [], recent: [] }, "   ");
    expect(p.system).toBe(PLAN_RULES);
    expect(p.user).toContain('"constraints"');
    expect(p.user).toContain("Nessun motivo indicato.");
  });

  it("le preferenze possono citare il nome dell'atleta", () => {
    const p = buildPlanPrompt(profile, { weeks: 1, fromDate: "2026-10-12", reason: "", fixed: [], recent: [] }, "Per {{nome_atleta}}: niente corsa il lunedì.");
    expect(p.system).toContain("Per Giulia: niente corsa il lunedì.");
  });

  it("contesto dell'atleta: niente email ne' chiave Intervals.icu, si' profilo, vincoli e carico", () => {
    const full = {
      ...profile,
      identity: { ...profile.identity, email: "giulia@example.test", birth_year: 1990 },
      integrations: { intervals_icu_api_key: "CHIAVE-SEGRETA" },
      training_status: { ...profile.training_status, load_metrics_log: [{ date: todayISO(), source: "manual" as const, ctl: 40, atl: 45, tsb: -5 }] }
    };
    const ctx = buildAthleteContextForPrompt(full);
    const text = JSON.stringify(ctx);
    expect(text).not.toContain("giulia@example.test");
    expect(text).not.toContain("CHIAVE-SEGRETA");
    expect(ctx.identity.nome).toBe("Giulia");
    // D-UX-7: niente cognome ne' anno di nascita, ma l'eta'.
    expect(text).not.toContain("Ferri");
    expect(text).not.toContain("1990");
    expect(ctx.identity.eta).toBe(Number(todayISO().slice(0, 4)) - 1990);
    expect(ctx.constraints.days_available).toHaveLength(7);
    expect(ctx.training_status.carico_settimanale).toHaveLength(1);
  });

  it("solo dati veri e utili: niente calo a casella spenta, VO2max, altezza, periodizzazione, percentuali vuote (ADR 0072)", () => {
    const p = {
      ...profile,
      identity: { ...profile.identity, height_cm: 168, weight_kg: 58 },
      physiological_thresholds: { ...profile.physiological_thresholds, running: { zone_system: "7-zone" as const, thresholds_log: [{ date: "2026-09-01", source: "manual" as const, threshold_pace_per_km: "4:46", vo2max_estimated: 55, test_type: "stima_orologio" as const }] } },
      goals: { ...profile.goals, target_events: [{ name: "Gara", date: "2026-11-01", priority: "A" as const, taper_volume_decrease_pct: "" as unknown as number }] },
      methodology_preferences: { ...profile.methodology_preferences, load_increase_min_pct: "" as unknown as number, load_increase_max_pct: undefined }
    };
    const ctx = buildAthleteContextForPrompt(p);
    expect(ctx.training_status).not.toHaveProperty("detraining_period");
    expect(ctx.latest_thresholds.running).toEqual({ date: "2026-09-01", source: "manual", threshold_pace_per_km: "4:46", test_type: "stima_orologio" });
    const text = JSON.stringify(ctx);
    for (const key of ["height_cm", "vo2max_estimated", "periodization_model", "taper_volume_decrease_pct", "load_increase_min_pct", "load_increase_max_pct"]) expect(text).not.toContain(`"${key}"`);
    expect(ctx.methodology_preferences.deload_decrease_pct).toBe(33);
    expect(ctx.identity.weight_kg).toBe(58);
    expect(buildAthleteContextForPrompt({ ...p, identity: { ...p.identity, weight_kg: "" as unknown as number } }).identity.weight_kg).toBeNull();
    // Il calo salvato nelle schede non si invia piu': lo dice lo storico (ADR 0074).
    const active = { ...p, training_status: { ...p.training_status, detraining_period: { active: true, duration_weeks: 3, cause: "viaggio" as const, severity: "stop_totale" as const } } };
    expect(JSON.stringify(buildAthleteContextForPrompt(active))).not.toContain("detraining");
  });

  it("battiti: una rilevazione con la sola FC non fa sembrare nuovo l'FTP, e la FC massima non esce (ADR 0105)", () => {
    const cycling = (measure?: "hr") => ({
      ...profile, disciplines: [{ sport: "cycling" }] as never,
      physiological_thresholds: { ...profile.physiological_thresholds, cycling: { zone_system: "7-zone" as const, ...(measure ? { measure } : {}), thresholds_log: [
        { date: "2026-03-01", source: "manual" as const, ftp_watts: 250, test_type: "laboratorio" as const },
        { date: "2026-12-30", source: "manual" as const, lthr_bpm: 165, max_hr_bpm: 191, note: "massima in gara" }
      ] } }
    });
    const ctx = buildAthleteContextForPrompt(cycling());
    expect(ctx.latest_thresholds.cycling).toEqual({ date: "2026-03-01", source: "manual", ftp_watts: 250, test_type: "laboratorio", lthr_bpm: 165 });
    expect([ctx.bici_a_frequenza, ctx.sweet_spot_bici]).toEqual([undefined, "84-97% dell'FTP"]);
    const hr = buildAthleteContextForPrompt(cycling("hr"));
    expect([hr.bici_a_frequenza, hr.sweet_spot_bici]).toEqual([true, null]);
    expect(JSON.stringify([ctx, hr])).not.toContain("191");
    for (const rules of [PLAN_RULES, PLAN_RULES_WITH_MINUTES]) expect(rules).toContain('Se "bici_a_frequenza" è true');
  });

  it("carico: un valore a settimana, o una frase se lo storico non basta (ADR 0072)", () => {
    const withLoad = (ctl: number[]) => ({ ...profile, training_status: { ...profile.training_status, load_metrics_log: ctl.map((c, i) => ({ date: addDaysISO(todayISO(), i - ctl.length + 1), source: "intervals_icu_sync" as const, ctl: c, atl: 50, tsb: c - 50 })) } });
    const load = (ctl: number[]) => buildAthleteContextForPrompt(withLoad(ctl)).training_status.carico_settimanale;
    const weekly = load(Array.from({ length: 60 }, (_, i) => 10 + i)) as { settimana: string; ctl: number }[];
    expect(new Set(weekly.map((w) => w.settimana)).size).toBe(weekly.length);
    expect(weekly.length).toBeGreaterThanOrEqual(5);
    expect(weekly.length).toBeLessThanOrEqual(6);
    expect(weekly.at(-1)).toMatchObject({ ctl: 69 }); // l'ultimo valore della settimana
    expect(load([42.50614])).toMatchObject([{ ctl: 42.5, atl: 50, tsb: -7.5 }]);
    expect(load([3, 4])).toBe("storico di carico insufficiente");
    expect(load([])).toBe("storico di carico insufficiente");
  });

  it("sedute prima del periodo: ultimi 28 giorni da oggi, a parte quelle ancora in programma (ADR 0072)", () => {
    const w = (planned_date: string, over = {}) => ({ planned_date, status: "approved", completed_at: null as string | null, ...over });
    const list = [
      w("2026-09-11"), w("2026-09-12"), w("2026-10-08", { completed_at: "2026-10-08T08:00:00Z" }), w("2026-10-09", { status: "draft" }),
      w("2026-10-10", { completed_at: "2026-10-10T08:00:00Z" }), w("2026-10-10"), w("2026-10-15"), w("2026-10-19")
    ];
    const { recent, upcoming } = workoutsBeforePeriod(list, "2026-10-19", "2026-10-10");
    expect(recent.map((x) => x.planned_date)).toEqual(["2026-09-12", "2026-10-08", "2026-10-10"]);
    expect(upcoming.map((x) => x.planned_date)).toEqual(["2026-10-10", "2026-10-15"]);
    const p = buildPlanPrompt(profile, { weeks: 1, fromDate: "2026-10-19", reason: "", fixed: [], recent: [], upcoming: [fixed] }, DEFAULT_PLAN_PREFERENCES);
    expect(p.user).toContain('"sedute_in_programma": [');
    expect(PLAN_RULES).toContain("sedute_in_programma");
  });

  it("storico al posto di volume e picco scritti a mano (ADR 0074)", () => {
    const p = { ...profile, disciplines: [{ sport: "cycling" as const, level: "avanzato" as const, years_practice: 7, current_weekly_volume: { value: 4, unit: "ore" as const }, peak_weekly_volume_last_12_months: { value: 11, unit: "ore" as const } }] };
    const without = buildAthleteContextForPrompt(p);
    expect(without.disciplines).toEqual([{ sport: "cycling", level: "avanzato", years_practice: 7 }]);
    expect(without.storico_allenamento).toBe("nessuno storico disponibile");
    const history = { source: "intervals" as const, weeks: [{ weekStart: "2026-10-05", current: false, missing: false, disciplines: { cycling: { minutes: 463, km: 214.8, longest: 177, planned: 2, done: 1 } } }], sessions: [] };
    const text = buildPlanPrompt(p, { weeks: 1, fromDate: "2026-10-12", reason: "", fixed: [], recent: [], history }, DEFAULT_PLAN_PREFERENCES).user;
    expect(text).toContain('"minuti": 463');
    expect(text).toContain('"sedute_svolte": "1 su 2"');
  });

  it("con i minuti decisi escono percentuali e sedute a settimana della scheda, entrano i vincoli (ADR 0077)", () => {
    const weeks = planWeeks("2026-10-12", 1, parseLoadPattern("3:1"));
    const p = { ...profile, constraints: { ...profile.constraints, sessions_per_week_target: 5 } };
    const minutes = { settimane: [{ settimana: "2026-10-12", running: { minuti: 200, lungo_min: 80, sedute: 3 } }], giorno_del_lungo: { running: "domenica" } } as never;
    const base = { weeks: 1, fromDate: "2026-10-12", reason: "", fixed: [], recent: [], planWeeks: weeks };
    const decided = buildPlanPrompt(p, { ...base, minutes }, DEFAULT_PLAN_PREFERENCES);
    expect(decided.system.startsWith(PLAN_RULES_WITH_MINUTES)).toBe(true);
    expect(decided.user).toContain('"minuti":200,"lungo_min":80,"sedute":3');
    for (const text of ["variazione_carico", "sessions_per_week_target"]) { expect(decided.user).not.toContain(text); expect(decided.system).not.toContain(text); }
    expect(decided.user).toContain('"fase":"carico 1 di 3"');
    const free = buildPlanPrompt(p, base, DEFAULT_PLAN_PREFERENCES);
    expect(free.system.startsWith(PLAN_RULES)).toBe(true);
    expect(free.user).toContain('"sessions_per_week_target": 5');
    expect(free.user).not.toContain("Minuti decisi dal coach");
    // Le regole comuni ci sono in entrambe.
    for (const rules of [PLAN_RULES, PLAN_RULES_WITH_MINUTES]) for (const text of ["distribuzione_intensita", "ultime_qualita", "sedute_in_programma", '"gara"', "zone_per_disciplina", '"workouts"']) expect(rules).toContain(text);
  });

  it("qualita': metodologia spiegata, gara, ultime sedute da cui progredire; corsi e lezioni restano (ADR 0080)", () => {
    const pyramidal = { ...profile, methodology_preferences: { ...profile.methodology_preferences, intensity_distribution_model: "piramidale" as const } };
    const intervals: PromptWorkout = { ...fixed, planned_date: "2026-10-05", title: "Soglia 4x1000", completed_at: "2026-10-05T18:00:00Z", activity_rpe: 4,
      structure: { version: 2, steps: [{ kind: "repeat", count: 4, steps: [{ kind: "step", role: "work", duration: { type: "distance", meters: 1000 }, target: { zone: 4 } }, { kind: "step", role: "recovery", duration: { type: "time", seconds: 150 }, target: { zone: 1 } }] }] } };
    const p = buildPlanPrompt(pyramidal, { weeks: 2, fromDate: "2026-10-12", reason: "", fixed: [], recent: [], quality: [intervals], cautious: [{ settimana: "2026-10-12", dopo: "una settimana di scarico" }], season: { gara: { nome: "Misano", data: "2027-02-21", priorita: "A", disciplina: "running", settimane_dall_inizio: 19 }, fasi_dopo_il_periodo: [] } }, "");
    expect(p.user).toContain('"significato": "minuti in intensità bassa > media > alta.');
    expect(p.user).toContain('"nome": "Misano"');
    expect(p.user).toContain("4x(1000 m Z4, 2'30\\\" Z1)");
    expect(p.user).toContain('"rpe": 4');
    expect(p.user).toMatch(/"settimane_prudenti": \[\s*\{\s*"settimana": "2026-10-12",\s*"dopo": "una settimana di scarico"/);
    expect(p.system).toContain("sale una cosa sola per disciplina");
    for (const text of ["secondary_objective", "non il ritmo da cui partire", "resta quella attività"]) expect(p.system).toContain(text);
    expect(buildPlanPrompt(profile, { weeks: 2, fromDate: "2026-10-12", reason: "", fixed: [], recent: [] }, "").user).toContain('"stagione": "nessuna gara in programma"');
  });

  it("solo la qualita': sedute numerate con giorno, minuti e contenuto di oggi; le altre restano (ADR 0081)", () => {
    const step = (role: "warmup" | "work", zone: number, seconds: number) => ({ kind: "step" as const, role, duration: { type: "time" as const, seconds }, target: { zone } });
    const quality: PromptWorkout = { ...fixed, planned_date: "2026-10-13", title: "Soglia", structure: { version: 2, steps: [step("warmup", 2, 1200), step("work", 4, 1200)] } };
    const long: PromptWorkout = { ...fixed, title: "Lungo progressivo", structure: { version: 2, steps: [step("warmup", 2, 4200), step("work", 3, 1200)] } };
    const p = buildQualityPrompt(profile, { weeks: 1, fromDate: "2026-10-12", reason: "Più ritmo gara", rewrite: [quality, long], others: [{ ...fixed, planned_date: "2026-10-15", title: "Facile" }], recent: [], planWeeks: planWeeks("2026-10-12", 1, parseLoadPattern("3:1")) }, "Preferenza del coach");
    expect(p.user).toContain('{"n":1,"data":"2026-10-13","giorno":"martedì","disciplina":"running","minuti":40,"fase":"carico 1 di 3","attuale":{"titolo":"Soglia","struttura":"20\' Z2 + 20\' Z4"}}');
    expect(p.user).toContain('"n":2,"data":"2026-10-18"');
    expect(p.user).toContain("Più ritmo gara");
    expect(p.user).toContain('"title":"Facile"');
    expect(p.user).toContain('"distribuzione_intensita"');
    expect(p.system).toContain("Giorno, disciplina e minuti di ogni seduta sono decisi");
    expect(p.system).toContain("non il ritmo da cui partire");
    expect(p.system.endsWith("Preferenza del coach")).toBe(true);
    expect(p.version).toBe(PLAN_PROMPT_VERSION);
  });

  it("da meta' settimana il periodo finisce di domenica (ADR 0073)", () => {
    const p = buildPlanPrompt(profile, { weeks: 2, fromDate: "2026-10-14", reason: "", fixed: [], recent: [] }, DEFAULT_PLAN_PREFERENCES);
    expect(p.user).toContain("dal 2026-10-14 al 2026-10-25 compresi");
    expect(p.user).not.toContain('"data":"2026-10-26"');
  });

  it("zone per disciplina dal sistema dell'atleta, con la regola nelle istruzioni (D-UX-3)", () => {
    const fiveZones = { ...profile, physiological_thresholds: { ...profile.physiological_thresholds, running: { zone_system: "5-zone" as const, thresholds_log: [] } } };
    expect(buildAthleteContextForPrompt(fiveZones).zone_per_disciplina).toEqual({ running: 5, cycling: 7, swimming: 7 });
    expect(PLAN_RULES).toContain("zone_per_disciplina");
    // Intensita' di ogni zona come la misura il feedback (ADR 0050): corsa a 5 zone Friel, bici e nuoto a 7.
    expect(buildAthleteContextForPrompt(fiveZones).intensita_per_disciplina).toEqual({
      running: "bassa Z1-Z2, media Z3-Z4, alta Z5", cycling: "bassa Z1-Z2, media Z3-Z4, alta Z5-Z7", swimming: "bassa Z1-Z2, media Z3-Z4, alta Z5-Z7"
    });
    expect(PLAN_RULES).toContain("intensita_per_disciplina");
  });

  it("le regole sul formato degli step sono fisse; le preferenze del coach restano senza nomi di campo (D-07)", () => {
    expect(PLAN_RULES).toContain('"distance_m"');
    expect(PLAN_RULES).toContain('Il "cue" non ripete la durata o la distanza');
    expect(DEFAULT_PLAN_PREFERENCES).not.toMatch(/[a-z]+_[a-z]+|\bcue\b/);
  });

  it("sedute recenti con esito, minuti svolti e RPE; valutazioni recenti solo come dati calcolati (D-09)", () => {
    const done: PromptWorkout = { ...fixed, planned_date: "2026-10-04", completed_at: "2026-10-04T08:00:00Z", completion_outcome: "short", activity_minutes: 41.6, activity_rpe: 8 };
    const input = buildFeedbackInput({
      athlete: { id: "A", display_name: "Giulia", intensity_model: "", load_pattern: "3:1", progression: loadProgressionOf(null), zone_counts: zoneCountsOf(null), ftp_watts: null, lthr_bpm: null, event_dates: [] },
      period: { start: "2026-09-28", end: "2026-10-04" }, today: "2026-10-05", evaluated_at: "2026-10-05T06:05:00Z", timezone: "Europe/Rome",
      workouts: [{ id: "w1", revision: 1, planned_date: "2026-10-04", slot: 0, discipline: "running", title: "Lungo", objective: "", duration_min: null, structure: fixed.structure, primary_target: "pace", completed_at: null, remote_event_id: null }],
      excluded_drafts: 0, coach_changes: [], plans: [], activities: [], wellness: [], params: DEFAULT_FEEDBACK_PARAMS
    });
    const reviews: RecentReview[] = [{ period_start: "2026-09-28", period_end: "2026-10-04", input }, { period_start: "2026-09-21", period_end: "2026-09-27", input: {} as RecentReview["input"] }];
    const ctx = buildAthleteContextForPrompt(profile, [done], reviews);
    expect(ctx.recent_workouts[0]).toMatchObject({ esito: "svolta in parte", minuti_svolti: 42, rpe: 8 });
    expect(ctx.recent_reviews).toHaveLength(1); // il contratto incompleto viene tralasciato
    expect(ctx.recent_reviews[0]).toMatchObject({ settimana: "2026-09-28/2026-10-04", completa: true, sedute: { assegnate: 1, nessuna_attivita_registrata: 1 } });
    expect(JSON.stringify(ctx.recent_reviews)).not.toContain("athlete_message");
  });

  it("riepilogo settimanale con i minuti realmente svolti, attività extra comprese (ADR 0067)", () => {
    const review = {
      period_start: "2026-12-21", period_end: "2026-12-27",
      input: { period: { complete: true }, metrics: {
        sessions: { assigned: 5, completed: 1, partial: 0, moved: 0, not_recorded: 3, unknown: 0, extra: 1 },
        by_discipline: { cycling: { planned_min: 205, matched_min: 177, extra_min: 286, observed_min: 463, volume_ratio: 0.86, deviation: null }, running: { planned_min: 167, matched_min: 0, volume_ratio: 0, deviation: null } }
      } }
    } as unknown as RecentReview;
    const [r] = buildAthleteContextForPrompt(profile, [], [review]).recent_reviews;
    expect(r!.volume_per_disciplina.cycling).toMatchObject({ previsti_min: 205, svolti_min: 177, extra_min: 286, totale_svolto_min: 463 });
    expect(reviewFacts(review)).toEqual({ start: "2026-12-21", end: "2026-12-27", done: 1, partial: 0, assigned: 5, minutes: 463 });
    expect(reviewFacts({ ...review, input: {} as RecentReview["input"] })).toBeNull();
    expect(PLAN_RULES).toContain('"storico_allenamento"');
  });

  it("un segnaposto scritto nei dati dell'atleta resta testo", () => {
    const withNote = { ...profile, notes_free_text: "Scrive {{data_inizio}} nelle note" };
    const p = buildPlanPrompt(withNote, { weeks: 1, fromDate: "2026-10-12", reason: "Motivo con {{nome_atleta}}", fixed: [], recent: [] }, DEFAULT_PLAN_PREFERENCES);
    expect(p.user).toContain("Scrive {{data_inizio}} nelle note");
    expect(p.user).toContain("Motivo con {{nome_atleta}}");
  });

  it("riporta nel calendario numero e fase di ogni settimana", () => {
    const weeks = planWeeks("2026-10-12", 4, parseLoadPattern("3:1"));
    const p = buildPlanPrompt(profile, { weeks: 4, fromDate: "2026-10-12", reason: "", fixed: [], recent: [], planWeeks: weeks }, DEFAULT_PLAN_PREFERENCES);
    expect(p.user).toContain(`{"data":"2026-11-02","giorno":"lunedì","disponibile":true,"durata_massima_min":null,"attivita_prevista":"","settimana":4,"fase":"scarico","variazione_carico":"volume −33% rispetto all'ultima settimana di carico"}`);
    expect(p.user).toContain('"fase":"carico 2 di 3","variazione_carico":"carico +5-10% rispetto alla settimana precedente"');
    expect(p.system).toContain("Rispetta la fase di ogni settimana");
  });

  it("usa le percentuali di carico e scarico della scheda dell'atleta", () => {
    const custom = { ...profile, methodology_preferences: { ...profile.methodology_preferences, load_increase_min_pct: 3, load_increase_max_pct: 6, deload_decrease_pct: 40 } };
    const weeks = planWeeks("2026-10-12", 4, parseLoadPattern("3:1"));
    const p = buildPlanPrompt(custom, { weeks: 4, fromDate: "2026-10-12", reason: "", fixed: [], recent: [], planWeeks: weeks }, DEFAULT_PLAN_PREFERENCES);
    expect(p.user).toContain("carico +3-6% rispetto alla settimana precedente");
    expect(p.user).toContain("volume −40% rispetto all'ultima settimana di carico");
  });

  it("testo unico per l'invio manuale e riconoscimento dei template del vecchio formato", () => {
    const p = buildPlanPrompt(profile, { weeks: 1, fromDate: "2026-10-12", reason: "", fixed: [], recent: [] }, DEFAULT_PLAN_PREFERENCES);
    expect(promptAsText(p)).toBe(`${p.system}\n\n---\n\n${p.user}`);
    expect(isLegacyPlanTemplate("Dati:\n{{contesto_atleta_json}}")).toBe(true);
    expect(isLegacyPlanTemplate(DEFAULT_PLAN_PREFERENCES)).toBe(false);
  });
});
