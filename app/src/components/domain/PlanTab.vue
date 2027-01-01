<script setup lang="ts">
// Le sedute di un atleta (ADR 0092): la settimana, la modifica di una seduta, la pagina del piano e le finestre che si aprono
// da qui. Tutto sta nell'indirizzo, cosi' «indietro» chiude l'ultima cosa aperta.
import { computed, nextTick, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ChevronDown } from "../ui/icons";
import { addDaysISO, isISODate, weekStartISO } from "@shared/workouts/calendar.ts";
import { validateWorkout } from "@shared/workouts/structure.ts";
import { useWorkoutsStore, type GenerationKind } from "../../stores/workouts";
import { useAthletesStore } from "../../stores/athletes";
import { showToast } from "../../composables/useToast";
import { useQueryLayer } from "../../composables/useQueryLayer";
import { useToday } from "../../composables/useToday";
import { useSavedProfile } from "../../composables/useSavedProfile";
import { isActiveStatus } from "../../domain/regeneration";
import { weekAhead } from "../../domain/reduceWeek";
import PlanPage from "./PlanPage.vue";
import AbsenceFlow from "./AbsenceFlow.vue";
import SendReviewDialog from "./SendReviewDialog.vue";
import WeekPage from "./WeekPage.vue";
import SessionEditor from "./SessionEditor.vue";
import ReduceWeek from "./ReduceWeek.vue";
import LoadError from "../ui/LoadError.vue";
import PopMenu from "../ui/PopMenu.vue";

const emit = defineEmits<{ (e: "go-profile", section: string, sport?: string): void }>();

const store = useWorkoutsStore();
const athletes = useAthletesStore();
const today = useToday();
const route = useRoute();
const router = useRouter();
const athleteId = computed(() => athletes.currentId!);

// ---------- Settimana ----------
// Dal link (?settimana=AAAA-MM-GG), altrimenti quella di oggi. Resta nell'indirizzo: la testata sa dove si e'.
const linkedWeek = computed(() => (typeof route.query.settimana === "string" && isISODate(route.query.settimana) ? weekStartISO(route.query.settimana) : null));
const weekStart = ref(linkedWeek.value ?? weekStartISO(today.value));
const weekEnd = computed(() => addDaysISO(weekStart.value, 6));
watch(linkedWeek, (week) => { if (week) weekStart.value = week; });
function showWeek(week: string) {
  weekStart.value = week;
  // Cambiando settimana la seduta scelta nell'altra si chiude.
  const { seduta, ...query } = route.query;
  const open = typeof seduta === "string" ? store.byId(seduta) : undefined;
  void router.replace({ query: { ...query, ...(open && weekStartISO(open.planned_date) === week ? { seduta } : {}), settimana: week } });
}

// ---------- Livelli nell'indirizzo (?seduta=…, ?modifica=1, ?dialogo=…) ----------
const workoutLayer = useQueryLayer("seduta");
const editLayer = useQueryLayer("modifica");
// `da`: primo giorno di «Ripianifica» quando un link lo indica (ADR 0088).
const dialogLayer = useQueryLayer("dialogo", ["da", "solo", "voce", "assenza", "segnalazione"]);
const replanFrom = computed(() => (typeof route.query.da === "string" && isISODate(route.query.da) ? route.query.da : null));
const guideLayer = useQueryLayer("guida");
/** La seduta o la settimana aperta nella pagina del piano. */
const voiceLayer = useQueryLayer("voce");
const sendOnly = computed(() => (typeof route.query.solo === "string" ? [route.query.solo] : undefined));
/** Seduta ed editor insieme, in un passo solo: «indietro» riporta alla settimana com'era. */
function openEditor(id: string) {
  void router.push({ query: { ...route.query, seduta: id, modifica: "1" } });
}
/** Uscendo dalla modifica la settimana segue la seduta, se il coach le ha cambiato giorno, e il fuoco torna sul pulsante. */
watch(() => editLayer.value.value, async (open) => {
  if (open) return;
  const w = store.byId(workoutLayer.value.value ?? "");
  const week = w ? weekStartISO(w.planned_date) : weekStart.value;
  if (week !== weekStart.value) showWeek(week);
  await nextTick();
  document.querySelector<HTMLElement>(".nx-week-side [data-edit]")?.focus();
});
/** Lo Storico sta nel Percorso (ADR 0093). */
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
  const w = id ? store.byId(id) : undefined;
  if (w && weekStartISO(w.planned_date) !== weekStart.value) showWeek(weekStartISO(w.planned_date));
}, { immediate: true });
/** Un'assenza da cambiare, o nuova da quel giorno (ADR 0097): le finestre sono in AbsenceFlow. */
const openAbsence = (id: string | null, date?: string, report?: string) => void router.push({ query: { ...route.query, dialogo: "assenza", assenza: id ?? date, ...(report ? { segnalazione: report } : {}) } });
const openReturn = (id: string) => void router.push({ query: { ...route.query, dialogo: "rientro", assenza: id } });

