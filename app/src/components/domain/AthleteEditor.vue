<script setup lang="ts">
// Editor scheda atleta, diviso in tre viste (ADR 0016, ADR 0017):
// - Panoramica: cio' che il coach consulta ogni giorno (carico e forma, settimana in corso, feedback);
// - Piano: le sedute, settimana per settimana, con generazione, revisione e sincronizzazione;
// - Profilo: i dati dell'atleta che si compilano di rado, in sezioni comprimibili; il contenuto di
//   ogni sezione e' una componente Profile*.vue (audit UX-55), qui restano ordine, riepiloghi e stato condiviso.
// L'header con nome, stato di salvataggio e "Salva" resta sticky in entrambe le viste.
// Atleta e vista vengono dalla rotta (router.ts): /atleta/:id/:tab, oppure /atleta/nuovo per la bozza.
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useAthletesStore } from "../../stores/athletes";
import { useAbsencesStore } from "../../stores/absences";
import { useAccessStore } from "../../stores/access";
import { useProposalsStore } from "../../stores/proposals";
import { useRacesStore } from "../../stores/races";
import { useWorkoutsStore } from "../../stores/workouts";
import { useSettingsStore } from "../../stores/settings";
import { useReviewsStore } from "../../stores/reviews";
import { disciplineLabel, fullName, formatDate, formatSigned, todayISO } from "../../constants";
import { parseLoadPattern, raceEvents } from "../../domain/planWeeks";
import { formatMinutes, miniBarScaleSeconds, tallyDetail } from "../../domain/workoutState";
import { partOfError, raceOfPart } from "../../domain/profileView";
import { isActiveStatus } from "../../domain/regeneration";
import { latestLoad } from "../../domain/loadChart";
import { weekProgress } from "../../domain/weekSummary";
import { daysBetween, weekStartISO } from "@shared/workouts/calendar.ts";
import { showToast, showResultToast } from "../../composables/useToast";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { useIntervalsSync } from "../../composables/useIntervalsSync";
import LoadMetricsChart from "./LoadMetricsChart.vue";
import PlanTab from "./PlanTab.vue";
import WorkoutRow from "./WorkoutRow.vue";
import FeedbackTab from "./FeedbackTab.vue";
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
import { useMethodology } from "../../composables/useMethodology";
import { useZoneChange } from "../../composables/useZoneChange";
import PageSection from "../ui/PageSection.vue";
import SectionNav from "../ui/SectionNav.vue";
import GuidePanel from "../ui/GuidePanel.vue";
import { useSections, scrollToSection } from "../../composables/useSections";
import { useQueryLayer } from "../../composables/useQueryLayer";
import { useToday } from "../../composables/useToday";
import { nextUi } from "../../composables/useNextUi";
import { anomalyCount as shownAnomalies } from "../../composables/useShellAction";
import { closeMobileSidebarFor } from "../../composables/useMobileSidebar";
import { isGuideKey, type GuideKey } from "../../help/guide";
import {
  constraintsSummary, disciplinesSummary, goalsSummary, identitySummary, methodologySummary, notesSummary, statusSummary, thresholdsSummary
} from "../../domain/profileSummaries";
import ProfileIdentity from "./ProfileIdentity.vue";
import ProfileIntervals from "./ProfileIntervals.vue";
import ProfileDisciplines from "./ProfileDisciplines.vue";
import ProfileThresholds, { type ThresholdSport } from "./ProfileThresholds.vue";
import ProfileTrainingStatus from "./ProfileTrainingStatus.vue";
import ProfileGoals from "./ProfileGoals.vue";
import ProfileConstraints from "./ProfileConstraints.vue";
import ProfileMethodology from "./ProfileMethodology.vue";
import SaveStatus from "../ui/SaveStatus.vue";
import LoadError from "../ui/LoadError.vue";
import { Download, Trash2 } from "lucide-vue-next";

