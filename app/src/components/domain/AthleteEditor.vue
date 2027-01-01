<script setup lang="ts">
// La pagina di un atleta (ADR 0093, 0095): Settimana e piano, Feedback, Percorso e Storico, Scheda, Anomalie. Nome, voci e
// pulsanti stanno nella testata comune (AppShell.vue); qui la scheda in memoria, il salvataggio e cio' che serve a tutte le
// pagine. Atleta e pagina vengono dalla rotta (router.ts): /atleta/:id/:tab, oppure /atleta/nuovo per la bozza.
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useAthletesStore } from "../../stores/athletes";
import { useAccessStore } from "../../stores/access";
import { useProposalsStore } from "../../stores/proposals";
import { useRacesStore } from "../../stores/races";
import { useWorkoutsStore } from "../../stores/workouts";
import { useSettingsStore } from "../../stores/settings";
import { useReviewsStore } from "../../stores/reviews";
import { fullName } from "../../constants";
import { partOfError, raceOfPart } from "../../domain/profileView";
import { showToast, showResultToast } from "../../composables/useToast";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { useIntervalsSync } from "../../composables/useIntervalsSync";
import PlanGuideDialog from "./PlanGuideDialog.vue";
import PlanTab from "./PlanTab.vue";
import FeedbackPage from "./FeedbackPage.vue";
import HistoryPage from "./HistoryPage.vue";
import PathPage from "./PathPage.vue";
import ProfilePage from "./ProfilePage.vue";
import NewAthletePage from "./NewAthletePage.vue";
import AthleteNow from "./AthleteNow.vue";
import { useSettleProposals } from "../../composables/useSettleProposals";
import { useSettleReports } from "../../composables/useSettleReports";
import type { AthleteTab } from "../../router";
import AnomaliesTab from "./AnomaliesTab.vue";
import { useAthleteAnomalies } from "../../composables/useAthleteAnomalies";
import { afterLeaving } from "../../composables/useLeaving";
import { useZoneChange } from "../../composables/useZoneChange";
import { useQueryLayer } from "../../composables/useQueryLayer";
import { useToday } from "../../composables/useToday";
import { anomalyCount as shownAnomalies } from "../../composables/useShellAction";
import SaveStatus from "../ui/SaveStatus.vue";
import LoadError from "../ui/LoadError.vue";

const athletes = useAthletesStore();
const workouts = useWorkoutsStore();
const racesStore = useRacesStore();
const reviewsStore = useReviewsStore();
const route = useRoute();
const router = useRouter();

// ---------- Scheda indicata dalla rotta ----------
const isNewRoute = computed(() => route.name === "new-athlete");
const routeId = computed(() => (isNewRoute.value ? null : String(route.params.id)));
watch(
  [routeId, isNewRoute, () => athletes.loaded, () => !!(routeId.value && athletes.athletes[routeId.value])],
  () => {
    if (isNewRoute.value) {
      if (!(athletes.currentId === null && athletes.currentProfile)) athletes.newAthlete();
      return;
    }
    const id = routeId.value!;
    if (athletes.currentId === id && athletes.currentProfile) return;
    if (athletes.athletes[id]) athletes.openAthlete(id);
    else if (athletes.loaded) {
      showToast("Questa scheda non esiste più.");
      void router.replace({ name: "home" });
    }
  },
  { immediate: true }
);
// La scheda in memoria e' quella della rotta: durante il caricamento non se ne mostra un'altra.
const ready = computed(() => !!athletes.currentProfile && (isNewRoute.value ? athletes.currentId === null : athletes.currentId === routeId.value));
const profile = computed(() => athletes.currentProfile!);

// ---------- Pagina ----------
const tab = computed<AthleteTab>(() => (isNewRoute.value ? "profilo" : (route.params.tab as AthleteTab) || "panoramica"));
/** Ogni sezione e' una parte della Scheda, e la apre l'indirizzo (ADR 0095). */
function goToSection(sectionId: string, sport?: string) {
  if (routeId.value) void router.push({ name: "athlete", params: { id: routeId.value, tab: "profilo" }, query: { sezione: sectionId, ...(sport ? { disciplina: sport } : {}) } });
}
const guideLayer = useQueryLayer("guida");

