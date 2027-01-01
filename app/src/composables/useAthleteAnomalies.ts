// Anomalie dell'atleta aperto, raccolte in un solo elenco per la pagina «Anomalie» e il numero accanto
// al suo nome (ADR 0031, 0033, 0034). Ogni anomalia dice cosa ferma (feedback settimanale, invio a
// Intervals.icu) e porta l'azione per sistemarla. L'elenco non ha gruppi: prima cio'
// che e' gia' fallito, poi cio' che va sistemato. Il confronto di zone e soglie con Intervals.icu e' in
// useIcuAlignment.ts (ADR 0096).
import { claudeErrorText } from "../domain/claudeErrors";
import { computed } from "vue";
import { useAthletesStore } from "../stores/athletes";
import { useWorkoutsStore } from "../stores/workouts";
import { useReviewsStore } from "../stores/reviews";
import { useSettingsStore } from "../stores/settings";
import { useIntervalsSync } from "./useIntervalsSync";
import { useIcuAlignment, type SportCompare } from "./useIcuAlignment";
import type { ZoneDiscipline } from "../domain/athlete";
import { formatDate, fromTo, todayISO } from "../constants";
import { localSyncState } from "@shared/workouts/sync.ts";
import { DISCIPLINE_NAME, diffTitle, inSentence, missingValues, stopsSessions } from "@shared/workouts/icuDiff.ts";

export interface AnomalyAction {
  label: string;
  run: () => void | Promise<void>;
  /** "write" cambia qualcosa (pulsante), "go" porta dove si sistema (link). */
  kind: "write" | "go";
}

export interface AnomalyItem {
  id: string;
  text: string;
  reason: string | null;
  open: () => void;
}

export interface Anomaly {
  key: string;
  /** Cosa ferma; null se niente. */
  stops: string | null;
  /** "err": qualcosa e' gia' fallito; "warn": va sistemato. */
  tone: "warn" | "err";
  title: string;
  detail: string;
  items?: AnomalyItem[];
  actions: AnomalyAction[];
  /** «Quale vale?» al posto delle azioni. */
  compare?: SportCompare;
}

const STOPS_BOTH = "feedback settimanale e invio a Intervals.icu";
const STOPS_FEEDBACK = "feedback settimanale";
const STOPS_SYNC = "invio a Intervals.icu";

/** Un controllo che non si e' potuto fare, con il modo di farlo. */
export interface AnomalyGap {
  text: string;
  label: string;
  run: () => unknown;
}

export interface AnomalyNavigation {
  openThresholds: (discipline: ZoneDiscipline) => void;
  openIntervalsKey: () => void;
  openFeedback: (reviewId: string) => void;
  openWorkout: (id: string) => void;
}

/** Settimane di feedback controllate: le ultime quattro. */
const FEEDBACK_WEEKS = 4;

