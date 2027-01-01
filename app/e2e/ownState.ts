// Una settimana piena vista dall'atleta (ADR 0102): due sedute oggi, una fatta in parte, una non arrivata, e accanto
// cio' che non deve vedere (una bozza, una modifica non inviata, una nota del coach).
import { CONSENT_VERSION } from "../../supabase/functions/_shared/access/invite.ts";
import { ATHLETE_ID, type MockState, onCalendar, step, workout } from "./mockBackend";

type Row = Record<string, unknown>;
const INSIDE = { entered_at: "2026-10-05T09:00:00Z", consent_at: "2026-10-05T09:05:00Z", consent_version: CONSENT_VERSION };
const plan = (steps: unknown[]) => ({ version: 2, steps });
const reps = (count: number, steps: unknown[], label?: string) => ({ kind: "repeat", count, label, steps });
const easy = (minutes: number) => plan([step(minutes * 60, 2)]);
const done = (minutes: number, rpe: number | null = null, outcome = "completed") => ({ completed_at: "2026-10-08T12:00:00Z", completion_source: "intervals", completed_activity_id: "i1", completion_outcome: outcome, activity_minutes: minutes, activity_rpe: rpe });
const meters = (m: number, zone: number, role: string) => ({ kind: "step", role, duration: { type: "distance", meters: m }, target: { zone } });
const bike = { discipline: "cycling", primary_target: "power" };
const gym = { discipline: "strength", primary_target: "none", structure: null };

export const SECRET = "SEGRETO";

