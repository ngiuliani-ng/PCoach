// Sincronizzazione delle sedute con il calendario Intervals.icu (ADR 0017) e delle zone (ADR 0029).
// Azioni autenticate con il JWT di sessione del coach (come claude-proxy):
// - preview: legge lo stato remoto della settimana (eventi, eventi spariti) e registra come
//   svolte le sedute abbinate con certezza a un'attivita' (evento abbinato, o stesso giorno e
//   disciplina con una sola coppia). Non scrive nulla su Intervals.icu.
// - apply: esegue UNA operazione su UNA seduta (create, update, overwrite, recreate, delete).
//   Il client invoca apply una seduta alla volta: l'avanzamento e' visibile riga per riga e una
//   pagina chiusa a meta' lascia uno stato coerente.
// - zones_read: legge le zone dell'atleta su Intervals.icu (sport-settings), per confrontarle con la scheda.
// - zones_apply: porta le zone di uno sport al modello scelto in Impostazioni, su richiesta del coach.
// - sweet_spot_apply: porta lo Sweet Spot della bici ai limiti di Impostazioni, senza toccare le zone (ADR 0063).
// - threshold_apply: porta la soglia di uno sport su Intervals.icu al valore della scheda (ADR 0030).
// - manual_activity: crea (o rimuove) l'attivita' di una seduta segnata come svolta a mano, cosi'
//   il carico la conta (ADR 0054).
// - activity_rpe: aggiunge l'RPE all'attivita' di una seduta riconosciuta, se non ce l'ha gia' (ADR 0086).
// Il database e' letto e scritto con il JWT del coach (RLS attiva). La chiave Intervals.icu e'
// letta dalla scheda dell'atleta e non compare mai nei log ne' nelle risposte.
//
// Limite verificato nella specifica OpenAPI: upsert e cancellazione per external_id valgono solo
// per eventi creati dalla stessa applicazione OAuth; con le chiavi API personali PCoach memorizza
// l'id dell'evento e opera per id. external_id resta valorizzato per la riconciliazione.
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { addDaysISO, isISODate, todayISO } from "../_shared/workouts/calendar.ts";
import { buildIntervalsEvent, externalIdFor, type IcuDocStep, INTERVALS_TYPES, intervalsPayloadHash, remoteEventHash, workoutDocIssue } from "../_shared/workouts/intervals.ts";
import type { WorkoutContent } from "../_shared/workouts/structure.ts";
import { usesSweetSpot, validateWorkout } from "../_shared/workouts/structure.ts";
import { completionColumns, completionsIn } from "../_shared/feedback/completion.ts";
import { resolveFeedbackParams } from "../_shared/feedback/params.ts";
import type { PlannedWorkout, RawActivity } from "../_shared/feedback/types.ts";
import { type IcuSportSettings, icuSweetSpotBody, icuZoneCount, icuZonesUpdate, resolveZoneModels, sportSettingsFor, ZONE_MODEL_KEYS, type ZoneModelKey } from "../_shared/workouts/zoneModels.ts";
import { ZONE_COUNTS, type ZoneCount, type ZoneDiscipline } from "../_shared/workouts/zones.ts";
import { alignmentProblems, paceContextOf, sweetSpotBlockReason, syncBlockReason, thresholdChecks } from "../_shared/workouts/thresholds.ts";
import { manualActivityPayload } from "../_shared/workouts/manualActivity.ts";
import { icuUrl, isRpe, rpeDecision } from "../_shared/workouts/activityRpe.ts";
import { PCOACH_VERSION } from "../_shared/version.ts";
import { athleteCheck, pickZones } from "../_shared/workouts/athleteChecks.ts";
import type { ProfileLike } from "../_shared/workouts/thresholds.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "x-pcoach-version",
  "x-pcoach-version": PCOACH_VERSION,
};
const TIMEOUT_MS = 10_000;
const RETRIES = 2;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

