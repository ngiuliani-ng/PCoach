// Edge Function athlete-checks (ADR 0037, 0097, 0099): ogni 30 minuti pg_cron la chiama con la service-role key e,
// per ogni atleta con la chiave Intervals.icu:
// - controlla chiave, zone e soglie rispetto alla scheda e salva il risultato in athlete_checks, letto
//   dalla pagina «Da fare» e dal contatore della barra laterale;
// - aggiorna il carico (CTL, ATL, TSB) nella scheda senza cambiare updated_at, cosi' chi sta modificando
//   la scheda non vede «modificata altrove». La scrittura vale solo se nessuno ha salvato nel frattempo;
// - legge le assenze e le gare che l'atleta ha scritto sul calendario, e toglie il tipo dalle assenze finite da 90 giorni, e dopo lo stesso tempo che cosa l'atleta ha scritto di se';
// - legge se Intervals.icu passa le sedute all'orologio, e quali non ci sono arrivate (ADR 0099).
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type AbsenceRow, type FoundAbsence, foundAbsences, readAbsences } from "../_shared/workouts/absenceEvent.ts";
import { addDaysISO, todayISO } from "../_shared/workouts/calendar.ts";
import { foundRaces, movedRaces, type Race, type RaceRow, readRaces } from "../_shared/workouts/raceEvent.ts";
import { pushProblems, watchOf } from "../_shared/workouts/watch.ts";
import { athleteCheck, pickZones } from "../_shared/workouts/athleteChecks.ts";
import { mergeLoadMetrics, syncWindowStart, type IcuWellness, type LoadMetricsEntry } from "../_shared/workouts/loadMetrics.ts";
import type { ProfileLike } from "../_shared/workouts/thresholds.ts";
import { resolveZoneModels, type ZoneModels } from "../_shared/workouts/zoneModels.ts";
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

type Profile = ProfileLike & {
  goals?: { target_events?: Race[] };
  integrations?: { intervals_icu_api_key?: string };
  training_status?: { load_metrics_log?: LoadMetricsEntry[] } & Record<string, unknown>;
} & Record<string, unknown>;

