// Backend finto per i test end-to-end: una PostgREST minima in memoria (filtri eq, in, gte,
// lte, is; insert, upsert, update, delete; .single()), le due funzioni SQL e le Edge Function
// claude-proxy e intervals-sync. Emula anche il trigger che incrementa la revisione.
import type { Page, Route } from "@playwright/test";
import { buildIntervalsEvent, intervalsPayloadHash } from "../../supabase/functions/_shared/workouts/intervals.ts";
import type { WorkoutContent } from "../../supabase/functions/_shared/workouts/structure.ts";
import { type Alignment, alignmentOf, type DiffValue, sportUpdate } from "../../supabase/functions/_shared/workouts/icuDiff.ts";
import { paceContextOf, type ProfileLike } from "../../supabase/functions/_shared/workouts/thresholds.ts";
import { absenceHash, type AbsenceRow, absenceToSend } from "../../supabase/functions/_shared/workouts/absenceEvent.ts";
import { type Race, raceHash, raceId, type RaceRow, raceTasks } from "../../supabase/functions/_shared/workouts/raceEvent.ts";
import { type IcuSportSettings, resolveZoneModels, sportSettingsFor } from "../../supabase/functions/_shared/workouts/zoneModels.ts";
import type { ZoneDiscipline } from "../../supabase/functions/_shared/workouts/zones.ts";
import { athleteCheck } from "../../supabase/functions/_shared/workouts/athleteChecks.ts";
import { isOnlySaid, ownRaces, ownThresholds, type OwnView, ownWeeks, ownWindow, seenAbsences, seenMessages, seenSessions, type SentState, type StoredAbsence, type StoredMessage, type StoredSaid, type StoredSession } from "../../supabase/functions/_shared/access/ownView.ts";
import { asksBetter, beforeOf, closedByGood, countsAsDone, type MoodDay, ownReports, readReport, readSaid, saidDay, type StoredReport } from "../../supabase/functions/_shared/access/reports.ts";
import { mayBeMinor } from "../../supabase/functions/_shared/access/invite.ts";
import { isStale, ownCard, ownProposals, readIdentity, readProposal, type StoredProposal } from "../../supabase/functions/_shared/access/proposals.ts";
import { type LoadEntry, loadFrom, ownLoad } from "../../supabase/functions/_shared/access/ownLoad.ts";
import { NO_COMPLETION } from "../../supabase/functions/_shared/feedback/completion.ts";
import type { VersionEvent } from "../../supabase/functions/_shared/feedback/assigned.ts";
import type { PlanWithWeeks } from "../../supabase/functions/_shared/workouts/planWeek.ts";
import { PCOACH_VERSION } from "../../supabase/functions/_shared/version.ts";

/** Il controllo salvato, rifatto a ogni lettura delle zone come sul server (ADR 0037). */
function saveCheck(state: MockState, id: string) {
  const row = athleteCheck(id, profileRow(state, id), true, state.icuSportSettings as unknown as IcuSportSettings[], null, new Date(), modelsOf(state));
  const list = (state.tables.athlete_checks ??= []);
  const was = list.find((c) => c.athlete_id === id);
  if (was) Object.assign(was, row); else list.push({ ...row });
}

export const SUPABASE_URL = "http://e2e.supabase.test";
export const ATHLETE_ID = "ATL00001";
export const TODAY = "2026-10-10"; // sabato

type Row = Record<string, unknown>;
const COACH = { id: "coach-e2e", email: "coach@example.com" };

/** Impronta del contenuto inviato, calcolata come in intervals-sync (ADR 0032). */
function hashOf(w: Row): string {
  return intervalsPayloadHash(buildIntervalsEvent(String(w.id), w as unknown as WorkoutContent));
}

const profileRow = (state: MockState, id: unknown) => state.tables.athletes.find((a) => a.id === id)?.data as ProfileLike | undefined;
const modelsOf = (state: MockState) => resolveZoneModels(state.tables.app_settings[0].zone_models);

export interface MockState {
  tables: Record<string, Row[]>;
  claudeResponse: unknown;
  /** Claude risponde solo quando questa promessa si risolve. */
  claudeGate: Promise<void> | null;
  /** Claude risponde con un errore. */
  claudeError: string | null;
  /** La risposta si scrive sul server ma non torna alla pagina. */
  claudeLost: boolean;
  /** Id delle sedute la cui prima apply di sincronizzazione fallisce. */
  failOnceIds: Set<string>;
  applyCalls: { workout_id: string; op: string }[];
  /** Attivita' delle sedute segnate a mano (ADR 0054): chiamate ricevute ed eventuale errore di Intervals.icu. */
  manualActivityCalls: { workout_id: string; op: string }[];
  manualActivityError: string | null;
  /** RPE aggiunti alle attivita' (ADR 0086); `athleteRpe`: quello che l'atleta ha messo nel frattempo. */
  rpeCalls: { workout_id: string; rpe: number }[];
  rpeError: string | null;
  athleteRpe: number | null;
  rpcCalls: { name: string; body: unknown }[];
  /** Impostazioni degli sport su Intervals.icu: l'anteprima e la Scheda le confrontano con PCoach (ADR 0096). */
  icuSportSettings: Row[];
  /** Impostazioni non lette dall'anteprima. */
  settingsUnread: boolean;
  /** Scritture delle impostazioni, ed eventuale errore di Intervals.icu. */
  sportApplyCalls: Row[];
  sportApplyError: string | null;
  /** Assenze portate sul calendario (ADR 0097), ed eventuale errore di Intervals.icu. */
  absenceApplyCalls: string[];
  absenceApplyError: string | null;
  /** Gare mandate a Intervals.icu (ADR 0099). */
  raceApplyCalls: string[];
  raceApplyError: { code?: string; error: string } | null;
  /** Attivita' su Intervals.icu dell'atleta (GET /activities). */
  activities: Row[];
  /** Eventi sul calendario Intervals.icu, id → `updated`; cambiarne uno simula una modifica fatta a mano. */
  remoteEvents: Map<number, string>;
  /** Settimane lette da intervals-sync (preview), nell'ordine. */
  previewCalls: string[];
  /** Eventi abbinati a un'attivita' su Intervals.icu: una seduta svolta con l'evento abbinato non si toglie (ADR 0090). */
  pairedEvents: Set<number>;
  /** Un altro invio e' in corso per lo stesso atleta: il server rifiuta (ADR 0090). */
  sendBusy: boolean;
  /** `send_id` di ogni invio, e quelli liberati alla fine. */
  sendIds: string[];
  sendDone: string[];
  /** Cambia qualcosa nel database subito prima della prossima lettura del calendario. */
  beforePreview: (() => void) | null;
  /** Sedute che l'atleta cambia fra l'anteprima e l'invio: il primo invio si ferma (ADR 0089). */
  changedOnceIds: Set<string>;
  /** Errore restituito da «Rigenera» del feedback (null: la rigenerazione riesce). */
  regenerateError: string | null;
  /** Claude non risponde durante «Rigenera»: la versione nuova si toglie e resta quella di prima (ADR 0089). */
  regenerateFails: string | null;
  /** «Che cosa correggere» di ogni «Rigenera» (ADR 0093); "" se il coach non ha scritto niente. */
  regenerateNotes: string[];
  /** Chi e' entrato (ADR 0101): il coach, un atleta (il suo id) o nessuno, cioe' senza sessione all'apertura. */
  who: "coach" | "none" | "signed-out" | { athlete: string };
  /** `my_role` risponde con un errore. */
  roleDown: boolean;
  /** Password scelte, per email: con altre non si entra. */
  passwords: Record<string, string>;
  /** Codici degli inviti che valgono ancora, con il loro atleta. */
  invites: Record<string, string>;
  /** Chiamate ad athlete-access, nell'ordine; `accessError`: rifiuto della prossima. */
  accessCalls: Row[];
  accessError: { code?: string; error: string } | null;
  /** Chiamate ad athlete-app (ADR 0102); `ownDown`: non risponde; `ownArrives`: che cosa trova rileggendo le attivita'. */
  ownCalls: string[];
  ownDown: boolean;
  /** Il giorno per il server, nelle pagine dell'atleta. */
  ownToday: string;
  ownArrives: ((state: MockState) => void) | null;
}

