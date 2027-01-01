// Pipeline del feedback settimanale (ADR 0019): una riga di weekly_reviews passa per stati
// espliciti. Il database, Intervals.icu e Claude sono porte iniettate, cosi' la
// logica si testa senza rete e la Edge Function e' solo un adattatore.
//
//   pending ──analisi──▶ analyzed ──testo──▶ draft ──coach──▶ approved
//      │                     │
//      ├─▶ skipped           └─▶ generation_failed
//      └─▶ analysis_failed
//
// Una nuova revisione (rigenerazione) rende "superseded" la precedente; se non riesce, la precedente torna com'era
// (ADR 0089). Il testo approvato e'
// quello definitivo del messaggio per l'atleta: lo consegna il coach.
import { addDaysISO } from "../workouts/calendar.ts";
import { resolveModel } from "../claude/models.ts";
import { type Completion, completionsFrom, type Correction, correctionsFrom, saidActivities } from "./completion.ts";
import type { Absent } from "./absent.ts";
import { type AnalysisInput, buildFeedbackInput, type FeedbackInput, filesToRead } from "./contract.ts";
import { buildFeedbackPrompt, buildFeedbackSchema, DEFAULT_FEEDBACK_STYLE, type FeedbackOutput, type FeedbackSchema, validateFeedbackOutput } from "./output.ts";
import { loadProgressionOf, resolveFeedbackParams } from "./params.ts";
import { zoneCountsOf } from "../workouts/zones.ts";
import { methodologyOf, resolveMethodology } from "../workouts/methodology.ts";
import { type IcuSportSettings, resolveZoneModels } from "../workouts/zoneModels.ts";
import { latestValues, paceContextOf } from "../workouts/thresholds.ts";
import { inScheduleWindow, localDayHour, reviewPeriod, safeTimeZone } from "./period.ts";
import { AWAY, type CoachChange, type Period, type PlannedWorkout, type PlanWindow, type RawActivity, type RawStream, type RawWellness } from "./types.ts";

export type ReviewStatus = "pending" | "analyzed" | "draft" | "approved" | "skipped" | "analysis_failed" | "generation_failed" | "superseded";

/** Giorno dell'esecuzione automatica: si valuta sempre l'ultima settimana conclusa (decisione D-11). */
export const FEEDBACK_DAY = "lunedi";

/** Tentativi automatici per passo prima di fermarsi in uno stato di errore. */
export const MAX_ATTEMPTS = 3;
/** Durata del blocco di una riga mentre una invocazione la elabora. */
export const LEASE_SECONDS = 180;

export interface ReviewRow {
  id: string;
  athlete_id: string;
  period_start: string;
  period_end: string;
  revision: number;
  status: ReviewStatus;
  skip_reason: string | null;
  attempts: number;
  error: string | null;
  input: FeedbackInput | null;
  output: FeedbackOutput | null;
  output_text: string | null;
  /** Testo della bozza corretto dal coach e salvato in automatico (ADR 0038); null se non l'ha toccato. */
  coach_text?: string | null;
  approved_at?: string | null;
  created_at: string;
}

export interface FeedbackSettings {
  claude_api_key: string | null;
  claude_model: string | null;
  weekly_feedback_prompt_template: string | null;
  weekly_feedback_timezone: string;
  weekly_feedback_day: string;
  weekly_feedback_time: string;
  feedback_params: unknown;
  zone_models?: unknown;
  /** «Minuti e carico»: qui serve la metodologia per tutti (ADR 0095). */
  load_rules?: unknown;
}

