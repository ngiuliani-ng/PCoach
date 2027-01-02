// Le pagine dell'atleta (ADR 0102). Un atleta con l'accesso aperto e il consenso dato legge le sue sedute, le gare, la
// strada verso la gara e i messaggi approvati: niente bozze, niente modifiche non inviate, niente di cio' che e' del coach.
// - `read`: solo dal database;
// - `refresh`: prima rilegge le attivita' degli ultimi giorni da Intervals.icu e segna le sedute svolte, cosi' «fatta»
//   compare anche se il coach non ha ancora aperto PCoach. Al massimo una volta ogni pochi minuti.
// E dice al coach come sta, che non riesce, com'e' andata (ADR 0103): `mood`, `report`, `withdraw`, `seen`, `session`. Le
// sedute non cambiano finche' non decide il coach; solo «L'ho fatta» senza orologio la segna svolta. Si puo' riscrivere la
// stessa cosa due volte: senza rete la risposta aspetta sul telefono e puo' partire di nuovo.
// I suoi dati li scrive da solo (`profile`); giorni, gare e «Da sapere» li propone, e la scheda la cambia il coach (ADR 0104):
// `propose`, `unpropose`, `proposal_seen`. `export`: la copia di cio' che ha scritto.
// L'atleta lo dice sempre il suo accesso, mai la richiesta.
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { CONSENT_VERSION, mayBeMinor } from "../_shared/access/invite.ts";
import { loginEmail } from "../_shared/access/loginEmail.ts";
import { loadFrom, type LoadEntry, ownLoad } from "../_shared/access/ownLoad.ts";
import {
  isOnlySaid, OWN_ABSENCE_COLUMNS, OWN_MESSAGE_COLUMNS, ownRaces, ownThresholds, type OwnView, ownWeeks, ownWindow, seenAbsences, seenMessages, type StoredAbsence, type StoredMessage,
} from "../_shared/access/ownView.ts";
import { type OwnCard, ownCard, isStale, ownProposals, PROPOSAL_COLUMNS, readIdentity, readProposal, type StoredProposal } from "../_shared/access/proposals.ts";
import { sessionsOf } from "../_shared/access/readOwn.ts";
import {
  AHEAD_DAYS, asksBetter, beforeOf, closedByGood, countsAsDone, LATE_DAYS, type Mood, type MoodDay, MOODS, ownReports, readReport, readSaid, REPORT_COLUMNS, saidDay, type StoredReport,
} from "../_shared/access/reports.ts";
import { AROUND_DAYS } from "../_shared/feedback/assigned.ts";
import { NO_COMPLETION, recentWindow, STILL_OPEN } from "../_shared/feedback/completion.ts";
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

interface Card { thresholds: ThresholdsLike | null; races: unknown; key: string | null; log: LoadEntry[] | null; me: OwnCard }
/** Dalla scheda solo cio' che serve: il resto non passa nemmeno di qui. */
async function cardOf(admin: SupabaseClient, athleteId: string): Promise<Card | null> {
  const { data, error } = await admin.from("athletes").select(
    "identity:data->identity, disciplines:data->disciplines, thresholds:data->physiological_thresholds, races:data->goals->target_events, days:data->constraints->days_available, second:data->constraints->second_week->days_available, " +
      "factors:data->training_status->lifestyle_factors, note:data->training_status->lifestyle_factors_note, log:data->training_status->load_metrics_log, key:data->integrations->>intervals_icu_api_key",
  ).eq("id", athleteId).maybeSingle();
  if (error || !data) return null;
  const d = data as unknown as Omit<Card, "me"> & Record<string, unknown>;
  const me = ownCard({
    identity: d.identity as Record<string, unknown>, disciplines: d.disciplines, goals: { target_events: d.races }, constraints: { days_available: d.days, second_week: { days_available: d.second } },
    training_status: { lifestyle_factors: d.factors, lifestyle_factors_note: d.note },
  });
  return { thresholds: d.thresholds, races: d.races, key: d.key, log: d.log, me };
}
interface Settings { models: ZoneModels; params: FeedbackParams; today: string }
async function settingsOf(admin: SupabaseClient): Promise<Settings | null> {
  const { data, error } = await admin.from("app_settings").select("zone_models, feedback_params, weekly_feedback_timezone").eq("id", 1).maybeSingle();
  return error ? null : { models: resolveZoneModels(data?.zone_models), params: resolveFeedbackParams(data?.feedback_params), today: todayISO(data?.weekly_feedback_timezone || "Europe/Rome") };
}