// ---------- Trasporto verso Intervals.icu: timeout, nuovi tentativi, messaggi leggibili ----------
type IcuResult = { ok: true; status: number; data: unknown } | { ok: false; status: number; error: string; uncertain: boolean };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function icu(apiKey: string, method: string, path: string, body?: unknown): Promise<IcuResult> {
  const auth = "Basic " + btoa("API_KEY:" + apiKey);
  let last: IcuResult = { ok: false, status: 0, error: "Nessun tentativo eseguito.", uncertain: false };
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(icuUrl(path), {
        method,
        headers: { Authorization: auth, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const text = await res.text();
      let data: unknown = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      if (res.ok) return { ok: true, status: res.status, data };
      if (res.status === 401 || res.status === 403) {
        return { ok: false, status: res.status, error: "Chiave Intervals.icu non valida o senza permesso di scrittura sul calendario.", uncertain: false };
      }
      if (res.status === 404) return { ok: false, status: 404, error: "Evento non trovato su Intervals.icu.", uncertain: false };
      if (res.status === 429 || res.status >= 500) {
        last = { ok: false, status: res.status, error: res.status === 429 ? "Intervals.icu ha risposto 429 (troppe richieste)." : `Intervals.icu ha risposto ${res.status}.`, uncertain: false };
        const retryAfter = Number(res.headers.get("Retry-After"));
        if (attempt < RETRIES) await sleep(Math.min(10, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : attempt ? 3 : 1) * 1000);
        continue;
      }
      const detail = typeof data === "object" && data && "error" in data ? String((data as { error: unknown }).error) : "";
      return { ok: false, status: res.status, error: `Intervals.icu ha rifiutato la richiesta (${res.status})${detail ? ": " + detail.slice(0, 200) : ""}.`, uncertain: false };
    } catch (err) {
      clearTimeout(timer);
      const timeout = err instanceof DOMException && err.name === "AbortError";
      // Dopo un timeout o un errore di rete non sappiamo se la scrittura e' avvenuta.
      last = {
        ok: false, status: 0, uncertain: method !== "GET",
        error: timeout ? `Intervals.icu non ha risposto entro ${TIMEOUT_MS / 1000} secondi.` : "Impossibile contattare Intervals.icu.",
      };
      if (attempt < RETRIES) await sleep((attempt ? 3 : 1) * 1000);
    }
  }
  return last;
}

// ---------- Tipi delle righe lette dal database ----------
interface WorkoutRow extends WorkoutContent {
  id: string;
  athlete_id: string;
  status: string;
  revision: number;
  needs_review: string | null;
  completed_at: string | null;
}
interface SyncRowDb {
  workout_id: string;
  remote_event_id: number | null;
  synced_revision: number;
  synced_date: string | null;
  remote_updated: string | null;
  remote_hash: string | null;
  state: string;
  pending_delete: boolean;
  create_uncertain: boolean;
}
interface IcuEvent {
  id: number;
  updated?: string | null;
  external_id?: string | null;
  description?: string | null;
  start_date_local?: string;
  name?: string;
  type?: string;
  workout_doc?: { steps?: IcuDocStep[] } | null;
}

const WORKOUT_COLUMNS = "id, athlete_id, status, revision, needs_review, completed_at, planned_date, discipline, title, objective, notes_for_athlete, duration_min, structure, primary_target";

async function athleteKey(db: SupabaseClient, athleteId: string): Promise<string | null> {
  const { data } = await db.from("athletes").select("data").eq("id", athleteId).maybeSingle();
  const key = (data as { data?: { integrations?: { intervals_icu_api_key?: string } } } | null)?.data?.integrations?.intervals_icu_api_key;
  return key && key.trim() ? key.trim() : null;
}

/**
 * Motivo per cui le sedute non si inviano: zone o soglie della scheda non allineate con Intervals.icu
 * (ADR 0033), e a parte quello delle sole sedute con la SS (ADR 0063). Una lettura non riuscita non
 * blocca: la scrittura dell'evento fallirebbe comunque.
 */
async function alignmentBlock(db: SupabaseClient, athleteId: string, apiKey: string): Promise<{ all: string | null; sweetSpot: string | null }> {
  const { data } = await db.from("athletes").select("data").eq("id", athleteId).maybeSingle();
  const profile = (data as { data?: Parameters<typeof alignmentProblems>[0] } | null)?.data;
  const res = await icu(apiKey, "GET", "/sport-settings");
  if (!res.ok) return { all: null, sweetSpot: null };
  const problems = alignmentProblems(profile, pickZones(res.data), (await savedZoneModels(db)).sweet_spot);
  return { all: syncBlockReason(problems), sweetSpot: sweetSpotBlockReason(problems) };
}

/** Modelli di zone salvati in Impostazioni (predefiniti se mancano). */
async function savedZoneModels(db: SupabaseClient) {
  const { data } = await db.from("app_settings").select("zone_models").eq("id", 1).maybeSingle();
  return resolveZoneModels((data as { zone_models?: unknown } | null)?.zone_models);
}

async function logEvent(db: SupabaseClient, w: WorkoutRow, type: string, note: string) {
  await db.from("workout_events").insert({ workout_id: w.id, athlete_id: w.athlete_id, type, revision: w.revision, note });
}

// ---------- preview ----------
async function preview(db: SupabaseClient, athleteId: string, weekStart: string, timezone: string, feedbackParams: unknown, zoneModels: unknown) {
  const apiKey = await athleteKey(db, athleteId);
  if (!apiKey) return jsonResponse({ error: "Questo atleta non ha una chiave Intervals.icu: aggiungila nel Profilo." }, 400);
  const weekEnd = addDaysISO(weekStart, 6);

  const { data: inWeek, error: e1 } = await db.from("workouts").select("id").eq("athlete_id", athleteId).gte("planned_date", weekStart).lte("planned_date", weekEnd);
  if (e1) return jsonResponse({ error: "Lettura delle sedute non riuscita." }, 500);
  const ids = (inWeek ?? []).map((w: { id: string }) => w.id);
  // Anche le sedute spostate fuori dalla settimana il cui evento e' ancora qui.
  const { data: movedRows } = await db.from("workout_sync").select("workout_id").gte("synced_date", weekStart).lte("synced_date", weekEnd);
  const { data: movedOwned } = await db.from("workouts").select("id").eq("athlete_id", athleteId).in("id", (movedRows ?? []).map((r: { workout_id: string }) => r.workout_id));
  (movedOwned ?? []).forEach((w: { id: string }) => { if (!ids.includes(w.id)) ids.push(w.id); });

  const { data: syncRows } = ids.length
    ? await db.from("workout_sync").select("workout_id, remote_event_id, remote_updated, remote_hash").in("workout_id", ids)
    : { data: [] as SyncRowDb[] };
  const remoteIds = new Set((syncRows ?? []).map((r: { remote_event_id: number | null }) => r.remote_event_id).filter((x): x is number => x != null));

  const list = await icu(apiKey, "GET", `/events?oldest=${weekStart}&newest=${weekEnd}&category=WORKOUT`);
  if (!list.ok) return jsonResponse({ error: list.error }, 502);
  const events = (Array.isArray(list.data) ? list.data : []) as IcuEvent[];
  const known = new Map<number, IcuEvent>(events.map((e) => [e.id, e]));
  const missingIds: number[] = [];
  for (const id of remoteIds) {
    if (known.has(id)) continue;
    const one = await icu(apiKey, "GET", `/events/${id}`);
    if (one.ok) known.set(id, one.data as IcuEvent);
    else if (one.status === 404) missingIds.push(id);
  }

  // Invii precedenti all'impronta dell'evento: si salva ora, finche' l'evento risulta quello inviato (ADR 0082).
  for (const r of (syncRows ?? []) as Pick<SyncRowDb, "workout_id" | "remote_event_id" | "remote_updated" | "remote_hash">[]) {
    const ev = r.remote_event_id == null ? undefined : known.get(r.remote_event_id);
    if (!ev?.updated || r.remote_hash || ev.updated !== r.remote_updated) continue;
    await db.from("workout_sync").update({ remote_hash: remoteEventHash(ev) }).eq("workout_id", r.workout_id).eq("provider", "intervals_icu");
  }

  // Esecuzione: le sedute approvate abbinate con certezza a un'attivita' risultano svolte, con
  // esito e dati dell'attivita' (regola unica in _shared/feedback/completion.ts, ADR 0021).
  let completed = 0;
  const today = todayISO(timezone);
  if (weekStart <= today) {
    const until = weekEnd < today ? weekEnd : today;
    const { data: approved } = await db.from("workouts")
      .select("id, revision, planned_date, slot, discipline, title, objective, duration_min, structure, primary_target, completed_at, activity_choice, workout_sync(provider, remote_event_id)")
      .eq("athlete_id", athleteId).eq("status", "approved").gte("planned_date", weekStart).lte("planned_date", until);
    type Row = Omit<PlannedWorkout, "remote_event_id"> & { workout_sync?: { provider: string; remote_event_id: number | null }[] };
    const planned: PlannedWorkout[] = ((approved ?? []) as Row[]).map(({ workout_sync, ...w }) => ({
      ...w, remote_event_id: workout_sync?.find((x) => x.provider === "intervals_icu")?.remote_event_id ?? null
    }));
    if (planned.some((w) => !w.completed_at)) {
      const acts = await icu(apiKey, "GET", `/activities?oldest=${weekStart}&newest=${until}`);
      if (acts.ok && Array.isArray(acts.data)) {
        // Durata degli step a distanza dalla soglia dell'atleta, come Intervals.icu (ADR 0030).
        const { data: athlete } = await db.from("athletes").select("data").eq("id", athleteId).maybeSingle();
        const thresholds = (athlete as { data?: { physiological_thresholds?: Parameters<typeof paceContextOf>[0] } } | null)?.data?.physiological_thresholds;
        const pace = paceContextOf(thresholds, resolveZoneModels(zoneModels));
        for (const c of completionsIn(planned, acts.data as RawActivity[], { start: weekStart, end: until }, today, resolveFeedbackParams(feedbackParams), pace)) {
          const { data: upd } = await db.from("workouts").update(completionColumns(c)).eq("id", c.workout_id).is("completed_at", null).select("id");
          completed += upd?.length ?? 0;
        }
      }
    }
  }

  const blocked = await alignmentBlock(db, athleteId, apiKey);
  return jsonResponse({
    remote: { events: [...known.values()].map((e) => ({ id: e.id, updated: e.updated ?? null, hash: remoteEventHash(e) })), missingIds },
    completed,
    blocked: blocked.all,
    blocked_sweet_spot: blocked.sweetSpot,
  });
}

// ---------- apply ----------
type ApplyOp = "create" | "update" | "overwrite" | "recreate" | "delete";

async function apply(db: SupabaseClient, athleteId: string, workoutId: string, op: ApplyOp, expectedRevision: number) {
  const { data: w } = await db.from("workouts").select(WORKOUT_COLUMNS).eq("id", workoutId).eq("athlete_id", athleteId).maybeSingle();
  if (!w) return jsonResponse({ error: "Seduta non trovata." }, 404);
  const workout = w as WorkoutRow;
  if (workout.revision !== expectedRevision) {
    return jsonResponse({ error: "Modificata durante la sincronizzazione: riapri l'anteprima.", code: "stale" }, 409);
  }
  const apiKey = await athleteKey(db, athleteId);
  if (!apiKey) return jsonResponse({ error: "Questo atleta non ha una chiave Intervals.icu." }, 400);
  const { data: rowData } = await db.from("workout_sync").select("*").eq("workout_id", workoutId).eq("provider", "intervals_icu").maybeSingle();
  const row = rowData as SyncRowDb | null;
  const now = new Date().toISOString();

  const saveRow = async (patch: Partial<SyncRowDb> & Record<string, unknown>) => {
    await db.from("workout_sync").upsert({
      workout_id: workoutId, provider: "intervals_icu", external_id: externalIdFor(workoutId),
      remote_event_id: row?.remote_event_id ?? null, synced_revision: row?.synced_revision ?? 0,
      synced_date: row?.synced_date ?? null, remote_updated: row?.remote_updated ?? null,
      state: row?.state ?? "error", pending_delete: row?.pending_delete ?? false,
      create_uncertain: row?.create_uncertain ?? false, last_attempt_at: now, ...patch,
    });
  };

  if (op === "delete") {
    if (!(workout.status === "cancelled" || workout.status === "superseded") || !row?.pending_delete || row.remote_event_id == null) {
      return jsonResponse({ error: "Questa seduta non è da rimuovere da Intervals.icu." }, 400);
    }
    if (workout.completed_at) return jsonResponse({ error: "Una seduta svolta non si rimuove da Intervals.icu." }, 400);
    const res = await icu(apiKey, "DELETE", `/events/${row.remote_event_id}`);
    if (!res.ok && res.status !== 404) {
      await saveRow({ last_error: res.error });
      await logEvent(db, workout, "sync_failed", `Rimozione da Intervals.icu non riuscita: ${res.error}`);
      return jsonResponse({ ok: false, error: res.error });
    }
    await saveRow({ state: "removed", pending_delete: false, remote_event_id: null, last_error: null });
    await logEvent(db, workout, "remote_deleted", "Rimossa da Intervals.icu");
    return jsonResponse({ ok: true, outcome: "deleted" });
  }

  if (workout.status !== "approved") return jsonResponse({ error: "Solo le sedute approvate si inviano a Intervals.icu." }, 400);
  if (workout.needs_review) return jsonResponse({ error: workout.needs_review }, 400);
  const errors = validateWorkout(workout);
  if (Object.keys(errors).length) return jsonResponse({ error: Object.values(errors)[0] }, 400);
  const block = await alignmentBlock(db, athleteId, apiKey);
  const blocked = block.all ?? (usesSweetSpot(workout.structure) ? block.sweetSpot : null);
  if (blocked) return jsonResponse({ ok: false, error: blocked });
  const payload = buildIntervalsEvent(workoutId, workout);

  let targetId: number | null = op === "recreate" ? null : row?.remote_event_id ?? null;
  // Riconciliazione prima di creare: se un tentativo precedente e' andato a buon fine ma la
  // risposta e' andata persa, l'evento esiste gia' e non va duplicato.
  if (targetId == null) {
    const day = workout.planned_date;
    const found = await icu(apiKey, "GET", `/events?oldest=${day}&newest=${day}&category=WORKOUT`);
    if (found.ok && Array.isArray(found.data)) {
      const events = found.data as IcuEvent[];
      const byExternal = events.find((e) => e.external_id === payload.external_id);
      const byFingerprint = row?.create_uncertain
        ? events.find((e) => e.name === payload.name && e.type === INTERVALS_TYPES[workout.discipline])
        : undefined;
      targetId = (byExternal ?? byFingerprint)?.id ?? null;
    }
  }

  let res: IcuResult;
  if (targetId == null) {
    await saveRow({ create_uncertain: true });
    res = await icu(apiKey, "POST", "/events", payload);
  } else {
    res = await icu(apiKey, "PUT", `/events/${targetId}`, payload);
  }

  if (!res.ok) {
    const missing = res.status === 404;
    await saveRow({
      state: "error",
      last_error: missing ? "L'evento non esiste più su Intervals.icu." : res.error,
      create_uncertain: targetId == null && res.uncertain,
      ...(missing ? { remote_event_id: null } : {}),
    });
    await logEvent(db, workout, "sync_failed", `Invio a Intervals.icu non riuscito: ${missing ? "evento non trovato" : res.error}`);
    return jsonResponse({ ok: false, error: missing ? "L'evento non esiste più su Intervals.icu: riapri l'anteprima per ricrearlo." : res.error });
  }

  const ev = res.data as IcuEvent;
  // Verifica di ritorno: Intervals.icu restituisce la struttura che ha letto dal testo (ADR 0032).
  const warning = workoutDocIssue(workout, ev?.workout_doc?.steps);
  await saveRow({
    remote_event_id: ev?.id ?? targetId, synced_revision: workout.revision, synced_date: workout.planned_date,
    synced_hash: intervalsPayloadHash(payload),
    remote_updated: ev?.updated ?? null, remote_hash: ev?.name === undefined ? null : remoteEventHash(ev), state: "synced", pending_delete: false, create_uncertain: false,
    last_error: null, last_warning: warning, synced_at: now,
  });
  const verb = targetId == null ? "Inviata a Intervals.icu" : op === "overwrite" ? "Versione di Intervals.icu sovrascritta" : "Aggiornata su Intervals.icu";
  await logEvent(db, workout, "synced", `${verb} (revisione ${workout.revision})${warning ? ". " + warning : ""}`);
  return jsonResponse({ ok: true, outcome: targetId == null ? "created" : "updated", warning });
}

// ---------- attivita' delle sedute segnate a mano (ADR 0054) ----------
interface ManualWorkoutRow extends WorkoutRow {
  completion_source: string | null;
  completed_activity_id: string | null;
  activity_rpe: number | null;
}

/**
 * Registra su Intervals.icu una seduta segnata come svolta a mano, con durata prevista, RPE e
 * carico stimato, cosi' CTL e ATL la contano; oppure rimuove l'attivita' creata da PCoach quando
 * la seduta torna non svolta. Le attivita' riconosciute da Intervals.icu non si toccano mai.
 */
async function manualActivity(db: SupabaseClient, athleteId: string, workoutId: string, op: "create" | "delete", zoneModels: unknown) {
  const { data } = await db.from("workouts")
    .select(`${WORKOUT_COLUMNS}, completion_source, completed_activity_id, activity_rpe, workout_sync(provider, remote_event_id)`)
    .eq("id", workoutId).eq("athlete_id", athleteId).maybeSingle();
  if (!data) return jsonResponse({ error: "Seduta non trovata." }, 404);
  const { workout_sync: syncRows, ...rest } = data as ManualWorkoutRow & { workout_sync?: { provider: string; remote_event_id: number | null }[] };
  const workout = rest as ManualWorkoutRow;
  if (workout.completion_source !== "manual" || !workout.completed_at) {
    return jsonResponse({ error: "Solo le sedute segnate come svolte a mano si registrano su Intervals.icu." }, 400);
  }
  const { data: athlete } = await db.from("athletes").select("data").eq("id", athleteId).maybeSingle();
  const profile = (athlete as { data?: { integrations?: { intervals_icu_api_key?: string }; physiological_thresholds?: Parameters<typeof paceContextOf>[0] } } | null)?.data;
  const apiKey = profile?.integrations?.intervals_icu_api_key?.trim();
  if (!apiKey) return jsonResponse({ ok: false, code: "no_key", error: "Questo atleta non ha una chiave Intervals.icu." });

  if (op === "delete") {
    if (!workout.completed_activity_id) return jsonResponse({ ok: true });
    const res = await icu(apiKey, "DELETE", `/activity/${encodeURIComponent(workout.completed_activity_id)}`);
    // 404: l'attivita' non c'e' piu', il risultato e' lo stesso.
    if (!res.ok && res.status !== 404) return jsonResponse({ ok: false, error: `Attività non rimossa da Intervals.icu: ${res.error}` });
    await db.from("workouts").update({ completed_activity_id: null }).eq("id", workoutId).eq("completion_source", "manual");
    await logEvent(db, workout, "manual_activity", "Attività rimossa da Intervals.icu");
    return jsonResponse({ ok: true });
  }

  if (workout.status !== "approved") return jsonResponse({ error: "Solo le sedute approvate si registrano su Intervals.icu." }, 400);
  if (workout.activity_rpe == null) return jsonResponse({ error: "Manca l'RPE della seduta." }, 400);
  if (workout.completed_activity_id) return jsonResponse({ ok: true, activity_id: workout.completed_activity_id });

  const pace = paceContextOf(profile?.physiological_thresholds, resolveZoneModels(zoneModels));
  const remoteEventId = syncRows?.find((x) => x.provider === "intervals_icu")?.remote_event_id ?? null;
  const payload = manualActivityPayload(workout, workout.activity_rpe, remoteEventId, pace);

  // Riconciliazione prima di creare: se un tentativo precedente e' andato a buon fine ma la
  // risposta e' andata persa, l'attivita' esiste gia' e non va duplicata.
  let activityId: string | null = null;
  const day = workout.planned_date;
  const found = await icu(apiKey, "GET", `/activities?oldest=${day}&newest=${day}`);
  if (found.ok && Array.isArray(found.data)) {
    const existing = (found.data as { id?: string | number; external_id?: string | null }[]).find((a) => a.external_id === payload.external_id);
    if (existing?.id != null) activityId = String(existing.id);
  }
  if (!activityId) {
    let res = await icu(apiKey, "POST", "/activities/manual", payload);
    // Un evento non abbinabile non deve impedire la registrazione: si riprova senza abbinamento.
    if (!res.ok && !res.uncertain && res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 403 && payload.paired_event_id != null) {
      const { paired_event_id: _paired, ...unpaired } = payload;
      res = await icu(apiKey, "POST", "/activities/manual", unpaired);
    }
    if (!res.ok) {
      const error = res.uncertain ? `${res.error} Riprova: se l'attività è stata creata non verrà duplicata.` : res.error;
      await logEvent(db, workout, "manual_activity", `Registrazione su Intervals.icu non riuscita: ${res.error}`);
      return jsonResponse({ ok: false, error });
    }
    const created = res.data as { id?: string | number } | null;
    if (created?.id == null) return jsonResponse({ ok: false, error: "Intervals.icu non ha restituito l'attività creata." });
    activityId = String(created.id);
  }
  await db.from("workouts").update({ completed_activity_id: activityId }).eq("id", workoutId).eq("completion_source", "manual");
  await logEvent(db, workout, "manual_activity", `Registrata su Intervals.icu, carico ${payload.icu_training_load}`);
  return jsonResponse({ ok: true, activity_id: activityId });
}

// ---------- RPE di un'attivita' riconosciuta (ADR 0086) ----------
/**
 * Scrive su Intervals.icu l'RPE chiesto dal coach all'atleta, solo se l'attivita' non ne ha uno, e lo riporta sulla
 * seduta. Con piu' attivita' vale la piu' lunga (`completed_activity_id`), la stessa da cui PCoach legge l'RPE.
 */
async function activityRpe(db: SupabaseClient, athleteId: string, workoutId: string, rpe: number) {
  const { data } = await db.from("workouts").select(`${WORKOUT_COLUMNS}, completion_source, completed_activity_id`)
    .eq("id", workoutId).eq("athlete_id", athleteId).maybeSingle();
  if (!data) return jsonResponse({ error: "Seduta non trovata." }, 404);
  const workout = data as WorkoutRow & { completion_source: string | null; completed_activity_id: string | null };
  if (workout.completion_source !== "intervals" || !workout.completed_activity_id) {
    return jsonResponse({ error: "La seduta non è abbinata a un'attività di Intervals.icu." }, 400);
  }
  const apiKey = await athleteKey(db, athleteId);
  if (!apiKey) return jsonResponse({ ok: false, error: "Questo atleta non ha una chiave Intervals.icu." });

  const path = `/activity/${encodeURIComponent(workout.completed_activity_id)}`;
  const readable = (res: { status: number; error: string }) =>
    res.status === 404 ? "L'attività non c'è più su Intervals.icu." : res.status === 401 || res.status === 403 ? "Chiave Intervals.icu senza permesso di modificare le attività." : res.error;
  const found = await icu(apiKey, "GET", path);
  if (!found.ok) return jsonResponse({ ok: false, error: `RPE non salvato: ${readable(found)}` });
  const decision = rpeDecision(found.data);
  if (decision.kind === "locked") {
    return jsonResponse({ ok: false, error: "RPE non salvato: l'attività arriva da Strava e si modifica solo dal sito o dall'app di Intervals.icu." });
  }
  if (decision.kind === "write") {
    const res = await icu(apiKey, "PUT", path, { icu_rpe: rpe });
    if (!res.ok) return jsonResponse({ ok: false, error: `RPE non salvato: ${readable(res)}${res.uncertain ? " Riprova: non verrà scritto due volte." : ""}` });
    // Verifica: Intervals.icu restituisce l'attivita' salvata.
    if ((res.data as { icu_rpe?: unknown } | null)?.icu_rpe !== rpe) {
      return jsonResponse({ ok: false, error: "Intervals.icu non ha salvato l'RPE: controlla l'attività e, se serve, aggiungilo lì." });
    }
  }
  const saved = decision.kind === "kept" ? decision.rpe : rpe;
  const { error } = await db.from("workouts").update({ activity_rpe: saved })
    .eq("id", workoutId).eq("completion_source", "intervals").eq("completed_activity_id", workout.completed_activity_id);
  if (decision.kind === "write") await logEvent(db, workout, "activity_rpe", `RPE ${saved} aggiunto dal coach`);
  if (error) return jsonResponse({ ok: false, error: "L'RPE è su Intervals.icu ma non ancora in PCoach: riapri la scheda dell'atleta." });
  return jsonResponse({ ok: true, rpe: saved, kept: decision.kind === "kept" });
}

// ---------- zone ----------
async function zonesRead(db: SupabaseClient, athleteId: string) {
  const { data } = await db.from("athletes").select("data").eq("id", athleteId).maybeSingle();
  const profile = (data as { data?: ProfileLike & { integrations?: { intervals_icu_api_key?: string } } } | null)?.data;
  const apiKey = profile?.integrations?.intervals_icu_api_key?.trim();
  if (!apiKey) return jsonResponse({ error: "Questo atleta non ha una chiave Intervals.icu." }, 400);
  const res = await icu(apiKey, "GET", "/sport-settings");
  const sports = res.ok ? pickZones(res.data) : null;
  // Lo stesso controllo del giro periodico (ADR 0037): la pagina «Da fare» si aggiorna appena si apre la scheda.
  await db.from("athlete_checks").upsert(athleteCheck(athleteId, profile, true, sports, res.ok ? null : res.status ?? null, new Date(), (await savedZoneModels(db)).sweet_spot));
  if (!res.ok) return jsonResponse({ error: res.status === 401 || res.status === 403 ? "Chiave Intervals.icu non valida." : res.error }, 502);
  return jsonResponse({ settings: sports });
}

async function zonesApply(db: SupabaseClient, athleteId: string, discipline: ZoneDiscipline, key: ZoneModelKey, zones: ZoneCount) {
  const apiKey = await athleteKey(db, athleteId);
  if (!apiKey) return jsonResponse({ error: "Questo atleta non ha una chiave Intervals.icu." }, 400);
  const models = await savedZoneModels(db);
  const list = await icu(apiKey, "GET", "/sport-settings");
  if (!list.ok) return jsonResponse({ error: list.error }, 502);
  const sport = sportSettingsFor(pickZones(list.data), discipline);
  if (!sport) return jsonResponse({ error: "Su Intervals.icu non ci sono impostazioni per questo sport." }, 400);
  const update = icuZonesUpdate(key, zones, models, sport);
  if (!update.ok) return jsonResponse({ error: update.error }, 400);
  const res = await icu(apiKey, "PUT", `/sport-settings/${sport.id}?recalcHrZones=false`, update.body);
  if (!res.ok) {
    const error = res.status === 401 || res.status === 403 ? "Chiave Intervals.icu senza permesso di modificare le impostazioni." : res.uncertain ? `${res.error} Ricontrolla le zone: la modifica potrebbe essere avvenuta.` : res.error;
    return jsonResponse({ ok: false, error });
  }
  // Verifica: Intervals.icu restituisce le impostazioni salvate.
  const saved = pickZones([res.data])[0];
  const count = saved ? icuZoneCount(saved, key) : null;
  if (count !== zones) return jsonResponse({ ok: false, error: `Intervals.icu ha salvato ${count ?? "nessuna"} zone invece di ${zones}: controlla le impostazioni dell'atleta.` });
  const ss = models.sweet_spot;
  if (key === "cycling_power" && (saved.sweet_spot_min !== ss.min || saved.sweet_spot_max !== ss.max)) {
    return jsonResponse({ ok: false, error: "Intervals.icu ha salvato le zone ma non la SS: controlla le impostazioni dell'atleta." });
  }
  return jsonResponse({ ok: true, settings: saved });
}

/** Scrive su Intervals.icu i limiti dello Sweet Spot di Impostazioni e controlla quelli salvati (ADR 0063). */
async function sweetSpotApply(db: SupabaseClient, athleteId: string) {
  const apiKey = await athleteKey(db, athleteId);
  if (!apiKey) return jsonResponse({ error: "Questo atleta non ha una chiave Intervals.icu." }, 400);
  const { sweet_spot: ss } = await savedZoneModels(db);
  const list = await icu(apiKey, "GET", "/sport-settings");
  if (!list.ok) return jsonResponse({ error: list.error }, 502);
  const sport = sportSettingsFor(pickZones(list.data), "cycling");
  if (!sport) return jsonResponse({ error: "Su Intervals.icu non ci sono impostazioni per questo sport." }, 400);
  const res = await icu(apiKey, "PUT", `/sport-settings/${sport.id}?recalcHrZones=false`, icuSweetSpotBody(ss));
  if (!res.ok) {
    const error = res.status === 401 || res.status === 403 ? "Chiave Intervals.icu senza permesso di modificare le impostazioni." : res.uncertain ? `${res.error} Ricontrolla la SS: la modifica potrebbe essere avvenuta.` : res.error;
    return jsonResponse({ ok: false, error });
  }
  const saved = pickZones([res.data])[0];
  if (saved?.sweet_spot_min !== ss.min || saved?.sweet_spot_max !== ss.max) {
    return jsonResponse({ ok: false, error: "Intervals.icu non ha salvato la SS richiesta: controlla le impostazioni dell'atleta." });
  }
  return jsonResponse({ ok: true, settings: saved });
}

/** Scrive su Intervals.icu la soglia della scheda (passo, CSS o FTP) e controlla il valore salvato. */
async function thresholdApply(db: SupabaseClient, athleteId: string, discipline: ZoneDiscipline) {
  const { data } = await db.from("athletes").select("data").eq("id", athleteId).maybeSingle();
  const profile = (data as { data?: Parameters<typeof thresholdChecks>[0] & { integrations?: { intervals_icu_api_key?: string } } } | null)?.data;
  const apiKey = profile?.integrations?.intervals_icu_api_key?.trim();
  if (!apiKey) return jsonResponse({ error: "Questo atleta non ha una chiave Intervals.icu." }, 400);
  const list = await icu(apiKey, "GET", "/sport-settings");
  if (!list.ok) return jsonResponse({ error: list.error }, 502);
  const sports = pickZones(list.data);
  const check = thresholdChecks(profile, sports).find((c) => c.discipline === discipline);
  if (!check?.body || check.pcoach === null) return jsonResponse({ error: "La scheda non ha una soglia per questo sport." }, 400);
  const sport = sportSettingsFor(sports, discipline)!;
  const res = await icu(apiKey, "PUT", `/sport-settings/${sport.id}?recalcHrZones=false`, check.body);
  if (!res.ok) {
    const error = res.status === 401 || res.status === 403 ? "Chiave Intervals.icu senza permesso di modificare le impostazioni." : res.uncertain ? `${res.error} Ricontrolla la soglia: la modifica potrebbe essere avvenuta.` : res.error;
    return jsonResponse({ ok: false, error });
  }
  // Verifica: Intervals.icu restituisce le impostazioni salvate.
  const saved = pickZones([res.data]);
  const after = thresholdChecks(profile, saved).find((c) => c.discipline === discipline);
  if (!after?.aligned) return jsonResponse({ ok: false, error: "Intervals.icu non ha salvato la soglia richiesta: controlla le impostazioni dell'atleta." });
  return jsonResponse({ ok: true, settings: saved[0] });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
  if (req.method !== "POST") return jsonResponse({ error: "Metodo non supportato." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  // La chiave pubblica e' quella inviata dal client (publishable): la anon key legacy del
  // progetto puo' essere disattivata, e PostgREST rifiuterebbe le richieste fatte con quella.
  const anonKey = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) return jsonResponse({ error: "Configurazione Supabase mancante nella Edge Function." }, 500);

  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const db = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } });
  // La sola anon key non basta: serve la sessione del coach.
  const { data: userData, error: userError } = await db.auth.getUser(jwt);
  if (userError || !userData.user) return jsonResponse({ error: "Non autenticato." }, 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Corpo della richiesta non è JSON valido." }, 400);
  }
  const athleteId = typeof body.athlete_id === "string" ? body.athlete_id : "";
  if (!athleteId) return jsonResponse({ error: "Atleta mancante." }, 400);

  try {
    if (body.action === "preview") {
      if (!isISODate(body.week_start)) return jsonResponse({ error: "Settimana non valida." }, 400);
      const { data: settings } = await db.from("app_settings").select("weekly_feedback_timezone, feedback_params, zone_models").eq("id", 1).maybeSingle();
      const cfg = settings as { weekly_feedback_timezone?: string; feedback_params?: unknown; zone_models?: unknown } | null;
      return await preview(db, athleteId, body.week_start, cfg?.weekly_feedback_timezone || "Europe/Rome", cfg?.feedback_params, cfg?.zone_models);
    }
    if (body.action === "apply") {
      const op = body.op as ApplyOp;
      if (!["create", "update", "overwrite", "recreate", "delete"].includes(op)) return jsonResponse({ error: "Operazione non valida." }, 400);
      if (typeof body.workout_id !== "string" || typeof body.expected_revision !== "number") return jsonResponse({ error: "Seduta mancante." }, 400);
      return await apply(db, athleteId, body.workout_id, op, body.expected_revision);
    }
    if (body.action === "manual_activity") {
      const op = body.op;
      if (op !== "create" && op !== "delete") return jsonResponse({ error: "Operazione non valida." }, 400);
      if (typeof body.workout_id !== "string") return jsonResponse({ error: "Seduta mancante." }, 400);
      const { data: settings } = await db.from("app_settings").select("zone_models").eq("id", 1).maybeSingle();
      return await manualActivity(db, athleteId, body.workout_id, op, (settings as { zone_models?: unknown } | null)?.zone_models);
    }
    if (body.action === "activity_rpe") {
      if (typeof body.workout_id !== "string") return jsonResponse({ error: "Seduta mancante." }, 400);
      if (!isRpe(body.rpe)) return jsonResponse({ error: "L'RPE va da 1 a 10." }, 400);
      return await activityRpe(db, athleteId, body.workout_id, body.rpe);
    }
    if (body.action === "zones_read") return await zonesRead(db, athleteId);
    if (body.action === "threshold_apply") {
      const discipline = body.discipline as ZoneDiscipline;
      if (!["running", "cycling", "swimming"].includes(discipline)) return jsonResponse({ error: "Richiesta di allineamento non valida." }, 400);
      return await thresholdApply(db, athleteId, discipline);
    }
    if (body.action === "sweet_spot_apply") return await sweetSpotApply(db, athleteId);
    if (body.action === "zones_apply") {
      const discipline = body.discipline as ZoneDiscipline;
      const key = body.key as ZoneModelKey;
      const zones = body.zones as ZoneCount;
      if (!["running", "cycling", "swimming"].includes(discipline) || !ZONE_MODEL_KEYS.includes(key) || !key.startsWith(`${discipline}_`) || !(ZONE_COUNTS as readonly number[]).includes(zones)) {
        return jsonResponse({ error: "Richiesta di allineamento non valida." }, 400);
      }
      return await zonesApply(db, athleteId, discipline, key, zones);
    }
    return jsonResponse({ error: "Azione non valida." }, 400);
  } catch (err) {
    console.error("intervals-sync", err instanceof Error ? err.message : "errore");
    return jsonResponse({ error: "Errore inatteso durante la sincronizzazione." }, 500);
  }
});