// La scheda atleta e' un jsonb libero: si leggono solo i campi usati, con controlli.
// deno-lint-ignore no-explicit-any
export type Profile = Record<string, any>;

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export interface FeedbackStore {
  settings(): Promise<FeedbackSettings | null>;
  /** Atleti con chiave Intervals.icu e almeno una seduta approvata nel periodo. */
  athletesToReview(period: Period): Promise<string[]>;
  /** Crea la revisione 1 se non esiste una valutazione corrente; null se esiste gia'. */
  claim(athleteId: string, period: Period): Promise<ReviewRow | null>;
  /** Nuova revisione "pending" al posto della valutazione (regenerate_weekly_review); null se bloccata. */
  regenerate(id: string): Promise<string | null>;
  /**
   * Rigenerazione non riuscita (restore_weekly_review): toglie la prova e rimette la versione di prima, con il motivo in
   * `error`. Id della versione tornata; null se non c'era un messaggio da rimettere.
   */
  restorePrevious(failedId: string, reason: string): Promise<string | null>;
  current(athleteId: string, periodStart: string): Promise<ReviewRow | null>;
  get(id: string): Promise<ReviewRow | null>;
  /** Blocca la riga se libera (o con blocco scaduto); null se la sta elaborando un altro. */
  lease(id: string, seconds: number): Promise<ReviewRow | null>;
  /** Aggiorna solo se lo stato e' ancora quello atteso; rilascia il blocco. */
  update(id: string, expected: ReviewStatus, patch: Record<string, unknown>): Promise<boolean>;
  release(id: string): Promise<void>;
  /** Righe con lavoro da fare (analisi, testo), non bloccate. */
  workQueue(limit: number): Promise<ReviewRow[]>;
  athleteProfile(id: string): Promise<Profile | null>;
  /** Sedute approvate del periodo e dei giorni intorno, come le aveva l'atleta sul calendario (assigned.ts, ADR 0090). */
  approvedWorkouts(athleteId: string, period: Period, today: string): Promise<PlannedWorkout[]>;
  /** Assenze e limiti fra due date, con le sedute che servono a dire quanto si e' perso. Mai il tipo di assenza (ADR 0097). */
  absent(athleteId: string, from: string, to: string): Promise<Absent>;
  draftCount(athleteId: string, period: Period): Promise<number>;
  coachChanges(athleteId: string, period: Period): Promise<CoachChange[]>;
  plans(athleteId: string, from: string, to: string): Promise<PlanWindow[]>;
  /** Registra la seduta come svolta, con esito e dati dell'attivita', se non lo e' gia'. */
  markCompleted(c: Completion): Promise<void>;
  /** Corregge una seduta riconosciuta da sola, se nel frattempo non e' cambiata e il coach non ha scelto (ADR 0090). */
  correctCompletion(c: Correction): Promise<void>;
}

export interface IntervalsPort {
  activities(apiKey: string, oldest: string, newest: string): Promise<Result<RawActivity[]>>;
  wellness(apiKey: string, oldest: string, newest: string): Promise<Result<RawWellness[]>>;
  /** Dati grezzi di un'attivita' (ADR 0084). */
  streams(apiKey: string, activityId: string): Promise<Result<RawStream[]>>;
  /** Impostazioni degli sport (zone) dell'atleta. */
  sportSettings(apiKey: string): Promise<Result<IcuSportSettings[]>>;
}

/** `output`: il JSON della risposta (output strutturato), null se assente o non leggibile. */
export type LlmResult =
  | { ok: true; output: unknown; stopReason: string; model: string }
  | { ok: false; error: string; transient: boolean };

export interface LlmPort {
  generate(req: { apiKey: string; model: string; system: string; user: string; schema: FeedbackSchema; maxTokens: number }): Promise<LlmResult>;
}

export interface Deps {
  store: FeedbackStore;
  intervals: IntervalsPort;
  llm: LlmPort;
  now: () => Date;
}

/** Token di risposta per il feedback (tokenizer di Claude Sonnet 5.5). */
const MAX_TOKENS = 4000;

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------- Passi ----------