/** Come ha detto di stare negli ultimi giorni, e le sue segnalazioni. */
async function saidOf(admin: SupabaseClient, athleteId: string, today: string): Promise<{ moods: MoodDay[]; reports: StoredReport[] } | null> {
  const [moods, reports] = await Promise.all([
    admin.from("athlete_moods").select("day, mood").eq("athlete_id", athleteId).gte("day", addDaysISO(today, -LATE_DAYS)),
    admin.from("athlete_reports").select(REPORT_COLUMNS).eq("athlete_id", athleteId).or(`state.eq.open,to_day.gte.${addDaysISO(today, -AHEAD_DAYS)}`),
  ]);
  return moods.error || reports.error ? null : { moods: moods.data as unknown as MoodDay[], reports: reports.data as unknown as StoredReport[] };
}

/** Le proposte aperte, e quelle a cui il coach ha risposto e che l'atleta non ha ancora letto. */
async function proposalsOf(admin: SupabaseClient, athleteId: string): Promise<StoredProposal[] | null> {
  const { data, error } = await admin.from("athlete_proposals").select(PROPOSAL_COLUMNS).eq("athlete_id", athleteId).in("state", ["open", "accepted", "refused"]).is("seen_at", null);
  return error ? null : data as unknown as StoredProposal[];
}

async function view(admin: SupabaseClient, athleteId: string, { models, today }: Settings): Promise<OwnView | null> {
  const { from, to } = ownWindow(today);
  const [card, read, mine, asked, absences, messages, plans] = await Promise.all([
    cardOf(admin, athleteId),
    // Le settimane prima servono solo al carico.
    sessionsOf(admin, athleteId, loadFrom(today), to, today),
    saidOf(admin, athleteId, today),
    proposalsOf(admin, athleteId),
    admin.from("athlete_absences").select(OWN_ABSENCE_COLUMNS).eq("athlete_id", athleteId).gte("end_date", addDaysISO(from, -AROUND_DAYS)).lte("start_date", addDaysISO(to, AROUND_DAYS)),
    admin.from("weekly_reviews").select(OWN_MESSAGE_COLUMNS).eq("athlete_id", athleteId).not("approved_at", "is", null).order("period_start", { ascending: false }).limit(40),
    admin.from("training_plans").select("status, start_date, end_date, created_at, weeks_meta").eq("athlete_id", athleteId).neq("status", "archived"),
  ]);
  if (!card || !read || !mine || !asked || absences.error || messages.error || plans.error) return null;
  const races = ownRaces(card.races);
  const sessions = read.filter((s) => s.planned_date >= from);
  return {
    today, from, to, sessions, races, absences: seenAbsences(absences.data as unknown as StoredAbsence[], sessions, from, to), messages: seenMessages(messages.data as unknown as StoredMessage[]),
    mood: mine.moods.find((m) => m.day === today)?.mood ?? null, better: asksBetter(mine.moods, mine.reports, today), reports: ownReports(mine.reports, today),
    me: card.me, proposals: ownProposals(asked), load: ownLoad(card.log, read, paceContextOf(card.thresholds, models), today),
    weeks: ownWeeks(plans.data as unknown as PlanWithWeeks[], races, today), thresholds: ownThresholds(card.thresholds), zone_models: models,
  };
}

// ---------- Che cosa dice l'atleta ----------
const UNSAVED = "Non sono riuscito a salvare: riprova.";
const OLD = "È di troppi giorni fa: scrivilo di nuovo.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** null se e' salvato, altrimenti la risposta da dare. */
type Said = Promise<Response | null>;
const refuse = (error: string, code = "invalid") => json({ error, code }, 400);
const unsaved = (error: { code?: string } | null): Response | null => {
  if (!error) return null;
  // Solo il codice: qui passano parole dell'atleta.
  console.error("athlete-app non salvato", error.code ?? "");
  return json({ error: UNSAVED }, 500);
};