export function ownState(s: MockState) {
  const card = s.tables.athletes[0].data as { identity: Row; goals: { target_events: unknown[] }; physiological_thresholds: Row; notes_free_text: string };
  card.identity.email = "giulia.ferri@example.com";
  card.notes_free_text = `${SECRET} nota sulla persona`;
  card.goals.target_events = [
    { id: "g0", name: "Dieci chilometri della città vecchia", date: "2026-10-25", discipline: "running", priority: "B", distance_or_duration: "10 km" },
    { id: "g1", name: "Ironman 70.3 della Costa", date: "2026-11-29", discipline: "triathlon", priority: "A", distance_or_duration: "1,9 / 90 / 21,1 km", target_result: "sotto le 5 h 30" },
    { id: "g2", name: "Granfondo di primavera", date: "2027-04-18", discipline: "cycling", priority: "B" }
  ];
  card.physiological_thresholds = {
    running: { zone_system: "7-zone", thresholds_log: [{ date: "2026-09-01", threshold_pace_per_km: "4:05" }] },
    cycling: { zone_system: "7-zone", thresholds_log: [{ date: "2026-09-01", ftp_watts: 275 }] },
    swimming: { thresholds_log: [{ date: "2026-09-01", css_pace_per_100m: "1:42" }] }
  };
  Object.assign(s.tables.app_settings[0], { privacy_name: "Marco Testa", privacy_contact: "marco.testa@example.com" });
  s.tables.athlete_access = [{ athlete_id: ATHLETE_ID, email: "giulia.ferri@example.com", closed_at: null, consent_withdrawn_at: null, ...INSIDE }];
  s.who = { athlete: ATHLETE_ID };

  const day = (d: number) => `2026-10-${String(d).padStart(2, "0")}`;
  const sent: Row[] = [
    workout({ planned_date: "2026-09-29", title: "Corsa facile", structure: easy(45), ...done(47, 3) }),
    workout({ planned_date: "2026-10-03", title: "Bici fondo", ...bike, structure: easy(150), ...done(152, 4) }),
    workout({ planned_date: day(5), title: "Forza: gambe e core", ...gym, duration_min: 50, ...done(48) }),
    workout({ planned_date: day(6), title: "Soglia 3 × 10'", structure: plan([step(900, 2, "warmup"), reps(3, [step(600, 4, "work"), step(180, 1, "recovery")]), step(600, 1, "cooldown")]), ...done(41, 7, "partial") }),
    workout({ planned_date: day(7), title: "Nuoto continuo", discipline: "swimming", structure: plan([meters(400, 1, "warmup"), meters(1500, 2, "steady")]) }),
    workout({ planned_date: day(8), title: "Corsa facile", structure: easy(45), ...done(46, 3) }),
    workout({
      planned_date: day(10), title: "VO2max 5 × 4'", ...bike, objective: `Alzare il tetto ${SECRET}.`, notes_for_athlete: "Se alla quarta i watt scendono, fermati lì.",
      structure: plan([step(900, 2, "warmup"), reps(5, [{ ...step(240, 5, "work"), cue: "Cadenza agile" }, step(240, 1, "recovery")]), step(600, 1, "cooldown")])
    }),
    workout({ planned_date: day(10), slot: 1, title: "Forza: gambe e core", ...gym, duration_min: 50, notes_for_athlete: "Carichi della settimana scorsa." }),
    workout({ planned_date: day(11), title: "Lungo collinare con finale in progressione", structure: plan([step(4200, 2), step(1800, 3), step(600, 1, "cooldown")]) }),
    workout({ planned_date: day(13), title: "Nuoto 8 × 100 m", discipline: "swimming", structure: plan([meters(400, 2, "warmup"), reps(8, [meters(100, 4, "work"), step(20, 1, "recovery")]), meters(200, 1, "cooldown")]) }),
    workout({ planned_date: day(17), title: "Bici fondo", ...bike, structure: easy(200) })
  ];
  const draft = workout({ planned_date: day(14), title: `${SECRET} bozza`, status: "draft" });
  // Cambiata dal coach dopo l'invio: l'atleta ha ancora quella di prima.
  const changed = workout({ planned_date: day(16), title: `${SECRET} nuova`, revision: 2, notes_for_athlete: SECRET, needs_review: `${SECRET} motivo` });
  s.tables.workouts = [...sent, draft, changed];
  s.tables.workout_sync = [];
  [...sent, changed].forEach((w, i) => onCalendar(s, String(w.id), 600 + i, w === changed ? day(15) : undefined));
  s.tables.workout_events = [{ id: 1, workout_id: changed.id, athlete_id: ATHLETE_ID, type: "created", revision: 1, at: "2026-10-01T10:00:00Z", before: null, after: { planned_date: day(15), title: "Corsa media", notes_for_athlete: "", structure: plan([step(900, 2), step(1800, 3), step(600, 2)]) } }];

  const week = (week_start: string, phase: string) => ({ week_start, label: "", is_deload: phase === "scarico", phase });
  s.tables.training_plans = [{
    ...s.tables.training_plans[0], start_date: "2026-09-14", end_date: "2026-11-15", weeks_meta: [
      week("2026-09-14", "carico 1 di 3"), week("2026-09-21", "carico 2 di 3"), week("2026-09-28", "scarico"), week("2026-10-05", "carico 1 di 2"), week("2026-10-12", "carico 2 di 2"),
      week("2026-10-19", "gara"), week("2026-10-26", "carico 1 di 2"), week("2026-11-02", "carico 2 di 2"), week("2026-11-09", "scarico")
    ]
  }];
  const review = (period_start: string, at: string, text: string, over: Row = {}) => ({ ...s.tables.weekly_reviews[0], id: `r-${period_start}-${over.revision ?? 1}`, period_start, revision: 1, status: "approved", approved_at: at, output_text: text, ...over });
  s.tables.weekly_reviews = [
    review("2026-09-28", "2026-10-05T07:10:00Z", "Ciao Giulia, hai completato 8 sedute su 10, più 1 in parte.\n\nLa seduta di qualità è andata bene: hai tenuto il ritmo fino all'ultima ripetuta. Nelle uscite facili resta un po' più piano: ti serve per arrivare fresca alle sedute che contano.\n\nQuesta settimana sale un po' il volume. Se ti senti stanca, scrivimi prima di saltare una seduta."),
    review("2026-09-28", "", `${SECRET} testo nuovo non approvato`, { revision: 2, status: "draft", approved_at: null, coach_text: SECRET }),
    review("2026-09-21", "2026-09-28T07:10:00Z", "Ciao Giulia, settimana piena e regolare: nove sedute su nove."),
    review("2026-09-14", "2026-09-21T07:10:00Z", "Ciao Giulia, si parte: sette sedute su otto, e il lungo è andato liscio.")
  ];
}
/** Niente di mandato: ne' sedute ne' messaggi, ne' piano ne' gare. */
export function ownEmpty(s: MockState) {
  ownState(s);
  (s.tables.athletes[0].data as { goals: { target_events: unknown[] } }).goals.target_events = [];
  for (const t of ["workouts", "workout_sync", "workout_events", "training_plans", "weekly_reviews"]) s.tables[t] = [];
}