export async function analyze(deps: Deps, row: ReviewRow, settings: FeedbackSettings): Promise<ReviewStatus> {
  const { store } = deps;
  const period: Period = { start: row.period_start, end: row.period_end };
  const fail = async (error: string, permanent = false) => {
    const attempts = row.attempts + 1;
    const status: ReviewStatus = permanent || attempts >= MAX_ATTEMPTS ? "analysis_failed" : "pending";
    await store.update(row.id, "pending", { status, attempts, error });
    return status;
  };
  const profile = await store.athleteProfile(row.athlete_id);
  if (!profile) return fail("Atleta non trovato.", true);
  const apiKey: string = profile.integrations?.intervals_icu_api_key?.trim?.() ?? "";
  if (!apiKey) return fail("L'atleta non ha una chiave Intervals.icu.", true);

  const now = deps.now();
  const tz = safeTimeZone(settings.weekly_feedback_timezone);
  const today = localDayHour(now, tz).date;
  const inPeriod = (day: string | null | undefined) => !!day && day >= period.start && day <= period.end;
  const approved = await store.approvedWorkouts(row.athlete_id, period, today);
  const workouts = approved.filter((w) => inPeriod(w.planned_date));
  // Nessuna seduta, o nessuna arrivata all'atleta: non c'e' niente da valutare.
  if (!workouts.some((w) => !w.not_on_calendar || w.completed_at || w.activity_choice?.included.length)) {
    await store.update(row.id, "pending", { status: "skipped", skip_reason: "no_assigned_workouts", error: null });
    return "skipped";
  }
  // Zone e soglie diverse non fermano il feedback: si dice quali sedute non si possono giudicare (ADR 0096).
  const sports = await deps.intervals.sportSettings(apiKey);
  if (!sports.ok) return fail(`Intervals.icu (zone): ${sports.error}`);

  const prevStart = addDaysISO(period.start, -7);
  const [acts, well] = await Promise.all([
    deps.intervals.activities(apiKey, prevStart, period.end),
    deps.intervals.wellness(apiKey, addDaysISO(period.start, -35), period.end)
  ]);
  if (!acts.ok) return fail(`Intervals.icu (attività): ${acts.error}`);
  if (!well.ok) return fail(`Intervals.icu (benessere): ${well.error}`);

  const [absent, drafts, changes, plans] = await Promise.all([
    store.absent(row.athlete_id, prevStart, period.end),
    store.draftCount(row.athlete_id, period),
    store.coachChanges(row.athlete_id, period),
    store.plans(row.athlete_id, prevStart, period.end)
  ]);
  const zoneModels = resolveZoneModels(settings.zone_models);
  const method = methodologyOf(profile.methodology_preferences, resolveMethodology((settings.load_rules as { methodology?: unknown } | null)?.methodology));
  const analysis: AnalysisInput = {
    athlete: {
      id: row.athlete_id,
      display_name: (profile.identity?.nome ?? "").trim() || "atleta",
      intensity_model: method.intensity_distribution_model ?? "",
      load_pattern: method.load_deload_pattern ?? "",
      progression: loadProgressionOf(method),
      zone_counts: zoneCountsOf(profile.physiological_thresholds),
      ftp_watts: latestValues<Profile>(profile.physiological_thresholds?.cycling?.thresholds_log)?.ftp_watts ?? null,
      lthr_bpm: latestValues<Profile>(profile.physiological_thresholds?.running?.thresholds_log)?.lthr_bpm ?? null,
      event_dates: (profile.goals?.target_events ?? []).map((e: { date?: string }) => e.date).filter(Boolean)
    },
    period,
    today,
    evaluated_at: now.toISOString(),
    timezone: tz,
    workouts,
    others: approved.filter((w) => !inPeriod(w.planned_date)),
    excluded_drafts: drafts,
    coach_changes: changes,
    plans,
    activities: acts.data,
    wellness: well.data,
    pace: paceContextOf(profile.physiological_thresholds, zoneModels),
    zone_models: zoneModels,
    yardstick: { profile, settings: sports.data },
    absent,
    params: resolveFeedbackParams(settings.feedback_params)
  };
  let input = buildFeedbackInput(analysis);
  // Gli abbinamenti si salvano da qui: cio' che l'atleta ha fatto senza orologio (ADR 0103) entra solo nei conti.
  const matched = input.sessions;
  const said = saidActivities(matched, workouts, analysis.pace);
  const counted = { ...analysis, activities: [...acts.data, ...said] };
  if (said.length) input = buildFeedbackInput(counted);
  // Ripetute: si legge il file delle sole attivita' che servono. Se manca, la seduta resta senza giudizio.
  const wanted = filesToRead(input).filter((id) => !said.some((a) => a.id === id));
  if (wanted.length) {
    const files = await Promise.all(wanted.map(async (id) => { const r = await deps.intervals.streams(apiKey, id); return [id, r.ok && Array.isArray(r.data) ? r.data : null] as const; }));
    input = buildFeedbackInput({ ...counted, files: Object.fromEntries(files) });
  }

  // Le sedute abbinate con certezza risultano svolte anche nel piano.
  for (const c of completionsFrom(matched, workouts, acts.data)) {
    await store.markCompleted(c);
  }
  // `acts` comprende la settimana prima, che qui non si abbina: un'attivita' di allora non e' «sparita».
  const read = acts.data.filter((a) => inPeriod(a.start_date_local?.slice(0, 10)));
  for (const c of correctionsFrom(matched, workouts, read, period, today)) await store.correctCompletion(c);

  // Assente, e nessuna seduta che conti: niente feedback, anche se ha fatto qualche attivita' sua.
  if (!input.sessions.length && input.excluded.away) {
    await store.update(row.id, "pending", { status: "skipped", skip_reason: AWAY, error: null });
    return "skipped";
  }

  await store.update(row.id, "pending", {
    status: "analyzed", input, metrics: input.metrics, analysis_version: input.analysis_version,
    plan_id: plans.find((p) => p.status === "active")?.id ?? plans.at(-1)?.id ?? null,
    analyzed_at: now.toISOString(), attempts: 0, error: null
  });
  return "analyzed";
}