async function sayMood(admin: SupabaseClient, athleteId: string, body: Record<string, unknown>, today: string): Said {
  const day = saidDay(body.day, today), mood = body.mood as Mood;
  if (!MOODS.includes(mood)) return refuse("Scegli come stai.");
  if (!day) return refuse(OLD, "old");
  const failed = unsaved((await admin.from("athlete_moods").upsert({ athlete_id: athleteId, day, mood, at: new Date().toISOString() }, { onConflict: "athlete_id,day" })).error);
  if (failed) return failed;
  // Ha cambiato idea sulla giornata: cio' che ha scritto con «Male» quel giorno non vale piu'.
  if (mood !== "bad") {
    const error = unsaved((await admin.from("athlete_reports").update({ state: "withdrawn" }).eq("athlete_id", athleteId).eq("state", "open").eq("from_mood", true).eq("from_day", day)).error);
    if (error) return error;
  }
  if (mood !== "good") return null;
  const mine = await saidOf(admin, athleteId, day);
  if (!mine) return json({ error: UNSAVED }, 500);
  const over = closedByGood(mine.reports, day).map((r) => r.id);
  return over.length ? unsaved((await admin.from("athlete_reports").update({ state: "withdrawn" }).in("id", over).eq("state", "open")).error) : null;
}

async function sayReport(admin: SupabaseClient, athleteId: string, body: Record<string, unknown>, today: string): Said {
  const day = saidDay(body.day, today);
  if (!day) return refuse(OLD, "old");
  if (typeof body.id !== "string" || !UUID.test(body.id)) return refuse("Richiesta non valida.");
  // Il numero lo sceglie il telefono: se riparte la stessa risposta non ne nasce un'altra.
  const { data: known, error: e0 } = await admin.from("athlete_reports").select("athlete_id").eq("id", body.id).maybeSingle();
  if (e0) return unsaved(e0);
  if (known) return known.athlete_id === athleteId ? null : refuse("Richiesta non valida.");
  const sessions = await sessionsOf(admin, athleteId, day, addDaysISO(day, AHEAD_DAYS), today);
  if (!sessions) return json({ error: UNSAVED }, 500);
  const read = readReport(body, sessions, day);
  if (!read.ok) return refuse(read.error);
  const r = read.value;
  if (r.from_mood) {
    const failed = unsaved((await admin.from("athlete_moods").upsert({ athlete_id: athleteId, day, mood: "bad", at: new Date().toISOString() }, { onConflict: "athlete_id,day" })).error);
    if (failed) return failed;
  }
  const failed = unsaved((await admin.from("athlete_reports").insert({ id: body.id, athlete_id: athleteId, ...r, before: sessions.filter((s) => r.workout_ids.includes(s.id)).map(beforeOf) })).error);
  if (failed) return failed;
  // Riscritta: vale l'ultima. Solo dopo che la nuova c'e', cosi' non resta mai senza.
  const before = admin.from("athlete_reports").update({ state: "withdrawn" }).eq("athlete_id", athleteId).eq("state", "open").eq("from_mood", r.from_mood).eq("from_day", r.from_day).neq("id", body.id);
  return unsaved((await (r.from_mood ? before : r.discipline ? before.eq("discipline", r.discipline) : before)).error);
}

async function changeReport(admin: SupabaseClient, athleteId: string, body: Record<string, unknown>): Said {
  if (typeof body.id !== "string" || !UUID.test(body.id)) return refuse("Richiesta non valida.");
  const mine = admin.from("athlete_reports").update(body.action === "seen" ? { seen_at: new Date().toISOString() } : { state: "withdrawn" }).eq("athlete_id", athleteId).eq("id", body.id);
  const { data, error } = await mine.eq("state", body.action === "seen" ? "answered" : "open").select("id");
  if (error) return unsaved(error);
  if (data?.length || body.action === "seen") return null;
  // Mai arrivata, o gia' ritirata: e' cio' che l'atleta voleva. Se il coach ha risposto nel frattempo legge la risposta.
  const { data: now, error: e1 } = await admin.from("athlete_reports").select("state").eq("athlete_id", athleteId).eq("id", body.id).maybeSingle();
  if (e1) return unsaved(e1);
  return now?.state === "answered" ? refuse("Il tuo coach ha già risposto.", "answered") : null;
}

