// Feedback settimanale (ADR 0019). Adattatore della pipeline in _shared/feedback/pipeline.ts:
// qui ci sono solo il database (supabase-js), Intervals.icu e Claude.
// Due chiamanti:
// - pg_cron, ogni ora, con la service-role key come bearer: nella finestra configurata crea le
//   valutazioni della settimana appena conclusa, poi elabora la coda (analisi, testo);
// - il coach, con il JWT di sessione (RLS attiva): rigenera una valutazione esistente, la riprova
//   dopo un errore o la approva. Non ne crea: le crea solo pg_cron.
// Il messaggio approvato e' quello definitivo per l'atleta: lo consegna il coach.
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  approveReview, type Deps, finishRegeneration, type FeedbackSettings, type FeedbackStore, type LlmPort, MAX_ATTEMPTS, type IntervalsPort,
  type Profile, type Result, type ReviewRow, type ReviewStatus, runScheduled
} from "../_shared/feedback/pipeline.ts";
import { type Completion, completionColumns, type Correction, NO_COMPLETION, STILL_OPEN } from "../_shared/feedback/completion.ts";
import { AROUND_DAYS, readAssigned, SENT_COLUMNS, type SentRow, sentRows, VERSION_COLUMNS, VERSION_EVENTS, type VersionEvent } from "../_shared/feedback/assigned.ts";
import type { CoachChange, Period, PlannedWorkout, PlanWindow, RawActivity, RawStream, RawWellness } from "../_shared/feedback/types.ts";
import { type Absent, type AbsentSession, NOT_ABSENT } from "../_shared/feedback/absent.ts";
import type { Absence, Limit, TimeOff } from "../_shared/workouts/absences.ts";
import { addDaysISO } from "../_shared/workouts/calendar.ts";
import type { IcuSportSettings } from "../_shared/workouts/zoneModels.ts";
import { consentStop } from "../_shared/access/withdrawn.ts";
import { PCOACH_VERSION } from "../_shared/version.ts";
import { ANTHROPIC_MESSAGES_URL, anthropicHeaders, COMMON_BODY, EFFORT, NO_THINKING, responseText } from "../_shared/claude/request.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "x-pcoach-version",
  "x-pcoach-version": PCOACH_VERSION,
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

const REVIEW_COLUMNS = "id, athlete_id, period_start, period_end, revision, status, skip_reason, attempts, error, input, output, output_text, coach_text, approved_at, locked_until, created_at";
const WORKOUT_COLUMNS = "id, revision, planned_date, slot, discipline, title, objective, duration_min, structure, primary_target, completed_at, completed_activity_id, completion_source, completed_by_athlete, activity_minutes, activity_rpe, athlete_rpe, activity_choice, absence_id, workout_sync(" + SENT_COLUMNS + ")";

// ---------- Database ----------
class SupabaseStore implements FeedbackStore {
  constructor(private db: SupabaseClient) {}

  async settings(): Promise<FeedbackSettings | null> {
    const { data } = await this.db.from("app_settings")
      .select("claude_api_key, claude_model, weekly_feedback_prompt_template, weekly_feedback_timezone, weekly_feedback_day, weekly_feedback_time, feedback_params, zone_models, load_rules")
      .eq("id", 1).maybeSingle();
    return (data as FeedbackSettings | null) ?? null;
  }

  async athletesToReview(period: Period): Promise<string[]> {
    const { data: ws } = await this.db.from("workouts").select("athlete_id").eq("status", "approved").gte("planned_date", period.start).lte("planned_date", period.end);
    const ids = [...new Set((ws ?? []).map((w: { athlete_id: string }) => w.athlete_id))];
    if (!ids.length) return [];
    const [{ data: rows }, { data: withdrawn, error }] = await Promise.all([
      this.db.from("athletes").select("id, data").in("id", ids),
      this.db.from("athlete_access").select("athlete_id").not("consent_withdrawn_at", "is", null),
    ]);
    // Chi ha ritirato il consenso non si valuta (ADR 0101); se non si sa chi e', si aspetta il giro dopo.
    if (error) return [];
    const out = new Set((withdrawn ?? []).map((x: { athlete_id: string }) => x.athlete_id));
    return (rows ?? [])
      .filter((r: { id: string }) => !out.has(r.id))
      .filter((r: { data: Profile }) => String(r.data?.integrations?.intervals_icu_api_key ?? "").trim())
      .map((r: { id: string }) => r.id);
  }

