// Notifiche sul telefono del coach (ADR 0098). Due chiamanti:
// - pg_cron, ogni mezz'ora, con la service-role key: guarda che cosa c'e' da dire (_shared/push/notices.ts) e lo manda ai
//   dispositivi che le hanno accese; cio' che e' stato detto resta in push_sent e non si ripete. Lo stesso giro lo chiede
//   athlete-app appena un atleta scrive che non riesce (ADR 0103);
// - il coach, con il JWT di sessione: la chiave pubblica per accenderle, e una notifica di prova.
// Le chiavi del server nascono alla prima richiesta e stanno in push_keys, che l'app non puo' leggere.
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { MAX_ATTEMPTS } from "../_shared/feedback/pipeline.ts";
import { localDayHour, safeTimeZone } from "../_shared/feedback/period.ts";
import type { Report } from "../_shared/access/reports.ts";
import { buildNotices, type Notice, type NoticeFacts, type PendingWorkout, timeToLive, unsentDay } from "../_shared/push/notices.ts";
import { createPushKeys, type PushKeys, type PushTarget, sendPush } from "../_shared/push/webpush.ts";
import { addDaysISO, weekStartISO } from "../_shared/workouts/calendar.ts";
import { PCOACH_VERSION } from "../_shared/version.ts";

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

/** Giorni dopo i quali si dimentica cio' che e' stato detto. Una chiave non valida resta finche' non torna a posto. */
const KEEP_TOLD_DAYS = 60;

/** Chiavi del server. Due prime richieste insieme: vale quella arrivata per prima. */
async function pushKeys(db: SupabaseClient): Promise<PushKeys | null> {
  const read = async () => (await db.from("push_keys").select("public_key, private_jwk").eq("id", 1).maybeSingle()).data as PushKeys | null;
  const saved = await read();
  if (saved) return saved;
  await db.from("push_keys").upsert({ id: 1, ...(await createPushKeys()) }, { onConflict: "id", ignoreDuplicates: true });
  return await read();
}

interface Device extends PushTarget { id: string }

/** Manda a un dispositivo; uno che non c'e' piu' si toglie. */
async function deliver(db: SupabaseClient, device: Device, notice: Pick<Notice, "title" | "body" | "url" | "tag">, keys: PushKeys, subject: string, ttl: number): Promise<boolean> {
  const { title, body, url, tag } = notice;
  const sent = await sendPush(device, { title, body, url, tag }, keys, subject, { ttl });
  if (sent.ok) await db.from("push_subscriptions").update({ last_sent_at: new Date().toISOString(), last_status: 201 }).eq("id", device.id);
  else if (sent.gone) await db.from("push_subscriptions").delete().eq("id", device.id);
  else await db.from("push_subscriptions").update({ last_status: sent.status }).eq("id", device.id);
  return sent.ok;
}

// ---------- Che cosa c'e' da dire ----------
const WORKOUT_COLUMNS = "id, athlete_id, status, planned_date, updated_at, revision, completed_at, needs_review, workout_sync(state, remote_event_id, synced_revision, synced_date, pending_delete)";
type WorkoutRow = Omit<PendingWorkout, "sync"> & { id: string; workout_sync: PendingWorkout["sync"] | PendingWorkout["sync"][] };
const FAILED = new Set(["analysis_failed", "generation_failed"]);