async function saySession(admin: SupabaseClient, athleteId: string, body: Record<string, unknown>, today: string): Said {
  const { from, to } = ownWindow(today);
  const sessions = await sessionsOf(admin, athleteId, from, to, today);
  if (!sessions) return json({ error: UNSAVED }, 500);
  const session = sessions.find((s) => s.id === body.workout_id);
  if (!session) return refuse("Questa seduta non c'è più.", "gone");
  const { data: w, error: e0 } = await admin.from("workouts").select("status, completed_at, completion_source, completed_by_athlete, completed_activity_id, activity_rpe, athlete_rpe").eq("id", session.id).eq("athlete_id", athleteId).maybeSingle();
  if (e0 || !w) return json({ error: UNSAVED }, 500);
  const onlySaid = isOnlySaid(w);
  const recorded = !!w.completed_at && !onlySaid;
  const read = readSaid(body, session, recorded, today);
  if (!read.ok) return refuse(read.error);
  const said = read.value, at = new Date().toISOString();
  const failed = unsaved((await admin.from("session_reports").upsert({ workout_id: session.id, athlete_id: athleteId, ...said, at }, { onConflict: "workout_id" })).error);
  if (failed) return failed;
  if (recorded) {
    // Vale lo sforzo che c'e' gia', di Intervals.icu o scritto dal coach; il suo resta accanto. Se era suo e lo corregge, la
    // prossima lettura delle attivita' lo aggiorna (refreshSnapshots).
    const missing = w.completion_source === "intervals" && w.activity_rpe == null;
    return unsaved((await admin.from("workouts").update({ athlete_rpe: said.rpe, ...(missing ? { activity_rpe: said.rpe } : {}) }).eq("id", session.id)).error);
  }
  if (countsAsDone(said) && w.status === "approved") {
    // Il giorno e' quello che aveva sul calendario: il coach puo' averla spostata senza inviare. Se nel frattempo e' arrivata
    // l'attivita', o l'ha segnata il coach, resta quella.
    return unsaved((await admin.from("workouts").update({
      completed_at: w.completed_at ?? `${session.planned_date}T12:00:00.000Z`, completion_source: "manual", completed_by_athlete: true, athlete_rpe: said.rpe, activity_rpe: said.rpe, activity_minutes: said.minutes,
    }).eq("id", session.id).or(STILL_OPEN)).error);
  }
  // Ha cambiato idea: torna da fare.
  if (onlySaid) return unsaved((await admin.from("workouts").update({ ...NO_COMPLETION, athlete_rpe: said.rpe }).eq("id", session.id).eq("completed_by_athlete", true).is("completed_activity_id", null)).error);
  // I dati dell'orologio devono ancora arrivare: lo sforzo li aspetta sulla seduta.
  return unsaved((await admin.from("workouts").update({ athlete_rpe: said.rpe }).eq("id", session.id)).error);
}

// ---------- I suoi dati ----------
/** Giri in cui si riprova a scrivere la scheda, se intanto la salva il coach. */
const TRIES = 3;
async function writeIdentity(admin: SupabaseClient, athleteId: string, fields: Record<string, string | number>, today: string): Promise<boolean> {
  for (let i = 0; i < TRIES; i++) {
    const { data: row, error } = await admin.from("athletes").select("data, updated_at").eq("id", athleteId).maybeSingle();
    if (error || !row) return false;
    const card = row.data as { identity?: Record<string, unknown>; meta?: Record<string, unknown> };
    if (Object.entries(fields).every(([k, v]) => card.identity?.[k] === v)) return true;
    // Solo se la scheda e' ancora quella letta: cio' che salva il coach non si copre.
    const { data: done, error: e1 } = await admin.from("athletes")
      .update({ data: { ...card, identity: { ...card.identity, ...fields }, meta: { ...card.meta, updated_at: today } }, updated_at: new Date().toISOString() }).eq("id", athleteId).eq("updated_at", row.updated_at).select("id");
    if (e1) return false;
    if (done?.length) return true;
  }
  return false;
}