const athletes = useAthletesStore();
const workouts = useWorkoutsStore();
const offStore = useAbsencesStore();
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

// ---------- Viste (Panoramica / Piano / Feedback / Profilo / Anomalie) ----------
type Tab = AthleteTab;
// «Feedback» e «Anomalie» solo per una scheda salvata: una bozza non ha sedute, feedback ne' Intervals.icu.
const TABS = computed<[Tab, string][]>(() => athletes.currentId
  ? [["panoramica", "Panoramica"], ["piano", "Piano"], ["feedback", "Feedback"], ["profilo", "Profilo"], ["anomalie", "Anomalie"]]
  : [["panoramica", "Panoramica"], ["piano", "Piano"], ["profilo", "Profilo"]]);
// Una bozza non ha ancora dati da consultare: si parte dal Profilo.
const draftTab = ref<Tab>("profilo");
const tab = computed<Tab>({
  // Nella nuova interfaccia una bozza ha solo il Profilo: il resto nasce col primo salvataggio.
  get: () => (isNewRoute.value ? (nextUi.value ? "profilo" : draftTab.value) : ((route.params.tab as Tab) || "panoramica")),
  set: (value) => {
    if (isNewRoute.value) draftTab.value = value;
    else void router.replace({ name: "athlete", params: { id: routeId.value, tab: value } });
  }
});
const tabsBar = ref<HTMLElement | null>(null);
/** Nella nuova interfaccia le voci sono link della testata, non tab. */
const panelRole = computed(() => (nextUi.value ? undefined : "tabpanel"));
/**
 * Cambio di tab chiesto dal coach (clic o frecce): la nuova vista si apre dall'inizio. Se la pagina era
 * scorsa oltre le tab, la barra torna sotto l'intestazione sticky invece di restare a meta' della nuova
 * vista, magari piu' corta (ADR 0053). I link a una sezione o a un feedback portano dove dicono.
 */
function selectTab(key: Tab) {
  if (key === tab.value) return;
  tab.value = key;
  void nextTick(() => {
    const bar = tabsBar.value;
    const header = document.querySelector<HTMLElement>(".page-header");
    if (bar && header && bar.getBoundingClientRect().top < header.getBoundingClientRect().bottom) bar.scrollIntoView({ block: "start", behavior: "auto" });
  });
}
function onTabKeydown(event: KeyboardEvent) {
  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
  event.preventDefault();
  const list = TABS.value;
  const i = list.findIndex(([key]) => key === tab.value);
  selectTab(list[(i + (event.key === "ArrowRight" ? 1 : list.length - 1)) % list.length][0]);
  nextTick(() => document.getElementById(`tab-${tab.value}`)?.focus());
}
// ---------- Sezioni del Profilo (D-02) e guida (D-04) ----------
const PROFILE_SECTIONS = [
  { id: "sec-identita", title: "Identità" }, { id: "sec-intervals", title: "Intervals.icu" },
  { id: "sec-discipline", title: "Discipline" }, { id: "sec-soglie", title: "Soglie e zone" },
  { id: "sec-stato", title: "Fattori di vita" }, { id: "sec-obiettivi", title: "Obiettivi" },
  { id: "sec-vincoli", title: "Vincoli e disponibilità" }, { id: "sec-metodologia", title: "Metodologia" },
  { id: "sec-note", title: "Note libere" }, { id: "sec-gestione", title: "Gestione scheda" }
];
// Sezioni sempre chiuse all'arrivo, anche per una bozza e cambiando atleta (scelta del coach).
const sections = useSections();
const { isOpen, toggle, reveal } = sections;
watch(() => route.params.id ?? route.name, () => sections.closeAll());
async function goToSection(sectionId: string, sport?: ThresholdSport) {
  // Nella nuova interfaccia ogni sezione e' una parte della Scheda, e la apre l'indirizzo (ADR 0095).
  if (nextUi.value) {
    if (routeId.value) void router.push({ name: "athlete", params: { id: routeId.value, tab: "profilo" }, query: { sezione: sectionId, ...(sport ? { disciplina: sport } : {}) } });
    return;
  }
  // Dal Profilo già aperto l'indirizzo resta com'è: con ?sezione= il pulsante della testata sa che si è già qui.
  if (tab.value !== "profilo") tab.value = "profilo";
  await scrollToSection(sectionId, reveal, nextTick);
}
/** Soglie: la disciplina mostrata. La scelgono anche le anomalie e i link di «Da fare». */
const thresholdSport = ref<ThresholdSport>("running");
// Link a una sezione del Profilo (?sezione=…, dalla pagina «Da fare»): la apre e la porta in vista.
watch(
  [ready, () => route.query.sezione, () => route.query.disciplina, () => route.params.id],
  async ([ok, id]) => {
    if (nextUi.value || !ok || typeof id !== "string" || !PROFILE_SECTIONS.some((s) => s.id === id)) return;
    // «Manca la CSS» apre le soglie del nuoto, non quelle della corsa.
    const sport = route.query.disciplina;
    if (sport === "running" || sport === "cycling" || sport === "swimming") thresholdSport.value = sport;
    await goToSection(id);
  },
  { immediate: true }
);
const guideLayer = useQueryLayer("guida");
const guideKey = computed(() => (isGuideKey(guideLayer.value.value) ? guideLayer.value.value : null));
const openGuide = (key: GuideKey) => guideLayer.open(key);