// Stato del salvataggio accanto a «Salva»: solo la nuvola, senza data (decisioni del coach).
// Conta anche il testo di un feedback in bozza non ancora salvato (ADR 0038).
const saveStatus = computed(() => {
  if (athletes.isDirty || reviewsStore.hasUnsavedText) return { state: "unsaved" as const, text: "Modifiche non salvate" };
  if (!athletes.currentId) return { state: "draft" as const, text: "Bozza non ancora salvata" };
  return { state: "saved" as const, text: "Scheda salvata" };
});
// ---------- Intervals.icu ----------
// Sincronizzazione automatica (§7.2/§7.4): la chiave attiva/aggiorna da sola in base ai
// trigger previsti (digitazione con debounce, apertura scheda, pressione "Genera piano").
const intervalsSync = useIntervalsSync();
const intervalsSyncing = computed(() => intervalsSync.isSyncing(athletes.currentId));
const intervalsKeyStatus = computed(() => intervalsSync.statusFor(athletes.currentId));
const hasIntervalsKey = computed(() => !!profile.value.integrations?.intervals_icu_api_key);
const intervalsStatusText = computed(() => {
  if (intervalsSyncing.value) return "Sincronizzazione in corso…";
  const status = intervalsKeyStatus.value;
  if (status === "valid") return "Chiave valida.";
  if (status === "invalid") return "Chiave non valida: copiala di nuovo da Intervals.icu.";
  if (status === "offline") return "Non verificabile ora: rete non disponibile.";
  if (status === "busy") return "Non verificabile ora: Intervals.icu non risponde.";
  if (status === "unread") return "Non verificabile ora: il server di PCoach non risponde.";
  if (status === "stopped") return "Ferma: l'atleta ha ritirato il consenso.";
  return "";
});

const intervalsSummary = computed(() =>
  !hasIntervalsKey.value ? "Nessuna chiave: niente carico né invio delle sedute" : intervalsStatusText.value.replace(/\.$/, "") || "Chiave inserita"
);

watch(
  () => athletes.currentProfile?.integrations?.intervals_icu_api_key,
  (apiKey) => intervalsSync.syncDebounced(athletes.currentId, apiKey)
);

// All'apertura, e quando si salva una chiave nuova: il carico si tiene solo con la chiave della scheda salvata.
watch(
  () => [athletes.currentId, athletes.athletes[athletes.currentId ?? ""]?.integrations?.intervals_icu_api_key] as const,
  ([id, key]) => void intervalsSync.syncNow(id, key),
  { immediate: true }
);

async function onReloadRemote() {
  if (athletes.isDirty) {
    const confirmed = await confirmDialog(
      "Hai modifiche non salvate che andranno perse se ricarichi i dati più recenti. Continuare?",
      { confirmLabel: "Ricarica e scarta le modifiche", cancelLabel: "Mantieni le modifiche" }
    );
    if (!confirmed) return;
  }
  athletes.reloadCurrentFromRemote();
  showToast("Scheda ricaricata con i dati più recenti.");
}

// ---------- Sedute ----------
// Le sedute vivono in tabelle proprie (ADR 0017): si caricano all'apertura della scheda. Subito
// dopo, le sedute recenti abbinate con certezza a un'attivita' di Intervals.icu risultano svolte
// senza aprire «Sincronizza settimana» (ADR 0019).
const settings = useSettingsStore();
watch(
  () => athletes.currentId,
  async (id) => {
    await workouts.load(id);
    if (id && id === athletes.currentId) {
      await workouts.recordCompletions(athletes.athletes[id]?.integrations?.intervals_icu_api_key, settings.settings.feedback_params);
    }
  },
  { immediate: true }
);
const today = useToday();