async function sayProfile(admin: SupabaseClient, athleteId: string, body: Record<string, unknown>, today: string): Said {
  const read = readIdentity(body, today);
  if (!read.ok) return refuse(read.error);
  if (!saidDay(body.day, today)) return refuse(OLD, "old");
  const [card, { data: access, error }] = await Promise.all([cardOf(admin, athleteId), admin.from("athlete_access").select("email, guardian_ok_at").eq("athlete_id", athleteId).maybeSingle()]);
  if (error) return unsaved(error);
  if (!card || !access) return json({ error: UNSAVED }, 500);
  const now = card.me.identity;
  if (isStale(body, read.value, now, today)) return refuse("Intanto la scheda è cambiata: guardala, e se serve riscrivi.");
  // L'invito chiede il si' di un genitore a chi puo' averne bisogno: cambiando l'anno non si salta.
  if (read.value.birth_year !== undefined && mayBeMinor(read.value.birth_year, today) && !mayBeMinor(now.birth_year, today) && !access.guardian_ok_at) return refuse("Sotto i 18 anni serve il sì di un genitore: scrivi al tuo coach.");
  const email = read.value.email as string | undefined, before = access.email ?? "";
  if (email) {
    // Prima quella per entrare, che puo' essere di un altro: nella scheda ci va solo se vale.
    const done = await loginEmail(admin, athleteId, email);
    if (done === "taken") return refuse("La usa già qualcun altro in PCoach.");
    if (done === "invalid") return refuse("Questa email non va bene per entrare.");
    if (done !== "ok") return json({ error: UNSAVED }, 500);
  }
  if (await writeIdentity(admin, athleteId, read.value, today)) return null;
  if (email && before) await loginEmail(admin, athleteId, before);
  return json({ error: UNSAVED }, 500);
}

async function sayProposal(admin: SupabaseClient, athleteId: string, body: Record<string, unknown>, today: string): Said {
  if (typeof body.id !== "string" || !UUID.test(body.id)) return refuse("Richiesta non valida.");
  const { data: known, error: e0 } = await admin.from("athlete_proposals").select("athlete_id").eq("id", body.id).maybeSingle();
  if (e0) return unsaved(e0);
  // Partita due volte: c'e' gia'.
  if (known) return known.athlete_id === athleteId ? null : refuse("Richiesta non valida.");
  if (!saidDay(body.day, today)) return refuse(OLD, "old");
  const card = await cardOf(admin, athleteId);
  if (!card) return json({ error: UNSAVED }, 500);
  const read = readProposal(body, card.me, today);
  if (!read.ok) return refuse(read.error);
  const { same, ...p } = read.value;
  // Vale l'ultima. Se la scheda e' gia' come la vuole, non c'e' piu' niente da chiedere.
  return unsaved((await admin.rpc("put_proposal", { p_id: body.id, p_athlete: athleteId, p_kind: p.kind, p_race: p.race_id, p_value: p.value, p_was: p.was, p_same: same })).error);
}

async function changeProposal(admin: SupabaseClient, athleteId: string, body: Record<string, unknown>): Said {
  if (typeof body.id !== "string" || !UUID.test(body.id)) return refuse("Richiesta non valida.");
  const mine = admin.from("athlete_proposals").update(body.action === "proposal_seen" ? { seen_at: new Date().toISOString() } : { state: "withdrawn" }).eq("athlete_id", athleteId).eq("id", body.id);
  const { data, error } = await (body.action === "proposal_seen" ? mine.in("state", ["accepted", "refused"]) : mine.eq("state", "open")).select("id");
  if (error) return unsaved(error);
  if (data?.length || body.action === "proposal_seen") return null;
  // Mai arrivata, o gia' ritirata: e' cio' che l'atleta voleva. Se il coach ha risposto nel frattempo legge la risposta.
  const { data: now, error: e1 } = await admin.from("athlete_proposals").select("state").eq("athlete_id", athleteId).eq("id", body.id).maybeSingle();
  if (e1) return unsaved(e1);
  return now?.state === "accepted" || now?.state === "refused" ? refuse("Il tuo coach ha già risposto.", "answered") : null;
}

