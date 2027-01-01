// Sincronizzazione automatica con Intervals.icu (§7.4): chiave inserita o modificata, apertura della scheda, «Genera
// piano»; il feedback settimanale legge da sé, lato server. Una lettura alla volta per atleta, con una pausa mentre si
// digita la chiave; non blocca mai l'interfaccia. Espone anche l'esito della chiave, da mostrare accanto al campo.
// Una chiave scritta e non ancora salvata si prova soltanto: il carico letto si salva quando la chiave e' quella della
// scheda salvata, perche' potrebbe essere di un altro atleta (ADR 0095).
import { reactive, ref } from "vue";
import { useAthletesStore } from "../stores/athletes";
import { refreshFromIntervalsIcu } from "../services/intervals";

const DEBOUNCE_MS = 1500;

/** `offline`: la rete manca. `busy`: Intervals.icu risponde con un errore suo, la chiave non c'entra. `stopped`: consenso ritirato. `unread`: non si sa se ritirato. */
export type IntervalsKeyStatus = "valid" | "invalid" | "offline" | "busy" | "stopped" | "unread";

const syncingIds = ref(new Set<string>());
/** Esito di ogni chiave provata, per atleta: cambiata o tolta, non vale piu'. */
const keyStatus = reactive(new Map<string, IntervalsKeyStatus>());
const entry = (athleteId: string, key: string) => `${athleteId} ${key}`;
const inFlight = new Map<string, { key: string; done: Promise<void> }>();
let debounceHandle: ReturnType<typeof setTimeout> | null = null;
/** «Esci»: gli esiti hanno dentro le chiavi provate. */
export function forgetKeys(): void {
  if (debounceHandle) clearTimeout(debounceHandle);
  debounceHandle = null;
  keyStatus.clear();
}

export function useIntervalsSync() {
  const athletes = useAthletesStore();
  const savedKey = (id: string) => athletes.athletes[id]?.integrations?.intervals_icu_api_key?.trim() ?? "";
  /** La chiave che si sta guardando: quella in modifica se la scheda e' aperta. */
  const currentKey = (id: string) => (id === athletes.currentId ? athletes.currentProfile?.integrations?.intervals_icu_api_key?.trim() ?? "" : savedKey(id));

  function isSyncing(athleteId: string | null | undefined): boolean {
    return !!athleteId && syncingIds.value.has(athleteId);
  }

  function statusFor(athleteId: string | null | undefined): IntervalsKeyStatus | undefined {
    return athleteId ? keyStatus.get(entry(athleteId, currentKey(athleteId))) : undefined;
  }
  /** Esito della chiave salvata, che e' quella usata da invio e feedback. */
  function savedStatusFor(athleteId: string | null | undefined): IntervalsKeyStatus | undefined {
    return athleteId ? keyStatus.get(entry(athleteId, savedKey(athleteId))) : undefined;
  }

  async function runSync(athleteId: string, key: string): Promise<void> {
    syncingIds.value.add(athleteId);
    try {
      const result = await refreshFromIntervalsIcu(athleteId, key, athletes.athletes[athleteId]?.training_status?.load_metrics_log || []);
      keyStatus.set(entry(athleteId, key), result.ok ? "valid" : result.reason);
      if (result.ok && !("upToDate" in result) && athletes.currentId === athleteId && savedKey(athleteId) === key) await athletes.syncLoadMetrics(result.log);
    } finally {
      syncingIds.value.delete(athleteId);
    }
  }

  async function syncNow(athleteId: string | null | undefined, apiKey: string | null | undefined): Promise<void> {
    const key = apiKey?.trim();
    if (!athleteId || !key) return;
    const running = inFlight.get(athleteId);
    if (running) {
      await running.done;
      // La stessa chiave e' appena stata provata; una corretta nel frattempo si riprova.
      if (running.key === key) return;
      return syncNow(athleteId, key);
    }
    const done = runSync(athleteId, key).finally(() => inFlight.delete(athleteId));
    inFlight.set(athleteId, { key, done });
    return done;
  }

  function syncDebounced(athleteId: string | null | undefined, apiKey: string | null | undefined): void {
    if (debounceHandle) clearTimeout(debounceHandle);
    debounceHandle = null;
    if (!athleteId || !apiKey?.trim()) return;
    debounceHandle = setTimeout(() => {
      debounceHandle = null;
      void syncNow(athleteId, apiKey);
    }, DEBOUNCE_MS);
  }

  return { isSyncing, statusFor, savedStatusFor, syncNow, syncDebounced };
}