// ---------- Piano: si chiede e si legge a pagina intera (ADR 0094) ----------
const DIALOG_KINDS: Record<string, GenerationKind> = { genera: "initial", prosegui: "continue", ripianifica: "regenerate" };
const planKind = computed<GenerationKind | null>(() => DIALOG_KINDS[dialogLayer.value.value ?? ""] ?? null);
const askToSave = useSavedProfile();
async function openPlan(dialog: string) {
  if (await askToSave()) dialogLayer.open(dialog);
}
function onApplied(fromDate: string) {
  const week = weekStartISO(fromDate);
  weekStart.value = week;
  // La pagina del piano lascia il posto alla sua prima settimana: «indietro» torna a dov'era prima.
  const show = () => void router.replace({ query: { settimana: week } });
  if (!route.query.voce) return show();
  // Una seduta aperta sopra la proposta ha la sua voce nella cronologia: prima si chiude quella.
  const stop = router.afterEach(() => { stop(); show(); });
  voiceLayer.close();
}

// ---------- La settimana mostrata ----------
// La chiave salvata: con una appena scritta e non salvata il server non puo' inviare nulla.
const hasKey = computed(() => !!athletes.athletes[athleteId.value]?.integrations?.intervals_icu_api_key?.trim());
const hasAnything = computed(() => store.workouts.length > 0 || store.plans.length > 0);
const hasActiveWorkouts = computed(() => store.workouts.some((w) => isActiveStatus(w.status)));
const inWeek = computed(() => store.workouts.filter((w) => w.planned_date >= weekStart.value && w.planned_date <= weekEnd.value));
const activeInWeek = computed(() => inWeek.value.filter((w) => isActiveStatus(w.status)));
const weekPlan = computed(() => {
  const ids = new Set(activeInWeek.value.map((w) => w.plan_id).filter(Boolean));
  // Una settimana senza sedute e' del piano attivo, se il piano la copre.
  const covers = (p: (typeof store.plans)[number]) => p.status === "active" && p.weeks_meta.some((m) => m.week_start === weekStart.value);
  return store.plans.find((p) => ids.has(p.id) && p.status === "active") ?? store.plans.find((p) => ids.has(p.id)) ?? store.plans.find(covers) ?? null;
});
const weekMeta = computed(() => weekPlan.value?.weeks_meta.find((m) => m.week_start === weekStart.value) ?? null);
/** «Riduci la settimana» anche da qui, quando si puo' (ADR 0083). */
const ahead = computed(() => weekAhead({ plans: store.plans, workouts: store.workouts, start: weekStart.value, today: today.value }));
const canRestore = computed(() => ahead.value.state === "reduced" && ahead.value.editable.length > 0 && today.value <= ahead.value.end);
/** «Riduci» e «Torna com'era» stanno nella pagina, al posto delle sedute (ADR 0109). Chiuse, il fuoco torna al comando. */
const reducing = computed(() => (["riduci", "intera"].includes(dialogLayer.value.value ?? "") && store.isLoadedFor(athleteId.value) ? dialogLayer.value.value! : null));
watch(reducing, async (now, was) => {
  if (now || !was) return;
  await nextTick();
  document.querySelector<HTMLElement>(".nx-week-menu [data-reduce], .nx-week-menu .nx-button")?.focus({ preventScroll: true });
});
/** Si approva solo cio' che l'atleta puo' ancora fare. */
const upcomingDrafts = computed(() => activeInWeek.value
  .filter((w) => w.status === "draft" && !w.needs_review && w.planned_date >= today.value && !Object.keys(validateWorkout(w)).length).map((w) => w.id));