/** La copia di cio' che ha scritto, per «Scarica i tuoi dati». Le sedute e i giudizi li ha il coach. */
async function copyOf(admin: SupabaseClient, athleteId: string): Promise<Record<string, unknown> | null> {
  const [card, moods, reports, said, proposals, messages, consents] = await Promise.all([
    cardOf(admin, athleteId),
    admin.from("athlete_moods").select("day, mood").eq("athlete_id", athleteId).order("day"),
    admin.from("athlete_reports").select("reason, from_day, to_day, discipline, can_train, words, state, answer, answered_at, created_at").eq("athlete_id", athleteId).order("created_at"),
    admin.from("session_reports").select("said, minutes, rpe, words, at, workouts(planned_date, discipline)").eq("athlete_id", athleteId).order("at"),
    admin.from("athlete_proposals").select("kind, value, was, state, created_at, answered_at").eq("athlete_id", athleteId).order("created_at"),
    admin.from("weekly_reviews").select(OWN_MESSAGE_COLUMNS).eq("athlete_id", athleteId).not("approved_at", "is", null),
    admin.from("athlete_consents").select("kind, version, at").eq("athlete_id", athleteId).order("at"),
  ]);
  if (!card || moods.error || reports.error || said.error || proposals.error || messages.error || consents.error) return null;
  return {
    me: card.me, moods: moods.data, reports: reports.data, proposals: proposals.data, consents: consents.data, messages: seenMessages(messages.data as unknown as StoredMessage[], Infinity),
    sessions: (said.data as unknown as (Record<string, unknown> & { workouts: { planned_date: string; discipline: string } | null })[]).map(({ workouts, ...x }) => ({ day: workouts?.planned_date, discipline: workouts?.discipline, ...x })),
  };
}

/** Una segnalazione per oggi o domani suona subito dal coach: il giro di notify sa che cosa c'e' di nuovo e quando tacere. Se non risponde, ci pensa quello della mezz'ora. */
function ring(supabaseUrl: string, serviceRoleKey: string) {
  const call = fetch(`${supabaseUrl}/functions/v1/notify`, { method: "POST", headers: { Authorization: `Bearer ${serviceRoleKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ only: "coach" }) }).then(() => {}, () => {});
  // L'atleta non aspetta la notifica del coach.
  (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(call);
}

const SAYS: Record<string, (admin: SupabaseClient, athleteId: string, body: Record<string, unknown>, today: string) => Said> = {
  mood: sayMood, report: sayReport, withdraw: changeReport, seen: changeReport, session: saySession,
  profile: sayProfile, propose: sayProposal, unpropose: changeProposal, proposal_seen: changeProposal,
};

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
  const action = typeof body?.action === "string" ? body.action : "";
  const say = Object.hasOwn(SAYS, action) ? SAYS[action] : null;
  if (!say && !["read", "refresh", "export"].includes(action)) return json({ error: "Azione non valida." }, 400);

  try {
    const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const db = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${bearer}` } }, auth: { persistSession: false } });
    const { data: userData, error: userError } = await db.auth.getUser(bearer);
    if (userError || !userData.user) return json({ error: "Non autenticato." }, 401);
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    const athlete = await athleteOf(admin, userData.user.id);
    if ("refused" in athlete) return athlete.refused;
    if (action === "export") {
      const copy = await copyOf(admin, athlete.id);
      return copy ? json({ ok: true, copy }) : json({ error: "Non riesco a leggere i tuoi dati: riprova." }, 500);
    }
    const settings = await settingsOf(admin);
    if (!settings) return json({ error: UNREAD }, 500);
    if (action === "refresh") await reread(admin, athlete.id, settings);
    const refused = await say?.(admin, athlete.id, body, settings.today);
    if (refused) return refused;
    if (action === "report") ring(supabaseUrl, serviceRoleKey);
    const own = await view(admin, athlete.id, settings);
    return own ? json({ ok: true, view: own }) : json({ error: UNREAD }, 500);
  } catch (err) {
    console.error("athlete-app", err instanceof Error ? err.name : "errore");
    return json({ error: UNREAD }, 500);
  }
});