let seq = 1;
// Il contatore va avanti per tutte le prove di un processo: «a000» e numeri alti, cosi' non arriva mai agli id scritti a mano
// nelle prove («8000-…0994», eventi 501-799).
const uuid = () => `00000000-0000-4000-a000-${String(seq++).padStart(12, "0")}`;

export function step(seconds: number, zone: number, role = "steady") {
  return { kind: "step", role, duration: { type: "time", seconds }, target: { zone } };
}

export function workout(over: Row): Row {
  return {
    id: uuid(), athlete_id: ATHLETE_ID, plan_id: "plan-1", generation_id: null, slot: 0,
    discipline: "running", title: "Corsa", objective: "", notes_for_athlete: "", duration_min: null,
    structure: { version: 2, steps: [step(2700, 2)] }, primary_target: "pace", status: "approved",
    superseded_by: null, locked: false, needs_review: null, completed_at: null, completed_activity_id: null,
    completion_source: null, activity_choice: null, revision: 1, created_at: "2026-09-27T10:00:00Z", updated_at: "2026-09-27T10:00:00Z",
    ...over
  };
}

/** Mette la seduta sul calendario dell'atleta: senza, una passata e' «mai inviata» e non conta (ADR 0090). */
export function onCalendar(state: MockState, id: string, eventId: number, date?: string) {
  const w = state.tables.workouts.find((x) => x.id === id)!;
  state.tables.workout_sync.push({
    workout_id: id, provider: "intervals_icu", remote_event_id: eventId, external_id: `pcoach:${id}`, synced_revision: 1, synced_date: date ?? w.planned_date,
    remote_updated: "t1", state: "synced", pending_delete: false, create_uncertain: false, last_error: null, last_warning: null
  });
  state.remoteEvents.set(eventId, "t1");
}

export function createState(): MockState {
  const profile = {
    schema_version: "1.6.0",
    meta: { athlete_id: ATHLETE_ID, coach_id: "", created_at: "2026-09-01", updated_at: "2026-09-01", data_source: "manual" },
    identity: { nome: "Giulia", cognome: "Ferri", email: "", birth_year: 1990, biological_sex: "unspecified", height_cm: 168, weight_kg: 58 },
    disciplines: ["running", "cycling"].map((sport) => ({
      sport, level: "intermedio", years_practice: 5,
      current_weekly_volume: { value: 30, unit: "km" }, peak_weekly_volume_last_12_months: { value: 50, unit: "km" }
    })),
    physiological_thresholds: {
      running: { zone_system: "7-zone", thresholds_log: [{ date: "2026-09-01", source: "manual", threshold_pace_per_km: "4:46" }] },
      cycling: { zone_system: "7-zone", thresholds_log: [{ date: "2026-09-01", source: "manual", ftp_watts: 230 }] },
      swimming: { thresholds_log: [] }
    },
    training_status: { detraining_period: { active: false, cause: "lavoro", severity: "lieve_riduzione" }, load_metrics_log: [], lifestyle_factors: [], lifestyle_factors_note: "" },
    goals: { primary_objective: "forma_fisica_generale", primary_objective_detail: "", secondary_objective: "", secondary_objective_detail: "", periodization_model: "continuous_improvement", target_events: [] },
    constraints: { days_available: ["lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato", "domenica"].map((day) => ({ day, active: true, fixed_activity: "" })), sessions_per_week_target: 5 },
    methodology_preferences: { intensity_distribution_model: "polarizzato_80_20", load_deload_pattern: "3:1" },
    notes_free_text: "",
    integrations: { intervals_icu_api_key: "chiave-di-prova" }
  };
  const bikeDraft = workout({
    planned_date: "2026-10-13", discipline: "cycling", title: "VO2max 5 × 4'", status: "draft", primary_target: "power",
    structure: { version: 2, steps: [step(900, 2, "warmup"), { kind: "repeat", count: 5, label: "Serie principale", steps: [step(240, 5, "work"), step(240, 1, "recovery")] }, step(600, 1, "cooldown")] }
  });
  const runApproved = workout({ planned_date: "2026-10-12", title: "Corsa rigenerativa" });
  const runSynced = workout({ planned_date: "2026-10-15", title: "Tempo", revision: 2 });
  const strengthCancelled = workout({ planned_date: "2026-10-16", discipline: "strength", title: "Forza massima", status: "cancelled", structure: null, duration_min: 45, primary_target: "none" });
  const longRun = workout({ planned_date: "2026-10-18", title: "Lungo" });
  return {
    tables: {
      athletes: [{ id: ATHLETE_ID, data: profile, updated_at: "2026-10-01T10:00:00Z" }],
      app_settings: [{ id: 1, claude_api_key: "e2e", claude_model: "claude-sonnet-5-5", plan_generation_prompt_template: null, weekly_feedback_prompt_template: null, weekly_feedback_day: "domenica", weekly_feedback_time: "08:00", weekly_feedback_timezone: "Europe/Rome" }],
      training_plans: [{ id: "plan-1", athlete_id: ATHLETE_ID, name: "Base autunnale", status: "active", start_date: "2026-09-28", end_date: "2026-11-08", ended_at: null, end_reason: null, weeks_meta: [{ week_start: "2026-10-12", label: "Carico", is_deload: false }], created_at: "2026-09-27T10:00:00Z" }],
      plan_generations: [],
      workouts: [runApproved, bikeDraft, runSynced, strengthCancelled, longRun],
      workout_sync: [
        { workout_id: runSynced.id, provider: "intervals_icu", remote_event_id: 501, external_id: `pcoach:${runSynced.id}`, synced_revision: 1, synced_date: "2026-10-15", remote_updated: "t1", state: "synced", pending_delete: false, create_uncertain: false, last_error: null, last_warning: null },
        { workout_id: strengthCancelled.id, provider: "intervals_icu", remote_event_id: 502, external_id: `pcoach:${strengthCancelled.id}`, synced_revision: 1, synced_date: "2026-10-16", remote_updated: "t1", state: "synced", pending_delete: true, create_uncertain: false, last_error: null, last_warning: null },
        { workout_id: longRun.id, provider: "intervals_icu", remote_event_id: 503, external_id: `pcoach:${longRun.id}`, synced_revision: 1, synced_date: "2026-10-18", remote_updated: "t1", state: "synced", pending_delete: false, create_uncertain: false, last_error: null, last_warning: null }
      ],
      workout_events: [],
      weekly_reviews: [{
        id: "review-1", athlete_id: ATHLETE_ID, period_start: "2026-10-05", period_end: "2026-10-11", revision: 1, status: "draft",
        skip_reason: null, model: "claude-sonnet-4-5", error: null, attempts: 0,
        coach_text: null, coach_text_at: null, approved_at: null, generated_at: "2026-10-12T06:06:00Z", created_at: "2026-10-12T06:05:00Z",
        output_text: "Ciao Giulia, settimana regolare: tre sedute svolte come previsto.",
        output: { summary: "Tre sedute su quattro svolte; per una non c'è un'attività registrata.", limitations: ["Mancano dati su RPE e benessere."] },
        input: {
          limitations: ["Mancano dati su RPE e benessere."],
          metrics: {
            sessions: { assigned: 4, past: 4, pending: 0, completed: 3, partial: 0, moved: 0, substituted: 0, not_recorded: 1, data_unavailable: 0, ambiguous: 0, unknown: 0, extra: 1 },
            completion_rate: { numerator: 3, denominator: 4, value: 0.75, reportable: true },
            // Dati della settimana (ADR 0046): volume, intensita', carico e confronto, come li calcola il server.
            by_discipline: {
              running: { planned_min: 135, matched_min: 141, extra_min: 0, volume_ratio: 1.04, observed_min: 141 },
              cycling: { planned_min: 210, matched_min: 92, extra_min: 40, volume_ratio: 0.44, observed_min: 132 }
            },
            intensity: {
              running: { metric: "pace", domains: "7 zone: bassa ≤ Z2, media Z3, alta ≥ Z4", planned: [0.8, 0.1, 0.1], observed: [0.72, 0.08, 0.2], basis_min: 141, reportable: true }
            },
            trend: { comparable: true, comparison_reason: "due settimane di carico consecutive", endurance_minutes: { current: 273, previous: 250, change_pct: 9 }, expected_change_pct: { min_pct: 5, max_pct: 10 } },
            load_status: { source: "Intervals.icu", ctl_start: 41.2, ctl_end: 43.5, atl_end: 52.1, end_date: "2026-10-11" }
          },
          response: {
            rpe: { coverage: 0.67, rated: 2, of: 3, mean: 5.5 },
            wellness: {
              days_with_data: 7,
              hrv: { week_mean: 62, week_days: 7, baseline_mean_28d: 60, baseline_days: 28, change_pct: 3 },
              resting_hr: { week_mean: 48, week_days: 7, baseline_mean_28d: 49, baseline_days: 28, change_pct: -2 },
              sleep_hours: { week_mean: 7.4, week_days: 7, baseline_mean_28d: 7.1, baseline_days: 28, change_pct: 4 }
            },
            available: true
          },
          sessions: [
            { workout_id: "x1", date: "2026-10-06", weekday: "lunedì", discipline: "running", title: "Corsa facile", outcome: "completed", activity_ids: ["a1"], easy: true, above_easy_min: 12, planned_minutes: 45, done_minutes: 46, key_session: false, quality: null },
            { workout_id: "x3", date: "2026-10-08", weekday: "mercoledì", discipline: "running", title: "Ripetute 6x3'", outcome: "completed", activity_ids: ["a3"], planned_minutes: 60, done_minutes: 62, key_session: true, quality: { metric: "pace", from_zone: 4, planned_min: 18, done_min: 17, ratio: 0.94 } },
            { workout_id: "x2", date: "2026-10-09", weekday: "giovedì", discipline: "cycling", title: "Uscita lunga", outcome: "not_recorded", planned_minutes: 120, done_minutes: null, key_session: false, quality: null }
          ],
          // Attivita' della settimana: le abbinate stanno nelle sedute, l'extra (40 min di bici) solo qui.
          activities: [
            { activity_id: "a1", date: "2026-10-06", weekday: "lunedì", discipline: "running", minutes: 46, rpe: 6, classification: "matched", workout_id: "x1" },
            { activity_id: "a3", date: "2026-10-08", weekday: "mercoledì", discipline: "running", minutes: 62, classification: "matched", workout_id: "x3" },
            { activity_id: "a9", date: "2026-10-07", weekday: "martedì", discipline: "cycling", minutes: 40, classification: "extra" }
          ]
        }
      }]
    },
    who: "coach",
    roleDown: false,
    passwords: {},
    invites: {},
    accessCalls: [],
    accessError: null,
    ownCalls: [],
    ownDown: false, ownToday: TODAY,
    ownArrives: null,
    activities: [],
    claudeResponse: null,
    claudeGate: null,
    claudeError: null,
    claudeLost: false,
    failOnceIds: new Set(),
    remoteEvents: new Map([[501, "t1"], [502, "t1"], [503, "t1"]]),
    previewCalls: [],
    applyCalls: [],
    manualActivityCalls: [],
    manualActivityError: null,
    rpeCalls: [],
    rpeError: null,
    athleteRpe: null,
    // Zone allineate alla scheda (7 zone): nessun avviso, salvo i test che le cambiano.
    icuSportSettings: [
      { id: 11, types: ["Ride", "VirtualRide"], ftp: 230, indoor_ftp: 219, lthr: 165, max_hr: 190, threshold_pace: null, power_zones: [55, 75, 90, 105, 120, 150, 999], hr_zones: [133, 146, 153, 163, 168, 175, 190], pace_zones: null, sweet_spot_min: 84, sweet_spot_max: 97 },
      { id: 12, types: ["Run", "TrailRun"], ftp: null, lthr: 170, max_hr: 190, threshold_pace: 3.5, power_zones: null, hr_zones: [144, 151, 160, 168, 173, 180, 190], pace_zones: [77.5, 87.7, 94.3, 100, 103.4, 111.5, 999] }
    ],
    settingsUnread: false,
    sportApplyCalls: [],
    sportApplyError: null,
    absenceApplyCalls: [],
    absenceApplyError: null,
    raceApplyCalls: [],
    raceApplyError: null,
    changedOnceIds: new Set(),
    pairedEvents: new Set(),
    sendBusy: false,
    sendIds: [],
    sendDone: [],
    beforePreview: null,
    regenerateError: null,
    regenerateFails: null,
    regenerateNotes: [],
    rpcCalls: []
  };
}