  async claim(athleteId: string, period: Period): Promise<ReviewRow | null> {
    const { data } = await this.db.from("weekly_reviews")
      .upsert({ athlete_id: athleteId, period_start: period.start, period_end: period.end, kind: "weekly", revision: 1, status: "pending" }, { onConflict: "athlete_id,period_start,kind,revision", ignoreDuplicates: true })
      .select(REVIEW_COLUMNS);
    return ((data ?? [])[0] as ReviewRow | undefined) ?? null;
  }

  async regenerate(id: string): Promise<string | null> {
    const { data, error } = await this.db.rpc("regenerate_weekly_review", { p_id: id });
    return error ? null : (data as string);
  }

  async restorePrevious(failedId: string, reason: string): Promise<string | null> {
    const { data, error } = await this.db.rpc("restore_weekly_review", { p_failed: failedId, p_reason: reason });
    if (error) console.error("weekly-feedback", "restore_weekly_review", error.message);
    return error ? null : (data as string | null);
  }

  async current(athleteId: string, periodStart: string): Promise<ReviewRow | null> {
    const { data } = await this.db.from("weekly_reviews").select(REVIEW_COLUMNS).eq("athlete_id", athleteId).eq("period_start", periodStart).neq("status", "superseded").maybeSingle();
    return (data as ReviewRow | null) ?? null;
  }

  async get(id: string): Promise<ReviewRow | null> {
    const { data } = await this.db.from("weekly_reviews").select(REVIEW_COLUMNS).eq("id", id).maybeSingle();
    return (data as ReviewRow | null) ?? null;
  }

  async lease(id: string, seconds: number): Promise<ReviewRow | null> {
    const now = new Date();
    const { data } = await this.db.from("weekly_reviews")
      .update({ locked_until: new Date(now.getTime() + seconds * 1000).toISOString() })
      .eq("id", id).or(`locked_until.is.null,locked_until.lt.${now.toISOString()}`)
      .select(REVIEW_COLUMNS);
    return ((data ?? [])[0] as ReviewRow | undefined) ?? null;
  }

  async update(id: string, expected: ReviewStatus, patch: Record<string, unknown>): Promise<boolean> {
    const { data } = await this.db.from("weekly_reviews").update({ ...patch, locked_until: null }).eq("id", id).eq("status", expected).select("id");
    return (data ?? []).length > 0;
  }

  async release(id: string): Promise<void> {
    await this.db.from("weekly_reviews").update({ locked_until: null }).eq("id", id);
  }

  async workQueue(limit: number): Promise<ReviewRow[]> {
    // Una valutazione rimasta a meta' prima del ritiro del consenso non si riprende. Se non si sa, non si riprende niente.
    const { data: withdrawn, error } = await this.db.from("athlete_access").select("athlete_id").not("consent_withdrawn_at", "is", null);
    if (error) return [];
    const out = new Set((withdrawn ?? []).map((x: { athlete_id: string }) => x.athlete_id));
    const { data } = await this.db.from("weekly_reviews").select(REVIEW_COLUMNS)
      .in("status", ["pending", "analyzed"]).lt("attempts", MAX_ATTEMPTS)
      .order("created_at").limit(limit * 2);
    const now = Date.now();
    return ((data ?? []) as (ReviewRow & { locked_until: string | null })[])
      .filter((r) => !out.has(r.athlete_id) && (!r.locked_until || Date.parse(r.locked_until) < now))
      .slice(0, limit);
  }

  async athleteProfile(id: string): Promise<Profile | null> {
    const { data } = await this.db.from("athletes").select("data").eq("id", id).maybeSingle();
    return (data as { data: Profile } | null)?.data ?? null;
  }

  async approvedWorkouts(athleteId: string, period: Period, today: string): Promise<PlannedWorkout[]> {
    const { data, error } = await this.db.from("workouts").select(WORKOUT_COLUMNS)
      .eq("athlete_id", athleteId).eq("status", "approved").gte("planned_date", addDaysISO(period.start, -AROUND_DAYS)).lte("planned_date", addDaysISO(period.end, AROUND_DAYS))
      .order("planned_date").order("slot");
    if (error) throw new Error("Lettura delle sedute non riuscita.");
    type Row = Omit<PlannedWorkout, "remote_event_id"> & { workout_sync?: (SentRow & { provider: string })[] };
    const rows = (data ?? []) as unknown as Row[];
    // Con una modifica non inviata si giudica la versione che l'atleta aveva sul calendario (ADR 0090).
    const assigned = await readAssigned(rows.map(({ workout_sync: _sync, ...w }) => w), sentRows(rows), async (outdated) => {
      const res = await this.db.from("workout_events").select(VERSION_COLUMNS).in("workout_id", outdated).in("type", VERSION_EVENTS);
      return res.error ? null : (res.data ?? []) as unknown as VersionEvent[];
    }, period, today);
    if (!assigned) throw new Error("Lettura delle versioni delle sedute non riuscita.");
    const told = await this.toldOf(athleteId, period);
    return assigned.map((w) => (told.has(w.id) ? { ...w, told: true } : w));
  }