export function useAthleteAnomalies(nav: AnomalyNavigation) {
  const athletes = useAthletesStore();
  const workouts = useWorkoutsStore();
  const reviews = useReviewsStore();
  const settings = useSettingsStore();
  const intervalsSync = useIntervalsSync();
  const alignment = useIcuAlignment();
  const { compares, checking, unread, busy, apiKey, saved, load } = alignment;

  /** La chiave salvata, non quella che si sta scrivendo. */
  const keyInvalid = computed(() => intervalsSync.savedStatusFor(athletes.currentId) === "invalid");
  /** Cio' che non si e' potuto controllare: l'elenco puo' essere incompleto, e non si dice «Nessuna anomalia». */
  const gaps = computed<AnomalyGap[]>(() => {
    const id = athletes.currentId;
    if (!id) return [];
    const out: AnomalyGap[] = [];
    if (!apiKey.value) out.push({ text: "Senza la chiave di Intervals.icu zone e soglie non si controllano.", label: "Aggiungila nella scheda", run: nav.openIntervalsKey });
    else if (unread.value && !keyInvalid.value) out.push({ text: "Zone e soglie non controllate.", label: "Riprova", run: load });
    if (!settings.ready && settings.loadError) out.push({ text: "Impostazioni non lette: le zone si confrontano con quelle di partenza.", label: "Riprova", run: () => settings.load() });
    if (workouts.loadError) out.push({ text: "Sedute non lette.", label: "Riprova", run: () => workouts.reload() });
    if (reviews.loadError) out.push({ text: "Feedback non letti.", label: "Riprova", run: () => reviews.load(id) });
    return out;
  });
  const reading = computed(() => checking.value || (!!athletes.currentId && !workouts.isLoadedFor(athletes.currentId) && !workouts.loadError)
    || reviews.loading || (!settings.ready && !settings.loadError));

  // ---------- Elenco ----------
  const workoutText = (w: { planned_date: string; title: string }) => `${formatDate(w.planned_date, false)}, ${w.title}`;

  const anomalies = computed<Anomaly[]>(() => {
    if (!athletes.currentId || !saved.value) return [];
    const out: Anomaly[] = [];

    // Un valore diverso ferma solo le sedute che lo usano (ADR 0096).
    const sessions = (n: number) => (n ? `invio di ${n === 1 ? "una seduta" : `${n} sedute`} a Intervals.icu` : null);
    for (const c of compares.value) {
      // Senza sedute che li usano la differenza si legge nella Scheda, e qui non aspetta nessuno.
      const rows = c.rows.filter((r) => stopsSessions(r.d));
      const used = Math.max(0, ...rows.map((r) => r.used));
      if (used) out.push({ key: `diff-${c.sport}`, stops: sessions(used), tone: "warn", title: rows.length === 1 ? `${DISCIPLINE_NAME[c.sport]}: ${inSentence(diffTitle(rows[0].d))}` : `${DISCIPLINE_NAME[c.sport]}: valori diversi da Intervals.icu`, detail: "", actions: [], compare: c });
    }
    for (const { sport, metric, name, using } of missingValues(saved.value, alignment.ahead.value)) {
      out.push({
        key: metric === "hr" ? `missing-${sport}-hr` : `missing-${sport}`, stops: sessions(using.length), tone: "warn",
        title: `Manca ${name}`,
        detail: metric === "hr" ? "Serve a inviare le sedute a frequenza." : "Serve a stimare la durata degli step a distanza, a inviare le sedute e a giudicarle.",
        actions: [{ label: "Aggiungila nella scheda", kind: "go", run: () => nav.openThresholds(sport) }]
      });
    }
    if (keyInvalid.value) {
      out.push({
        key: "key", stops: STOPS_BOTH, tone: "err",
        title: "Chiave Intervals.icu non valida",
        detail: "Senza una chiave valida PCoach non invia le sedute e non legge carico, zone e attività.",
        actions: [{ label: "Cambia la chiave nella scheda", kind: "go", run: nav.openIntervalsKey }]
      });
    }

    // Fermano il feedback settimanale.
    const weeks = [...new Set(reviews.current.map((r) => r.period_start))].slice(0, FEEDBACK_WEEKS);
    for (const r of reviews.current.filter((x) => weeks.includes(x.period_start))) {
      const week = `${fromTo(r.period_start, "del")}`;
      if (r.status === "analysis_failed" || r.status === "generation_failed") {
        out.push({
          key: `review-${r.id}`, stops: STOPS_FEEDBACK, tone: "err",
          title: `Feedback della settimana ${week} non preparato`,
          detail: r.error ? claudeErrorText(r.error) : "Valutazione non riuscita.",
          actions: [{ label: "Apri il feedback", kind: "go", run: () => nav.openFeedback(r.id) }]
        });
      }
    }

    // Fermano l'invio a Intervals.icu.
    // Un giorno passato non parte piu': non ferma niente, come nella Squadra.
    const active = workouts.workouts.filter((w) => w.planned_date >= todayISO() && (w.status === "draft" || w.status === "approved") && !w.completed_at);
    const toVerify = active.filter((w) => w.needs_review);
    if (toVerify.length) {
      out.push({
        key: "needs-review", stops: STOPS_SYNC, tone: "warn",
        title: toVerify.length === 1 ? "Una seduta da verificare" : `${toVerify.length} sedute da verificare`,
        detail: "Finché non le apri e le verifichi non vanno su Intervals.icu.",
        items: toVerify.map((w) => ({ id: w.id, text: workoutText(w), reason: w.needs_review, open: () => nav.openWorkout(w.id) })),
        actions: []
      });
    }
    const failed = active.filter((w) => localSyncState(w, workouts.syncRows[w.id], todayISO()) === "error");
    if (failed.length) {
      out.push({
        key: "sync-error", stops: STOPS_SYNC, tone: "err",
        title: failed.length === 1 ? "Un invio a Intervals.icu non riuscito" : `${failed.length} invii a Intervals.icu non riusciti`,
        detail: "Leggi il motivo, poi invia di nuovo la settimana.",
        items: failed.map((w) => ({ id: w.id, text: workoutText(w), reason: workouts.syncRows[w.id]?.last_error ?? null, open: () => nav.openWorkout(w.id) })),
        actions: []
      });
    }
    // Prima cio' che e' gia' fallito, poi cio' che va sistemato; a parita', l'ordine sopra.
    return out.map((a, i) => ({ a, i })).sort((x, y) => Number(x.a.tone !== "err") - Number(y.a.tone !== "err") || x.i - y.i).map(({ a }) => a);
  });

  /** Il numero nella testata: le sedute raggruppate contano una per una. */
  const count = computed(() => anomalies.value.reduce((n, a) => n + (a.items?.length ?? 1), 0));

  return { anomalies, count, checking: reading, busy, gaps, alignment };
}
