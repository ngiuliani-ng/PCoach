// Le pagine dell'atleta (ADR 0102). Un atleta con l'accesso aperto e il consenso dato legge le sue sedute, le gare, la
// strada verso la gara e i messaggi approvati: niente bozze, niente modifiche non inviate, niente di cio' che e' del coach.
// - `read`: solo dal database;
// - `refresh`: prima rilegge le attivita' degli ultimi giorni da Intervals.icu e segna le sedute svolte, cosi' «fatta»
//   compare anche se il coach non ha ancora aperto PCoach. Al massimo una volta ogni pochi minuti.
// L'atleta lo dice sempre il suo accesso, mai la richiesta.
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { CONSENT_VERSION } from "../_shared/access/invite.ts";
import {
  OWN_ABSENCE_COLUMNS, OWN_MESSAGE_COLUMNS, OWN_SENT_COLUMNS, OWN_SESSION_COLUMNS, ownRaces, ownThresholds, type OwnView, ownWeeks, ownWindow,
  seenAbsences, seenMessages, seenSessions, type SentState, type StoredAbsence, type StoredMessage, type StoredSession, versionsNeeded,
} from "../_shared/access/ownView.ts";
import { AROUND_DAYS, VERSION_COLUMNS, VERSION_EVENTS, type VersionEvent } from "../_shared/feedback/assigned.ts";
import { recentWindow } from "../_shared/feedback/completion.ts";
import { type FeedbackParams, resolveFeedbackParams } from "../_shared/feedback/params.ts";
import { assignedIn, recordCompletions, refreshSnapshots } from "../_shared/feedback/record.ts";
import type { RawActivity } from "../_shared/feedback/types.ts";
import { addDaysISO, todayISO } from "../_shared/workouts/calendar.ts";
import { icuRequest } from "../_shared/workouts/icuClient.ts";
import type { PlanWithWeeks } from "../_shared/workouts/planWeek.ts";
import { paceContextOf, type ThresholdsLike } from "../_shared/workouts/thresholds.ts";
import { resolveZoneModels, type ZoneModels } from "../_shared/workouts/zoneModels.ts";
import { PCOACH_VERSION } from "../_shared/version.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "x-pcoach-version",
  "x-pcoach-version": PCOACH_VERSION,
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
const UNREAD = "Non riesco a leggere i tuoi allenamenti: riprova.";
/** Fra una rilettura di Intervals.icu e l'altra. */
const REREAD_MS = 5 * 60_000;

/** L'atleta di chi chiama, se puo' leggere. Senza consenso, o con il testo cambiato, no. */
async function athleteOf(admin: SupabaseClient, userId: string): Promise<{ id: string } | { refused: Response }> {
  const { data, error } = await admin.from("athlete_access").select("athlete_id, consent_at, consent_version, consent_withdrawn_at").eq("user_id", userId).is("closed_at", null).maybeSingle();
  if (error) return { refused: json({ error: UNREAD }, 500) };
  if (!data) return { refused: json({ error: "Non autorizzato.", code: "closed" }, 403) };
  if (!data.consent_at || data.consent_withdrawn_at || data.consent_version !== CONSENT_VERSION) return { refused: json({ error: "Prima serve il tuo consenso.", code: "consent" }, 403) };
  return { id: data.athlete_id as string };
}

interface Card { thresholds: ThresholdsLike | null; races: unknown; key: string | null }
/** Dalla scheda solo cio' che serve: il resto non passa nemmeno di qui. */
async function cardOf(admin: SupabaseClient, athleteId: string): Promise<Card | null> {
  const { data, error } = await admin.from("athletes")
    .select("thresholds:data->physiological_thresholds, races:data->goals->target_events, key:data->integrations->>intervals_icu_api_key").eq("id", athleteId).maybeSingle();
  return error || !data ? null : data as unknown as Card;
}
interface Settings { models: ZoneModels; params: FeedbackParams; today: string }
async function settingsOf(admin: SupabaseClient): Promise<Settings | null> {
  const { data, error } = await admin.from("app_settings").select("zone_models, feedback_params, weekly_feedback_timezone").eq("id", 1).maybeSingle();
  return error ? null : { models: resolveZoneModels(data?.zone_models), params: resolveFeedbackParams(data?.feedback_params), today: todayISO(data?.weekly_feedback_timezone || "Europe/Rome") };
}