  /** Le sedute di cui l'atleta aveva avvisato (ADR 0103). Motivo e parole non si leggono nemmeno; se non si sa, non si dice. */
  private async toldOf(athleteId: string, period: Period): Promise<Set<string>> {
    const [reports, said] = await Promise.all([
      this.db.from("athlete_reports").select("workout_ids").eq("athlete_id", athleteId).neq("state", "withdrawn").lte("from_day", period.end).gte("to_day", period.start),
      this.db.from("session_reports").select("workout_id").eq("athlete_id", athleteId).eq("said", "not_done")
    ]);
    return new Set([...((reports.data ?? []) as { workout_ids: string[] }[]).flatMap((r) => r.workout_ids), ...((said.data ?? []) as { workout_id: string }[]).map((s) => s.workout_id)]);
  }

  async absent(athleteId: string, from: string, to: string): Promise<Absent> {
    const inside = (table: string, columns: string) => this.db.from(table).select(columns).eq("athlete_id", athleteId).lte("start_date", to).gte("end_date", from);
    const [absences, limits] = await Promise.all([inside("athlete_absences", "id, start_date, end_date, max_minutes").eq("pending_delete", false), inside("athlete_limits", "id, disciplines, avoid, start_date, end_date")]);
    if (absences.error || limits.error) throw new Error("Lettura delle assenze non riuscita.");
    const off: TimeOff = {
      absences: ((absences.data ?? []) as unknown as Omit<Absence, "kind">[]).map((a) => ({ ...a, kind: null })),
      limits: (limits.data ?? []) as unknown as Limit[]
    };
    if (!off.absences.length && !off.limits.length) return NOT_ABSENT;
    const { data, error } = await this.db.from("workouts").select("id, planned_date, discipline, structure, duration_min, status, completed_at, absence_id")
      .eq("athlete_id", athleteId).in("status", ["approved", "cancelled"]).gte("planned_date", from).lte("planned_date", to);
    if (error) throw new Error("Lettura delle sedute non riuscita.");
    // Tolte per altri motivi non c'entrano con l'assenza.
    return { off, sessions: ((data ?? []) as AbsentSession[]).filter((w) => w.status === "approved" || w.absence_id) };
  }

  async draftCount(athleteId: string, period: Period): Promise<number> {
    const { count } = await this.db.from("workouts").select("id", { count: "exact", head: true })
      .eq("athlete_id", athleteId).eq("status", "draft").gte("planned_date", period.start).lte("planned_date", period.end);
    return count ?? 0;
  }

  async coachChanges(athleteId: string, period: Period): Promise<CoachChange[]> {
    const { data } = await this.db.from("workout_events").select("workout_id, type, at, note, before, after")
      .eq("athlete_id", athleteId).in("type", ["edited", "moved", "cancelled", "superseded", "restored"])
      .gte("at", `${period.start}T00:00:00Z`).lt("at", `${addDaysISO(period.end, 1)}T00:00:00Z`).order("at");
    const events = (data ?? []) as (CoachChange & { before: { planned_date?: string } | null; after: { planned_date?: string } | null })[];
    if (!events.length) return [];
    const { data: ws } = await this.db.from("workouts").select("id, planned_date").in("id", [...new Set(events.map((e) => e.workout_id))]);
    const dateOf = new Map((ws ?? []).map((w: { id: string; planned_date: string }) => [w.id, w.planned_date]));
    const inPeriod = (d?: string) => !!d && d >= period.start && d <= period.end;
    return events
      .filter((e) => inPeriod(e.before?.planned_date) || inPeriod(e.after?.planned_date) || inPeriod(dateOf.get(e.workout_id)))
      .map((e) => ({ workout_id: e.workout_id, type: e.type, at: e.at, note: e.note }));
  }