async function approveWeek(ids: string[]) {
  const r = await store.approve(ids);
  showToast(r.ok ? `${r.value === 1 ? "Una seduta approvata" : r.value + " sedute approvate"}.` : r.message, r.ok ? "info" : "error");
}
</script>

<template>
  <PlanPage v-if="planKind" :key="planKind" :kind="planKind" :from="replanFrom" @close="dialogLayer.close()" @applied="onApplied" @go-profile="(section, sport) => emit('go-profile', section, sport)" />
  <template v-else>
    <!-- Prima degli errori: una rilettura non riuscita mentre si invia non la toglie. -->
    <ReduceWeek v-if="reducing" :key="reducing" :athlete-id="athleteId" :start="weekStart" :undo="reducing === 'intera'" @close="dialogLayer.close()" />
    <LoadError v-else-if="store.loadError" :text="store.loadError" :busy="store.loading" @retry="store.reload()" />
    <p v-else-if="!store.isLoadedFor(athleteId)" class="nx-empty" role="status">Carico le sedute…</p>
    <SessionEditor v-else-if="openId && editLayer.value.value" :key="openId" :workout-id="openId" @back="editLayer.close()" @send="openReview($event)" />
    <WeekPage v-else :week-start="weekStart" :meta="weekMeta" :plan="weekPlan?.name ?? null" :selected="openId" @show-week="showWeek" @open="workoutLayer.open($event)" @back="workoutLayer.close()" @edit="openEditor" @send="openReview($event)" @approve="approveWeek" @absence="openAbsence" @return="openReturn">
      <template #reduce>
        <button v-if="ahead.state === 'ok'" type="button" class="nx-link" data-reduce @click="dialogLayer.open('riduci')">Riduci la settimana</button>
        <button v-if="canRestore" type="button" class="nx-link" data-reduce @click="dialogLayer.open('intera')">Torna com'era</button>
      </template>
      <template #menu>
        <PopMenu trigger-class="nx-button">
          <template #trigger>Piano<ChevronDown :size="18" aria-hidden="true" /></template>
          <template v-if="hasActiveWorkouts">
            <button type="button" @click="openPlan('prosegui')">Prosegui il piano</button>
            <button type="button" @click="openPlan('ripianifica')">Ripianifica da…</button>
          </template>
          <button v-else type="button" @click="openPlan('genera')">Genera il piano</button>
          <button v-if="hasKey && upcomingDrafts.length" type="button" @click="approveWeek(upcomingDrafts)">{{ upcomingDrafts.length === 1 ? "Approva la bozza senza inviare" : `Approva le ${upcomingDrafts.length} bozze senza inviare` }}</button>
          <button v-if="hasKey && inWeek.length" type="button" @click="openReview()">Controlla il calendario</button>
          <button v-if="hasAnything" type="button" @click="openHistory">Storico</button>
          <button type="button" @click="guideLayer.open('piano')">Come si fa un piano</button>
        </PopMenu>
      </template>
      <template v-if="!hasAnything || !hasKey" #note>
        <!-- Senza piano si parte da qui; il resto della pagina c'e' gia'. -->
        <div v-if="!hasAnything" class="nx-start">
          <h3>Nessun piano</h3>
          <p>Scegli da quando partire e per quante settimane. Claude propone le sedute, tu le controlli e le approvi.</p>
          <p class="nx-command-row"><button type="button" class="nx-button solid" @click="openPlan('genera')">Genera il piano</button><button type="button" class="nx-link" @click="guideLayer.open('piano')">Come si fa un piano</button></p>
        </div>
        <p v-if="!hasKey" class="nx-note">Per inviare serve la chiave Intervals.icu dell'atleta: <button type="button" class="nx-link" @click="emit('go-profile', 'sec-intervals')">aggiungila nella scheda</button>.</p>
      </template>
    </WeekPage>

    <SendReviewDialog v-if="dialogLayer.value.value === 'sincronizza'" :athlete-id="athleteId" :from="weekStart" :to="weekEnd" :only="sendOnly" @close="dialogLayer.close()" />
    <AbsenceFlow :key="athleteId" :athlete-id="athleteId" />
  </template>
</template>