const CONTENT = ["planned_date", "discipline", "title", "objective", "notes_for_athlete", "duration_min", "structure", "primary_target"];

function matches(row: Row, key: string, raw: string): boolean {
  const neg = raw.startsWith("not.");
  const expr = neg ? raw.slice(4) : raw;
  const dot = expr.indexOf(".");
  const op = expr.slice(0, dot);
  const val = decodeURIComponent(expr.slice(dot + 1));
  // Percorso in un campo json, come `activity_choice->included->0`.
  const v = key.split("->").reduce<unknown>((x, k) => (x as Record<string, unknown> | null | undefined)?.[k], row);
  let ok: boolean;
  switch (op) {
    // Un istante e' lo stesso con «Z» o con «+00:00», come in Postgres.
    case "eq": ok = String(v).replace(/Z$/, "+00:00") === val.replace(/Z$/, "+00:00"); break;
    case "neq": ok = String(v) !== val; break;
    case "gte": ok = String(v) >= val; break;
    case "lte": ok = String(v) <= val; break;
    case "lt": ok = String(v) < val; break;
    case "is": ok = val === "null" ? v === null || v === undefined : String(v) === val; break;
    case "in": ok = val.replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, "")).includes(String(v)); break;
    default: ok = true;
  }
  return neg ? !ok : ok;
}

/** «a.is.null,and(b.is.true,c.is.null)»: basta una delle condizioni. */
function anyOf(row: Row, expr: string): boolean {
  const parts = expr.match(/and\([^)]*\)|[^,]+/g) ?? [];
  const one = (x: string) => { const dot = x.indexOf("."); return matches(row, x.slice(0, dot), x.slice(dot + 1)); };
  return parts.some((x) => (x.startsWith("and(") ? x.slice(4, -1).split(",").every(one) : one(x)));
}

/** Chiave pubblica finta: un punto P-256 qualunque. */
export const PUSH_KEY = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);

/** Come il trigger workouts_audit per la scelta delle attivita' (migrazione 0022). */
function recordChoice(state: MockState, before: Row, after: Row) {
  if (JSON.stringify(before.activity_choice) === JSON.stringify(after.activity_choice)) return;
  type Choice = { included: string[] } | null;
  const execution = (w: Row) => w.completed_at
    ? { activity_ids: (w.activity_choice as Choice)?.included.length ? (w.activity_choice as Choice)!.included : [w.completed_activity_id], minutes: w.activity_minutes }
    : null;
  const choice = after.activity_choice as Choice;
  state.tables.workout_events.unshift({
    id: state.tables.workout_events.length + 1, workout_id: after.id, athlete_id: after.athlete_id, at: new Date().toISOString(), revision: after.revision, note: null,
    type: !choice ? "activities_automatic" : choice.included.length ? "activities_chosen" : "activities_removed",
    before: execution(before), after: execution(after)
  });
}

const contentOf = (w: Row) => Object.fromEntries(CONTENT.map((k) => [k, w[k] ?? null]));
/** Versione della seduta nella cronologia, come il trigger workouts_audit (migrazione 0004). */
export function recordVersion(state: MockState, after: Row, type: "created" | "edited" | "moved", before: Row | null = null, note: string | null = null) {
  state.tables.workout_events.unshift({
    id: state.tables.workout_events.length + 1, workout_id: after.id, athlete_id: after.athlete_id, at: new Date().toISOString(), revision: after.revision, note,
    type, before: before && contentOf(before), after: contentOf(after)
  });
}