  async plans(athleteId: string, from: string, to: string): Promise<PlanWindow[]> {
    const { data } = await this.db.from("training_plans").select("id, start_date, end_date, status, created_at, weeks_meta")
      .eq("athlete_id", athleteId).neq("status", "archived").lte("start_date", to).or(`end_date.is.null,end_date.gte.${from}`)
      .order("start_date");
    return (data ?? []) as PlanWindow[];
  }

  async markCompleted(c: Completion): Promise<void> {
    const { error } = await this.db.from("workouts").update(completionColumns(c)).eq("id", c.workout_id).or(STILL_OPEN);
    if (error) console.error("seduta svolta non scritta", error.code ?? "");
  }

  async correctCompletion(c: Correction): Promise<void> {
    const { error } = await this.db.from("workouts").update(c.completion ? completionColumns(c.completion) : NO_COMPLETION)
      .eq("id", c.workout_id).eq("completion_source", "intervals").eq("completed_activity_id", c.from).is("activity_choice->included->0", null);
    if (error) console.error("seduta svolta non corretta", error.code ?? "");
  }
}

// ---------- Intervals.icu (sola lettura) ----------
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function icuGet<T>(apiKey: string, path: string, root = "/athlete/0"): Promise<Result<T>> {
  const auth = "Basic " + btoa("API_KEY:" + apiKey);
  let lastError = "nessun tentativo";
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(`https://intervals.icu/api/v1${root}${path}`, { headers: { Authorization: auth }, signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) return { ok: true, data: await res.json() as T };
      if (res.status === 401 || res.status === 403) return { ok: false, error: "chiave non valida" };
      lastError = `risposta ${res.status}`;
      if (res.status !== 429 && res.status < 500) return { ok: false, error: lastError };
    } catch (err) {
      clearTimeout(timer);
      lastError = err instanceof DOMException && err.name === "AbortError" ? "nessuna risposta entro 15 s" : "rete non raggiungibile";
    }
    if (attempt < 2) await sleep(attempt ? 3000 : 1000);
  }
  return { ok: false, error: lastError };
}

const intervals: IntervalsPort = {
  activities: (apiKey, oldest, newest) => icuGet<RawActivity[]>(apiKey, `/activities?oldest=${oldest}&newest=${newest}`),
  wellness: (apiKey, oldest, newest) => icuGet<RawWellness[]>(apiKey, `/wellness?oldest=${oldest}&newest=${newest}`),
  streams: (apiKey, id) => icuGet<RawStream[]>(apiKey, `/${encodeURIComponent(id)}/streams.json?types=time,watts,distance`, "/activity"),
  sportSettings: (apiKey) => icuGet<IcuSportSettings[]>(apiKey, "/sport-settings"),
};

// ---------- Claude ----------
// La funzione viene chiusa dopo 150 s: le attese di Claude stanno tutte dentro 140 s dall'inizio, cosi' resta il tempo di
// salvare l'esito e di rimettere il messaggio di prima (ADR 0089).
const LLM_TIMEOUT_MS = 100_000;
const LLM_TOTAL_MS = 140_000;