export async function generate(deps: Deps, row: ReviewRow, settings: FeedbackSettings, note = ""): Promise<ReviewStatus> {
  const { store } = deps;
  const input = row.input!;
  if (!settings.claude_api_key) {
    await store.update(row.id, "analyzed", { status: "generation_failed", error: "Chiave API di Claude non configurata in Impostazioni." });
    return "generation_failed";
  }
  const template = settings.weekly_feedback_prompt_template ?? DEFAULT_FEEDBACK_STYLE;
  // Solo modelli ammessi (D-06): un valore sconosciuto torna al predefinito invece di far fallire la chiamata.
  const model = resolveModel(settings.claude_model);
  const prompt = buildFeedbackPrompt(input, template, note);
  const schema = buildFeedbackSchema(input.allowed_topics);
  let user = prompt.user;
  let lastErrors: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await deps.llm.generate({ apiKey: settings.claude_api_key, model, system: prompt.system, user, schema, maxTokens: MAX_TOKENS });
    if (!res.ok) {
      const attempts = row.attempts + 1;
      const status: ReviewStatus = !res.transient || attempts >= MAX_ATTEMPTS ? "generation_failed" : "analyzed";
      await store.update(row.id, "analyzed", { status, attempts, error: `Claude: ${res.error}` });
      return status;
    }
    // Rifiuto dei filtri di sicurezza: ripetere la stessa richiesta non serve, decide il coach.
    if (res.stopReason === "refusal") {
      await store.update(row.id, "analyzed", { status: "generation_failed", attempts: row.attempts + 1, error: "Claude ha rifiutato la richiesta." });
      return "generation_failed";
    }
    lastErrors = res.stopReason !== "end_turn" ? [`Risposta interrotta (${res.stopReason}).`] : validateFeedbackOutput(res.output, input);
    if (!lastErrors.length) {
      const output = res.output as FeedbackOutput;
      await store.update(row.id, "analyzed", {
        status: "draft", output, output_text: output.athlete_message.trim(), model: res.model,
        prompt_template_hash: await sha256(template), generated_at: deps.now().toISOString(), attempts: 0, error: null
      });
      return "draft";
    }
    user = `${prompt.user}\n\nL'output precedente non era valido: ${lastErrors.join(" ")} Correggi e rispondi di nuovo.`;
  }
  await store.update(row.id, "analyzed", { status: "generation_failed", attempts: row.attempts + 1, error: `Output non valido: ${lastErrors.join(" ")}` });
  return "generation_failed";
}