function filterRows(state: MockState, table: string, params: URLSearchParams): Row[] {
  let rows = state.tables[table] ?? [];
  const embedWorkouts = (params.get("select") ?? "").includes("workouts!inner");
  if (embedWorkouts) {
    rows = rows.map((r) => ({ ...r, workouts: state.tables.workouts.find((w) => w.id === r.workout_id) ?? {} }));
  }
  for (const [key, value] of params) {
    if (RESERVED.has(key)) continue;
    if (key === "or") { rows = rows.filter((r) => anyOf(r, value.slice(1, -1))); continue; }
    if (key.includes(".")) {
      const [rel, col] = key.split(".");
      rows = rows.filter((r) => matches((r[rel] ?? {}) as Row, col, value));
    } else {
      rows = rows.filter((r) => matches(r, key, value));
    }
  }
  // «sessions:input->sessions»: solo le sedute viste dal feedback.
  if (params.get("select") === "sessions:input->sessions") rows = rows.map((r) => ({ sessions: (r.input as Row | null)?.sessions ?? null }));
  const limit = params.get("limit");
  return limit ? rows.slice(0, Number(limit)) : rows;
}

async function fulfillJson(route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) {
  await route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", ...headers }, body: JSON.stringify(body) });
}

async function handleRest(state: MockState, route: Route, table: string, params: URLSearchParams) {
  const req = route.request();
  const method = req.method();
  const accept = req.headers()["accept"] ?? "";
  const prefer = req.headers()["prefer"] ?? "";
  const single = accept.includes("vnd.pgrst.object");
  const respond = (rows: Row[]) => {
    if (single) return rows.length ? fulfillJson(route, rows[0]) : fulfillJson(route, { message: "0 rows", code: "PGRST116" }, 406);
    return fulfillJson(route, rows, 200, { "content-range": `0-${Math.max(0, rows.length - 1)}/${rows.length}` });
  };
  state.tables[table] ??= [];
  if (method === "HEAD") return route.fulfill({ status: 200, headers: { "content-range": `0-0/${state.tables[table].length}`, "access-control-allow-origin": "*" } });
  if (method === "GET") return respond(filterRows(state, table, params));
  if (method === "POST") {
    const body = req.postDataJSON();
    const items: Row[] = Array.isArray(body) ? body : [body];
    const out: Row[] = [];
    for (const item of items) {
      if (prefer.includes("merge-duplicates")) {
        const key = table === "workout_sync" ? "workout_id" : table === "push_subscriptions" ? "endpoint" : table === "race_events" ? "race_id" : "id";
        const existing = state.tables[table].find((r) => r[key] === item[key]);
        if (existing) { Object.assign(existing, item); out.push(existing); continue; }
      }
      const row: Row = { id: item.id ?? uuid(), created_at: new Date().toISOString(), ...item };
      if (table === "workouts") row.revision = 1;
      // Come il valore predefinito della colonna (migrazione 0033): di chi e' il dispositivo.
      if (table === "push_subscriptions") row.athlete_id = typeof state.who === "object" ? state.who.athlete : null;
      state.tables[table].push(row);
      out.push(row);
    }
    return respond(out);
  }
  if (method === "PATCH") {
    const patch = req.postDataJSON() as Row;
    const rows = filterRows(state, table, params);
    for (const r of rows) {
      const contentChanged = table === "workouts" && CONTENT.some((k) => k in patch && JSON.stringify(patch[k]) !== JSON.stringify(r[k]));
      const before = { ...r };
      Object.assign(r, patch);
      // PostgREST restituisce le date con il fuso scritto per esteso, non con la «Z» di JavaScript.
      if (typeof r.updated_at === "string") r.updated_at = r.updated_at.replace(/Z$/, "+00:00");
      if (table === "workouts") recordChoice(state, before, r);
      if (contentChanged) {
        r.revision = Number(r.revision) + 1;
        const moved = CONTENT.every((k) => k === "planned_date" || JSON.stringify(before[k]) === JSON.stringify(r[k]));
        recordVersion(state, r, moved ? "moved" : "edited", before);
      }
      // Come il trigger workouts_audit: rimessa, non e' piu' da togliere dal calendario.
      if (table === "workouts" && ["cancelled", "superseded"].includes(String(before.status)) && (patch.status === "draft" || patch.status === "approved")) {
        const s = state.tables.workout_sync.find((x) => x.workout_id === r.id);
        if (s) s.pending_delete = false;
      }
      if (table === "workouts" && (patch.status === "cancelled" || patch.status === "superseded")) {
        const s = state.tables.workout_sync.find((x) => x.workout_id === r.id);
        if (s && s.remote_event_id != null) s.pending_delete = true;
      }
    }
    return respond(rows);
  }
  if (method === "DELETE") {
    const rows = filterRows(state, table, params);
    state.tables[table] = state.tables[table].filter((r) => !rows.includes(r));
    return respond(rows);
  }
  return fulfillJson(route, { message: "metodo non gestito" }, 405);
}

/** `save_absence` (ADR 0097): l'assenza o il limite con le sue sedute, o niente. Il motivo se qualcosa non torna. */
function saveAbsence(state: MockState, p: Row): string | null {
  const items = p.items as Row[];
  const rows = items.map((i) => state.tables.workouts.find((w) => w.id === i.id && w.revision === i.revision && w.status === i.was && !w.completed_at));
  if (rows.some((r) => !r)) return "stale_workouts";
  const table = p.absence ? "athlete_absences" : "athlete_limits";
  const item = (p.absence ?? p.limit) as Row;
  const all = (state.tables[table] ??= []);
  const old = all.find((x) => x.id === item.id);
  const check = (state.tables.athlete_checks ?? []).find((c) => c.athlete_id === p.athlete_id) as Row | undefined;
  const event = old?.adopted ? old.remote_event_id : item.remote_event_id;
  if (!p.remove && !p.create && !old) return p.absence ? "absence_not_found" : "limit_not_found";
  if (check && event != null && !p.remove) check.absences_found = (check.absences_found as Row[]).filter((f) => f.id !== event);
  if (check && event != null && p.remove) check.absences_ignored = [...new Set([...(check.absences_ignored as unknown[]), event])];
  if (p.remove) {
    if (old && !old.adopted && (old.remote_event_id != null || old.sync_state === "error")) old.pending_delete = true;
    else state.tables[table] = all.filter((x) => x !== old);
  } else if (p.absence && all.some((x) => x !== old && x.athlete_id === p.athlete_id && !x.pending_delete && x.start_date === item.start_date && x.end_date === item.end_date)) return "athlete_absences_once";
  else if (old) Object.assign(old, item, { ...(["start_date", "end_date", "max_minutes"].some((k) => k in item && item[k] !== old[k]) ? { days_at: "2026-10-10T09:00:00Z" } : {}), return_checked_at: old.end_date === item.end_date ? old.return_checked_at : null });
  else all.push({ athlete_id: p.athlete_id, ...(p.absence ? { remote_event_id: null, remote_hash: null, sync_state: null, last_error: null, return_checked_at: null, adopted: item.remote_event_id != null, pending_delete: false, days_at: "2026-10-10T09:00:00Z" } : {}), ...item });
  items.forEach((i, n) => {
    const { id: _id, revision, was: _was, ...content } = i;
    const before = { ...rows[n]! };
    const changed = CONTENT.some((k) => k in content && JSON.stringify(content[k]) !== JSON.stringify(before[k]));
    Object.assign(rows[n]!, content, { revision: Number(revision) + (changed ? 1 : 0), change_note: p.note });
    const s = state.tables.workout_sync.find((x) => x.workout_id === i.id);
    if (s && s.remote_event_id != null) s.pending_delete = content.status === "cancelled";
  });
  return null;
}