/** null se una lettura non riesce: meglio tacere che dire meta' delle cose e segnarle come dette. */
async function readFacts(db: SupabaseClient, now: Date): Promise<NoticeFacts | null> {
  const { data: cfg, error: e0 } = await db.from("app_settings").select("weekly_feedback_timezone, weekly_feedback_time").eq("id", 1).maybeSingle();
  if (e0) return null;
  const settings = cfg as { weekly_feedback_timezone?: string; weekly_feedback_time?: string } | null;
  const { day, hour, date: today } = localDayHour(now, safeTimeZone(settings?.weekly_feedback_timezone));
  const tomorrow = addDaysISO(today, 1);
  const period = addDaysISO(weekStartISO(today), -7);
  const [near, left, reviews, plans, checks, people, told, reports] = await Promise.all([
    db.from("workouts").select(WORKOUT_COLUMNS).eq("status", "approved").is("completed_at", null).gte("planned_date", today).lte("planned_date", tomorrow),
    // Spostate o tolte in PCoach, ma ancora sul calendario oggi o domani.
    db.from("workout_sync").select("workout_id").not("remote_event_id", "is", null).gte("synced_date", today).lte("synced_date", tomorrow),
    db.from("weekly_reviews").select("athlete_id, period_start, status, attempts").eq("period_start", period).neq("status", "superseded"),
    db.from("training_plans").select("athlete_id, end_date").eq("status", "active").gte("end_date", today),
    db.from("athlete_checks").select("athlete_id, key_status"),
    db.from("athletes").select("id, nome:data->identity->>nome"),
    db.from("push_sent").select("key"),
    // Parole e risposta non servono: non si leggono.
    db.from("athlete_reports").select("id, athlete_id, reason, from_day, to_day, state").eq("state", "open").lte("from_day", tomorrow)
  ]);
  if ([near, left, reviews, plans, checks, people, told, reports].some((r) => r.error)) return null;
  const rows = new Map(((near.data ?? []) as unknown as WorkoutRow[]).map((w) => [w.id, w]));
  const others = ((left.data ?? []) as { workout_id: string }[]).map((r) => r.workout_id).filter((id) => !rows.has(id));
  if (others.length) {
    const moved = await db.from("workouts").select(WORKOUT_COLUMNS).in("id", others);
    if (moved.error) return null;
    for (const w of (moved.data ?? []) as unknown as WorkoutRow[]) rows.set(w.id, w);
  }
  const keyOf = new Map(((checks.data ?? []) as { athlete_id: string; key_status: string }[]).map((c) => [c.athlete_id, c.key_status]));
  const unsent = [...rows.values()].flatMap((w) => {
    // Senza una chiave che vale non parte niente: lo dice gia' la chiave.
    if (["none", "invalid"].includes(keyOf.get(w.athlete_id) ?? "")) return [];
    const found = unsentDay({ ...w, sync: Array.isArray(w.workout_sync) ? w.workout_sync[0] ?? null : w.workout_sync }, today, now);
    return found ? [{ athlete_id: w.athlete_id, ...found }] : [];
  });
  return {
    today, hour: Number(hour), feedbackHour: day === "lunedi" ? Number((settings?.weekly_feedback_time ?? "08:00").slice(0, 2)) : null, unsent,
    names: Object.fromEntries(((people.data ?? []) as { id: string; nome: string | null }[]).map((a) => [a.id, a.nome?.trim() ?? ""])),
    reviews: ((reviews.data ?? []) as { athlete_id: string; period_start: string; status: string; attempts: number }[]).map((r) => ({
      id: `${r.athlete_id}:${r.period_start}`, athlete_id: r.athlete_id,
      state: r.status === "draft" ? "ready" as const : FAILED.has(r.status) ? "failed" as const : ["pending", "analyzed"].includes(r.status) && r.attempts < MAX_ATTEMPTS ? "working" as const : "other" as const
    })),
    plans: (plans.data ?? []) as { athlete_id: string; end_date: string }[],
    reports: (reports.data ?? []) as unknown as (Report & { athlete_id: string })[],
    invalidKeys: [...keyOf].filter(([, s]) => s === "invalid").map(([id]) => id),
    unsureKeys: [...keyOf].filter(([, s]) => s === "unreachable").map(([id]) => id),
    told: new Set(((told.data ?? []) as { key: string }[]).map((t) => t.key))
  };
}

async function run(db: SupabaseClient, subject: string): Promise<Record<string, number>> {
  const { data, error } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth");
  const devices = (data ?? []) as Device[];
  // Senza dispositivi non si segna niente come detto: chi le accende domani trova cio' che vale ancora.
  if (error || !devices.length) return { devices: 0, sent: 0 };
  const now = new Date();
  const facts = await readFacts(db, now);
  const keys = await pushKeys(db);
  if (!facts || !keys) return { devices: devices.length, sent: 0 };
  const { notices, forget } = buildNotices(facts);
  if (forget.length) await db.from("push_sent").delete().in("key", forget);
  await db.from("push_sent").delete().lt("sent_at", new Date(now.getTime() - KEEP_TOLD_DAYS * 86_400_000).toISOString()).not("key", "like", "key:%");
  const ttl = timeToLive(facts.hour, now.getUTCMinutes());
  let sent = 0;
  for (const notice of notices) {
    // Si segna prima di mandare: due giri insieme non la mandano due volte. Se poi non arriva a nessuno si riprova.
    const { data: mine } = await db.from("push_sent").upsert(notice.keys.map((key) => ({ key })), { onConflict: "key", ignoreDuplicates: true }).select("key");
    const claimed = ((mine ?? []) as { key: string }[]).map((r) => r.key);
    if (!claimed.includes(notice.keys[0])) continue;
    const arrived = await Promise.all(devices.map((d) => deliver(db, d, notice, keys, subject, ttl)));
    if (arrived.some(Boolean)) sent++;
    else await db.from("push_sent").delete().in("key", claimed);
  }
  return { devices: devices.length, sent };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
  if (req.method !== "POST") return jsonResponse({ error: "Metodo non supportato." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return jsonResponse({ error: "Configurazione Supabase mancante nella Edge Function." }, 500);
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

  try {
    // Solo pg_cron conosce la service-role key (letta da Vault).
    if (bearer === serviceRoleKey) return jsonResponse({ ranAt: new Date().toISOString(), ...(await run(admin, supabaseUrl)) });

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
    const keys = await pushKeys(admin);
    if (!keys) return jsonResponse({ error: "Non riesco a preparare le notifiche: riprova." }, 500);
    if (body.action === "key") return jsonResponse({ public_key: keys.public_key });
    if (body.action === "test") {
      if (typeof body.endpoint !== "string") return jsonResponse({ error: "Dispositivo mancante." }, 400);
      // Con la sessione di chi chiede: solo un dispositivo suo.
      const { data: device } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("endpoint", body.endpoint).maybeSingle();
      if (!device) return jsonResponse({ ok: false, code: "missing", error: "Su questo dispositivo le notifiche non sono accese." });
      const arrived = await deliver(admin, device as Device, { title: "Le notifiche funzionano", body: "Arrivano così.", url: "#/impostazioni?parte=notifiche", tag: "test" }, keys, supabaseUrl, 300);
      return jsonResponse(arrived ? { ok: true } : { ok: false, error: "Il servizio del telefono non ha risposto: riprova." });
    }
    return jsonResponse({ error: "Azione non valida." }, 400);
  } catch (err) {
    console.error("notify", err instanceof Error ? err.message : "errore");
    return jsonResponse({ error: "Errore inatteso nelle notifiche." }, 500);
  }
});