const makeLlm = (started = Date.now()): LlmPort => ({
  async generate({ apiKey, model, system, user, schema, maxTokens }) {
    const limit = Math.max(1_000, Math.min(LLM_TIMEOUT_MS, LLM_TOTAL_MS - (Date.now() - started)));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), limit);
    try {
      const res = await fetch(ANTHROPIC_MESSAGES_URL, {
        method: "POST",
        headers: anthropicHeaders(apiKey),
        body: JSON.stringify({
          model, max_tokens: maxTokens, system,
          messages: [{ role: "user", content: user }],
          thinking: NO_THINKING,
          ...COMMON_BODY,
          output_config: { effort: EFFORT, format: { type: "json_schema", schema } },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return { ok: false, error: data?.error?.message || `risposta ${res.status}`, transient: res.status === 429 || res.status >= 500 };
      }
      // Output strutturato: il JSON arriva come testo. Se non si legge, output null e la
      // validazione della pipeline lo rifiuta.
      let output: unknown = null;
      try { output = JSON.parse(responseText(data?.content)); } catch { output = null; }
      return { ok: true, output, stopReason: data?.stop_reason ?? "", model: data?.model ?? model };
    } catch (err) {
      clearTimeout(timer);
      const timeout = err instanceof DOMException && err.name === "AbortError";
      return { ok: false, error: timeout ? `nessuna risposta entro ${Math.round(limit / 1000)} s` : "API non raggiungibile", transient: true };
    }
  },
});

function makeDeps(db: SupabaseClient): Deps {
  return { store: new SupabaseStore(db), intervals, llm: makeLlm(), now: () => new Date() };
}

// ---------- Azioni del coach ----------
/** Non riuscita: il messaggio di prima e' tornato, e l'app non butta le correzioni del coach (ADR 0089). */
function finished(res: Awaited<ReturnType<typeof finishRegeneration>>) {
  return res.ok ? jsonResponse({ id: res.id, status: res.status ?? "pending" }) : jsonResponse({ id: res.id, error: res.error, code: "kept" }, 502);
}

async function coachAction(db: SupabaseClient, body: Record<string, unknown>) {
  const deps = makeDeps(db);
  const store = deps.store;
  const reviewId = typeof body.review_id === "string" ? body.review_id : "";

  // Le valutazioni le crea solo l'invocazione schedulata del lunedi': il coach agisce su quelle esistenti.
  if (!reviewId) return jsonResponse({ error: "Valutazione mancante." }, 400);
  const row = await store.get(reviewId);
  if (!row) return jsonResponse({ error: "Valutazione non trovata." }, 404);
  // Approvare un testo gia' scritto non legge e non manda niente.
  const stop = body.action === "approve" ? null : await consentStop(db, row.athlete_id);
  if (stop) return jsonResponse({ error: stop.error, code: stop.code }, stop.status);

  if (body.action === "regenerate") {
    const note = typeof body.note === "string" ? body.note : "";
    const { data, error } = await db.rpc("regenerate_weekly_review", { p_id: reviewId });
    if (error) {
      const busy = error.message.includes("review_busy");
      return jsonResponse({ error: busy ? "La valutazione è in elaborazione: riprova tra poco." : "Rigenerazione non riuscita." }, busy ? 409 : 500);
    }
    return finished(await finishRegeneration(deps, data as string, note));
  }

  if (body.action === "retry") {
    if (row.status === "analysis_failed") await store.update(row.id, "analysis_failed", { status: "pending", attempts: 0, error: null });
    else if (row.status === "generation_failed") await store.update(row.id, "generation_failed", { status: row.input ? "analyzed" : "pending", attempts: 0, error: null });
    else if (row.status === "pending" || row.status === "analyzed") {
      await store.update(row.id, row.status, { attempts: 0 });
    } else return jsonResponse({ error: "Niente da riprovare per questa valutazione." }, 400);
    return finished(await finishRegeneration(deps, row.id));
  }

  if (body.action === "approve") {
    const res = await approveReview(deps, row.id, typeof body.text === "string" ? body.text : "", typeof body.approved_at === "string" ? body.approved_at : null);
    if (!res.ok) return jsonResponse({ error: res.error }, 409);
    return jsonResponse({ id: row.id, status: res.row?.status ?? "approved" });
  }

  return jsonResponse({ error: "Azione non valida." }, 400);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
  if (req.method !== "POST") return jsonResponse({ error: "Metodo non supportato." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return jsonResponse({ error: "Configurazione Supabase mancante nella Edge Function." }, 500);
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");

  try {
    // Invocazione schedulata: solo pg_cron conosce la service-role key (letta da Vault).
    if (bearer === serviceRoleKey) {
      const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
      const result = await runScheduled(makeDeps(db));
      return jsonResponse({ ranAt: new Date().toISOString(), ...result });
    }

    // Azione del coach: JWT di sessione, RLS attiva.
    const anonKey = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY");
    if (!anonKey) return jsonResponse({ error: "Configurazione Supabase mancante nella Edge Function." }, 500);
    const db = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${bearer}` } }, auth: { persistSession: false } });
    const { data: userData, error: userError } = await db.auth.getUser(bearer);
    if (userError || !userData.user) return jsonResponse({ error: "Non autenticato." }, 401);
    // Solo il coach legge app_settings (RLS): un utente diverso non ottiene la riga.
    const { data: own } = await db.from("app_settings").select("id").eq("id", 1).maybeSingle();
    if (!own) return jsonResponse({ error: "Non autorizzato." }, 403);

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: "Corpo della richiesta non è JSON valido." }, 400);
    }
    return await coachAction(db, body);
  } catch (err) {
    console.error("weekly-feedback", err instanceof Error ? err.message : "errore");
    return jsonResponse({ error: "Errore inatteso nel feedback settimanale." }, 500);
  }
});