async function view(admin: SupabaseClient, athleteId: string, { models, today }: Settings): Promise<OwnView | null> {
  const { from, to } = ownWindow(today);
  const [card, workouts, absences, messages, plans] = await Promise.all([
    cardOf(admin, athleteId),
    // Anche i giorni intorno: una seduta o un'assenza spostata in PCoach e non inviata sta ancora nel giorno di prima.
    admin.from("workouts").select(`${OWN_SESSION_COLUMNS}, workout_sync(${OWN_SENT_COLUMNS})`).eq("athlete_id", athleteId)
      .gte("planned_date", addDaysISO(from, -AROUND_DAYS)).lte("planned_date", addDaysISO(to, AROUND_DAYS)),
    admin.from("athlete_absences").select(OWN_ABSENCE_COLUMNS).eq("athlete_id", athleteId).gte("end_date", addDaysISO(from, -AROUND_DAYS)).lte("start_date", addDaysISO(to, AROUND_DAYS)),
    admin.from("weekly_reviews").select(OWN_MESSAGE_COLUMNS).eq("athlete_id", athleteId).not("approved_at", "is", null).order("period_start", { ascending: false }).limit(40),
    admin.from("training_plans").select("status, start_date, end_date, created_at, weeks_meta").eq("athlete_id", athleteId).neq("status", "archived"),
  ]);
  if (!card || workouts.error || absences.error || messages.error || plans.error) return null;
  const rows = (workouts.data as unknown as (StoredSession & { workout_sync?: (SentState & { provider: string })[] })[])
    .map(({ workout_sync: sync, ...workout }) => ({ workout, sent: sync?.find((x) => x.provider === "intervals_icu") ?? null }));
  const changed = versionsNeeded(rows);
  const versions = changed.length ? await admin.from("workout_events").select(VERSION_COLUMNS).in("workout_id", changed).in("type", VERSION_EVENTS) : { data: [], error: null };
  // Senza le versioni inviate si vedrebbero le modifiche che il coach non ha ancora mandato.
  if (versions.error) return null;
  const sessions = seenSessions(rows, versions.data as unknown as VersionEvent[], from, to, today);
  const races = ownRaces(card.races);
  return {
    today, from, to, sessions, races, absences: seenAbsences(absences.data as unknown as StoredAbsence[], sessions, from, to), messages: seenMessages(messages.data as unknown as StoredMessage[]),
    weeks: ownWeeks(plans.data as unknown as PlanWithWeeks[], races, today), thresholds: ownThresholds(card.thresholds), zone_models: models,
  };
}

/** Segna le sedute svolte degli ultimi giorni. Se qualcosa non va l'atleta vede cio' che si sa gia': ci pensa il prossimo giro. */
async function reread(admin: SupabaseClient, athleteId: string, { models, params, today }: Settings): Promise<void> {
  const now = Date.now();
  const { data: turn } = await admin.from("athlete_access").update({ activities_read_at: new Date(now).toISOString() }).eq("athlete_id", athleteId)
    .or(`activities_read_at.is.null,activities_read_at.lt.${new Date(now - REREAD_MS).toISOString()}`).select("athlete_id");
  if (!turn?.length) return;
  const card = await cardOf(admin, athleteId);
  const key = card?.key?.trim();
  if (!card || !key) return;
  const days = recentWindow(today);
  const [planned, res] = await Promise.all([assignedIn(admin, athleteId, days, today), icuRequest(key, "GET", `/activities?oldest=${days.start}&newest=${days.end}`)]);
  if (!planned || !res.ok || !Array.isArray(res.data)) return;
  const activities = res.data as RawActivity[];
  await recordCompletions(admin, planned, activities, days, today, params, paceContextOf(card.thresholds, models));
  await refreshSnapshots(admin, athleteId, activities, days);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "Metodo non supportato." }, 405);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !serviceRoleKey || !anonKey) return json({ error: "Configurazione Supabase mancante nella Edge Function." }, 500);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Corpo della richiesta non è JSON valido." }, 400);
  }
  if (body?.action !== "read" && body?.action !== "refresh") return json({ error: "Azione non valida." }, 400);

  try {
    const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const db = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${bearer}` } }, auth: { persistSession: false } });
    const { data: userData, error: userError } = await db.auth.getUser(bearer);
    if (userError || !userData.user) return json({ error: "Non autenticato." }, 401);
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    const athlete = await athleteOf(admin, userData.user.id);
    if ("refused" in athlete) return athlete.refused;
    const settings = await settingsOf(admin);
    if (!settings) return json({ error: UNREAD }, 500);
    if (body.action === "refresh") await reread(admin, athlete.id, settings);
    const own = await view(admin, athlete.id, settings);
    return own ? json({ ok: true, view: own }) : json({ error: UNREAD }, 500);
  } catch (err) {
    console.error("athlete-app", err instanceof Error ? err.name : "errore");
    return json({ error: UNREAD }, 500);
  }
});
