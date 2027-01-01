// Zone e soglie dell'atleta aperto rispetto a Intervals.icu (ADR 0096): si leggono all'apertura della scheda e a ogni
// correzione, e per ogni sport danno le differenze con quante sedute le usano. «Quale vale?» (WhichValue.vue) le risolve tutte
// insieme: cio' che si prende entra nella scheda, il resto si scrive su Intervals.icu.
import { computed, onScopeDispose, ref, watch } from "vue";
import { icuDiffs, usesDiff, type DiffValue, type IcuDiff } from "@shared/workouts/icuDiff.ts";
import { currentThresholds, entryOf, formatPace, heartOf, indoorPctOf, type LogEntry } from "@shared/workouts/thresholds.ts";
import type { IcuSportSettings } from "@shared/workouts/zoneModels.ts";
import type { ZoneCount, ZoneDiscipline } from "@shared/workouts/zones.ts";
import { MAIN_THRESHOLD } from "../domain/profileErrors";
import { stableText } from "../domain/stableText";
import { isZoneChangeReason } from "../domain/zoneChange";
import { icuWrites, readZones, writeToIntervals } from "../services/intervalsSync";
import { useAthletesStore } from "../stores/athletes";
import { useSettingsStore } from "../stores/settings";
import { useTodoStore } from "../stores/todo";
import { useWorkoutsStore } from "../stores/workouts";
import { confirmDialog } from "./useConfirmDialog";
import { showResultToast, showToast } from "./useToast";
import { useToday } from "./useToday";
import { alongside, useZoneChange } from "./useZoneChange";

/** Una differenza, con quante sedute da oggi in poi usano quel valore. */
export interface ComparedValue { d: IcuDiff; used: number }
export interface SportCompare {
  sport: ZoneDiscipline;
  /** Da scegliere: PCoach e Intervals.icu dicono due cose diverse. */
  rows: ComparedValue[];
  /** Ci sono solo da una parte: un valore che manca nella scheda, l'FTP sui rulli che manca su Intervals.icu. */
  oneSided: IcuDiff[];
  /** Zone cambiate da 5 a 7, o viceversa: su Intervals.icu cambiano con il primo invio di una seduta verificata. */
  waiting: boolean;
  /** Data dell'ultima rilevazione della soglia in PCoach: una presa da Intervals.icu con una data prima non varrebbe. */
  since: string;
  /** Lo stesso, per la FC di soglia. */
  sinceHr: string;
  /** Quante zone ha questo sport nella scheda. */
  zones: ZoneCount;
}
/** Il numero di zone, di potenza, passo o frequenza: nella scheda e' uno. */
const isZones = (d: IcuDiff) => d.value === "zones" || d.value === "hr_zones";

const ACCEPTED = "pcoach-differenze-accettate";
function readAccepted(): string[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(ACCEPTED) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; }
}
const accepted = ref(readAccepted());
/** «Aggiorna anche Intervals.icu», salvando una soglia o un numero di zone. Acceso, finche' il coach non lo spegne per quel salvataggio. */
export const alsoIntervals = ref(true);