// ---------- Azioni sulla scheda ----------
const { saveProfile, retryMarks, unmarked } = useZoneChange();
/** Scheda salvata, ma le sedute da verificare non sono state segnate. */
const missedMarks = computed(() => !!athletes.currentId && !!unmarked.value[athletes.currentId]);
async function onRetryMarks() {
  const result = athletes.currentId ? await retryMarks(athletes.currentId) : null;
  if (result) showResultToast(result);
}
async function onSave() {
  const wasNew = athletes.currentId === null;
  const racesBefore = athletes.athletes[athletes.currentId ?? ""]?.goals.target_events;
  // Salvando le gare si riordinano per data: quella aperta si ritrova dal suo identificativo.
  const openRace = profile.value.goals.target_events?.[raceOfPart(String(route.query.parte ?? "")) ?? -1]?.id;
  const result = await saveProfile();
  if (result.cancelled) return;
  showResultToast(result);
  // Il primo salvataggio assegna l'id: la bozza diventa la scheda dell'atleta, nella stessa vista.
  if (result.ok && wasNew && athletes.currentId) {
    void router.replace({ name: "athlete", params: { id: athletes.currentId, tab: tab.value } });
  } else if (result.ok && athletes.currentId && hasIntervalsKey.value && intervalsKeyStatus.value !== "invalid") {
    // Una gara cambiata si manda da qui (ADR 0099).
    const id = athletes.currentId;
    const ids = await racesStore.afterSave(id, racesBefore, today.value);
    if (ids.length && athletes.currentId === id && route.name === "athlete" && tab.value === "profilo") {
      const at = openRace ? (profile.value.goals.target_events ?? []).findIndex((r) => r.id === openRace) : -1;
      void router.push({ query: { ...route.query, ...(at >= 0 ? { parte: `gara-${at}` } : {}), dialogo: "gara", gara: ids.join(",") } });
    }
  }
}
async function onDelete() {
  if (!athletes.currentId) return;
  const confirmed = await confirmDialog(
    `Eliminare ${fullName(profile.value.identity)}? Si perdono scheda, piano, sedute e feedback, e non si torna indietro.${useAccessStore().rowOf(athletes.currentId)?.entered_at ? " Non entra più in PCoach." : ""} Le sedute già inviate restano sul suo calendario Intervals.icu.`,
    { confirmLabel: "Elimina scheda" }
  );
  if (!confirmed) return;
  const result = await athletes.deleteAthlete(athletes.currentId);
  showResultToast(result);
  if (result.ok) void router.replace({ name: "home" });
}
const proposals = useProposalsStore();
/** «Annulla»: le modifiche si possono rimettere finche' non se ne fanno altre. */
const discarded = ref<{ id: string; profile: typeof athletes.currentProfile; version: string | null; unanswered: typeof athletes.unanswered; /** Le richieste dell'atleta che conteneva. */ applied: typeof proposals.applied } | null>(null);
function onDiscard() {
  discarded.value = { id: athletes.currentId!, profile: JSON.parse(JSON.stringify(athletes.currentProfile)), version: athletes.currentBaseVersion, unanswered: athletes.unanswered, applied: { ...proposals.applied } };
  athletes.discardChanges();
}
function onRestore() {
  if (discarded.value && discarded.value.id === athletes.currentId) {
    athletes.currentProfile = discarded.value.profile;
    // Erano modifiche a quella versione: se nel frattempo la scheda e' cambiata altrove, torna l'avviso e non si sovrascrive.
    athletes.currentBaseVersion = discarded.value.version;
    athletes.unanswered = discarded.value.unanswered;
    Object.assign(proposals.applied, discarded.value.applied);
  }
  discarded.value = null;
}
watch(() => [athletes.currentId, athletes.isDirty], ([id, dirty]) => { if (dirty || id !== discarded.value?.id) discarded.value = null; });
/** Salvando da un'altra pagina si apre la parte della Scheda da correggere. Nella Scheda ci pensa lei. */
function showWrong(path: string) {
  if (isNewRoute.value || tab.value === "profilo") return;
  afterLeaving(() => void router.push({ name: "athlete", params: { id: routeId.value, tab: "profilo" }, query: { parte: partOfError(path), campo: path } }));
}
watch(() => athletes.rejected.attempts, () => { if (athletes.rejected.path) showWrong(athletes.rejected.path); });
// Salvataggio rifiutato per il nome mancante, da qualunque pulsante.
watch(() => athletes.nameRequiredAttempts, (n) => { if (n) showWrong("identity.nome"); });