// Stato del salvataggio accanto a «Salva»: solo la nuvola, senza data (decisioni del coach).
// Conta anche il testo di un feedback in bozza non ancora salvato (ADR 0038).
const saveStatus = computed(() => {
  if (athletes.isDirty || reviewsStore.hasUnsavedText) return { state: "unsaved" as const, text: "Modifiche non salvate" };
  if (!athletes.currentId) return { state: "draft" as const, text: "Bozza non ancora salvata" };
  return { state: "saved" as const, text: "Scheda salvata" };
});
// Sotto il nome le discipline (ADR 0062); il prossimo evento e' una cifra della Panoramica.
const disciplinesText = computed(() =>
  profile.value.disciplines.map((d) => disciplineLabel(d.sport)).filter(Boolean).join(", ")
);
const nextEvent = computed(() => {
  const today = todayISO();
  const e = (profile.value.goals.target_events || [])
    .filter((e) => e.date && e.date >= today)
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""))[0];
  return e ? { ...e, days: daysBetween(today, e.date!) } : null;
});

// Schema di carico e scarico non riconosciuto: la sezione Metodologia lo segnala e si apre da sola.
const { known: methodKnown, values: method } = useMethodology();
const loadPatternInvalid = computed(() => !parseLoadPattern(method.value.load_deload_pattern));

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
// Panoramica: solo le sedute di oggi (ADR 0046); la settimana intera e' nel Piano.
const today = useToday();
const todayWorkouts = computed(() =>
  workouts.workouts.filter((w) => w.planned_date === today.value && (w.status === "draft" || w.status === "approved")));