/** Porta una riga avanti finche' c'e' lavoro automatico da fare (analisi, testo). */
const UNREAD = "Non riesco a leggere i dati della settimana: riprova fra qualche minuto.";

export async function processReview(deps: Deps, id: string, note = ""): Promise<ReviewRow | null> {
  const settings = await deps.store.settings();
  if (!settings) return deps.store.get(id);
  const leased = await deps.store.lease(id, LEASE_SECONDS);
  if (!leased) return deps.store.get(id);
  let row: ReviewRow = leased;
  try {
    for (let step = 0; step < 4; step++) {
      const before = row.status;
      if (before !== "pending" && before !== "analyzed") break;
      try {
        await (before === "pending" ? analyze(deps, row, settings) : generate(deps, row, settings, note));
      } catch (err) {
        // Un errore imprevisto conta come tentativo: altrimenti la riga resterebbe in coda per sempre.
        console.error("feedback", id, err);
        const attempts = row.attempts + 1;
        const failed: ReviewStatus = before === "pending" ? "analysis_failed" : "generation_failed";
        await deps.store.update(id, before, { status: attempts >= MAX_ATTEMPTS ? failed : before, attempts, error: UNREAD });
      }
      const next = await deps.store.get(id);
      if (!next) break;
      // Stesso stato dopo un passo: errore transitorio, si riprova al giro successivo.
      const progressed = next.status !== before;
      row = next;
      if (!progressed || !(await deps.store.lease(id, LEASE_SECONDS))) break;
    }
  } finally {
    await deps.store.release(id);
  }
  return deps.store.get(id);
}

const SKIPPED = "In quella settimana nessuna seduta è arrivata all'atleta: niente da valutare.";
const SKIPPED_AWAY = "In quella settimana l'atleta era assente: niente da valutare.";
/** Motivo leggibile di una rigenerazione che non ha dato un messaggio. */
const failureOf = (row: ReviewRow | null) => row?.error ?? (row?.status === "skipped" ? (row.skip_reason === AWAY ? SKIPPED_AWAY : SKIPPED) : "Il messaggio non è pronto.");

/**
 * «Rigenera» del coach, con la nuova versione gia' creata, o «Riprova» su una rigenerazione fallita. Senza un messaggio
 * nuovo torna subito quello di prima, anche per un errore passeggero: il coach ha davanti la pagina e puo' ripremere,
 * invece di restare senza (ADR 0089).
 */
export async function finishRegeneration(deps: Deps, newId: string, note = ""): Promise<{ ok: true; id: string; status: ReviewStatus | null } | { ok: false; id: string; error: string }> {
  let after: ReviewRow | null = null;
  try { after = await processReview(deps, newId, note); } catch (err) { console.error("feedback", newId, err); }
  if (after?.status === "draft") return { ok: true, id: newId, status: after.status };
  const reason = failureOf(after);
  const previous = await deps.store.restorePrevious(newId, reason);
  return previous ? { ok: false, id: previous, error: reason } : { ok: true, id: newId, status: after?.status ?? null };
}

/** Invocazione schedulata: nella finestra configurata crea le valutazioni della settimana, poi
 * elabora la coda entro il tempo disponibile. */
