// Integrazione con Intervals.icu: sincronizzazione CTL/ATL/TSB da mostrare nella scheda
// atleta. Gli ultimi giorni si rileggono sempre: un'attivita' caricata in ritardo cambia il
// carico dei giorni gia' salvati. Il feedback settimanale legge il carico da se'
// (Edge Function weekly-feedback, ADR 0019).
import { todayISO } from "../constants";
import type { AthleteTrainingProfile } from "../schema/types.generated";
import type { RawActivity } from "@shared/feedback/types.ts";
import { mergeLoadMetrics, RESYNC_DAYS, syncWindowStart } from "@shared/workouts/loadMetrics.ts";

type LoadMetricsEntry = NonNullable<
  NonNullable<AthleteTrainingProfile["training_status"]>["load_metrics_log"]
>[number];

/** `invalid`: chiave rifiutata; `busy`: Intervals.icu risponde con un errore suo; `offline`: la rete manca; `stopped`: l'atleta ha ritirato il consenso; `unread`: non si sa se l'ha ritirato. */
export type IntervalsSyncResult =
  | { ok: true; updatedCount: number; log: LoadMetricsEntry[] }
  | { ok: false; reason: "invalid" | "busy" | "offline" | "stopped" | "unread" };

/** «unread»: non si sa se l'atleta ha ritirato il consenso, quindi non si legge. */
export type ReadAnswer = "yes" | "stopped" | "unread";
let mayRead: (athleteId: string) => Promise<ReadAnswer> = async () => "yes";
/** Chi ha ritirato il consenso non si legge neanche dal browser (ADR 0101): lo dice lo store dell'accesso. */
export const setReadGuard = (guard: typeof mayRead) => { mayRead = guard; };

// Finestra di lettura e unione del log condivise con il controllo periodico del server (ADR 0037).
export { RESYNC_DAYS, syncWindowStart };

export async function refreshFromIntervalsIcu(
  athleteId: string,
  apiKey: string,
  currentLog: LoadMetricsEntry[]
): Promise<IntervalsSyncResult | { ok: true; updatedCount: 0; log: LoadMetricsEntry[]; upToDate: true }> {
  const newest = todayISO();
  const oldest = syncWindowStart(currentLog, newest);
  const allowed = await mayRead(athleteId);
  if (allowed !== "yes") return { ok: false, reason: allowed };

  // Una chiave ha solo caratteri semplici: con altri (i puntini di un testo copiato) non si puo' neanche chiedere.
  if (/[^\x21-\x7e]/.test(apiKey)) return { ok: false, reason: "invalid" };
  try {
    const auth = "Basic " + btoa("API_KEY:" + apiKey);
    const [wellnessRes, activitiesRes] = await Promise.all([
      fetch(`https://intervals.icu/api/v1/athlete/0/wellness?oldest=${oldest}&newest=${newest}`, { headers: { Authorization: auth } }),
      fetch(`https://intervals.icu/api/v1/athlete/0/activities?oldest=${oldest}&newest=${newest}`, { headers: { Authorization: auth } })
    ]);

    // 403 come nel controllo del server: la chiave c'e' ma non apre questo atleta.
    if ([wellnessRes, activitiesRes].some((r) => r.status === 401 || r.status === 403)) return { ok: false, reason: "invalid" };
    if (!wellnessRes.ok || !activitiesRes.ok) return { ok: false, reason: "busy" };

    const wellness: Array<{ id: string; ctl?: number | null; atl?: number | null }> = await wellnessRes.json();
    const activities: Array<{ start_date_local?: string }> = await activitiesRes.json();

    const { log, updatedCount } = mergeLoadMetrics(currentLog, wellness, activities);
    if (!updatedCount) return { ok: true, updatedCount: 0, log: currentLog, upToDate: true };
    return { ok: true, updatedCount, log };
  } catch {
    return { ok: false, reason: "offline" };
  }
}

/** Attivita' svolte fra due date (incluse), per registrare le sedute svolte all'apertura della scheda. */
export async function fetchActivities(athleteId: string, apiKey: string, oldest: string, newest: string): Promise<{ ok: true; activities: RawActivity[] } | { ok: false }> {
  if ((await mayRead(athleteId)) !== "yes") return { ok: false };
  try {
    const res = await fetch(`https://intervals.icu/api/v1/athlete/0/activities?oldest=${oldest}&newest=${newest}`, {
      headers: { Authorization: "Basic " + btoa("API_KEY:" + apiKey) },
      // Il dialogo di generazione aspetta queste attivita' per proporre i minuti: senza risposta usa i feedback.
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) return { ok: false };
    const data = await res.json();
    return Array.isArray(data) ? { ok: true, activities: data as RawActivity[] } : { ok: false };
  } catch {
    return { ok: false };
  }
}