// Cifre in cima alla Panoramica (ADR 0057, 0062): l'ultima forma nota e le sedute svolte nella settimana di
// oggi, contate come «Svolte» nel Piano. Con sedute in settimana ma nessuna ancora dovuta le cifre ci sono, con «—».
const formNow = computed(() => latestLoad(profile.value.training_status?.load_metrics_log as { date?: string; tsb?: number | null }[] | undefined, today.value));
const weekWorkouts = computed(() => {
  const start = weekStartISO(today.value);
  return workouts.workouts.filter((w) => w.planned_date >= start && daysBetween(start, w.planned_date) <= 6 && isActiveStatus(w.status));
});
const weekNow = computed(() => {
  const pace = athletes.currentId ? athletes.paceContexts[athletes.currentId] : null;
  return weekProgress(weekWorkouts.value, today.value, () => pace, workouts.neverSent, offStore.isOut);
});
// Barra mini in scala sulle sedute di oggi (ADR 0055).
const todayScale = computed(() => miniBarScaleSeconds(todayWorkouts.value, athletes.currentId ? athletes.paceContexts[athletes.currentId] : null));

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
  } else if (result.ok && nextUi.value && athletes.currentId && hasIntervalsKey.value && intervalsKeyStatus.value !== "invalid") {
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
// Una seduta dalla Panoramica: si apre nel Piano, e «indietro» torna alla Panoramica.
function openWorkout(id: string) {
  void router.push({ name: "athlete", params: { id: routeId.value, tab: "piano" }, query: { seduta: id } });
}
const proposals = useProposalsStore();
/** «Annulla» nella nuova interfaccia: le modifiche si possono rimettere finche' non se ne fanno altre. */
const discarded = ref<{ id: string; profile: typeof athletes.currentProfile; version: string | null; /** Le richieste dell'atleta che conteneva. */ applied: typeof proposals.applied } | null>(null);
function onDiscard() {
  discarded.value = { id: athletes.currentId!, profile: JSON.parse(JSON.stringify(athletes.currentProfile)), version: athletes.currentBaseVersion, applied: { ...proposals.applied } };
  athletes.discardChanges();
}
function onRestore() {
  if (discarded.value && discarded.value.id === athletes.currentId) {
    athletes.currentProfile = discarded.value.profile;
    // Erano modifiche a quella versione: se nel frattempo la scheda e' cambiata altrove, torna l'avviso e non si sovrascrive.
    athletes.currentBaseVersion = discarded.value.version;
    Object.assign(proposals.applied, discarded.value.applied);
  }
  discarded.value = null;
}
watch(() => [athletes.currentId, athletes.isDirty], ([id, dirty]) => { if (dirty || id !== discarded.value?.id) discarded.value = null; });
function onExport() {
  athletes.exportCurrent();
}

/** Nuova interfaccia: salvando da un'altra pagina si apre la parte della Scheda da correggere. Nella Scheda ci pensa lei. */
function showWrong(path: string) {
  if (!nextUi.value || isNewRoute.value || tab.value === "profilo") return;
  afterLeaving(() => void router.push({ name: "athlete", params: { id: routeId.value, tab: "profilo" }, query: { parte: partOfError(path), campo: path } }));
}
watch(() => athletes.rejected.attempts, () => { if (athletes.rejected.path) showWrong(athletes.rejected.path); });
// Salvataggio rifiutato per il nome mancante, da qualunque pulsante: Identita' si apre e il focus va sul
// campo, che porta l'errore (audit A-06).
watch(() => athletes.nameRequiredAttempts, async (n) => {
  if (n && nextUi.value) showWrong("identity.nome");
  if (!n || nextUi.value) return;
  // Uscita annullata dal drawer su telefono: si chiude, perche' sotto il campo non e' raggiungibile.
  closeMobileSidebarFor();
  await goToSection("sec-identita");
  document.getElementById("athlete-nome")?.focus({ preventScroll: true });
});
// Una sezione con un errore da correggere si apre da sola (poi si puo' richiudere).
watch(() => ready.value && loadPatternInvalid.value, (bad) => bad && reveal("sec-metodologia"), { immediate: true });
watch(() => intervalsKeyStatus.value === "invalid", (bad) => bad && reveal("sec-intervals"), { immediate: true });

// ---------- Anomalie (ADR 0031) ----------
const anomalies = useAthleteAnomalies({
  openThresholds: (discipline) => {
    thresholdSport.value = discipline;
    void goToSection("sec-soglie", discipline);
  },
  openIntervalsKey: () => void goToSection("sec-intervals"),
  openFeedback: (reviewId) => void router.push({ name: "athlete", params: { id: routeId.value, tab: "feedback" }, query: { feedback: reviewId } }),
  // push e non replace: «indietro» chiude il pannello e torna alle anomalie.
  openWorkout: (id) => void router.push({ name: "athlete", params: { id: routeId.value, tab: "piano" }, query: { seduta: id } })
});
const anomalyCount = anomalies.count;
watch(anomalyCount, (n) => { shownAnomalies.value = n; }, { immediate: true });
onBeforeUnmount(() => { shownAnomalies.value = 0; });
/** Pagine della nuova interfaccia (ADR 0093), con «come sta» in cima. Mentre si modifica una seduta serve lo spazio. */
const history = computed(() => route.query.vista === "storico");
useSettleReports();
useSettleProposals();
const showsNow = computed(() => nextUi.value && !!athletes.currentId && (tab.value === "piano" || tab.value === "panoramica" || tab.value === "feedback") && !route.query.modifica);

// ---------- Feedback (ADR 0046) ----------
// I feedback si leggono con la scheda, non con la tab: servono al numero sulla tab e alle anomalie.
watch(() => athletes.currentId, (id) => { if (id !== reviewsStore.athleteId) void reviewsStore.load(id); }, { immediate: true });
/** Feedback che chiedono un'azione: da approvare o non riusciti. */
const feedbackCount = computed(() => reviewsStore.athleteId !== athletes.currentId ? 0 : reviewsStore.current.filter((r) =>
  r.status === "draft" || r.status === "analysis_failed" || r.status === "generation_failed").length);
</script>

<template>
  <div v-if="!ready" class="placeholder">
    <LoadError v-if="athletes.loadError" :text="athletes.loadError" @retry="athletes.init()" />
    <p v-else>Caricamento…</p>
  </div>
  <div class="form-wrap" v-else>
    <!-- Nuova interfaccia (ADR 0091): nome e azioni stanno nella testata comune. -->
    <template v-if="nextUi">
      <Teleport defer to="#shell-status"><SaveStatus :state="saveStatus.state" :text="saveStatus.text" /></Teleport>
      <Teleport v-if="athletes.isDirty && !isNewRoute" defer to="#shell-actions">
        <button type="button" class="nx-button solid" :aria-label="tab === 'profilo' ? undefined : 'Salva la scheda'" @click="onSave">Salva</button>
        <button type="button" class="nx-button second" :aria-label="tab === 'profilo' ? undefined : 'Annulla le modifiche della scheda'" @click="onDiscard">Annulla</button>
      </Teleport>
    </template>
    <header v-else class="page-header">
      <h1>{{ fullName(profile.identity) || "Nuovo atleta" }}</h1>
      <div class="page-header-actions">
        <!-- Salva i dati del Profilo: fuori da quella vista compare solo se ci sono modifiche da salvare. -->
        <!-- Su telefono il pulsante dice solo «Salva»: il nome resta intero per i lettori di schermo. -->
        <!-- «Salva» solo con modifiche, in ogni vista (ADR 0060): l'area delle azioni resta alta quanto un pulsante. -->
        <button v-if="tab === 'profilo' && athletes.isDirty" type="button" class="primary" @click="onSave">Salva</button>
        <button v-else-if="athletes.isDirty" type="button" class="primary" aria-label="Salva il profilo" @click="onSave">
          <span class="label-long">Salva il profilo</span><span class="label-short" aria-hidden="true">Salva</span>
        </button>
        <!-- Stato del salvataggio, sempre visibile con la nuvola (richiesta del coach): salvata, modifiche non
             salvate, bozza mai salvata; il testo resta per i lettori di schermo. Ultima a destra: il pulsante
             che compare o sparisce alla sua sinistra non la sposta (ADR 0053). -->
        <SaveStatus :state="saveStatus.state" :text="saveStatus.text" />
      </div>
    </header>
    <p v-if="athletes.hasRemoteUpdate" class="update-banner" role="status">
      Questa scheda è stata modificata altrove.
      <button type="button" class="link-btn" @click="onReloadRemote">Ricarica i dati più recenti</button>
    </p>
    <p v-if="missedMarks" class="update-banner" role="status">
      La scheda è salvata, ma le sedute da verificare non sono state segnate.
      <button type="button" class="link-btn" @click="onRetryMarks">Riprova</button>
    </p>
    <!-- Su telefono niente riga: le tab restano in alto (audit UX-05), le discipline sono nella sidebar. Nella nuova
         interfaccia stanno nella Scheda. -->
    <p v-if="disciplinesText && !nextUi" class="page-sub wide-only">{{ disciplinesText }}</p>

    <AthleteNow v-if="showsNow" :key="`come-sta-${athletes.currentId}`" :athlete-id="athletes.currentId!" />

    <div
      v-if="!nextUi"
      ref="tabsBar"
      class="tabs"
      role="tablist"
      aria-label="Sezioni della scheda"
      @keydown="onTabKeydown"
    >
      <button
        v-for="[key, label] in TABS"
        :key="key"
        :id="`tab-${key}`"
        type="button"
        role="tab"
        class="tab"
        :aria-selected="tab === key"
        :aria-controls="`panel-${key}`"
        :tabindex="tab === key ? 0 : -1"
        @click="selectTab(key)"
      ><span class="tab-label" :data-label="label">{{ label }}</span><span v-if="key === 'anomalie' && anomalyCount" class="tab-count" :aria-label="`, ${anomalyCount} da sistemare`">{{ anomalyCount }}</span><span v-else-if="key === 'feedback' && feedbackCount" class="tab-count" :aria-label="`, ${feedbackCount} da gestire`">{{ feedbackCount }}</span></button>
    </div>

    <!-- Nuova interfaccia (ADR 0093): le voci stanno nella testata, e la Panoramica diventa Percorso e Storico. -->
    <template v-if="nextUi && athletes.currentId">
      <FeedbackPage v-if="tab === 'feedback'" :key="`feedback-${athletes.currentId}`" :athlete-id="athletes.currentId" />
      <HistoryPage v-else-if="tab === 'panoramica' && history" :key="`storico-${athletes.currentId}`" :athlete-id="athletes.currentId" />
      <ProfilePage v-else-if="tab === 'profilo'" :key="`scheda-${athletes.currentId}`" :alignment="anomalies.alignment" :key-text="intervalsSummary" :key-invalid="intervalsKeyStatus === 'invalid'"
        :has-key="hasIntervalsKey" :discarded="!!discarded" @export="onExport" @remove="onDelete" @restore="onRestore" />
      <PathPage v-else-if="tab === 'panoramica'" :key="`percorso-${athletes.currentId}`" :athlete-id="athletes.currentId" @go-profile="goToSection" />
    </template>

    <NewAthletePage v-if="nextUi && isNewRoute" />

    <!-- ===================== Panoramica ===================== -->
    <div v-if="!nextUi" v-show="tab === 'panoramica'" id="panel-panoramica" role="tabpanel" aria-labelledby="tab-panoramica">
      <!-- Le cifre dell'atleta, come testo (ADR 0057, 0062): forma, settimana, tempo svolto, giorni alla gara. -->
      <dl v-if="formNow || weekWorkouts.length || nextEvent" class="figures overview-figures">
        <div v-if="formNow">
          <dt>Forma (TSB)</dt>
          <dd>{{ formatSigned(formNow.tsb) }}</dd>
          <dd class="figure-detail">{{ formNow.date === today ? "oggi" : `dati al ${formatDate(formNow.date, false)}` }}</dd>
        </div>
        <div v-if="weekWorkouts.length">
          <dt>Svolte questa settimana</dt>
          <dd>{{ weekNow.due ? `${weekNow.done} di ${weekNow.due}` : "—" }}</dd>
          <dd v-if="tallyDetail(weekNow)" class="figure-detail">{{ tallyDetail(weekNow) }}</dd>
        </div>
        <div v-if="weekWorkouts.length">
          <dt>Tempo svolto</dt>
          <dd>{{ weekNow.due ? formatMinutes(weekNow.doneSeconds) : "—" }}</dd>
          <dd v-if="weekNow.due" class="figure-detail">su {{ formatMinutes(weekNow.dueSeconds) }}</dd>
        </div>
        <div v-if="nextEvent">
          <dt>Giorni alla gara</dt>
          <dd>{{ nextEvent.days === 0 ? "Oggi" : nextEvent.days }}</dd>
          <dd class="figure-detail">{{ nextEvent.name || "senza nome" }}, {{ formatDate(nextEvent.date, false) }}</dd>
        </div>
      </dl>
      <section class="block">
        <h2>Carico e forma</h2>
        <LoadMetricsChart :log="profile.training_status!.load_metrics_log as never" :events="raceEvents(profile.goals?.target_events)">
          <template #empty>
            <p v-if="!hasIntervalsKey">
              Nessun dato di carico. Il carico arriva da Intervals.icu:
              <button type="button" class="link-btn" @click="goToSection('sec-intervals')">aggiungi la chiave nel Profilo</button>.
            </p>
            <p v-else-if="intervalsSyncing">Sincronizzazione con Intervals.icu in corso…</p>
            <p v-else>Nessun dato di carico ricevuto da Intervals.icu per questo atleta.</p>
          </template>
        </LoadMetricsChart>
      </section>

      <section class="block">
        <h2>Oggi <span class="h2-sub">{{ formatDate(today) }}</span></h2>
        <p v-if="!athletes.currentId" class="helper-text">Salva la scheda per pianificare le sedute.</p>
        <LoadError v-else-if="workouts.loadError" :text="workouts.loadError" :busy="workouts.loading" @retry="workouts.reload()" />
        <p v-else-if="!workouts.isLoadedFor(athletes.currentId)" class="helper-text">Carico le sedute…</p>
        <p v-else-if="!todayWorkouts.length" class="helper-text">
          Nessuna seduta in programma oggi.
          <button type="button" class="link-btn" @click="selectTab('piano')">Apri il piano</button>
        </p>
        <template v-else>
          <div class="week-unit">
            <WorkoutRow v-for="w in todayWorkouts" :key="w.id" :workout="w" :sync="workouts.syncRows[w.id]" :scale-seconds="todayScale" readonly @open="openWorkout" />
          </div>
          <button type="button" class="link-btn overview-plan-link" @click="selectTab('piano')">Apri il piano</button>
        </template>
      </section>
    </div>

    <!-- ===================== Feedback ===================== -->
    <div v-if="tab === 'feedback' && !nextUi" id="panel-feedback" role="tabpanel" aria-labelledby="tab-feedback">
      <FeedbackTab v-if="athletes.currentId" :key="athletes.currentId" :athlete-id="athletes.currentId" />
    </div>

    <!-- ===================== Piano ===================== -->
    <div v-if="tab === 'piano'" id="panel-piano" :role="panelRole" :aria-labelledby="nextUi ? undefined : 'tab-piano'">
      <PlanTab v-if="athletes.currentId" :key="athletes.currentId" @go-profile="goToSection" />
      <p v-else class="helper-text">Salva la scheda per pianificare le sedute.</p>
    </div>

    <!-- ===================== Anomalie ===================== -->
    <div v-if="tab === 'anomalie'" id="panel-anomalie" :role="panelRole" :aria-labelledby="nextUi ? undefined : 'tab-anomalie'">
      <AnomaliesTab :anomalies="anomalies.anomalies.value" :alignment="anomalies.alignment" :checking="anomalies.checking.value" :busy="anomalies.busy.value" :gaps="anomalies.gaps.value" />
    </div>

    <!-- ===================== Profilo ===================== -->
    <!-- Sezioni comprimibili con riepilogo e guida per gruppo (decisioni del coach D-02, D-04). -->
    <div v-if="!nextUi" v-show="tab === 'profilo'" id="panel-profilo" role="tabpanel" aria-labelledby="tab-profilo">
      <SectionNav :sections="PROFILE_SECTIONS" @go="goToSection" />

      <PageSection id="sec-identita" title="Identità" :open="isOpen('sec-identita')" :summary="identitySummary(profile)"
        guide @toggle="toggle('sec-identita')" @guide="openGuide('profilo-identita')">
        <ProfileIdentity />
      </PageSection>

      <PageSection id="sec-intervals" title="Intervals.icu" :open="isOpen('sec-intervals')" :summary="intervalsSummary"
        :attention="intervalsKeyStatus === 'invalid' || !hasIntervalsKey" guide @toggle="toggle('sec-intervals')" @guide="openGuide('profilo-intervals')">
        <ProfileIntervals :status-text="intervalsStatusText" :invalid="intervalsKeyStatus === 'invalid'" />
      </PageSection>

      <PageSection id="sec-discipline" title="Discipline" :open="isOpen('sec-discipline')" :summary="disciplinesSummary(profile)"
        guide @toggle="toggle('sec-discipline')" @guide="openGuide('profilo-discipline')">
        <ProfileDisciplines />
      </PageSection>

      <PageSection id="sec-soglie" title="Soglie e zone" :open="isOpen('sec-soglie')" :summary="thresholdsSummary(profile)"
        guide @toggle="toggle('sec-soglie')" @guide="openGuide('profilo-soglie')">
        <ProfileThresholds v-model:sport="thresholdSport" />
      </PageSection>

      <PageSection id="sec-stato" title="Fattori di vita" :open="isOpen('sec-stato')" :summary="statusSummary(profile)"
        guide @toggle="toggle('sec-stato')" @guide="openGuide('profilo-stato')">
        <ProfileTrainingStatus />
      </PageSection>

      <PageSection id="sec-obiettivi" title="Obiettivi" :open="isOpen('sec-obiettivi')" :summary="goalsSummary(profile)"
        guide @toggle="toggle('sec-obiettivi')" @guide="openGuide('profilo-obiettivi')">
        <ProfileGoals />
      </PageSection>

      <PageSection id="sec-vincoli" title="Vincoli e disponibilità" :open="isOpen('sec-vincoli')" :summary="constraintsSummary(profile)"
        guide @toggle="toggle('sec-vincoli')" @guide="openGuide('profilo-vincoli')">
        <ProfileConstraints />
      </PageSection>

      <PageSection id="sec-metodologia" title="Metodologia" :open="isOpen('sec-metodologia')" :summary="methodKnown ? methodologySummary(method) : 'Impostazioni non lette'"
        :attention="loadPatternInvalid" guide @toggle="toggle('sec-metodologia')" @guide="openGuide('profilo-metodologia')">
        <ProfileMethodology />
      </PageSection>

      <PageSection id="sec-note" title="Note libere" :open="isOpen('sec-note')" :summary="notesSummary(profile)"
        guide @toggle="toggle('sec-note')" @guide="openGuide('profilo-note')">
        <textarea v-model="profile.notes_free_text" rows="4" aria-label="Note libere"></textarea>
      </PageSection>

      <PageSection id="sec-gestione" title="Gestione scheda" :open="isOpen('sec-gestione')" summary="Esporta o elimina la scheda"
        @toggle="toggle('sec-gestione')">
        <div class="action-bar">
          <button type="button" class="secondary" @click="onExport"><Download :size="16" aria-hidden="true" />Esporta JSON</button>
          <button type="button" class="danger" v-if="athletes.currentId" @click="onDelete"><Trash2 :size="16" aria-hidden="true" />Elimina scheda</button>
        </div>
      </PageSection>
    </div>

    <GuidePanel v-if="guideKey" :key="guideKey" :guide-key="guideKey" @close="guideLayer.close()" />
  </div>
</template>
