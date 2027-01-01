// Sincronizzazione delle sedute con il calendario Intervals.icu (ADR 0017) e delle zone (ADR 0029).
// Azioni autenticate con il JWT di sessione del coach (come claude-proxy):
// - preview: legge lo stato remoto della settimana (eventi, eventi spariti) e registra come
//   svolte le sedute abbinate con certezza a un'attivita' (evento abbinato, o stesso giorno e
//   disciplina con una sola coppia). Non scrive nulla su Intervals.icu.
// - apply: esegue UNA operazione su UNA seduta (create, update, overwrite, recreate, delete).
//   Il client invoca apply una seduta alla volta: l'avanzamento e' visibile riga per riga e una
//   pagina chiusa a meta' lascia uno stato coerente.
// - zones_read: legge le zone dell'atleta su Intervals.icu (sport-settings), per confrontarle con la scheda.
// - sport_apply: porta su Intervals.icu i valori di uno sport diversi dalla scheda (soglia, rulli, zone, Sweet Spot), quelli
//   che il coach ha letto e confermato (ADR 0096).
// - manual_activity: crea (o rimuove) l'attivita' di una seduta segnata come svolta a mano, cosi'
//   il carico la conta (ADR 0054).
// - send_done: libera il blocco dell'invio appena finito (ADR 0090). apply lo prende e lo rinnova a ogni seduta.
// - absence_apply, race_apply: portano un'assenza (ADR 0097) o una gara (ADR 0099) sul calendario, o la tolgono.
// - activity_rpe: aggiunge l'RPE all'attivita' di una seduta riconosciuta, se non ce l'ha gia' (ADR 0086).
// Il database e' letto e scritto con il JWT del coach (RLS attiva). La chiave Intervals.icu e'
// letta dalla scheda dell'atleta e non compare mai nei log ne' nelle risposte.
//
// Limite verificato nella specifica OpenAPI: upsert e cancellazione per external_id valgono solo
// per eventi creati dalla stessa applicazione OAuth; con le chiavi API personali PCoach memorizza
// l'id dell'evento e opera per id. external_id resta valorizzato per la riconciliazione.
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { consentStop } from "../_shared/access/withdrawn.ts";
import { absenceHash, type AbsenceRow, absenceToSend, attemptHash, removeAbsence, sendAbsence } from "../_shared/workouts/absenceEvent.ts";
import { type FoundRace, type Race, raceHash, raceId, type RaceRow, raceTasks, removeRace, sendRace, triedHash } from "../_shared/workouts/raceEvent.ts";
import { addDaysISO, isISODate, todayISO } from "../_shared/workouts/calendar.ts";
import { buildIntervalsEvent, externalIdFor, intervalsPayloadHash, remoteEventHash, workoutDocIssue } from "../_shared/workouts/intervals.ts";
import { type IcuCall, icuRequest } from "../_shared/workouts/icuClient.ts";
import { adoptEvents, createManualActivity, activitiesOf, eventPaired, type IcuEvent, leftoverProblem, sendEvent } from "../_shared/workouts/sendOnce.ts";
import { isLeftover } from "../_shared/workouts/sync.ts";
import type { WorkoutContent } from "../_shared/workouts/structure.ts";
import { validateWorkout } from "../_shared/workouts/structure.ts";
import { completionColumns, matchedIn, NO_COMPLETION } from "../_shared/feedback/completion.ts";
import { AROUND_DAYS, readAssigned, SENT_COLUMNS, type SentRow, sentRows, VERSION_COLUMNS, VERSION_EVENTS, type VersionEvent } from "../_shared/feedback/assigned.ts";
import { resolveFeedbackParams } from "../_shared/feedback/params.ts";
import type { PlannedWorkout, RawActivity } from "../_shared/feedback/types.ts";
import { type IcuSportSettings, resolveZoneModels, sportSettingsFor } from "../_shared/workouts/zoneModels.ts";
import type { ZoneDiscipline } from "../_shared/workouts/zones.ts";
import { type Alignment, alignmentOf, blockOf, DIFF_VALUES, type DiffValue, icuDiffs, problemText, sportUpdate, usesZones } from "../_shared/workouts/icuDiff.ts";
import { paceContextOf } from "../_shared/workouts/thresholds.ts";
import { manualActivityPayload } from "../_shared/workouts/manualActivity.ts";
import { isRpe, rpeDecision } from "../_shared/workouts/activityRpe.ts";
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

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