/** `update_workouts` (ADR 0081): tutte le sedute e le settimane, o nessuna. Null se qualcosa e' cambiato. */
function updateWorkouts(state: MockState, p: Row): number | null {
  const items = p.items as Row[];
  const rows = items.map((i) => state.tables.workouts.find((w) => w.id === i.id && w.revision === i.revision && !w.completed_at && !w.locked));
  if (rows.some((r) => !r)) return null;
  items.forEach((i, n) => {
    const { id: _id, revision, ...content } = i;
    const before = { ...rows[n]! };
    Object.assign(rows[n]!, content, { revision: Number(revision) + 1, change_note: p.note });
    recordVersion(state, rows[n]!, "edited", before, p.note as string | null);
  });
  for (const w of p.weeks as { plan_id: string; meta: Row }[]) {
    const plan = state.tables.training_plans.find((x) => x.id === w.plan_id)!;
    plan.weeks_meta = (plan.weeks_meta as Row[]).map((m) => (m.week_start === w.meta.week_start ? w.meta : m));
  }
  const gen = state.tables.plan_generations.find((g) => g.id === p.generation_id);
  if (gen) gen.status = "applied";
  return items.length;
}

function applyGeneration(state: MockState, p: Row): string {
  const planId = uuid();
  state.tables.training_plans.forEach((pl) => { if (pl.status === "active") pl.status = "ended"; });
  const plan = p.plan as Row;
  state.tables.training_plans.push({ id: planId, athlete_id: p.athlete_id, name: plan.name, status: "active", start_date: plan.start_date, end_date: plan.end_date, weeks_meta: plan.weeks_meta, created_at: new Date().toISOString() });
  for (const s of p.supersede as Row[]) {
    const w = state.tables.workouts.find((x) => x.id === s.id)!;
    w.status = "superseded";
    const sync = state.tables.workout_sync.find((x) => x.workout_id === w.id);
    if (sync && sync.remote_event_id != null) sync.pending_delete = true;
  }
  for (const k of p.keep as Row[]) state.tables.workouts.find((x) => x.id === k.id)!.plan_id = planId;
  for (const i of p.insert as Row[]) {
    const { replaces, ...rest } = i;
    const row = workout({ ...rest, plan_id: planId, generation_id: p.generation_id, status: "draft" });
    state.tables.workouts.push(row);
    if (replaces) state.tables.workouts.find((x) => x.id === replaces)!.superseded_by = row.id;
  }
  const gen = state.tables.plan_generations.find((g) => g.id === p.generation_id);
  if (gen) gen.status = "applied";
  return planId;
}