export function useIcuAlignment() {
  const athletes = useAthletesStore();
  const settings = useSettingsStore();
  const workouts = useWorkoutsStore();
  const todo = useTodoStore();
  const zoneChange = useZoneChange();
  const today = useToday();

  const icu = ref<IcuSportSettings[] | null>(null);
  const checking = ref(false);
  /** Zone e soglie non lette. */
  const unread = ref(false);
  const busy = ref(false);
  let request = 0;

  const saved = computed(() => (athletes.currentId ? athletes.athletes[athletes.currentId] : null));
  const apiKey = computed(() => saved.value?.integrations?.intervals_icu_api_key?.trim() ?? "");

  async function load() {
    const id = athletes.currentId;
    const mine = ++request;
    icu.value = null;
    checking.value = false;
    unread.value = false;
    if (!id || !apiKey.value) return;
    checking.value = true;
    const res = await readZones(id);
    if (mine !== request) return;
    checking.value = false;
    // Una lettura non riuscita non aggiunge anomalie, ma si vede: la chiave non valida ha la sua.
    if (res.ok) icu.value = res.data.settings;
    else unread.value = true;
    // Il server ha appena rifatto il controllo salvato: «Da fare» lo rilegge.
    void todo.refresh();
  }
  watch([() => athletes.currentId, apiKey], load, { immediate: true });
  // Soglie o zone corrette nella scheda: il controllo si rifa' subito, senza aspettare quello ogni 30 minuti.
  // Il database rimette le chiavi nel suo ordine: si confrontano ordinate, o una rilettura sembrerebbe una correzione.
  watch(() => [athletes.currentId, stableText(saved.value?.physiological_thresholds)], ([id, now], [before, old]) => {
    if (id && id === before && now !== old && !busy.value) void load();
  });

  // Il riepilogo dell'invio puo' aver aggiornato Intervals.icu: i valori letti prima non valgono piu'.
  watch(icuWrites, () => { if (!busy.value) void load(); });

  const diffs = computed<IcuDiff[]>(() => (icu.value && saved.value ? icuDiffs(saved.value, icu.value, settings.savedZoneModels) : []));
  const ahead = computed(() => workouts.workouts.filter((w) => w.athlete_id === athletes.currentId && w.planned_date >= today.value && !w.completed_at && (w.status === "draft" || w.status === "approved")));
  const mark = (d: IcuDiff) => [athletes.currentId, d.discipline, d.value, d.pcoach, d.intervals].join("|");

  const compares = computed<SportCompare[]>(() => (["running", "cycling", "swimming"] as const).map((sport) => {
    const mine = diffs.value.filter((d) => d.discipline === sport);
    // Le zone di frequenza contano solo se qualcuno le usa: a chi va a passo non si dice niente.
    const waiting = mine.some((d) => isZones(d) && (!d.aside || ahead.value.some((w) => usesDiff(w, d)))) && ahead.value.some((w) => w.discipline === sport && isZoneChangeReason(w.needs_review));
    const two = mine.filter((d) => d.pcoach !== null && !(d.value === "indoor" && d.intervals === null) && !(waiting && isZones(d)));
    const since = (key: string) => String(entryOf(saved.value?.physiological_thresholds?.[sport]?.thresholds_log as LogEntry[] | undefined, key)?.date ?? "");
    return {
      sport, waiting, since: since(MAIN_THRESHOLD[sport]), sinceHr: since("lthr_bpm"), zones: (sport === "swimming" ? 7 : Number.parseInt(saved.value?.physiological_thresholds?.[sport]?.zone_system ?? "7")) as ZoneCount, oneSided: mine.filter((d) => d.pcoach === null || (d.value === "indoor" && d.intervals === null)),
      rows: two.map((d) => ({ d, used: ahead.value.filter((w) => usesDiff(w, d)).length }))
        // I battiti di uno sport che non va a frequenza si dicono solo se una seduta li usa (ADR 0105).
        .filter((r) => r.used || !(r.d.aside || accepted.value.includes(mark(r.d))))
    };
  }).filter((c) => c.rows.length || c.oneSided.length || c.waiting));

  /** «Va bene cosi'»: nessuna seduta la usa, e su questo dispositivo non si mostra piu'. Torna se un valore cambia o una seduta la usa. */
  function accept(c: SportCompare) {
    accepted.value = [...accepted.value, ...c.rows.filter((r) => !r.used).map((r) => mark(r.d))].slice(-200);
    try { localStorage.setItem(ACCEPTED, JSON.stringify(accepted.value)); } catch { /* vale finche' la pagina resta aperta */ }
  }

  /** Mette nella scheda i valori presi da Intervals.icu. */
  function take(sport: ZoneDiscipline, list: IcuDiff[], date: string) {
    const all = (athletes.currentProfile!.physiological_thresholds ??= {}) as Record<string, { zone_system?: string; indoor_pct?: number; thresholds_log?: Record<string, unknown>[] }>;
    const mine = (all[sport] ??= {});
    const threshold = list.find((d) => d.value === "threshold");
    const heart = list.find((d) => d.value === "lthr");
    if (threshold || heart) (mine.thresholds_log ??= []).push({
      date, source: "intervals_icu_sync", note: "", ...(threshold ? { [MAIN_THRESHOLD[sport]]: sport === "cycling" ? threshold.take : formatPace(threshold.take!) } : {}), ...(heart ? { lthr_bpm: heart.take } : {})
    });
    const zones = list.find(isZones);
    if (zones) mine.zone_system = `${zones.take}-zone`;
    const indoor = list.find((d) => d.value === "indoor");
    const ftp = currentThresholds(athletes.currentProfile!.physiological_thresholds).cyclingFtp;
    if (indoor && ftp) mine.indoor_pct = Math.max(0, Math.round((1 - indoor.take! / ftp) * 1000) / 10);
  }

  /**
   * Chiude le differenze indicate: quelle in `taken` prendono il valore di Intervals.icu, le altre vi scrivono quello di
   * PCoach. Prima la scheda, poi Intervals.icu: se il secondo passo non riesce, il confronto resta aperto.
   */
  async function resolve(list: IcuDiff[], taken: DiffValue[], date: string): Promise<boolean> {
    const id = athletes.currentId;
    const sport = list[0]?.discipline;
    if (!id || !sport || busy.value) return false;
    if (athletes.isDirty) {
      showToast("Salva o annulla prima le modifiche della scheda.", "error");
      return false;
    }
    const mine = list.filter((d) => taken.includes(d.value) && d.take !== null);
    const write = new Set(list.filter((d) => !mine.includes(d) && d.pcoach !== null).map((d) => d.value));
    const zones = mine.find(isZones);
    if (zones && sport !== "swimming") {
      // Senza le sedute l'avviso direbbe che non ce n'e' nessuna da verificare.
      if (!workouts.isLoadedFor(id)) {
        busy.value = true;
        try { await workouts.load(id); } finally { busy.value = false; }
        if (athletes.currentId !== id) return false;
        if (athletes.isDirty) {
          showToast("Salva o annulla prima le modifiche della scheda.", "error");
          return false;
        }
      }
      if (!workouts.isLoadedFor(id)) {
        showToast("Adesso non riesco a leggere le sedute, e cambiando le zone alcune vanno ricontrollate. Riprova.", "error");
        return false;
      }
      // Con un piano in corso le sedute da svolgere tornano da verificare: l'avviso e' nella conferma.
      const change = { discipline: sport, from: Number.parseInt(zones.pcoach!) as 5 | 7, to: zones.take as 5 | 7 };
      const warning = zoneChange.warningFor([change]);
      if (warning && !(await confirmDialog(warning, { confirmLabel: `Usa ${zones.take} zone in PCoach` }))) return false;
      if (athletes.currentId !== id) return false;
    }
    // Durante il salvataggio il coach puo' aprire un altro atleta: si lavora su questo fino in fondo.
    const read = icu.value;
    busy.value = true;
    let marked = "";
    try {
      if (mine.length) {
        // L'FTP sui rulli era uguale: segue quello nuovo anche su Intervals.icu. Senza un FTP di prima non si e' confrontato.
        if (sport === "cycling" && mine.some((d) => d.value === "threshold" && d.pcoach !== null) && !diffs.value.some((d) => d.value === "indoor")) write.add("indoor");
        take(sport, mine, date);
        const out = await zoneChange.saveProfile(true);
        if (!out.ok) { showResultToast(out); return false; }
        if (!write.size) showResultToast(out);
        marked = out.message.replace(/^Scheda salvata\.\s*/, "");
      }
      const now = (read ? icuDiffs(athletes.athletes[id], read, settings.savedZoneModels) : []).filter((d) => d.discipline === sport && write.has(d.value) && d.pcoach !== null);
      if (!write.size) return true;
      const problem = now.length ? await writeToIntervals(id, now) : null;
      showToast(problem ?? (mine.length ? `Scheda e Intervals.icu aggiornati. ${marked}`.trim() : "Intervals.icu aggiornato."), problem ? "error" : "info");
      return !problem;
    } finally {
      busy.value = false;
      if (athletes.currentId === id) void load();
    }
  }

  // ---------- Salvando la scheda ----------
  /** Valori di soglie e zone in modifica che su Intervals.icu sono diversi: il salvataggio li porta anche li'. */
  const pending = computed<IcuDiff[]>(() => {
    const [now, was] = [athletes.currentProfile?.physiological_thresholds, saved.value?.physiological_thresholds];
    if (busy.value || !athletes.isDirty || !icu.value) return [];
    const [a, b] = [currentThresholds(was), currentThresholds(now)];
    const general = settings.savedZoneModels.indoor_pct;
    const pct = indoorPctOf(was, general) !== indoorPctOf(now, general);
    const changed = (d: IcuDiff) => {
      const threshold = d.discipline === "cycling" ? a.cyclingFtp !== b.cyclingFtp : d.discipline === "running" ? a.runningPace !== b.runningPace : a.swimmingCss !== b.swimmingCss;
      if (d.value === "threshold") return threshold;
      if (d.value === "lthr") return d.discipline !== "swimming" && heartOf(was, d.discipline).lthr !== heartOf(now, d.discipline).lthr && (!d.aside || ahead.value.some((w) => usesDiff(w, d)));
      if (d.value === "indoor") return pct || (threshold && d.intervals !== null);
      // Con altre zone le sedute in piano vanno prima verificate: su Intervals.icu si cambia con il loro primo invio.
      return isZones(d) && !d.aside && d.discipline !== "swimming" && was?.[d.discipline]?.zone_system !== now?.[d.discipline]?.zone_system && !ahead.value.some((w) => w.discipline === d.discipline);
    };
    return icuDiffs(athletes.currentProfile, icu.value, settings.savedZoneModels).filter((d) => d.pcoach !== null && !d.locked && changed(d));
  });
  watch(() => [athletes.currentId, athletes.isDirty], () => { if (!athletes.isDirty) alsoIntervals.value = true; });
  const plan = () => {
    const id = athletes.currentId, list = icu.value, values = pending.value;
    if (!id || !list || !values.length || !alsoIntervals.value) return null;
    return async () => {
      busy.value = true;
      try {
        const now = icuDiffs(athletes.athletes[id], list, settings.savedZoneModels).filter((d) => values.some((v) => v.discipline === d.discipline && v.value === d.value));
        const problem = now.length ? await writeToIntervals(id, now) : null;
        return problem ? `Intervals.icu invece non è cambiato: ${problem}` : "Aggiornato anche Intervals.icu.";
      } finally {
        busy.value = false;
        if (athletes.currentId === id) void load();
      }
    };
  };
  alongside.plan = plan;
  onScopeDispose(() => { if (alongside.plan === plan) alongside.plan = null; });

  return { compares, pending, checking, unread, busy, apiKey, saved, load, resolve, accept, ahead };
}
export type IcuAlignment = ReturnType<typeof useIcuAlignment>;