export async function runScheduled(deps: Deps, budgetMs = 100_000): Promise<{ planned: number; processed: { id: string; status: string }[] }> {
  const started = Date.now();
  const settings = await deps.store.settings();
  if (!settings) return { planned: 0, processed: [] };
  let planned = 0;
  const now = deps.now();
  const tz = safeTimeZone(settings.weekly_feedback_timezone);
  if (inScheduleWindow(now, tz, FEEDBACK_DAY, settings.weekly_feedback_time)) {
    const period = reviewPeriod(localDayHour(now, tz).date);
    for (const athleteId of await deps.store.athletesToReview(period)) {
      if (await deps.store.claim(athleteId, period)) {
        planned++;
        continue;
      }
      // Una valutazione preparata a settimana in corso, non ancora approvata, lascia il posto a
      // quella della settimana conclusa (decisione D-08). Quella del lunedi' nasce dopo la fine
      // del periodo, quindi non viene sostituita di nuovo alle esecuzioni successive.
      const current = await deps.store.current(athleteId, period.start);
      if (current && isEarly(current, period, tz) && (await deps.store.regenerate(current.id))) planned++;
    }
  }
  const processed: { id: string; status: string }[] = [];
  for (const row of await deps.store.workQueue(20)) {
    if (Date.now() - started > budgetMs) break;
    try {
      const after = await processReview(deps, row.id);
      processed.push({ id: row.id, status: after?.status ?? "unknown" });
      // Una rigenerazione rimasta a meta' (pagina chiusa, funzione interrotta): se non riesce nemmeno ora torna il messaggio
      // di prima, senza aspettare gli altri tentativi. Una versione preparata a settimana in corso non torna (0026).
      if (after && after.revision > 1 && !["draft", "approved", "superseded"].includes(after.status)) {
        await deps.store.restorePrevious(row.id, failureOf(after));
      }
    } catch (err) {
      // Una riga che non si elabora non ferma le altre.
      console.error("feedback", row.id, err);
      processed.push({ id: row.id, status: "error" });
    }
  }
  return { planned, processed };
}

/**
 * Valutazione creata prima della fine del periodo (nel fuso del coach) e non ancora approvata. Una
 * bozza di cui il coach ha corretto il testo non si sostituisce: decide lui con «Rigenera» (ADR 0038).
 */
export function isEarly(row: ReviewRow, period: Period, timeZone: string): boolean {
  if (row.status === "approved" || row.status === "superseded") return false;
  if (row.coach_text != null) return false;
  return localDayHour(new Date(row.created_at), timeZone).date <= period.end;
}

/**
 * Approvazione del coach: il testo approvato e' quello definitivo del messaggio per l'atleta. Vale anche su un messaggio
 * gia' approvato che il coach ha corretto (ADR 0093): fino a qui la correzione sta in `coach_text`, poi non serve piu'.
 * `seen` e' l'ora di approvazione del messaggio che il coach aveva davanti: se non e' piu' quella, un altro dispositivo ne ha
 * approvato uno diverso, e non si sovrascrive.
 */
export async function approveReview(deps: Deps, id: string, text: string, seen: string | null = null): Promise<{ ok: boolean; error?: string; row?: ReviewRow | null }> {
  const clean = text.trim();
  if (!clean) return { ok: false, error: "Il testo del feedback è vuoto." };
  const row = await deps.store.get(id);
  if (row?.status === "approved" && !(seen && row.approved_at && Date.parse(seen) === Date.parse(row.approved_at))) return { ok: false, error: "Questo messaggio è già stato approvato, forse da un altro dispositivo: rileggilo prima di cambiarlo." };
  const from = row?.status === "approved" ? "approved" : "draft";
  const ok = await deps.store.update(id, from, { status: "approved", output_text: clean, approved_at: deps.now().toISOString(), coach_text: null, coach_text_at: null, error: null });
  if (!ok) return { ok: false, error: "La valutazione non è più in bozza: ricarica." };
  return { ok: true, row: await deps.store.get(id) };
}