const icu = (apiKey: string, method: string, path: string, body?: unknown) => icuRequest(apiKey, method, path, body);
const icuFor = (apiKey: string): IcuCall => (method, path, body) => icuRequest(apiKey, method, path, body);

// ---------- Tipi delle righe lette dal database ----------
interface WorkoutRow extends WorkoutContent {
  id: string;
  athlete_id: string;
  status: string;
  revision: number;
  needs_review: string | null;
  completed_at: string | null;
  completed_activity_id: string | null;
  activity_choice: { included: string[]; excluded: string[] } | null;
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
const WORKOUT_COLUMNS = "id, athlete_id, status, revision, needs_review, completed_at, completed_activity_id, activity_choice, planned_date, discipline, title, objective, notes_for_athlete, duration_min, structure, primary_target";

async function athleteKey(db: SupabaseClient, athleteId: string): Promise<string | null> {
  const { data } = await db.from("athletes").select("data").eq("id", athleteId).maybeSingle();
  const key = (data as { data?: { integrations?: { intervals_icu_api_key?: string } } } | null)?.data?.integrations?.intervals_icu_api_key;
  return key && key.trim() ? key.trim() : null;
}

/** Zone e soglie della scheda rispetto a quelle dell'atleta su Intervals.icu: dicono quali sedute non partono (ADR 0096). */
async function alignment(db: SupabaseClient, athleteId: string, apiKey: string): Promise<Alignment> {
  const [{ data }, res, models] = await Promise.all([
    db.from("athletes").select("data").eq("id", athleteId).maybeSingle(), icu(apiKey, "GET", "/sport-settings"), savedZoneModels(db)
  ]);
  return alignmentOf((data as { data?: ProfileLike } | null)?.data, res.ok ? pickZones(res.data) : null, models);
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
  if (!apiKey) return jsonResponse({ error: "Questo atleta non ha una chiave Intervals.icu: aggiungila nella scheda." }, 400);
  const weekEnd = addDaysISO(weekStart, 6);
  const today = todayISO(timezone);

  const { data: inWeek, error: e1 } = await db.from("workouts").select("id, status, completed_at").eq("athlete_id", athleteId).gte("planned_date", weekStart).lte("planned_date", weekEnd);
  if (e1) return jsonResponse({ error: "Lettura delle sedute non riuscita." }, 500);
  const ids = (inWeek ?? []).map((w: { id: string }) => w.id);
  // Anche le sedute spostate fuori dalla settimana il cui evento e' ancora qui.
  const { data: movedRows } = await db.from("workout_sync").select("workout_id").gte("synced_date", weekStart).lte("synced_date", weekEnd);
  const { data: movedOwned } = await db.from("workouts").select("id").eq("athlete_id", athleteId).in("id", (movedRows ?? []).map((r: { workout_id: string }) => r.workout_id));
  (movedOwned ?? []).forEach((w: { id: string }) => { if (!ids.includes(w.id)) ids.push(w.id); });

  const { data: syncRows } = ids.length
    ? await db.from("workout_sync").select("workout_id, external_id, remote_event_id, remote_updated, remote_hash, create_uncertain").in("workout_id", ids)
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

  // Creazioni rimaste senza risposta che sul calendario ci sono (ADR 0089). Una annullata o sostituita diventa da rimuovere.
  type UncertainRow = Pick<SyncRowDb, "workout_id" | "remote_event_id" | "create_uncertain"> & { external_id: string };
  for (const { row, event } of adoptEvents((syncRows ?? []) as UncertainRow[], events)) {
    const w = (inWeek ?? []).find((x: { id: string }) => x.id === row.workout_id) as { status: string; completed_at: string | null } | undefined;
    await db.from("workout_sync").update({
      remote_event_id: event.id, remote_updated: event.updated ?? null, remote_hash: remoteEventHash(event), create_uncertain: false,
      synced_date: (event.start_date_local ?? "").slice(0, 10) || null,
      pending_delete: !!w && (w.status === "cancelled" || w.status === "superseded") && !w.completed_at,
    }).eq("workout_id", row.workout_id).eq("provider", "intervals_icu").is("remote_event_id", null);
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
  if (weekStart <= today) {
    const until = weekEnd < today ? weekEnd : today;
    const { data: approved } = await db.from("workouts")
      .select("id, revision, planned_date, slot, discipline, title, objective, duration_min, structure, primary_target, completed_at, completed_activity_id, completion_source, activity_choice, workout_sync(" + SENT_COLUMNS + ")")
      .eq("athlete_id", athleteId).eq("status", "approved").gte("planned_date", addDaysISO(weekStart, -AROUND_DAYS)).lte("planned_date", addDaysISO(weekEnd, AROUND_DAYS));
    type Row = Omit<PlannedWorkout, "remote_event_id"> & { workout_sync?: (SentRow & { provider: string })[] };
    const rows = (approved ?? []) as unknown as Row[];
    // Come le aveva l'atleta: con una modifica non inviata vale la versione che e' sul calendario (ADR 0090).
    const planned = await readAssigned(rows.map(({ workout_sync: _sync, ...w }) => w), sentRows(rows), async (outdated) => {
      const { data, error } = await db.from("workout_events").select(VERSION_COLUMNS).in("workout_id", outdated).in("type", VERSION_EVENTS);
      return error ? null : (data ?? []) as unknown as VersionEvent[];
    }, { start: weekStart, end: until }, today);
    // Anche con tutte le sedute svolte: un'attivita' arrivata dopo puo' essere quella giusta.
    if (planned?.some((w) => w.planned_date >= weekStart && w.planned_date <= until)) {
      const acts = await icu(apiKey, "GET", `/activities?oldest=${weekStart}&newest=${until}`);
      if (acts.ok && Array.isArray(acts.data)) {
        // Durata degli step a distanza dalla soglia dell'atleta, come Intervals.icu (ADR 0030).
        const { data: athlete } = await db.from("athletes").select("data").eq("id", athleteId).maybeSingle();
        const thresholds = (athlete as { data?: { physiological_thresholds?: Parameters<typeof paceContextOf>[0] } } | null)?.data?.physiological_thresholds;
        const pace = paceContextOf(thresholds, resolveZoneModels(zoneModels));
        const { completions, corrections } = matchedIn(planned, acts.data as RawActivity[], { start: weekStart, end: until }, today, resolveFeedbackParams(feedbackParams), pace);
        for (const c of completions) {
          const { data: upd } = await db.from("workouts").update(completionColumns(c)).eq("id", c.workout_id).is("completed_at", null).select("id");
          completed += upd?.length ?? 0;
        }
        for (const c of corrections) {
          await db.from("workouts").update(c.completion ? completionColumns(c.completion) : NO_COMPLETION)
            .eq("id", c.workout_id).eq("completion_source", "intervals").eq("completed_activity_id", c.from).is("activity_choice->included->0", null);
        }
      }
    }
  }

  // Sedute gia' svolte o passate con l'evento in un giorno che deve venire (ADR 0090): si propone di toglierlo solo se non
  // e' abbinato a un'attivita'. Si rileggono, perche' possono essere state riconosciute qui sopra.
  const paired = new Map<number, boolean | null>();
  const { data: approvedRows } = ids.length
    ? await db.from("workouts").select("id, status, planned_date, completed_at, completed_activity_id, activity_choice").in("id", ids).eq("status", "approved")
    : { data: [] };
  const eventOf = new Map((syncRows ?? []).map((r: { workout_id: string; remote_event_id: number | null }) => [r.workout_id, r.remote_event_id]));
  for (const w of (approvedRows ?? []) as (Pick<WorkoutRow, "id" | "planned_date" | "completed_at" | "completed_activity_id" | "activity_choice"> & { status: "approved" })[]) {
    const ev = known.get(eventOf.get(w.id) ?? -1);
    if (!ev || !isLeftover(w, (ev.start_date_local ?? "").slice(0, 10), today)) continue;
    paired.set(ev.id, await eventPaired(icuFor(apiKey), ev.id, activitiesOf(w), today));
  }

  return jsonResponse({
    remote: {
      events: [...known.values()].map((e) => ({
        id: e.id, updated: e.updated ?? null, hash: remoteEventHash(e), date: (e.start_date_local ?? "").slice(0, 10) || null,
        ...(paired.has(e.id) ? { paired: paired.get(e.id) } : {}),
      })),
      missingIds,
    },
    completed,
    alignment: await alignment(db, athleteId, apiKey),
  });
}

// ---------- apply ----------
type ApplyOp = "create" | "update" | "overwrite" | "recreate" | "delete";

/** Durata del blocco: piu' dei 150 secondi dopo i quali la funzione viene chiusa, cosi' due scritture non si sovrappongono mai. */
const LOCK_SECONDS = 180;

/**
 * Un invio alla volta per atleta (ADR 0090). `sendId` identifica l'invio di una finestra e il blocco si rinnova a ogni
 * seduta; senza (un'app aperta da prima dell'aggiornamento) vale per la singola operazione.
 */
async function locked(db: SupabaseClient, athleteId: string, sendId: string | null, run: () => Promise<Response>): Promise<Response> {
  const holder = sendId ?? crypto.randomUUID();
  const { data, error } = await db.rpc("take_send_lock", { p_athlete: athleteId, p_holder: holder, p_seconds: LOCK_SECONDS });
  if (error) return jsonResponse({ error: "Non riesco a controllare se c'è un altro invio in corso: riprova." }, 500);
  if (data !== true) return jsonResponse({ error: "Un altro invio per questo atleta è in corso, forse in un'altra finestra: aspetta che finisca, poi riprova.", code: "busy" }, 409);
  try {
    return await run();
  } finally {
    if (!sendId) await releaseLock(db, athleteId, holder);
  }
}
async function releaseLock(db: SupabaseClient, athleteId: string, holder: string) {
  await db.from("send_locks").delete().eq("athlete_id", athleteId).eq("holder", holder);
}

async function apply(db: SupabaseClient, athleteId: string, workoutId: string, op: ApplyOp, expectedRevision: number, timezone: string) {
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
    const closed = workout.status === "cancelled" || workout.status === "superseded";
    if (row?.remote_event_id == null || workout.status === "draft" || (closed && !row.pending_delete)) {
      return jsonResponse({ error: "Questa seduta non è da rimuovere da Intervals.icu." }, 400);
    }
    if (closed && workout.completed_at) return jsonResponse({ error: "Una seduta svolta non si rimuove da Intervals.icu." }, 400);
    if (!closed) {
      // Gia' svolta o passata, con l'evento in un giorno che deve venire (ADR 0090): si toglie solo se e' ancora cosi'.
      const problem = await leftoverProblem(icuFor(apiKey), { ...workout, status: "approved" }, row.remote_event_id, todayISO(timezone));
      if (problem) return jsonResponse({ ok: false, error: problem.error, ...(problem.changed ? { code: "changed" } : {}) });
    }
    const res = await icu(apiKey, "DELETE", `/events/${row.remote_event_id}`);
    if (!res.ok && res.status !== 404) {
      await saveRow({ last_error: res.error });
      await logEvent(db, workout, "sync_failed", `Rimozione da Intervals.icu non riuscita: ${res.error}`);
      return jsonResponse({ ok: false, error: res.error });
    }
    // Senza la versione inviata: se poi un nuovo invio non riesce, l'atleta non ce l'ha (ADR 0090).
    await saveRow({ state: "removed", pending_delete: false, remote_event_id: null, synced_revision: 0, synced_date: null, last_error: null });
    await logEvent(db, workout, "remote_deleted", "Rimossa da Intervals.icu");
    return jsonResponse({ ok: true, outcome: "deleted" });
  }

  if (workout.status !== "approved") return jsonResponse({ error: "Solo le sedute approvate si inviano a Intervals.icu." }, 400);
  // Svolta dopo l'anteprima: il suo evento non si tocca piu'.
  if (workout.completed_at) return jsonResponse({ ok: false, code: "changed", error: "Nel frattempo risulta svolta: rileggi la settimana." });
  // Un giorno passato non si invia piu': la seduta risulterebbe saltata senza che l'atleta l'abbia avuta (ADR 0090).
  if (workout.planned_date < todayISO(timezone)) return jsonResponse({ ok: false, code: "changed", error: "Il suo giorno è passato: non si invia più." });
  if (workout.needs_review) return jsonResponse({ error: workout.needs_review }, 400);
  const errors = validateWorkout(workout);
  if (Object.keys(errors).length) return jsonResponse({ error: Object.values(errors)[0] }, 400);
  const blocked = blockOf(workout, usesZones(workout) ? await alignment(db, athleteId, apiKey) : null);
  if (blocked) return jsonResponse({ ok: false, error: blocked });
  const payload = buildIntervalsEvent(workoutId, workout);

  // Una creazione non si ripete alla cieca e un aggiornamento rilegge l'evento prima di scriverlo (sendOnce.ts, ADR 0089).
  const res = await sendEvent(icuFor(apiKey), {
    payload,
    targetId: op === "recreate" ? null : row?.remote_event_id ?? null,
    uncertainBefore: row?.create_uncertain ?? false,
    sent: op === "update" && row ? { remote_updated: row.remote_updated, remote_hash: row.remote_hash } : null,
    beforeCreate: () => saveRow({ create_uncertain: true }),
  });

  if (!res.ok) {
    // Cambiata dall'atleta: non e' un invio fallito, decide il coach alla prossima anteprima.
    if (res.reason === "changed") return jsonResponse({ ok: false, code: "changed", error: res.error });
    const missing = res.reason === "missing";
    await saveRow({
      state: "error",
      last_error: missing ? "L'evento non esiste più su Intervals.icu." : res.error,
      create_uncertain: res.reason === "uncertain",
      ...(missing ? { remote_event_id: null } : {}),
    });
    await logEvent(db, workout, "sync_failed", `Invio a Intervals.icu non riuscito: ${missing ? "evento non trovato" : res.error}`);
    return jsonResponse({ ok: false, error: res.error });
  }

  const ev = res.event;
  // Verifica di ritorno: Intervals.icu restituisce la struttura che ha letto dal testo (ADR 0032).
  const warning = workoutDocIssue(workout, ev?.workout_doc?.steps);
  await saveRow({
    remote_event_id: res.id, synced_revision: workout.revision, synced_date: workout.planned_date,
    // Senza l'ora dell'atleta: altrimenti la seduta risulterebbe sempre da aggiornare.
    synced_hash: intervalsPayloadHash(payload),
    remote_updated: ev?.updated ?? null, remote_hash: ev?.name === undefined ? null : remoteEventHash(ev), state: "synced", pending_delete: false, create_uncertain: false,
    last_error: null, last_warning: warning, synced_at: now,
  });
  const verb = res.created ? "Inviata a Intervals.icu" : op === "overwrite" ? "Versione di Intervals.icu sovrascritta" : "Aggiornata su Intervals.icu";
  await logEvent(db, workout, "synced", `${verb} (revisione ${workout.revision})${warning ? ". " + warning : ""}`);
  return jsonResponse({ ok: true, outcome: res.created ? "created" : "updated", warning });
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
    .select(`${WORKOUT_COLUMNS}, completion_source, activity_rpe, workout_sync(provider, remote_event_id)`)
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

  // Una volta sola: se una risposta si e' persa si ritrova l'attivita', non se ne crea un'altra (ADR 0089).
  const made = await createManualActivity(icuFor(apiKey), payload);
  if (!made.ok) {
    await logEvent(db, workout, "manual_activity", `Registrazione su Intervals.icu non riuscita: ${made.error}`);
    return jsonResponse({ ok: false, error: made.error });
  }
  if (made.item?.id == null) return jsonResponse({ ok: false, error: "Intervals.icu non ha restituito l'attività creata." });
  const activityId = String(made.item.id);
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
  const { data } = await db.from("workouts").select(`${WORKOUT_COLUMNS}, completion_source`)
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
  await db.from("athlete_checks").upsert(athleteCheck(athleteId, profile, true, sports, res.ok ? null : res.status ?? null, new Date(), await savedZoneModels(db)));
  if (!res.ok) return jsonResponse({ error: res.status === 401 || res.status === 403 ? "Chiave Intervals.icu non valida." : res.error }, 502);
  return jsonResponse({ settings: sports });
}

/**
 * Porta su Intervals.icu i valori indicati di uno sport, in una scrittura sola (ADR 0096). `seen` e' cio' che il coach ha
 * letto prima di confermare: se intanto uno dei due lati e' cambiato non si scrive nulla.
 */
async function sportApply(db: SupabaseClient, athleteId: string, discipline: ZoneDiscipline, values: DiffValue[], seen: Record<string, { pcoach?: unknown; intervals?: unknown } | undefined>) {
  const { data } = await db.from("athletes").select("data").eq("id", athleteId).maybeSingle();
  const profile = (data as { data?: ProfileLike & { integrations?: { intervals_icu_api_key?: string } } } | null)?.data;
  const apiKey = profile?.integrations?.intervals_icu_api_key?.trim();
  if (!apiKey) return jsonResponse({ error: "Questo atleta non ha una chiave Intervals.icu." }, 400);
  const models = await savedZoneModels(db);
  const list = await icu(apiKey, "GET", "/sport-settings");
  if (!list.ok) return jsonResponse({ error: list.error }, 502);
  const sports = pickZones(list.data);
  const sport = sportSettingsFor(sports, discipline);
  if (!sport) return jsonResponse({ error: "Su Intervals.icu non ci sono impostazioni per questo sport." }, 400);

  const different = (from: IcuSportSettings[]) => icuDiffs(profile, from, models).filter((d) => d.discipline === discipline && d.pcoach !== null);
  // Un valore gia' uguale non si riscrive.
  const todo = different(sports).filter((d) => values.includes(d.value));
  if (todo.some((d) => seen[d.value] && (seen[d.value]!.pcoach !== d.pcoach || seen[d.value]!.intervals !== d.intervals))) {
    return jsonResponse({ ok: false, code: "changed", error: "Nel frattempo un valore è cambiato: ricontrolla." });
  }
  if (!todo.length) return jsonResponse({ ok: true, settings: sport });
  const update = sportUpdate(profile, discipline, todo.map((d) => d.value), sport, models);
  if (!update.ok) return jsonResponse({ error: update.error }, 400);
  const res = await icu(apiKey, "PUT", `/sport-settings/${sport.id}?recalcHrZones=false`, update.body);
  if (!res.ok) {
    const error = res.status === 401 || res.status === 403 ? "La chiave non può cambiare le impostazioni di Intervals.icu." : res.uncertain ? "Non si sa se Intervals.icu è cambiato: ricontrolla." : res.error;
    return jsonResponse({ ok: false, error, ...(res.uncertain ? { code: "uncertain" } : {}) });
  }
  // Verifica: Intervals.icu restituisce le impostazioni salvate. Con altre zone contano anche i loro limiti.
  const wrote = new Set(todo.flatMap((d) => (d.value === "zones" ? ["zones", "bounds"] : [d.value])));
  const saved = pickZones([res.data]);
  // «Da fare» legge il controllo salvato: senza questo direbbe ancora «diverso» fino al prossimo giro.
  if (saved[0]) await db.from("athlete_checks").upsert(athleteCheck(athleteId, profile, true, sports.map((s) => (s.id === sport.id ? saved[0] : s)), null, new Date(), models));
  const left = different(saved).filter((d) => wrote.has(d.value));
  if (left.length) return jsonResponse({ ok: false, error: `Intervals.icu non ha salvato tutto: ${left.map(problemText).join("; ")}.` });
  return jsonResponse({ ok: true, settings: saved[0] });
}

/**
 * Porta un'assenza sul calendario, o la toglie (ADR 0097). Si rilegge la riga: vale cio' che c'e' nel database, non cio' che
 * la pagina crede. Se non riesce l'assenza resta valida in PCoach, e si riprova.
 */
async function absenceApply(db: SupabaseClient, athleteId: string, absenceId: string, timezone: string) {
  const { data } = await db.from("athlete_absences").select("*").eq("id", absenceId).eq("athlete_id", athleteId).maybeSingle();
  if (!data) return jsonResponse({ ok: true, outcome: "none" });
  const row = data as AbsenceRow;
  if (!absenceToSend(row, todayISO(timezone))) return jsonResponse({ ok: true, outcome: "none" });
  const apiKey = await athleteKey(db, athleteId);
  if (!apiKey) return jsonResponse({ error: "Questo atleta non ha una chiave Intervals.icu." }, 400);
  const save = (patch: Partial<AbsenceRow>) => db.from("athlete_absences").update(patch).eq("id", absenceId);

  if (row.pending_delete) {
    const gone = await removeAbsence(icuFor(apiKey), row);
    if (!gone.ok) {
      await save({ last_error: gone.error });
      return jsonResponse({ ok: false, error: gone.error });
    }
    await db.from("athlete_absences").delete().eq("id", absenceId);
    return jsonResponse({ ok: true, outcome: "deleted" });
  }
  // Prima di creare si segna che l'esito non si sa: se ci si interrompe, al prossimo tentativo si cerca meglio.
  // Tolta nel frattempo da un'altra finestra: non si crea niente. Da qui in poi chi la toglie la trova segnata, e toglie anche l'evento.
  if (row.remote_event_id == null) {
    const { data: marked, error } = await save({ sync_state: "error", last_error: "Non si sa se è arrivata: riprova.", remote_hash: attemptHash(row) }).select("id");
    if (error) return jsonResponse({ ok: false, error: "Non riesco a salvare lo stato dell'assenza: riprova." });
    if (!marked?.length) return jsonResponse({ ok: true, outcome: "none" });
  }
  const sent = await sendAbsence(icuFor(apiKey), row);
  if (!sent.ok) {
    await save({ sync_state: "error", last_error: sent.error, ...(sent.missing ? { remote_event_id: null, remote_hash: null, adopted: false } : sent.id != null ? { remote_event_id: sent.id } : {}) });
    return jsonResponse({ ok: false, error: sent.error });
  }
  if (sent.id == null) {
    await save({ remote_hash: null, sync_state: null, last_error: null });
    return jsonResponse({ ok: true, outcome: "none" });
  }
  await save({ remote_event_id: sent.id, remote_hash: absenceHash(row), sync_state: "synced", last_error: null });
  return jsonResponse({ ok: true, outcome: row.remote_event_id == null ? "created" : "updated" });
}

/**
 * Porta una gara sul calendario, la aggiorna o la toglie (ADR 0099). Vale la scheda salvata, non cio' che la pagina crede.
 * Se l'atleta ne ha gia' scritta una che puo' essere la stessa, o l'ha spostata, non si scrive niente: decide il coach.
 */
async function raceApply(db: SupabaseClient, athleteId: string, id: string, timezone: string) {
  const today = todayISO(timezone);
  const [{ data: athlete, error: e1 }, { data: list, error: e2 }, { data: check }] = await Promise.all([
    db.from("athletes").select("data").eq("id", athleteId).maybeSingle(), db.from("race_events").select("*").eq("athlete_id", athleteId),
    db.from("athlete_checks").select("races_found, races_ignored").eq("athlete_id", athleteId).maybeSingle()
  ]);
  if (e1 || e2 || !athlete) return jsonResponse({ error: "Lettura delle gare non riuscita." }, 500);
  const races = (athlete as { data?: { goals?: { target_events?: Race[] } } }).data?.goals?.target_events ?? [];
  const rows = (list ?? []) as RaceRow[];
  const task = raceTasks(races, rows, today).find((t) => t.id === id);
  if (!task) return jsonResponse({ ok: true, outcome: "none" });
  const apiKey = await athleteKey(db, athleteId);
  if (!apiKey) return jsonResponse({ error: "Questo atleta non ha una chiave Intervals.icu." }, 400);
  const row = rows.find((r) => r.race_id === id) ?? null;
  const save = (patch: Partial<RaceRow>) => db.from("race_events").update(patch).eq("athlete_id", athleteId).eq("race_id", id);

  if (task.op === "delete") {
    const gone = await removeRace(icuFor(apiKey), row!);
    if (!gone.ok) {
      await save({ last_error: gone.error });
      return jsonResponse({ ok: false, error: gone.error });
    }
    await db.from("race_events").delete().eq("athlete_id", athleteId).eq("race_id", id);
    return jsonResponse({ ok: true, outcome: "deleted" });
  }
  const race = races.find((r) => raceId(r) === id)!;
  const fresh = row?.remote_event_id == null;
  /** Anche di una gara mai tentata: la riga nasce qui. Cio' che non si dice resta com'era. */
  const write = async (patch: Partial<RaceRow>) => !(await db.from("race_events").upsert({ athlete_id: athleteId, race_id: id, name: row?.name ?? task.name, race_date: row?.race_date ?? race.date, ...patch }, { onConflict: "athlete_id,race_id" })).error;
  const { races_ignored: ignored = [], races_found = [] } = (check ?? {}) as { races_found?: FoundRace[]; races_ignored?: number[] };
  let tried = false;
  const sent = await sendRace(icuFor(apiKey), race, row, races, rows, today, {
    ignored, seenDay: races_found.find((f) => f.id === race.intervals_event_id)?.date ?? null,
    // Solo adesso l'esito puo' restare sconosciuto: se ci si interrompe, al prossimo tentativo si cerca in tutti i giorni provati.
    beforeCreate: async () => (tried = await write({ name: task.name, race_date: race.date!, remote_event_id: null, remote_hash: triedHash(row, race.date!), sync_state: "error", last_error: "Non si sa se è arrivata: riprova.", adopted: false }))
  });
  if (!sent.ok) {
    if (sent.ask) {
      // Non e' partito niente: cio' che c'e' sul calendario si vede nella Scheda, e li' si decide.
      if (row?.last_error) await write({ last_error: null });
      await db.from("athlete_checks").update({ races_found: [...races_found.filter((f) => f.id !== sent.ask!.id), sent.ask] }).eq("athlete_id", athleteId);
      return jsonResponse({ ok: false, code: "ask", error: sent.error });
    }
    const known = { remote_event_id: null, remote_hash: null, sync_state: null, adopted: false };
    await write({ last_error: sent.error, ...(sent.missing || (tried && !sent.uncertain) ? known : !fresh ? { sync_state: "error" as const } : {}) });
    return jsonResponse({ ok: false, error: sent.error });
  }
  const adopted = fresh ? sent.id === race.intervals_event_id : row!.adopted;
  await write({ name: task.name, race_date: sent.date, remote_event_id: sent.id, remote_hash: raceHash(race, adopted), sync_state: "synced", last_error: null, adopted });
  return jsonResponse({ ok: true, outcome: task.op === "create" ? "created" : "updated" });
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const sendIdOf = (body: Record<string, unknown>) => (typeof body.send_id === "string" && UUID.test(body.send_id) ? body.send_id : null);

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
  // La sola anon key non basta: serve una sessione, e deve essere quella del coach.
  const { data: userData, error: userError } = await db.auth.getUser(jwt);
  if (userError || !userData.user) return jsonResponse({ error: "Non autenticato." }, 401);
  // Solo il coach legge app_settings (RLS): un atleta che entra in PCoach non ottiene la riga (ADR 0101).
  const { data: own } = await db.from("app_settings").select("id").eq("id", 1).maybeSingle();
  if (!own) return jsonResponse({ error: "Non autorizzato." }, 403);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Corpo della richiesta non è JSON valido." }, 400);
  }
  const athleteId = typeof body.athlete_id === "string" ? body.athlete_id : "";
  if (!athleteId) return jsonResponse({ error: "Atleta mancante." }, 400);

