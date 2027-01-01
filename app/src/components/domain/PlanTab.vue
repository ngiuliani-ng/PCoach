<script setup lang="ts">
// Tab "Piano" della scheda atleta (ADR 0017): settimana con una riga per giorno e le sedute,
// oppure storico filtrabile; da qui si aprono il pannello della seduta e i dialoghi
// "Ripianifica" e "Sincronizza settimana".
import { computed, nextTick, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { addDaysISO, isISODate, weekStartISO } from "@shared/workouts/calendar.ts";
import { localSyncState } from "@shared/workouts/sync.ts";
import { validateWorkout, workoutTotals } from "@shared/workouts/structure.ts";
import { useAbsencesStore } from "../../stores/absences";
import { useWorkoutsStore, type GenerationKind, type WorkoutRecord } from "../../stores/workouts";
import { useAthletesStore } from "../../stores/athletes";
import { showToast } from "../../composables/useToast";
import { DAY_LABELS, formatDate } from "../../constants";
import { useQueryLayer } from "../../composables/useQueryLayer";
import { nextUi } from "../../composables/useNextUi";
import { useToday } from "../../composables/useToday";
import { useSavedProfile } from "../../composables/useSavedProfile";
import { execState, executionTally, formatMinutes, isPartlyDone, miniBarScaleSeconds, STATE_LABELS, tallyDetail } from "../../domain/workoutState";
import { isActiveStatus } from "../../domain/regeneration";
import { zoneLimits } from "../../domain/athlete";
import { weekAhead } from "../../domain/reduceWeek";
import { intensityText, weekIntensity, workoutBands } from "../../domain/weekSummary";
import { useSettingsStore } from "../../stores/settings";
import WorkoutRow from "./WorkoutRow.vue";
import WorkoutDrawer from "./WorkoutDrawer.vue";
import PlanPage from "./PlanPage.vue";
import RegenerateDialog from "./RegenerateDialog.vue";
import SyncWeekDialog from "./SyncWeekDialog.vue";
import AbsenceFlow from "./AbsenceFlow.vue";
import SendReviewDialog from "./SendReviewDialog.vue";
import WeekPage from "./WeekPage.vue";
import SessionEditor from "./SessionEditor.vue";
import ReduceWeekDialog from "./ReduceWeekDialog.vue";
import DisclosureMenu from "../ui/DisclosureMenu.vue";
import LoadError from "../ui/LoadError.vue";
import { CalendarPlus, CalendarSync, CheckCheck, ChevronLeft, ChevronRight, CloudUpload, History, Info, Sparkles, TrendingDown, Undo2 } from "lucide-vue-next";

const emit = defineEmits<{ (e: "go-profile", section: string): void }>();

const store = useWorkoutsStore();
const offStore = useAbsencesStore();
const athletes = useAthletesStore();
const settings = useSettingsStore();

const today = useToday();
const mode = ref<"week" | "history">("week");
// Settimana iniziale dal link (?settimana=AAAA-MM-GG, dalla pagina «Da fare»), altrimenti quella di oggi.
const route = useRoute();
const router = useRouter();
const linkedWeek = computed(() => (typeof route.query.settimana === "string" && isISODate(route.query.settimana) ? weekStartISO(route.query.settimana) : null));
const weekStart = ref(linkedWeek.value ?? weekStartISO(today.value));
// Con la nuova interfaccia un link porta a un'altra settimana anche dal Piano già aperto (pulsante della testata).
watch(linkedWeek, (week) => {
  if (!week) return;
  weekStart.value = week;
  mode.value = "week";
});
/** Settimana scelta a mano. Nella nuova interfaccia resta nell'indirizzo, così il pulsante della testata sa dove si è. */
function showWeek(week: string) {
  weekStart.value = week;
  if (!nextUi.value) return;
  // Cambiando settimana la seduta scelta nell'altra si chiude.
  const { seduta, ...query } = route.query;
  const open = typeof seduta === "string" ? store.byId(seduta) : undefined;
  void router.replace({ query: { ...query, ...(open && weekStartISO(open.planned_date) === week ? { seduta } : {}), settimana: week } });
}
// Pannello della seduta e dialoghi nell'URL (?seduta=…, ?dialogo=…): «indietro» li chiude.
const workoutLayer = useQueryLayer("seduta");
// `da`: primo giorno di «Ripianifica» quando un link lo indica (ADR 0088).
const dialogLayer = useQueryLayer("dialogo", ["da", "solo", "voce", "assenza", "segnalazione"]);
const replanFrom = computed(() => (typeof route.query.da === "string" && isISODate(route.query.da) ? route.query.da : null));
const guideLayer = useQueryLayer("guida");
/** La seduta o la settimana aperta nella pagina del piano. */
const voiceLayer = useQueryLayer("voce");
// Nuova interfaccia (ADR 0092): la seduta si legge nella pagina; l'editor completo e' un livello sopra.
const editLayer = useQueryLayer("modifica");
const weekPage = computed(() => nextUi.value && mode.value === "week");
const sendOnly = computed(() => (typeof route.query.solo === "string" ? [route.query.solo] : undefined));
/** Seduta ed editor insieme, in un passo solo: «indietro» riporta alla settimana com'era. */
function openEditor(id: string) {
  void router.push({ query: { ...route.query, seduta: id, modifica: "1" } });
}
/** Uscendo dalla modifica la settimana segue la seduta, se il coach le ha cambiato giorno, e il fuoco torna sul pulsante. */
watch(() => editLayer.value.value, async (open) => {
  if (open || !weekPage.value) return;
  const w = store.byId(workoutLayer.value.value ?? "");
  const week = w ? weekStartISO(w.planned_date) : weekStart.value;
  if (week !== weekStart.value) showWeek(week);
  await nextTick();
  document.querySelector<HTMLElement>(".nx-week-side [data-edit]")?.focus();
});
/** Nella nuova interfaccia lo Storico sta nel Percorso (ADR 0093). */
const openHistory = () => void router.push({ name: "athlete", params: { id: route.params.id, tab: "panoramica" }, query: { vista: "storico" } });
function openReview(only?: string) {
  void router.push({ query: { ...route.query, dialogo: "sincronizza", ...(only ? { solo: only } : {}) } });
}
const openId = computed(() => (workoutLayer.value.value && store.byId(workoutLayer.value.value) ? workoutLayer.value.value : null));
// Una seduta eliminata non resta nell'indirizzo: chi l'ha eliminata non c'e' piu' e non puo' chiuderla da se'.
watch(() => !!workoutLayer.value.value && !openId.value && !store.loading && !store.loadError && store.isLoadedFor(athletes.currentId), (gone) => {
  if (gone) workoutLayer.close();
});
// Una seduta aperta da un link sta nella sua settimana, anche se il link non la dice.
watch(openId, (id) => {
  const w = id && weekPage.value ? store.byId(id) : undefined;
  if (w && weekStartISO(w.planned_date) !== weekStart.value) showWeek(weekStartISO(w.planned_date));
}, { immediate: true });
const DIALOG_KINDS: Record<string, GenerationKind> = { genera: "initial", prosegui: "continue", ripianifica: "regenerate" };
const genKind = computed<GenerationKind>(() => DIALOG_KINDS[dialogLayer.value.value ?? ""] ?? "initial");
/** Un'assenza da cambiare, o nuova da quel giorno (ADR 0097): le finestre sono in AbsenceFlow. */
const openAbsence = (id: string | null, date?: string, report?: string) => void router.push({ query: { ...route.query, dialogo: "assenza", assenza: id ?? date, ...(report ? { segnalazione: report } : {}) } });
const openReturn = (id: string) => void router.push({ query: { ...route.query, dialogo: "rientro", assenza: id } });
const dialog = computed<"regen" | "sync" | "reduce" | null>(() =>
  dialogLayer.value.value === "sincronizza" ? "sync" : (dialogLayer.value.value === "riduci" || dialogLayer.value.value === "intera") && nextUi.value ? "reduce" : dialogLayer.value.value && dialogLayer.value.value in DIALOG_KINDS ? "regen" : null
);
/** Nella nuova interfaccia un piano si chiede e si legge a pagina intera (ADR 0094). */
const planPage = computed(() => nextUi.value && dialog.value === "regen");
/** «Riduci la settimana» anche da qui, quando si puo' (ADR 0083). */
const ahead = computed(() => weekAhead({ plans: store.plans, workouts: store.workouts, start: weekStart.value, today: today.value }));
const canReduce = computed(() => nextUi.value && ahead.value.state === "ok");
const canRestore = computed(() => nextUi.value && ahead.value.state === "reduced" && ahead.value.editable.length > 0 && today.value <= ahead.value.end);
const askToSave = useSavedProfile();
async function openGeneration(kind: GenerationKind) {
  if (!(await askToSave())) return;
  dialogLayer.open(Object.keys(DIALOG_KINDS).find((k) => DIALOG_KINDS[k] === kind)!);
}

const weekEnd = computed(() => addDaysISO(weekStart.value, 6));
const isThisWeek = computed(() => weekStart.value === weekStartISO(today.value));
// La chiave salvata: con una appena scritta e non salvata il server non puo' inviare nulla.
const hasKey = computed(() => !!athletes.athletes[athletes.currentId ?? ""]?.integrations?.intervals_icu_api_key?.trim());
const hasAnything = computed(() => store.workouts.length > 0 || store.plans.length > 0);
const hasActiveWorkouts = computed(() => store.workouts.some((w) => isActiveStatus(w.status)));

const inWeek = computed(() => store.workouts.filter((w) => w.planned_date >= weekStart.value && w.planned_date <= weekEnd.value));
// La settimana mostra solo le sedute attive: annullate e sostituite si vedono nello storico. Restano in
// `inWeek` perche' «Sincronizza» le rimuova da Intervals.icu.
const activeInWeek = computed(() => inWeek.value.filter((w) => isActiveStatus(w.status)));
const approvableDrafts = computed(() =>
  activeInWeek.value.filter((w) => w.status === "draft" && !w.needs_review && !Object.keys(validateWorkout(w)).length)
);
const toSyncCount = computed(() =>
  inWeek.value.filter((w) => {
    const s = localSyncState(w, store.syncRows[w.id], today.value);
    // Un giorno passato non si invia piu' (ADR 0090).
    return (w.status === "approved" && !w.completed_at && w.planned_date >= today.value && (s === "none" || s === "outdated" || s === "error")) || s === "pending_delete";
  }).length
);
/** Sotto «Sedute»: che cosa manca perche' l'atleta le abbia. Una bozza non e' su Intervals.icu (ADR 0088). */
const sendDetail = computed(() => {
  if (!activeInWeek.value.length && !toSyncCount.value) return "";
  const drafts = activeInWeek.value.filter((w) => w.status === "draft").length;
  const missing = [toSyncCount.value ? `${toSyncCount.value} da sincronizzare` : "", drafts ? `${drafts} in bozza` : ""].filter(Boolean).join(", ");
  return missing || (hasKey.value && !weekTally.value.unsent ? "allineata con Intervals.icu" : "");
});
// Riferimento della barra mini (ADR 0055): la seduta piu' lunga della lista mostrata.
const pace = computed(() => (athletes.currentId ? athletes.paceContexts[athletes.currentId] : null));
const weekScale = computed(() => miniBarScaleSeconds(activeInWeek.value, pace.value));
const weekSeconds = computed(() => activeInWeek.value.reduce((sum, w) => sum + workoutTotals(w, athletes.paceContexts[w.athlete_id]).seconds, 0));
// Riepilogo della settimana (ADR 0056, 0062): svolte e intensita' prevista nei tre domini.
const weekTally = computed(() => executionTally(activeInWeek.value, today.value, store.neverSent, offStore.isOut));
const limits = computed(() => zoneLimits(athletes.currentId ? athletes.athletes[athletes.currentId] : null));
const weekShares = computed(() =>
  weekIntensity(activeInWeek.value, (w) => workoutBands(w, settings.settings.zone_models, limits.value), () => pace.value)
);
const weekPlan = computed(() => {
  const ids = new Set(activeInWeek.value.map((w) => w.plan_id).filter(Boolean));
  // Una settimana senza sedute e' del piano attivo, se il piano la copre.
  const covers = (p: (typeof store.plans)[number]) => p.status === "active" && p.weeks_meta.some((m) => m.week_start === weekStart.value);
  return store.plans.find((p) => ids.has(p.id) && p.status === "active") ?? store.plans.find((p) => ids.has(p.id)) ?? store.plans.find(covers) ?? null;
});
const weekMeta = computed(() => weekPlan.value?.weeks_meta.find((m) => m.week_start === weekStart.value) ?? null);
const days = computed(() =>
  DAY_LABELS.map(([, label], i) => {
    const date = addDaysISO(weekStart.value, i);
    const items = activeInWeek.value.filter((w) => w.planned_date === date).sort((a, b) => a.slot - b.slot);
    return { date, label, items };
  })
);

function shiftWeek(delta: number) {
  showWeek(addDaysISO(weekStart.value, delta * 7));
}
async function approve(id: string) {
  const r = await store.approve([id]);
  showToast(r.ok ? "Seduta approvata." : r.message, r.ok ? "info" : "error");
}
/** Nella nuova Settimana si approva solo cio' che l'atleta puo' ancora fare. */
const upcomingDrafts = computed(() => approvableDrafts.value.filter((w) => w.planned_date >= today.value).map((w) => w.id));
async function approveWeek(ids = approvableDrafts.value.map((w) => w.id)) {
  const r = await store.approve(ids);
  showToast(r.ok ? `${r.value === 1 ? "Una seduta approvata" : r.value + " sedute approvate"}.` : r.message, r.ok ? "info" : "error");
}
function onApplied(fromDate: string) {
  const week = weekStartISO(fromDate);
  mode.value = "week";
  weekStart.value = week;
  // La pagina del piano lascia il posto alla sua prima settimana: «indietro» torna a dov'era prima.
  if (!nextUi.value) return dialogLayer.close();
  const show = () => void router.replace({ query: { settimana: week } });
  if (!route.query.voce) return show();
  // Una seduta aperta sopra la proposta ha la sua voce nella cronologia: prima si chiude quella.
  const stop = router.afterEach(() => { stop(); show(); });
  voiceLayer.close();
}

// ---------- Storico ----------
// Un solo selettore al posto dei filtri a chip (D-03: pochi controlli nello storico), con i filtri
// raggruppati per asse e il conteggio di ognuno.
type Filter = { key: string; label: string; test: (w: WorkoutRecord) => boolean };
const ALL: Filter = { key: "all", label: "Tutte", test: () => true };
const FILTER_GROUPS: { label: string; filters: Filter[] }[] = [
  { label: "Da sistemare", filters: [
    { key: "review", label: "Bozze", test: (w) => w.status === "draft" },
    { key: "needs_review", label: STATE_LABELS.needsReview, test: (w) => !!w.needs_review && isActiveStatus(w.status) },
    { key: "outdated", label: "Da aggiornare su Intervals.icu", test: (w) => localSyncState(w, store.syncRows[w.id], today.value) === "outdated" },
    { key: "error", label: "Invii non riusciti", test: (w) => localSyncState(w, store.syncRows[w.id], today.value) === "error" }
  ] },
  { label: "Approvazione e invio", filters: [
    { key: "approved", label: "Approvate", test: (w) => w.status === "approved" },
    { key: "synced", label: "Su Intervals.icu", test: (w) => localSyncState(w, store.syncRows[w.id], today.value) === "synced" }
  ] },
  { label: "Esecuzione", filters: [
    { key: "planned", label: "In programma", test: (w) => execState(w, today.value) === "planned" || execState(w, today.value) === "today" },
    { key: "done", label: "Svolte", test: (w) => execState(w, today.value) === "done" && !isPartlyDone(w) },
    { key: "partial", label: "Svolte in parte", test: (w) => isPartlyDone(w) },
    { key: "unrecorded", label: "Non registrate", test: (w) => execState(w, today.value, store.neverSent(w), offStore.isOut(w)) === "unrecorded" },
    { key: "unsent", label: "Mai inviate", test: (w) => w.status === "approved" && execState(w, today.value, store.neverSent(w)) === "unsent" }
  ] },
  { label: "Chiuse", filters: [{ key: "closed", label: "Annullate o sostituite", test: (w) => !isActiveStatus(w.status) }] }
];
const FILTERS: Filter[] = [ALL, ...FILTER_GROUPS.flatMap((g) => g.filters)];
const countOf = (f: Filter) => historyBase.value.filter(f.test).length;
const filter = ref("all");
const planFilter = ref("all");
const historyBase = computed(() => store.workouts.filter((w) => planFilter.value === "all" || w.plan_id === planFilter.value));
const historyGroups = computed(() => {
  const f = FILTERS.find((x) => x.key === filter.value)!;
  const groups = new Map<string, WorkoutRecord[]>();
  historyBase.value
    .filter(f.test)
    .sort((a, b) => b.planned_date.localeCompare(a.planned_date) || a.slot - b.slot)
    .forEach((w) => {
      const ws = weekStartISO(w.planned_date);
      if (!groups.has(ws)) groups.set(ws, []);
      groups.get(ws)!.push(w);
    });
  // Svolte della settimana su tutte le sue sedute del piano scelto, non solo su quelle del filtro (ADR 0056).
  const tally = (ws: string) => executionTally(historyBase.value.filter((w) => weekStartISO(w.planned_date) === ws), today.value, store.neverSent, offStore.isOut);
  return [...groups.entries()].map(([ws, items]) => ({ ws, items, scale: miniBarScaleSeconds(items, pace.value), tally: tally(ws) }));
});
function planLabel(p: (typeof store.plans)[number]) {
  if (p.status === "active") return `${p.name} (attivo)`;
  return p.end_date ? `${p.name}, chiuso al ${formatDate(p.end_date, false)}` : `${p.name} (archiviato)`;
}
function rangeText(ws: string) {
  return `${formatDate(ws, false)} – ${formatDate(addDaysISO(ws, 6), false)}`;
}
</script>

<template>
  <PlanPage v-if="planPage" :key="genKind" :kind="genKind" :from="replanFrom" @close="dialogLayer.close()" @applied="onApplied" @go-profile="emit('go-profile', $event)" />
  <div v-else class="plan-tab">
    <!-- Barra (ADR 0062): Settimana/Storico per primo, poi la settimana; a destra il menu «Piano» e, nella
         vista Settimana, «Sincronizza settimana», sempre presente (disattivato se non c'e' nulla da inviare).
         Nessun elemento compare o sparisce passando da una settimana all'altra. -->
    <div v-if="!weekPage || (!hasAnything && store.isLoadedFor(athletes.currentId))" class="plan-toolbar">
      <div v-if="!nextUi" class="segmented plan-mode" role="group" aria-label="Vista del piano">
        <button type="button" :aria-pressed="mode === 'week'" @click="mode = 'week'">Settimana</button>
        <button type="button" :aria-pressed="mode === 'history'" @click="mode = 'history'">Storico</button>
      </div>
      <div v-if="mode === 'week'" class="week-nav">
        <button type="button" class="icon-btn" aria-label="Settimana precedente" @click="shiftWeek(-1)"><ChevronLeft :size="18" aria-hidden="true" /></button>
        <span class="week-title" aria-live="polite">{{ rangeText(weekStart) }}</span>
        <button type="button" class="icon-btn" aria-label="Settimana successiva" @click="shiftWeek(1)"><ChevronRight :size="18" aria-hidden="true" /></button>
        <!-- Sempre presente, disattivato nella settimana di oggi (ADR 0056). -->
        <button type="button" class="ghost" :disabled="isThisWeek" @click="showWeek(weekStartISO(today))">Oggi</button>
      </div>
      <div class="toolbar-actions">
        <!-- Sempre presente, anche senza sedute attive: la guida si trova in un posto solo (ADR 0085). -->
        <DisclosureMenu label="Piano" class="plan-menu">
          <template v-if="hasActiveWorkouts">
            <button type="button" class="secondary" @click="openGeneration('continue')"><CalendarPlus :size="16" aria-hidden="true" />Prosegui il piano</button>
            <button type="button" class="secondary" @click="openGeneration('regenerate')"><CalendarSync :size="16" aria-hidden="true" />Ripianifica da…</button>
          </template>
          <button v-else type="button" class="secondary" @click="openGeneration('initial')"><Sparkles :size="16" aria-hidden="true" />Genera il piano</button>
          <button type="button" class="secondary" @click="guideLayer.open('piano')"><Info :size="16" aria-hidden="true" />Come si fa un piano</button>
        </DisclosureMenu>
        <!-- In riga dice «Sincronizza» (la settimana e' accanto); a tutta riga, sul telefono, il nome intero. -->
        <button v-if="mode === 'week'" type="button" class="primary plan-sync" aria-label="Sincronizza settimana" :disabled="!hasKey || !inWeek.length" @click="dialogLayer.open('sincronizza')">
          <CloudUpload :size="16" aria-hidden="true" /><span>Sincronizza<span class="plan-sync-week"> settimana</span></span>
        </button>
      </div>
    </div>

    <LoadError v-if="store.loadError" :text="store.loadError" :busy="store.loading" @retry="store.reload()" />
    <p v-else-if="store.loading && !hasAnything" class="helper-text">Carico le sedute…</p>

    <SessionEditor v-else-if="weekPage && openId && editLayer.value.value" :key="openId" :workout-id="openId" @back="editLayer.close()" @send="openReview($event)" />
    <WeekPage v-else-if="weekPage && hasAnything" :week-start="weekStart" :meta="weekMeta" :plan="weekPlan?.name ?? null" :selected="openId" @show-week="showWeek" @open="workoutLayer.open($event)" @back="workoutLayer.close()" @edit="openEditor" @send="openReview($event)" @approve="approveWeek" @absence="openAbsence" @return="openReturn">
      <template #menu>
        <DisclosureMenu label="Piano" class="plan-menu">
          <template v-if="hasActiveWorkouts">
            <button type="button" class="secondary" @click="openGeneration('continue')"><CalendarPlus :size="16" aria-hidden="true" />Prosegui il piano</button>
            <button type="button" class="secondary" @click="openGeneration('regenerate')"><CalendarSync :size="16" aria-hidden="true" />Ripianifica da…</button>
          </template>
          <button v-else type="button" class="secondary" @click="openGeneration('initial')"><Sparkles :size="16" aria-hidden="true" />Genera il piano</button>
          <button v-if="canReduce" type="button" class="secondary" @click="dialogLayer.open('riduci')"><TrendingDown :size="16" aria-hidden="true" />Riduci la settimana</button>
          <button v-if="canRestore" type="button" class="secondary" @click="dialogLayer.open('intera')"><Undo2 :size="16" aria-hidden="true" />Torna com'era</button>
          <button v-if="hasKey && upcomingDrafts.length" type="button" class="secondary" @click="approveWeek(upcomingDrafts)"><CheckCheck :size="16" aria-hidden="true" />{{ upcomingDrafts.length === 1 ? "Approva la bozza senza inviare" : `Approva le ${upcomingDrafts.length} bozze senza inviare` }}</button>
          <button v-if="hasKey && inWeek.length" type="button" class="secondary" @click="openReview()"><CloudUpload :size="16" aria-hidden="true" />Controlla il calendario</button>
          <button type="button" class="secondary" @click="openHistory"><History :size="16" aria-hidden="true" />Storico</button>
          <button type="button" class="secondary" @click="guideLayer.open('piano')"><Info :size="16" aria-hidden="true" />Come si fa un piano</button>
        </DisclosureMenu>
      </template>
      <template v-if="!hasKey" #note>
        <p class="nx-note">Per inviare serve la chiave Intervals.icu dell'atleta: <button type="button" class="nx-link" @click="emit('go-profile', 'sec-intervals')">aggiungila nella scheda</button>.</p>
      </template>
    </WeekPage>

    <template v-else-if="mode === 'week'">
      <!-- Riepilogo (ADR 0062): il piano su una riga, poi quattro cifre in colonne fisse, sempre presenti
           (un dato che manca e' «—»): passando da un atleta o da una settimana all'altra non si sposta nulla. -->
      <div v-if="hasAnything" class="week-summary">
        <p class="week-meta">
          <span v-if="weekPlan"><strong>{{ weekPlan.name }}</strong><template v-if="weekMeta?.label">, {{ weekMeta.label }}</template></span>
          <span v-else>Nessun piano in questa settimana</span>
          <span v-if="weekMeta?.is_deload" class="deload-badge">Scarico</span>
          <span v-else-if="weekMeta?.reduced" class="deload-badge">Ridotta</span>
        </p>
        <dl class="figures week-figures">
          <div>
            <dt>Sedute</dt>
            <dd>{{ activeInWeek.length }}</dd>
            <dd v-if="sendDetail" class="figure-detail">{{ sendDetail }}</dd>
          </div>
          <div>
            <dt>Tempo</dt>
            <dd>{{ activeInWeek.length ? formatMinutes(weekSeconds) : "—" }}</dd>
          </div>
          <div>
            <dt>Svolte</dt>
            <dd>{{ weekTally.due ? `${weekTally.done} di ${weekTally.due}` : "—" }}</dd>
            <dd v-if="tallyDetail(weekTally)" class="figure-detail">{{ tallyDetail(weekTally) }}</dd>
          </div>
          <div class="week-intensity">
            <dt>Intensità prevista</dt>
            <dd v-if="weekShares" class="int-bar" aria-hidden="true">
              <span v-for="(s, i) in weekShares" v-show="s > 0" :key="i" class="int-seg" :class="`int-${i}`" :style="{ flexGrow: s }"></span>
            </dd>
            <dd v-if="weekShares" class="figure-detail">{{ intensityText(weekShares, true) }}</dd>
            <dd v-else>—</dd>
          </div>
        </dl>
      </div>
      <p v-if="!hasKey && inWeek.length" class="helper-text">
        Per sincronizzare serve la chiave Intervals.icu dell'atleta:
        <button type="button" class="link-btn" @click="emit('go-profile', 'sec-intervals')">aggiungila nel Profilo</button>.
      </p>
      <!-- Con una sola bozza basta «Approva» sulla sua riga (ADR 0056). -->
      <div v-if="approvableDrafts.length > 1" class="attention" role="note">
        <span>{{ approvableDrafts.length }} sedute sono in bozza: non verranno inviate a Intervals.icu finché non le approvi.</span>
        <button type="button" class="secondary" @click="approveWeek()"><CheckCheck :size="16" aria-hidden="true" />Approva le {{ approvableDrafts.length }}</button>
      </div>

      <div v-if="!hasAnything" class="unit plan-empty">
        <p><strong>Nessun piano.</strong> Scegli da quando partire e per quante settimane: Claude propone le sedute, tu le controlli e le approvi.</p>
        <div class="plan-empty-actions">
          <button type="button" class="primary" @click="openGeneration('initial')"><Sparkles :size="16" aria-hidden="true" />Genera il piano</button>
          <button type="button" class="secondary" @click="guideLayer.open('piano')"><Info :size="16" aria-hidden="true" />Come si fa un piano</button>
        </div>
      </div>
      <div v-else-if="!activeInWeek.length" class="unit plan-empty"><p>Nessuna seduta in questa settimana.</p></div>
      <div v-else class="week-unit">
        <div v-for="d in days" :key="d.date" class="week-day" :class="{ today: d.date === today, 'rest-day': !d.items.length }">
          <div class="week-day-label">
            {{ d.label }}<span class="week-day-date">{{ formatDate(d.date, false) }}</span>
            <span v-if="d.date === today" class="today-tag">Oggi</span>
          </div>
          <div class="week-day-items">
            <p v-if="!d.items.length" class="rest">Riposo</p>
            <WorkoutRow v-for="w in d.items" :key="w.id" :workout="w" :sync="store.syncRows[w.id]" :scale-seconds="weekScale" @open="workoutLayer.open($event)" @approve="approve" />
          </div>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="history-tools">
        <label class="field history-plan">
          <span class="field-label">Piano</span>
          <select v-model="planFilter">
            <option value="all">Tutti i piani</option>
            <option v-for="p in store.plans" :key="p.id" :value="p.id">{{ planLabel(p) }}</option>
          </select>
        </label>
        <label class="field history-plan">
          <span class="field-label">Sedute</span>
          <select v-model="filter">
            <option :value="ALL.key">{{ ALL.label }} ({{ countOf(ALL) }})</option>
            <optgroup v-for="g in FILTER_GROUPS" :key="g.label" :label="g.label">
              <option v-for="f in g.filters" :key="f.key" :value="f.key">{{ f.label }} ({{ countOf(f) }})</option>
            </optgroup>
          </select>
        </label>
      </div>
      <div v-if="!historyGroups.length" class="unit plan-empty"><p>Nessuna seduta corrisponde al filtro.</p></div>
      <div v-for="g in historyGroups" :key="g.ws" class="history-week">
        <h2>{{ rangeText(g.ws) }}<span v-if="g.tally.due" class="history-tally">Svolte {{ g.tally.done }} di {{ g.tally.due }}{{ tallyDetail(g.tally) ? `, ${tallyDetail(g.tally)}` : "" }}</span></h2>
        <div class="week-unit">
          <WorkoutRow v-for="w in g.items" :key="w.id" :workout="w" :sync="store.syncRows[w.id]" :scale-seconds="g.scale" show-date @open="workoutLayer.open($event)" @approve="approve" />
        </div>
      </div>
    </template>

    <WorkoutDrawer v-if="openId && !weekPage" :key="openId" :workout-id="openId" @close="workoutLayer.close()" @open="workoutLayer.open($event)" />
    <RegenerateDialog v-if="dialog === 'regen'" :key="genKind" :kind="genKind" :from="replanFrom" @close="dialogLayer.close()" @applied="onApplied" />
    <SendReviewDialog v-if="dialog === 'sync' && nextUi && athletes.currentId" :athlete-id="athletes.currentId" :from="weekStart" :to="weekEnd" :only="sendOnly" @close="dialogLayer.close()" />
    <ReduceWeekDialog v-else-if="dialog === 'reduce' && athletes.currentId" :athlete-id="athletes.currentId" :start="weekStart" :undo="dialogLayer.value.value === 'intera'" @close="dialogLayer.close()" />
    <SyncWeekDialog v-else-if="dialog === 'sync'" :week-start="weekStart" @close="dialogLayer.close()" />
    <AbsenceFlow v-if="nextUi && athletes.currentId" :key="athletes.currentId" :athlete-id="athletes.currentId" />
  </div>
</template>