async function icuGet(apiKey: string, path: string): Promise<{ ok: true; data: unknown } | { ok: false; status: number }> {
  try {
    const res = await fetch(`https://intervals.icu/api/v1/athlete/0${path}`, {
      headers: { Authorization: "Basic " + btoa("API_KEY:" + apiKey) },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, status: 0 };
  }
}

/** Senza una chiave che vale non si sa niente del calendario e dell'orologio. */
const NOTHING_READ = { races_found: [], watch: null, push_problems: [] };

interface Summary {
  athletes: number;
  checked: number;
  invalidKeys: number;
  unreachable: number;
  loadUpdated: number;
  loadSkipped: number;
}

/** Giorni in avanti in cui si cercano le assenze dell'atleta, e giorni dopo i quali il tipo di un'assenza si cancella. */
const AHEAD_DAYS = 120;
/** Giorni indietro: un'assenza gia' cominciata ha l'inizio nel passato. */
const BACK_DAYS = 42;
const KEEP_KIND_DAYS = 90;
/** Le gare si scrivono molto prima. */
const RACE_DAYS = 365;
/** Giorni di sedute che l'orologio riceve in anticipo. */
const WATCH_DAYS = 7;

/** Assenze che l'atleta ha messo da se' sul calendario: le decide il coach, qui si segnano soltanto. */
async function readCalendar(db: SupabaseClient, athleteId: string, apiKey: string, today: string) {
  const events = await readAbsences(async (_method, path) => {
    const res = await icuGet(apiKey, path);
    return res.ok ? { ok: true, status: 200, data: res.data } : { ok: false, status: res.status, error: "", uncertain: false };
  }, addDaysISO(today, -BACK_DAYS), addDaysISO(today, AHEAD_DAYS));
  const [{ data: mine, error }, { data: check, error: unread }] = await Promise.all([
    db.from("athlete_absences").select("*").eq("athlete_id", athleteId), db.from("athlete_checks").select("absences_found, absences_ignored").eq("athlete_id", athleteId).maybeSingle()
  ]);
  if (error || unread) return;
  const before = (check as { absences_found?: FoundAbsence[] } | null)?.absences_found ?? [];
  if (!events) {
    // Senza lettura resta cio' che si sapeva, tranne le assenze finite: contengono il tipo.
    const left = before.filter((f) => f.end_date >= today);
    if (left.length < before.length) await db.from("athlete_checks").update({ absences_found: left }).eq("athlete_id", athleteId);
    return;
  }
  const rows = (mine ?? []) as AbsenceRow[];
  const ignored = ((check as { absences_ignored?: number[] } | null)?.absences_ignored ?? []);
  await db.from("athlete_checks").update({ absences_found: foundAbsences(events, rows, ignored, today) }).eq("athlete_id", athleteId);
}

/** Gare che l'atleta ha messo da se' sul calendario, e invio all'orologio. Una lettura non riuscita lascia cio' che si sapeva. */
async function readRacesAndWatch(db: SupabaseClient, athleteId: string, profile: Profile, apiKey: string, today: string) {
  const call = async (_method: string, path: string) => {
    const res = await icuGet(apiKey, path);
    return res.ok ? { ok: true as const, status: 200, data: res.data } : { ok: false as const, status: res.status, error: "", uncertain: false };
  };
  const [races, athlete, connections, week, { data: rows, error }, { data: check, error: unread }] = await Promise.all([
    readRaces(call, today, addDaysISO(today, RACE_DAYS)), icuGet(apiKey, ""), icuGet(apiKey, "/connections"), icuGet(apiKey, `/events?oldest=${today}&newest=${addDaysISO(today, WATCH_DAYS)}&category=WORKOUT`),
    db.from("race_events").select("*").eq("athlete_id", athleteId), db.from("athlete_checks").select("races_ignored").eq("athlete_id", athleteId).maybeSingle()
  ]);
  const patch: Record<string, unknown> = {};
  if (races && !error && !unread) {
    const [mine, sent, ignored] = [profile.goals?.target_events, (rows ?? []) as RaceRow[], (check as { races_ignored?: number[] } | null)?.races_ignored ?? []];
    patch.races_found = [...await movedRaces(call, races, mine, sent, ignored, today, addDaysISO(today, RACE_DAYS)), ...foundRaces(races, mine, sent, ignored, today)];
  }
  if (athlete.ok && connections.ok) {
    const watch = watchOf(athlete.data, connections.data);
    // «Va bene così» vale finche' resta spento: se si riaccende e poi si spegne ancora, si ridice.
    Object.assign(patch, { watch }, watch.state === "on" ? { watch_ok: false } : {});
  }
  if (week.ok) patch.push_problems = pushProblems(week.data);
  if (Object.keys(patch).length) await db.from("athlete_checks").update(patch).eq("athlete_id", athleteId);
}

async function checkAthlete(db: SupabaseClient, row: { id: string; data: Profile; updated_at: string }, today: string, summary: Summary, models: ZoneModels) {
  const profile = row.data;
  const apiKey = profile?.integrations?.intervals_icu_api_key?.trim();
  if (!apiKey) {
    await db.from("athlete_checks").upsert({ ...athleteCheck(row.id, profile, false, null, null, new Date(), models), absences_found: [], ...NOTHING_READ });
    return;
  }
  const settings = await icuGet(apiKey, "/sport-settings");
  const check = athleteCheck(row.id, profile, true, settings.ok ? pickZones(settings.data) : null, settings.ok ? null : settings.status, new Date(), models);
  // Con una chiave che non vale non si sa piu' che cosa c'e' sul calendario.
  await db.from("athlete_checks").upsert({ ...check, ...(check.key_status === "invalid" ? { absences_found: [], ...NOTHING_READ } : {}) });
  summary.checked++;
  if (check.key_status === "invalid") {
    summary.invalidKeys++;
    return;
  }
  if (check.key_status === "unreachable") summary.unreachable++;

  await readCalendar(db, row.id, apiKey, today);
  await readRacesAndWatch(db, row.id, profile, apiKey, today);

  // Carico: stessa finestra e stessa unione dell'app (_shared/workouts/loadMetrics.ts).
  const currentLog = profile.training_status?.load_metrics_log ?? [];
  const oldest = syncWindowStart(currentLog, today);
  const newest = today;
  const [wellness, activities] = await Promise.all([
    icuGet(apiKey, `/wellness?oldest=${oldest}&newest=${newest}`),
    icuGet(apiKey, `/activities?oldest=${oldest}&newest=${newest}`),
  ]);
  if (!wellness.ok || !activities.ok) return;
  const merged = mergeLoadMetrics(currentLog, wellness.data as IcuWellness[], activities.data as { start_date_local?: string }[]);
  if (!merged.updatedCount) return;
  const data = { ...profile, training_status: { ...(profile.training_status ?? {}), load_metrics_log: merged.log } };
  // updated_at non cambia (strada A, ADR 0037); se nel frattempo il coach ha salvato, si salta e il
  // giro successivo riprova sulla scheda nuova.
  const { data: written } = await db.from("athletes").update({ data }).eq("id", row.id).eq("updated_at", row.updated_at).select("id");
  if (written?.length) summary.loadUpdated++;
  else summary.loadSkipped++;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
  if (req.method !== "POST") return jsonResponse({ error: "Metodo non supportato." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return jsonResponse({ error: "Configurazione Supabase mancante nella Edge Function." }, 500);
  // Solo pg_cron conosce la service-role key (letta da Vault): nessun altro avvia il giro.
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (bearer !== serviceRoleKey) return jsonResponse({ error: "Non autorizzato." }, 401);

  const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  try {
    const { data: cfg } = await db.from("app_settings").select("weekly_feedback_timezone, zone_models").eq("id", 1).maybeSingle();
    const models = resolveZoneModels((cfg as { zone_models?: unknown } | null)?.zone_models);
    const tz = (cfg as { weekly_feedback_timezone?: string } | null)?.weekly_feedback_timezone || "Europe/Rome";
    let today: string;
    try {
      today = todayISO(tz);
    } catch {
      today = todayISO("Europe/Rome"); // fuso salvato non valido: come il feedback, si usa Europe/Rome
    }
    // Il tipo serve al rientro: 90 giorni dopo la fine dell'assenza si cancella, le date restano (ADR 0097).
    // Prima degli atleti: cosi' non salta se il giro si interrompe.
    const old = addDaysISO(today, -KEEP_KIND_DAYS);
    await db.from("athlete_absences").update({ kind: null }).lt("end_date", old).not("kind", "is", null);
    // Lo stesso per cio' che l'atleta ha scritto di se' (ADR 0103): come stava, che cosa aveva, le sue parole.
    await db.from("athlete_moods").delete().lt("day", old);
    await db.from("athlete_reports").update({ reason: null, words: null }).lt("to_day", old).or("reason.not.is.null,words.not.is.null");
    await db.from("session_reports").update({ words: null }).lt("at", old).not("words", "is", null);
    // Una proposta chiusa e' gia' nella scheda, o non serve piu' (ADR 0104).
    await db.from("athlete_proposals").delete().lt("answered_at", old).in("state", ["accepted", "refused"]);
    await db.from("athlete_proposals").delete().lt("created_at", old).eq("state", "withdrawn");
    const [{ data: all, error }, { data: withdrawn, error: accessError }] = await Promise.all([
      db.from("athletes").select("id, data, updated_at"),
      db.from("athlete_access").select("athlete_id").not("consent_withdrawn_at", "is", null),
    ]);
    // Chi ha ritirato il consenso non si legge piu' (ADR 0101); se non si sa chi e', non si legge nessuno.
    const out = new Set((withdrawn ?? []).map((x: { athlete_id: string }) => x.athlete_id));
    const rows = (all ?? []).filter((x: { id: string }) => !out.has(x.id));
    if (error || accessError) return jsonResponse({ error: "Lettura degli atleti non riuscita." }, 500);
    const summary: Summary = { athletes: rows.length, checked: 0, invalidKeys: 0, unreachable: 0, loadUpdated: 0, loadSkipped: 0 };
    // Un atleta alla volta: pochi atleti, e Intervals.icu non riceve raffiche dalla stessa origine.
    for (const row of rows as { id: string; data: Profile; updated_at: string }[]) {
      try {
        await checkAthlete(db, row, today, summary, models);
      } catch (err) {
        console.error("athlete-checks", row.id, err instanceof Error ? err.message : "errore");
      }
    }
    return jsonResponse({ ranAt: new Date().toISOString(), ...summary });
  } catch (err) {
    console.error("athlete-checks", err instanceof Error ? err.message : "errore");
    return jsonResponse({ error: "Errore inatteso durante il controllo." }, 500);
  }
});