  try {
    const stop = body.action === "send_done" ? null : await consentStop(db, athleteId);
    if (stop) return jsonResponse({ error: stop.error, code: stop.code }, stop.status);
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
      const { workout_id: workoutId, expected_revision: revision } = body as { workout_id: string; expected_revision: number };
      const { data: settings } = await db.from("app_settings").select("weekly_feedback_timezone").eq("id", 1).maybeSingle();
      const timezone = (settings as { weekly_feedback_timezone?: string } | null)?.weekly_feedback_timezone || "Europe/Rome";
      return await locked(db, athleteId, sendIdOf(body), () => apply(db, athleteId, workoutId, op, revision, timezone));
    }
    if (body.action === "absence_apply") {
      if (typeof body.absence_id !== "string" || !UUID.test(body.absence_id)) return jsonResponse({ error: "Assenza mancante." }, 400);
      const absenceId = body.absence_id;
      const { data: settings } = await db.from("app_settings").select("weekly_feedback_timezone").eq("id", 1).maybeSingle();
      const timezone = (settings as { weekly_feedback_timezone?: string } | null)?.weekly_feedback_timezone || "Europe/Rome";
      return await locked(db, athleteId, sendIdOf(body), () => absenceApply(db, athleteId, absenceId, timezone));
    }
    if (body.action === "race_apply") {
      if (typeof body.race_id !== "string" || !body.race_id || body.race_id.length > 80) return jsonResponse({ error: "Gara mancante." }, 400);
      const id = body.race_id;
      const { data: settings } = await db.from("app_settings").select("weekly_feedback_timezone").eq("id", 1).maybeSingle();
      const timezone = (settings as { weekly_feedback_timezone?: string } | null)?.weekly_feedback_timezone || "Europe/Rome";
      return await locked(db, athleteId, sendIdOf(body), () => raceApply(db, athleteId, id, timezone));
    }
    if (body.action === "send_done") {
      const sendId = sendIdOf(body);
      if (sendId) await releaseLock(db, athleteId, sendId);
      return jsonResponse({ ok: true });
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
    if (body.action === "sport_apply") {
      const discipline = body.discipline as ZoneDiscipline;
      const values = Array.isArray(body.values) ? body.values as DiffValue[] : [];
      if (!["running", "cycling", "swimming"].includes(discipline) || !values.length || values.some((v) => !DIFF_VALUES.includes(v))) {
        return jsonResponse({ error: "Richiesta di allineamento non valida." }, 400);
      }
      return await sportApply(db, athleteId, discipline, values, (body.seen && typeof body.seen === "object" ? body.seen : {}) as Parameters<typeof sportApply>[4]);
    }
    return jsonResponse({ error: "Azione non valida." }, 400);
  } catch (err) {
    console.error("intervals-sync", err instanceof Error ? err.message : "errore");
    return jsonResponse({ error: "Errore inatteso durante la sincronizzazione." }, 500);
  }
});