/** Dati, proposte e carico (ADR 0104): otto settimane di allenamenti, e quattro cose chieste al coach. */
export const ASKED = { days: "0000000d-0000-4000-8000-000000000001", about: "0000000d-0000-4000-8000-000000000002", race: "0000000d-0000-4000-8000-000000000003", gone: "0000000d-0000-4000-8000-000000000004", added: "0000000d-0000-4000-8000-000000000005" };
export function askedRow(id: string, kind: string, value: unknown, was: unknown, over: Row = {}): Row {
  return { id, athlete_id: ATHLETE_ID, kind, race_id: null, value, was, state: "open", created_at: "2026-10-09T18:00:00Z", answered_at: null, seen_at: null, ...over };
}
export function ownCardState(s: MockState) {
  ownState(s);
  const card = s.tables.athletes[0].data as Record<string, Row> & { constraints: { days_available: Row[] } };
  const names = ["lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato", "domenica"];
  const minutes = [60, 60, 90, 60, 60, 210, 210];
  card.constraints.days_available = names.map((day, i) => ({ day, active: day !== "lunedi", max_duration_minutes: minutes[i], fixed_activity: day === "martedi" ? "nuoto con la squadra, 19:30" : "" }));
  Object.assign(card.identity, { birth_year: 1991, weight_kg: 61.5, biological_sex: "female" });
  card.training_status = { ...card.training_status, lifestyle_factors: ["turni_lavoro_variabili"], lifestyle_factors_note: "Turni fino a fine mese.", load_metrics_log: [{ date: "2026-10-09", ctl: 60, atl: 84 }] };
  const now = (names: string[], off: string[]) => names.map((day, i) => ({ day, active: !off.includes(day), minutes: minutes[i] }));
  for (const [i, monday] of ["2026-08-17", "2026-08-24", "2026-08-31", "2026-09-07", "2026-09-14", "2026-09-21"].entries()) {
    const w = workout({ planned_date: monday, title: "Bici fondo", ...bike, structure: easy(300 + i * 30), ...done(290 + i * 32, 4) });
    s.tables.workouts.push(w);
    onCalendar(s, String(w.id), 900 + i);
  }
  const race = { name: "Dieci chilometri della città vecchia", date: "2026-10-25", discipline: "running", distance: "10 km", priority: "B", goal: "" };
  s.tables.athlete_proposals = [
    askedRow(ASKED.days, "days", now(names, ["lunedi", "venerdi"]), now(names, ["lunedi"])),
    askedRow(ASKED.about, "about", { factors: ["turni_lavoro_variabili", "sonno_spesso_disturbato"], note: "Turni fino a Natale." }, { factors: ["turni_lavoro_variabili"], note: "Turni fino a fine mese." }),
    askedRow(ASKED.race, "race", { ...race, date: "2026-11-01" }, race, { race_id: "g0" }),
    askedRow(ASKED.gone, "race", null, { name: "Granfondo di primavera", date: "2027-04-18", discipline: "cycling", distance: "", priority: "B", goal: "" }, { race_id: "g2" }),
    askedRow(ASKED.added, "race", { name: "Mezza del lago", date: "2026-12-13", discipline: "running", distance: "21,1 km", priority: "C", goal: "sotto 1:45" }, null, { race_id: "g9" })
  ];
}