const accessRow = (state: MockState, id: unknown) => (state.tables.athlete_access ?? []).find((x) => x.athlete_id === id);
const identityOf = (state: MockState, id: unknown) => (state.tables.athletes.find((a) => a.id === id)?.data as { identity: Row }).identity;
const sessionOf = (user: { id: string; email: string }) => ({
  access_token: "e2e-token", refresh_token: "e2e-refresh", token_type: "bearer", expires_in: 3600, expires_at: 1924992000,
  user: { ...user, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" }
});
const userOf = (state: MockState) => (typeof state.who === "object" ? { id: `user-${state.who.athlete}`, email: String(accessRow(state, state.who.athlete)?.email ?? "") } : COACH);

/** Come `my_role` (migrazione 0030). */
function roleOf(state: MockState): Row {
  if (state.who === "coach") return { role: "coach" };
  const row = typeof state.who === "object" ? accessRow(state, state.who.athlete) : undefined;
  if (!row || row.closed_at) return { role: "none" };
  const cfg = state.tables.app_settings[0];
  return { role: "athlete", name: identityOf(state, row.athlete_id).nome, email: row.email, consent_at: row.consent_at ?? null, consent_version: row.consent_version ?? null, consent_withdrawn_at: row.consent_withdrawn_at ?? null, privacy_name: cfg.privacy_name, privacy_contact: cfg.privacy_contact };
}
/** Come la funzione `athlete-access` (ADR 0101), senza i controlli gia' provati sulla funzione vera. */
function athleteAccess(state: MockState, body: Row): { body: Row; status?: number } {
  state.accessCalls.push(body);
  if (state.accessError) {
    const error = state.accessError;
    state.accessError = null;
    return { body: { ok: false, ...error } };
  }
  const rows = (state.tables.athlete_access ??= []);
  const now = new Date(`${TODAY}T10:00:00+02:00`);
  const expired = { body: { ok: false, code: "expired", error: "Questo collegamento non vale più." } };
  if (body.action === "look" || body.action === "enter") {
    const id = state.invites[String(body.token)];
    const row = id && accessRow(state, id);
    if (!row) return expired;
    if (body.action === "look") return { body: { ok: true, name: identityOf(state, id).nome, email: row.email, again: !!row.entered_at } };
    delete state.invites[String(body.token)];
    Object.assign(row, { entered_at: row.entered_at ?? now.toISOString(), closed_at: null, invite_expires_at: null });
    state.passwords[String(row.email)] = String(body.password);
    return { body: { ok: true, email: row.email } };
  }
  if (body.action === "consent" || body.action === "withdraw") {
    const row = typeof state.who === "object" ? accessRow(state, state.who.athlete) : undefined;
    if (!row) return { body: { error: "Non autorizzato." }, status: 403 };
    Object.assign(row, body.action === "consent" ? { consent_at: now.toISOString(), consent_version: body.version, consent_withdrawn_at: null } : { consent_at: null, consent_withdrawn_at: now.toISOString() });
    return { body: { ok: true } };
  }
  if (state.who !== "coach") return { body: { error: "Non autorizzato." }, status: 403 };
  let row = accessRow(state, body.athlete_id);
  if (body.action === "invite") {
    if (!row) rows.push(row = { athlete_id: body.athlete_id, entered_at: null, closed_at: null, consent_at: null, consent_withdrawn_at: null, guardian_ok_at: null });
    const token = String(state.accessCalls.length).padStart(43, "e");
    for (const [t, id] of Object.entries(state.invites)) if (id === body.athlete_id) delete state.invites[t];
    state.invites[token] = String(body.athlete_id);
    const expires = new Date(now.getTime() + 86_400_000).toISOString();
    Object.assign(row, { email: identityOf(state, body.athlete_id).email, invited_at: now.toISOString(), invite_expires_at: expires, ...(body.guardian ? { guardian_ok_at: now.toISOString() } : {}) });
    return { body: { ok: true, token, expires_at: expires } };
  }
  if (body.action === "close") Object.assign(row!, { closed_at: now.toISOString(), invite_expires_at: null });
  if (body.action === "email") row!.email = identityOf(state, body.athlete_id).email;
  return { body: { ok: true } };
}

function ownSessions(state: MockState, athleteId: string, from: string, to: string) {
  const mine = state.tables.workouts.filter((w) => w.athlete_id === athleteId);
  const rows = mine.map((w) => ({ workout: w as unknown as StoredSession, sent: (state.tables.workout_sync.find((s) => s.workout_id === w.id) ?? null) as SentState | null }));
  return seenSessions(rows, state.tables.workout_events as unknown as VersionEvent[], from, to, state.ownToday, (state.tables.session_reports ?? []) as unknown as StoredSaid[]);
}

/** Che cosa dice l'atleta (ADR 0103), con le stesse regole del server. null: salvato, o non era una di queste azioni. */
function saysOwn(state: MockState, athleteId: string, body: Row): { body: Row; status: number } | null {
  const refuse = (error: string, code = "invalid") => ({ status: 400, body: { error, code } });
  const today = state.ownToday, moods = (state.tables.athlete_moods ??= []), reports = (state.tables.athlete_reports ??= []), said = (state.tables.session_reports ??= []);
  const mine = reports.filter((r) => r.athlete_id === athleteId);
  const day = saidDay(body.day, today);
  const setMood = (mood: unknown) => { const old = moods.find((m) => m.athlete_id === athleteId && m.day === day); if (old) old.mood = mood; else moods.push({ athlete_id: athleteId, day, mood }); };
  if (body.action === "mood") {
    if (!day) return refuse("È di troppi giorni fa: scrivilo di nuovo.", "old");
    setMood(body.mood);
    if (body.mood !== "bad") mine.filter((r) => r.state === "open" && r.from_mood && r.from_day === day).forEach((r) => { r.state = "withdrawn"; });
    if (body.mood === "good") closedByGood(mine as unknown as StoredReport[], day).forEach((r) => { r.state = "withdrawn"; });
  } else if (body.action === "report") {
    if (!day) return refuse("È di troppi giorni fa: scrivilo di nuovo.", "old");
    if (mine.some((r) => r.id === body.id)) return null;
    const read = readReport(body, ownSessions(state, athleteId, day, "9999-12-31"), day);
    if (!read.ok) return refuse(read.error);
    if (read.value.from_mood) setMood("bad");
    mine.filter((r) => r.state === "open" && r.from_mood === read.value.from_mood && r.from_day === read.value.from_day && (read.value.from_mood || !read.value.discipline || r.discipline === read.value.discipline)).forEach((r) => { r.state = "withdrawn"; });
    reports.push({ id: body.id, athlete_id: athleteId, ...read.value, before: ownSessions(state, athleteId, day, "9999-12-31").filter((x) => read.value.workout_ids.includes(x.id)).map(beforeOf), state: "open", answer: null, answered_at: null, seen_at: null, created_at: new Date().toISOString() });
  } else if (body.action === "withdraw" || body.action === "seen") {
    const r = mine.find((x) => x.id === body.id && x.state === (body.action === "seen" ? "answered" : "open"));
    if (!r) return body.action === "withdraw" && mine.some((x) => x.id === body.id && x.state === "answered") ? refuse("Il tuo coach ha già risposto.", "answered") : null;
    Object.assign(r, body.action === "seen" ? { seen_at: new Date().toISOString() } : { state: "withdrawn" });
  } else if (body.action === "session") {
    const { from, to } = ownWindow(today);
    const session = ownSessions(state, athleteId, from, to).find((s) => s.id === body.workout_id);
    if (!session) return refuse("Questa seduta non c'è più.", "gone");
    const w = state.tables.workouts.find((x) => x.id === session.id)!;
    const onlySaid = isOnlySaid(w as unknown as StoredSession), recorded = !!w.completed_at && !onlySaid;
    const read = readSaid(body, session, recorded, today);
    if (!read.ok) return refuse(read.error);
    const v = read.value, old = said.find((x) => x.workout_id === session.id);
    if (old) Object.assign(old, v); else said.push({ workout_id: session.id, athlete_id: athleteId, ...v });
    if (w.completion_source === "intervals" && w.activity_rpe == null) w.activity_rpe = v.rpe;
    if (!recorded && onlySaid) Object.assign(w, NO_COMPLETION);
    w.athlete_rpe = v.rpe;
    if (!recorded && countsAsDone(v)) Object.assign(w, { completed_at: `${session.planned_date}T12:00:00.000Z`, completion_source: "manual", completed_by_athlete: true, activity_rpe: v.rpe, activity_minutes: v.minutes });
  } else if (body.action === "profile") {
    const read = readIdentity(body, today);
    if (!read.ok) return refuse(read.error);
    const row = state.tables.athletes.find((a) => a.id === athleteId)!, access = accessRow(state, athleteId)!;
    if (read.value.email && (state.tables.athlete_access ?? []).some((x) => x !== access && x.email === read.value.email)) return refuse("La usa già qualcun altro in PCoach.");
    const was = ownCard(row.data as Row).identity;
    if (isStale(body, read.value, was, today)) return refuse("Intanto la scheda è cambiata: guardala, e se serve riscrivi.");
    if (read.value.birth_year !== undefined && mayBeMinor(read.value.birth_year, today) && !mayBeMinor(was.birth_year, today) && !access.guardian_ok_at) return refuse("Sotto i 18 anni serve il sì di un genitore: scrivi al tuo coach.");
    if (read.value.email) access.email = read.value.email;
    row.data = { ...(row.data as Row), identity: { ...identityOf(state, athleteId), ...read.value } };
    row.updated_at = `2026-10-10T08:00:${String(seq++ % 60).padStart(2, "0")}.000Z`;
  } else if (body.action === "propose") {
    const asked = (state.tables.athlete_proposals ??= []);
    if (asked.some((x) => x.id === body.id)) return null;
    const read = readProposal(body, ownCard(profileRow(state, athleteId) as Row), today);
    if (!read.ok) return refuse(read.error);
    const { same, ...v } = read.value;
    asked.filter((x) => x.athlete_id === athleteId && x.state === "open" && x.kind === v.kind && x.race_id === v.race_id).forEach((x) => { x.state = "withdrawn"; });
    if (!same) asked.push({ id: body.id, athlete_id: athleteId, ...v, state: "open", created_at: new Date().toISOString(), answered_at: null, seen_at: null });
  } else if (body.action === "unpropose" || body.action === "proposal_seen") {
    const r = (state.tables.athlete_proposals ?? []).find((x) => x.id === body.id && (x.state === "open") === (body.action === "unpropose"));
    if (!r) return body.action === "unpropose" && (state.tables.athlete_proposals ?? []).some((x) => x.id === body.id && x.state !== "withdrawn") ? refuse("Il tuo coach ha già risposto.", "answered") : null;
    Object.assign(r, body.action === "unpropose" ? { state: "withdrawn" } : { seen_at: new Date().toISOString() });
  }
  return null;
}

/** Come la funzione `athlete-app` (ADR 0102): la stessa regola su che cosa vede l'atleta. */
function athleteApp(state: MockState, body: Row): { body: Row; status?: number } {
  state.ownCalls.push(String(body.action));
  const row = typeof state.who === "object" ? accessRow(state, state.who.athlete) : undefined;
  if (!row || row.closed_at) return { status: 403, body: { error: "Non autorizzato.", code: "closed" } };
  if (!row.consent_at || row.consent_withdrawn_at) return { status: 403, body: { error: "Prima serve il tuo consenso.", code: "consent" } };
  if (body.action === "export") return { body: { ok: true, copy: { me: ownCard(profileRow(state, row.athlete_id) as Row), moods: [], reports: [], sessions: [], proposals: [], messages: [], consents: [{ kind: "given", version: row.consent_version, at: row.consent_at }] } } };
  if (body.action === "refresh") state.ownArrives?.(state);
  const refused = saysOwn(state, String(row.athlete_id), body);
  if (refused) return refused;
  const of = (t: string) => (state.tables[t] ?? []).filter((r) => r.athlete_id === row.athlete_id);
  const { from, to } = ownWindow(state.ownToday);
  const sessions = ownSessions(state, String(row.athlete_id), from, to);
  const moods = of("athlete_moods") as unknown as MoodDay[], reports = of("athlete_reports") as unknown as StoredReport[];
  const card = profileRow(state, row.athlete_id) as ProfileLike & { goals?: { target_events?: unknown }; training_status?: { load_metrics_log?: LoadEntry[] }; physiological_thresholds?: Parameters<typeof ownThresholds>[0] };
  const races = ownRaces(card.goals?.target_events);
  const view: OwnView = {
    today: state.ownToday, from, to, sessions, races, absences: seenAbsences(of("athlete_absences") as unknown as StoredAbsence[], sessions, from, to), messages: seenMessages(of("weekly_reviews") as unknown as StoredMessage[]),
    mood: moods.find((m) => m.day === state.ownToday)?.mood ?? null, better: asksBetter(moods, reports, state.ownToday), reports: ownReports(reports, state.ownToday),
    weeks: ownWeeks(of("training_plans") as unknown as PlanWithWeeks[], races, state.ownToday), thresholds: ownThresholds(card.physiological_thresholds), zone_models: modelsOf(state),
    me: ownCard(card as Row), proposals: ownProposals(of("athlete_proposals") as unknown as StoredProposal[]),
    load: ownLoad(card.training_status?.load_metrics_log, ownSessions(state, String(row.athlete_id), loadFrom(state.ownToday), to), paceContextOf(card.physiological_thresholds as never, modelsOf(state)), state.ownToday)
  };
  return { body: { ok: true, view } };
}

/** L'app e' pronta quando sa chi e' entrato (my_role): prima c'e' solo «Caricamento…», senza testata ne' pagina. */
export const appReady = (page: Page) => page.locator(".nx-shell").waitFor();

export async function installMockBackend(page: Page, state: MockState) {
  // Le righe gia' inviate hanno l'impronta del contenuto attuale, come dopo un invio reale.
  for (const s of state.tables.workout_sync) {
    const w = state.tables.workouts.find((x) => x.id === s.workout_id);
    if (w && s.state === "synced" && s.synced_hash === undefined) s.synced_hash = hashOf(w);
  }
  await page.clock.setFixedTime(new Date(`${TODAY}T10:00:00+02:00`));
  if (state.who !== "signed-out") await page.addInitScript(([key, session]) => {
    // Una volta sola: ricaricando dopo «Esci» non si rientra.
    if (window.sessionStorage.getItem("e2e-entrato")) return;
    window.sessionStorage.setItem("e2e-entrato", "1");
    window.localStorage.setItem(key, session);
  }, ["sb-e2e-auth-token", JSON.stringify(sessionOf(userOf(state)))]);

  // La sincronizzazione del carico parte dal browser: nessuna richiesta reale a Intervals.icu.
  await page.route("https://intervals.icu/**", (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.endsWith("/activities")) return fulfillJson(route, []);
    const [from, to] = [url.searchParams.get("oldest")!, url.searchParams.get("newest")!];
    return fulfillJson(route, state.activities.filter((a) => a.start_date_local.slice(0, 10) >= from && a.start_date_local.slice(0, 10) <= to));
  });

  await page.route(`${SUPABASE_URL}/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") {
      // Le Edge Function dicono la loro versione nell'intestazione (ADR 0036).
      const version = req.url().includes("/functions/v1/") ? { "x-pcoach-version": PCOACH_VERSION, "access-control-expose-headers": "x-pcoach-version" } : {};
      return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", ...version } });
    }
    const url = new URL(req.url());
    const path = url.pathname;
    if (path === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
      const { email, password } = req.postDataJSON() as { email: string; password: string };
      const row = (state.tables.athlete_access ?? []).find((x) => x.email === email);
      // Il coach entra con qualunque password, finche' una prova non ne sceglie una.
      if (email === COACH.email ? (state.passwords[email] ?? password) !== password : !row || state.passwords[email] !== password) return fulfillJson(route, { error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400);
      state.who = row ? { athlete: String(row.athlete_id) } : "coach";
      return fulfillJson(route, sessionOf(userOf(state)));
    }
    if (path === "/auth/v1/user" && req.method() === "PUT") {
      const { password } = req.postDataJSON() as { password: string };
      if (state.passwords[userOf(state).email] === password) return fulfillJson(route, { error_code: "same_password", msg: "same" }, 422);
      state.passwords[userOf(state).email] = password;
    }
    if (path.startsWith("/auth/v1/")) return fulfillJson(route, sessionOf(userOf(state)).user);
    if (path.startsWith("/rest/v1/rpc/")) {
      const name = path.split("/").pop()!;
      const body = req.postDataJSON() as { p: Row };
      if (name === "my_role") return state.roleDown ? fulfillJson(route, { message: "giu'" }, 500) : fulfillJson(route, roleOf(state));
      if (name === "notified_athletes") return fulfillJson(route, state.who === "coach" ? [...new Set((state.tables.push_subscriptions ?? []).map((d) => d.athlete_id).filter(Boolean))] : []);
      state.rpcCalls.push({ name, body });
      // Come la funzione SQL: nessuna seduta attiva dalla data in poi puo' restare non classificata.
      if (name === "apply_plan_generation") {
        const known = new Set([...(body.p.keep as Row[]), ...(body.p.supersede as Row[])].map((x) => x.id));
        const missing = state.tables.workouts.some((w) => String(w.planned_date) >= String(body.p.from_date) && (w.status === "draft" || w.status === "approved") && !known.has(w.id));
        if (missing) return fulfillJson(route, { message: "unclassified_workouts" }, 400);
      }
      if (name === "apply_plan_generation") return fulfillJson(route, applyGeneration(state, body.p));
      if (name === "update_workouts") {
        const n = updateWorkouts(state, body.p);
        return n === null ? fulfillJson(route, { message: "stale_workouts" }, 400) : fulfillJson(route, n);
      }
      if (name === "save_absence") {
        const error = saveAbsence(state, body.p);
        return error ? fulfillJson(route, { message: error }, 400) : fulfillJson(route, (body.p.items as Row[]).length);
      }
      if (name === "claude_key_configured") return fulfillJson(route, true);
      return fulfillJson(route, null);
    }
    if (path.startsWith("/rest/v1/")) return handleRest(state, route, path.split("/").pop()!, url.searchParams);
    if (path === "/functions/v1/claude-proxy") {
      // Come la funzione vera (ADR 0094): la risposta si scrive nella riga della richiesta, poi torna a chi aspetta.
      const row = state.tables.plan_generations.find((g) => g.id === (req.postDataJSON() as Row).generation_id);
      await state.claudeGate;
      const text = "```json\n" + JSON.stringify(state.claudeResponse) + "\n```";
      if (state.claudeError) {
        if (row?.status === "proposed") Object.assign(row, { status: "failed", error: state.claudeError });
        return fulfillJson(route, { error: state.claudeError }, 529);
      }
      if (row?.status === "proposed") Object.assign(row, { raw_response: text, stop_reason: "end_turn", response_model: "claude-e2e" });
      if (state.claudeLost) return route.abort();
      return fulfillJson(route, { text, stop_reason: "end_turn", model: "claude-e2e" });
    }
    if (path === "/functions/v1/weekly-feedback") {
      const body = req.postDataJSON() as Row;
      const review = state.tables.weekly_reviews.find((r) => r.id === body.review_id);
      if (body.action === "approve" && review?.status === "approved" && body.approved_at !== review.approved_at) return fulfillJson(route, { error: "Questo messaggio è già stato approvato, forse da un altro dispositivo: rileggilo prima di cambiarlo." }, 409);
      if (body.action === "approve" && review && (review.status === "draft" || review.status === "approved")) {
        // Come approveReview del server: il testo approvato e' quello definitivo, e si puo' correggere e approvare di nuovo.
        Object.assign(review, { status: "approved", output_text: body.text, coach_text: null, coach_text_at: null, approved_at: new Date().toISOString() });
        return fulfillJson(route, { id: review.id, status: "approved" });
      }
      // Come regenerate_weekly_review e processReview: la corrente diventa superseded, la nuova e' una bozza.
      if (body.action === "regenerate" && review) {
        if (state.regenerateError) return fulfillJson(route, { error: state.regenerateError }, 409);
        if (state.regenerateFails) {
          review.error = state.regenerateFails;
          return fulfillJson(route, { error: state.regenerateFails, id: review.id, code: "kept" }, 502);
        }
        state.regenerateNotes.push(String(body.note ?? ""));
        review.status = "superseded";
        const next = { ...review, id: uuid(), revision: Number(review.revision) + 1, status: "draft", output_text: "Testo riscritto da Claude.", coach_text: null, coach_text_at: null, approved_at: null };
        state.tables.weekly_reviews.unshift(next);
        return fulfillJson(route, { id: next.id, status: "draft" });
      }
      return fulfillJson(route, { error: "Azione non gestita dal backend finto." }, 400);
    }
    if (path === "/functions/v1/athlete-access") {
      const answer = athleteAccess(state, req.postDataJSON() as Row);
      return fulfillJson(route, answer.body, answer.status ?? 200);
    }
    if (path === "/functions/v1/athlete-app") {
      if (state.ownDown) return route.abort();
      const answer = athleteApp(state, req.postDataJSON() as Row);
      return fulfillJson(route, answer.body, answer.status ?? 200);
    }
    if (path === "/functions/v1/notify") {
      const body = req.postDataJSON() as Row;
      if (body.action === "key") return fulfillJson(route, { public_key: PUSH_KEY });
      const known = (state.tables.push_subscriptions ?? []).some((d) => d.endpoint === body.endpoint);
      return fulfillJson(route, known ? { ok: true } : { ok: false, code: "missing", error: "Su questo dispositivo le notifiche non sono accese." });
    }
    if (path === "/functions/v1/intervals-sync") {
      const body = req.postDataJSON() as Row;
      if (body.action === "zones_read") {
        saveCheck(state, String(body.athlete_id));
        return fulfillJson(route, { settings: state.icuSportSettings });
      }
      if (body.action === "sport_apply") {
        state.sportApplyCalls.push(body);
        if (state.sportApplyError) return fulfillJson(route, { ok: false, error: state.sportApplyError });
        const sport = sportSettingsFor(state.icuSportSettings as unknown as IcuSportSettings[], body.discipline as ZoneDiscipline)!;
        const update = sportUpdate(profileRow(state, body.athlete_id), body.discipline as ZoneDiscipline, body.values as DiffValue[], sport, modelsOf(state));
        if (!update.ok) return fulfillJson(route, { error: update.error }, 400);
        Object.assign(sport, update.body);
        saveCheck(state, String(body.athlete_id));
        return fulfillJson(route, { ok: true, settings: sport });
      }
      if (body.action === "activity_rpe") {
        state.rpeCalls.push({ workout_id: String(body.workout_id), rpe: Number(body.rpe) });
        if (state.rpeError) return fulfillJson(route, { ok: false, error: state.rpeError });
        const rpe = state.athleteRpe ?? Number(body.rpe);
        state.tables.workouts.find((x) => x.id === body.workout_id)!.activity_rpe = rpe;
        return fulfillJson(route, { ok: true, rpe, kept: state.athleteRpe !== null });
      }
      if (body.action === "manual_activity") {
        // Come manualActivity del server: l'id dell'attivita' creata finisce in completed_activity_id.
        const id = String(body.workout_id);
        state.manualActivityCalls.push({ workout_id: id, op: String(body.op) });
        if (state.manualActivityError) return fulfillJson(route, { ok: false, error: state.manualActivityError });
        const w = state.tables.workouts.find((x) => x.id === id)!;
        w.completed_activity_id = body.op === "create" ? `i${70_000 + seq++}` : null;
        return fulfillJson(route, { ok: true, activity_id: w.completed_activity_id ?? undefined });
      }
      if (body.action === "preview") {
        state.previewCalls.push(String(body.week_start));
        state.beforePreview?.();
        state.beforePreview = null;
        const events = [...state.remoteEvents].map(([eventId, updated]) => {
          const s = state.tables.workout_sync.find((x) => x.remote_event_id === eventId);
          return { id: eventId, updated, date: s?.synced_date ?? null, paired: state.pairedEvents.has(eventId) };
        });
        const alignment: Alignment = alignmentOf(profileRow(state, body.athlete_id), state.settingsUnread ? null : state.icuSportSettings as unknown as IcuSportSettings[], modelsOf(state));
        return fulfillJson(route, { remote: { events, missingIds: [] }, completed: 0, alignment });
      }
      if (body.action === "absence_apply") {
        state.absenceApplyCalls.push(String(body.absence_id));
        if (state.absenceApplyError) return fulfillJson(route, { ok: false, error: state.absenceApplyError });
        const a = (state.tables.athlete_absences ?? []).find((x) => x.id === body.absence_id) as unknown as AbsenceRow | undefined;
        if (!a || !absenceToSend(a, TODAY)) return fulfillJson(route, { ok: true, outcome: "none" });
        if (a.pending_delete) state.tables.athlete_absences = state.tables.athlete_absences.filter((x) => x.id !== a.id);
        else Object.assign(a, { remote_event_id: a.remote_event_id ?? 90_000 + seq++, remote_hash: absenceHash(a), sync_state: "synced", last_error: null });
        return fulfillJson(route, { ok: true, outcome: "created" });
      }
      if (body.action === "race_apply") {
        state.raceApplyCalls.push(String(body.race_id));
        const row = (id: string) => (state.tables.race_events ??= []).find((x) => x.athlete_id === body.athlete_id && x.race_id === id);
        const races = (profileRow(state, body.athlete_id) as { goals?: { target_events?: Race[] } }).goals?.target_events ?? [];
        const task = raceTasks(races, (state.tables.race_events ?? []) as unknown as RaceRow[], TODAY).find((t) => t.id === body.race_id);
        if (!task) return fulfillJson(route, { ok: true, outcome: "none" });
        if (state.raceApplyError) {
          if (!state.raceApplyError.code) {
            const failed = { sync_state: "error", last_error: state.raceApplyError.error };
            if (row(task.id)) Object.assign(row(task.id)!, failed);
            else state.tables.race_events.push({ athlete_id: body.athlete_id, race_id: task.id, name: task.name, race_date: task.date, remote_event_id: null, remote_hash: null, adopted: false, ...failed });
          }
          return fulfillJson(route, { ok: false, ...state.raceApplyError });
        }
        if (task.op === "delete") state.tables.race_events = state.tables.race_events.filter((x) => x.race_id !== task.id);
        else {
          const race = races.find((r) => raceId(r) === task.id)!;
          const old = row(task.id);
          const adopted = old ? !!old.adopted : race.intervals_event_id != null;
          const next = { athlete_id: body.athlete_id, race_id: task.id, name: task.name, race_date: task.date, remote_event_id: old?.remote_event_id ?? race.intervals_event_id ?? 95_000 + seq++, remote_hash: raceHash(race, adopted), sync_state: "synced", last_error: null, adopted };
          if (old) Object.assign(old, next); else state.tables.race_events.push(next);
        }
        return fulfillJson(route, { ok: true, outcome: "created" });
      }
      if (body.action === "send_done") {
        state.sendDone.push(String(body.send_id));
        return fulfillJson(route, { ok: true });
      }
      const id = String(body.workout_id);
      if (state.sendBusy) return fulfillJson(route, { error: "Un altro invio per questo atleta è in corso, forse in un'altra finestra: aspetta che finisca, poi riprova.", code: "busy" }, 409);
      state.sendIds.push(String(body.send_id));
      state.applyCalls.push({ workout_id: id, op: String(body.op) });
      if (state.failOnceIds.has(id)) {
        state.failOnceIds.delete(id);
        return fulfillJson(route, { ok: false, error: "Intervals.icu ha risposto 429 (troppe richieste)." });
      }
      const w = state.tables.workouts.find((x) => x.id === id)!;
      const existing = state.tables.workout_sync.find((x) => x.workout_id === id);
      if (state.changedOnceIds.has(id)) {
        state.changedOnceIds.delete(id);
        state.remoteEvents.set(Number(existing!.remote_event_id), "cambiata");
        return fulfillJson(route, { ok: false, code: "changed", error: "L'atleta l'ha cambiata su Intervals.icu nel frattempo: rileggi la settimana e scegli quale tenere." });
      }
      if (body.op === "delete") {
        state.remoteEvents.delete(Number(existing!.remote_event_id));
        Object.assign(existing!, { state: "removed", pending_delete: false, remote_event_id: null });
      } else {
        const row = { workout_id: id, provider: "intervals_icu", remote_event_id: existing?.remote_event_id ?? 60_000 + seq++, external_id: `pcoach:${id}`, synced_revision: w.revision, synced_date: w.planned_date, remote_updated: "t2", state: "synced", pending_delete: false, create_uncertain: false, last_error: null, last_warning: null, synced_hash: hashOf(w) };
        state.remoteEvents.set(row.remote_event_id as number, "t2");
        if (existing) Object.assign(existing, row);
        else state.tables.workout_sync.push(row);
      }
      return fulfillJson(route, { ok: true, outcome: body.op === "delete" ? "deleted" : existing ? "updated" : "created", warning: null });
    }
    return fulfillJson(route, { error: "non gestito" }, 404);
  });
}