// ---------- Anomalie (ADR 0031) ----------
const anomalies = useAthleteAnomalies({
  openThresholds: (discipline) => goToSection("sec-soglie", discipline),
  openIntervalsKey: () => goToSection("sec-intervals"),
  openFeedback: (reviewId) => void router.push({ name: "athlete", params: { id: routeId.value, tab: "feedback" }, query: { feedback: reviewId } }),
  // push e non replace: «indietro» chiude il pannello e torna alle anomalie.
  openWorkout: (id) => void router.push({ name: "athlete", params: { id: routeId.value, tab: "piano" }, query: { seduta: id } })
});
watch(anomalies.count, (n) => { shownAnomalies.value = n; }, { immediate: true });
onBeforeUnmount(() => { shownAnomalies.value = 0; });
const history = computed(() => route.query.vista === "storico");
useSettleReports();
useSettleProposals();
/** «Come sta» in cima. Mentre si modifica una seduta serve lo spazio. */
const showsNow = computed(() => !!athletes.currentId && (tab.value === "piano" || tab.value === "panoramica" || tab.value === "feedback") && !route.query.modifica);

// ---------- Feedback (ADR 0046) ----------
// I feedback si leggono con la scheda, non con la pagina: servono alla testata e alle anomalie.
watch(() => athletes.currentId, (id) => { if (id !== reviewsStore.athleteId) void reviewsStore.load(id); }, { immediate: true });
</script>

<template>
  <div v-if="!ready" class="nx-empty">
    <LoadError v-if="athletes.loadError" :text="athletes.loadError" @retry="athletes.init()" />
    <p v-else>Caricamento…</p>
  </div>
  <div class="form-wrap" v-else>
    <Teleport defer to="#shell-status"><SaveStatus :state="saveStatus.state" :text="saveStatus.text" /></Teleport>
    <Teleport v-if="athletes.isDirty && !isNewRoute" defer to="#shell-actions">
      <button type="button" class="nx-button solid" :aria-label="tab === 'profilo' ? undefined : 'Salva la scheda'" @click="onSave">Salva</button>
      <button type="button" class="nx-button second" :aria-label="tab === 'profilo' ? undefined : 'Annulla le modifiche della scheda'" @click="onDiscard">Annulla</button>
    </Teleport>
    <p v-if="athletes.hasRemoteUpdate" class="nx-alert" role="status">
      Questa scheda è stata modificata altrove.
      <button type="button" class="nx-link" @click="onReloadRemote">Ricarica i dati più recenti</button>
    </p>
    <p v-if="missedMarks" class="nx-alert" role="status">
      La scheda è salvata, ma le sedute da verificare non sono state segnate.
      <button type="button" class="nx-link" @click="onRetryMarks">Riprova</button>
    </p>
    <AthleteNow v-if="showsNow" :key="`come-sta-${athletes.currentId}`" :athlete-id="athletes.currentId!" />

    <template v-if="athletes.currentId">
      <FeedbackPage v-if="tab === 'feedback'" :key="`feedback-${athletes.currentId}`" :athlete-id="athletes.currentId" />
      <PlanTab v-else-if="tab === 'piano'" :key="`piano-${athletes.currentId}`" @go-profile="goToSection" />
      <AnomaliesTab v-else-if="tab === 'anomalie'" :anomalies="anomalies.anomalies.value" :alignment="anomalies.alignment" :checking="anomalies.checking.value" :busy="anomalies.busy.value" :gaps="anomalies.gaps.value" />
      <ProfilePage v-else-if="tab === 'profilo'" :key="`scheda-${athletes.currentId}`" :alignment="anomalies.alignment" :key-text="intervalsSummary" :key-invalid="intervalsKeyStatus === 'invalid'"
        :has-key="hasIntervalsKey" :discarded="!!discarded" @export="athletes.exportCurrent()" @remove="onDelete" @restore="onRestore" />
      <HistoryPage v-else-if="history" :key="`storico-${athletes.currentId}`" :athlete-id="athletes.currentId" />
      <PathPage v-else :key="`percorso-${athletes.currentId}`" :athlete-id="athletes.currentId" @go-profile="goToSection" />
    </template>
    <NewAthletePage v-else />

    <PlanGuideDialog v-if="guideLayer.value.value === 'piano'" @close="guideLayer.close()" />
  </div>
</template>
