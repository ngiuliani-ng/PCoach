// Client della Edge Function "intervals-sync" (ADR 0017): anteprima della settimana e una
// operazione per seduta. Stesso schema di autenticazione di claude.ts (token di sessione).
import { ref } from "vue";
import { supabase, supabaseUrl, supabaseAnonKey } from "./supabase";
import type { RemoteSnapshot } from "@shared/workouts/sync.ts";
import type { Alignment, IcuDiff } from "@shared/workouts/icuDiff.ts";
import type { IcuSportSettings } from "@shared/workouts/zoneModels.ts";

export type ApplyOp = "create" | "update" | "overwrite" | "recreate" | "delete";

type Response<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

/**
 * Una risposta persa per la rete non dice se il server ha finito: puo' essere ancora al lavoro. L'invio resta suo per
 * questo tempo, abbastanza per una lettura ripetuta tre volte e una scrittura: ripartendo prima si creerebbe un doppione (ADR 0107).
 */
export const SETTLE_MS = 45_000;
const lostAt = new Map<string, number>();
const releases = new Map<string, Promise<void>>();
/** Aspetta che l'operazione senza risposta sia finita. */
async function quiet(sendId: string): Promise<void> {
  const wait = (lostAt.get(sendId) ?? 0) + SETTLE_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lostAt.delete(sendId);
}
/** Da chiamare prima di «Riprova». Alla fine l'atleta e' libero: chi riprova lo riprende con la prima operazione, se ce n'e' una. */
export const settleSend = (sendId: string): Promise<void> => releases.get(sendId) ?? quiet(sendId);

/** `timeoutMs`: solo per le letture, che si possono rifare; un'operazione gia' partita va aspettata. */
async function call<T>(body: Record<string, unknown>, timeoutMs?: number): Promise<Response<T>> {
  const sessionToken = (await supabase?.auth.getSession())?.data.session?.access_token;
  if (!sessionToken) return { ok: false, error: "Sessione non valida: effettua di nuovo l'accesso." };
  const lost = () => { if (typeof body.send_id === "string" && body.action !== "send_done") lostAt.set(body.send_id, Date.now()); };
  try {
    const res = await fetch(supabaseUrl.replace(/\/$/, "") + "/functions/v1/intervals-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + sessionToken, apikey: supabaseAnonKey },
      body: JSON.stringify(body),
      ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {})
    });
    const data = await res.json().catch(() => null);
    // Le risposte del server hanno sempre `error`: senza, la risposta e' di chi sta in mezzo, e l'operazione puo' essere in corso.
    if (!data || (!res.ok && !data.error)) lost();
    if (!res.ok || !data || data.error) {
      return { ok: false, error: (data && data.error) || `Errore della sincronizzazione (${res.status}).`, code: data?.code };
    }
    return { ok: true, data: data as T };
  } catch {
    lost();
    return { ok: false, error: "Impossibile contattare il servizio di sincronizzazione." };
  }
}

export function previewWeek(athleteId: string, weekStart: string) {
  return call<{ remote: RemoteSnapshot; completed: number; alignment?: Alignment }>({ action: "preview", athlete_id: athleteId, week_start: weekStart });
}

/**
 * `sendId` identifica l'invio: tiene fermi gli altri invii dello stesso atleta finche' non finisce (`finishSend`) o non
 * scade (ADR 0090). `code: "busy"` se ne e' in corso un altro.
 */
export function applyOperation(athleteId: string, workoutId: string, op: ApplyOp, expectedRevision: number, sendId: string) {
  return call<{ ok: boolean; outcome?: string; warning?: string | null; error?: string }>({
    action: "apply", athlete_id: athleteId, workout_id: workoutId, op, expected_revision: expectedRevision, send_id: sendId
  });
}

/** Invio finito: libera l'atleta per il prossimo. Se non arriva, il blocco scade da solo. */
export async function finishSend(athleteId: string, sendId: string): Promise<void> {
  const release = async () => { await call<{ ok: boolean }>({ action: "send_done", athlete_id: athleteId, send_id: sendId }); };
  if (!lostAt.has(sendId)) return release();
  releases.set(sendId, quiet(sendId).then(release).finally(() => releases.delete(sendId)));
}

/** Oltre, il controllo delle zone risulta non riuscito e si puo' rifare. */
const ZONES_TIMEOUT_MS = 20_000;

/** Zone dell'atleta su Intervals.icu (sola lettura, ADR 0029). */
export function readZones(athleteId: string) {
  return call<{ settings: IcuSportSettings[] }>({ action: "zones_read", athlete_id: athleteId }, ZONES_TIMEOUT_MS);
}

/** Cresce a ogni scrittura delle impostazioni, anche non riuscita: chi le aveva gia' lette le rilegge (useIcuAlignment.ts). */
export const icuWrites = ref(0);

/**
 * Porta su Intervals.icu i valori indicati, sport per sport (ADR 0096): si scrive cio' che il coach ha letto, e se intanto
 * e' cambiato non si scrive nulla. Il motivo se non e' riuscita, altrimenti null.
 */
export async function writeToIntervals(athleteId: string, diffs: IcuDiff[]): Promise<string | null> {
  for (const discipline of new Set(diffs.map((d) => d.discipline))) {
    const mine = diffs.filter((d) => d.discipline === discipline);
    const res = await call<{ ok: boolean; error?: string }>({
      action: "sport_apply", athlete_id: athleteId, discipline, values: mine.map((d) => d.value),
      seen: Object.fromEntries(mine.map((d) => [d.value, { pcoach: d.pcoach, intervals: d.intervals }]))
    });
    icuWrites.value++;
    if (!res.ok) return res.error;
    if (!res.data.ok) return res.data.error ?? "Intervals.icu non si è aggiornato.";
  }
  return null;
}

/**
 * Crea su Intervals.icu l'attivita' di una seduta segnata come svolta a mano, o la rimuove quando
 * torna non svolta (ADR 0054). `code: "no_key"` se l'atleta non ha la chiave.
 */
export function manualActivity(athleteId: string, workoutId: string, op: "create" | "delete") {
  return call<{ ok: boolean; activity_id?: string; error?: string; code?: string }>({ action: "manual_activity", athlete_id: athleteId, workout_id: workoutId, op });
}

/** Aggiunge l'RPE all'attivita' di una seduta riconosciuta (ADR 0086). `kept`: l'attivita' ne aveva gia' uno, che resta. */
export function addActivityRpe(athleteId: string, workoutId: string, rpe: number) {
  return call<{ ok: boolean; rpe?: number; kept?: boolean }>({ action: "activity_rpe", athlete_id: athleteId, workout_id: workoutId, rpe });
}

/** Porta una gara sul calendario dell'atleta, la aggiorna o la toglie (ADR 0099). `same`: ce n'e' gia' una che puo' essere questa. */
export function applyRace(athleteId: string, raceId: string, sendId?: string) {
  return call<{ ok: boolean; outcome?: string; code?: string; error?: string }>({ action: "race_apply", athlete_id: athleteId, race_id: raceId, ...(sendId ? { send_id: sendId } : {}) });
}

/** Porta un'assenza sul calendario dell'atleta, o la toglie (ADR 0097). Rifarlo non crea doppioni. */
export function applyAbsence(athleteId: string, absenceId: string, sendId?: string) {
  return call<{ ok: boolean; outcome?: string; error?: string }>({ action: "absence_apply", athlete_id: athleteId, absence_id: absenceId, ...(sendId ? { send_id: sendId } : {}) });
}
