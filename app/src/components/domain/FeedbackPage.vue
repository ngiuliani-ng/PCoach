<script setup lang="ts">
// Feedback di una settimana (ADR 0093): a sinistra com'e' andata, cominciando da cio' che non e' andato come previsto; a
// destra il messaggio per l'atleta. Una settimana alla volta, anche vecchia: si cambia con le frecce o dall'indirizzo.
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ChevronLeft, ChevronRight, Info } from "../ui/icons";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import { weekMetaOf } from "@shared/workouts/planWeek.ts";
import { phaseName } from "../../domain/pathWeeks";
import { weekAhead } from "../../domain/reduceWeek";
import { MOOD_CHOICES } from "../../domain/ownSay";
import { dayText, hoursText, minutesOf } from "../../domain/sessionText";
import { weekScale } from "../../domain/sessionShape";
import { weekSpan } from "../../domain/squad";
import { doneText, restText } from "../../domain/weekResult";
import { disciplineLabel } from "../../constants";
import { useReportsStore } from "../../stores/reports";
import { useReviewsStore, type ReviewRecord } from "../../stores/reviews";
import { useWorkoutsStore } from "../../stores/workouts";
import { useWeekResults } from "../../composables/useWeekResults";
import AdherenceTrend from "./AdherenceTrend.vue";
import FeedbackMessage from "./FeedbackMessage.vue";
import FeedbackWeekData from "./FeedbackWeekData.vue";
import SessionRows from "./SessionRows.vue";
import LoadError from "../ui/LoadError.vue";
import PopMenu from "../ui/PopMenu.vue";

const props = defineProps<{ athleteId: string }>();
const reviews = useReviewsStore();
const reports = useReportsStore();
const store = useWorkoutsStore();
const route = useRoute();
const router = useRouter();
const { today, pace, resultOf } = useWeekResults();

// ---------- Quale settimana ----------
const list = computed(() => reviews.current);
/** Un link puo' indicare una versione riscritta: vale quella di adesso, della stessa settimana. */
const asked = computed(() => (typeof route.query.feedback === "string" ? route.query.feedback : null));
/** Con una finestra aperta la settimana resta quella, anche se intanto arriva un feedback nuovo. */
const held = ref<string | null>(null);
watch(() => !!route.query.dialogo, (open) => { held.value = open ? review.value?.period_start ?? null : null; });
const review = computed<ReviewRecord | null>(() => {
  if (!asked.value) return list.value.find((r) => r.period_start === held.value) ?? list.value[0] ?? null;
  const start = reviews.reviews.find((r) => r.id === asked.value)?.period_start;
  return (start ? list.value.find((r) => r.period_start === start) : null) ?? (looked.value === asked.value ? list.value[0] ?? null : null);
});
/** Arrivata dopo l'apertura della scheda: si rilegge una volta; se non c'e' proprio, la piu' recente. */
const looked = ref<string | null>(null);
watch([asked, () => reviews.loading, () => reviews.reviews.length], async ([id]) => {
  if (!id || reviews.loading || reviews.athleteId !== props.athleteId || looked.value === id || reviews.reviews.some((r) => r.id === id)) return;
  await reviews.refresh();
  looked.value = id;
}, { immediate: true });
const at = computed(() => (review.value ? list.value.indexOf(review.value) : -1));
const show = (r: ReviewRecord | undefined) => r && void router.replace({ query: { feedback: r.id } });
const latest = computed(() => at.value === 0);

// Finche' si prepara si rilegge da solo ogni 30 secondi.
const REFRESH_MS = 30_000;
const preparing = computed(() => list.value.some((r) => r.status === "pending" || r.status === "analyzed"));
let timer: ReturnType<typeof setInterval> | undefined;
watch(preparing, (on) => { clearInterval(timer); if (on) timer = setInterval(() => void reviews.refresh(), REFRESH_MS); }, { immediate: true });
onBeforeUnmount(() => clearInterval(timer));

/** Arrivando da un'altra pagina l'elenco puo' essere di prima: si rilegge, e se non va si dice. */
async function readAgain() { reviews.stale = !(await reviews.refresh()); }
onMounted(() => { if (reviews.athleteId === props.athleteId && !reviews.loading && !reviews.loadError) void readAgain(); });
watch(() => reviews.reviews, () => { reviews.stale = false; });
onBeforeUnmount(() => { reviews.stale = false; });

// ---------- Com'e' andata ----------
const start = computed(() => review.value?.period_start ?? "");
const result = computed(() => resultOf(start.value));
const phase = computed(() => phaseName(weekMetaOf(store.plans, start.value)));
const off = computed(() => result.value?.sessions.filter((s) => s.word) ?? []);
const fine = computed(() => result.value?.sessions.filter((s) => !s.word) ?? []);
const scale = computed(() => weekScale([...(result.value?.sessions ?? []).flatMap((s) => [s.minutes ?? 0, s.planned]), ...(result.value?.extras ?? []).map((x) => x.minutes)]));
const fineText = computed(() => (off.value.length ? `${fine.value.length} come previsto` : fine.value.length === 1 ? "Una seduta, come previsto" : `Tutte e ${fine.value.length} come previsto`));
/** Una valutazione vecchia non si rincorre: conta finche' il messaggio e' da mandare, o e' l'ultimo. */
const changed = computed(() => (review.value?.status === "draft" || latest.value ? result.value?.changed ?? [] : []));
/** «Riduci la settimana che inizia» prende il posto del feedback, che resta montato. */
const reducing = ref(false);
/** Il prossimo RPE che manca; finiti, «Rigenera». */
function afterRpe() {
  (document.querySelector<HTMLElement>('.nx-feedback [aria-label^="Aggiungi RPE"]') ?? document.querySelector<HTMLElement>(".nx-message [data-rewrite]"))?.focus({ preventScroll: true });
}

// ---------- La settimana che inizia ----------
const nextStart = computed(() => addDaysISO(start.value, 7));
const showNext = computed(() => latest.value && !!start.value && today.value <= addDaysISO(nextStart.value, 6));
const next = computed(() => (showNext.value && store.isLoadedFor(props.athleteId) ? weekAhead({ plans: store.plans, workouts: store.workouts, start: nextStart.value, today: today.value }) : null));
const nextText = computed(() => {
  const a = next.value?.active ?? [];
  if (!a.length) return "nessuna seduta";
  return [phaseName(next.value!.meta), next.value!.meta?.reduced && "ridotta", a.length === 1 ? "1 seduta" : `${a.length} sedute`, hoursText(a.reduce((t, w) => t + minutesOf(w, pace.value), 0))].filter(Boolean).join(", ");
});
const nextSports = computed(() => {
  const by = new Map<string, number>();
  for (const w of next.value?.active ?? []) by.set(w.discipline, (by.get(w.discipline) ?? 0) + minutesOf(w, pace.value));
  return [...by].map(([d, m]) => `${disciplineLabel(d)} ${hoursText(m)}`).join(", ");
});
const mostlyMissed = computed(() => !!result.value?.due && result.value.counts.done / result.value.due < 0.5);

// ---------- Altri dati ----------
const input = computed(() => (review.value?.input?.metrics ? review.value.input : null));
const limits = computed(() => review.value?.output?.limitations?.length ? review.value.output.limitations : review.value?.input?.limitations ?? []);
/** Le risposte a «Come stai?» di quella settimana (ADR 0103). */
const moods = computed(() => {
  const list = (reports.moods[props.athleteId] ?? []).filter((m) => m.day >= start.value && m.day < nextStart.value).sort((a, b) => a.day.localeCompare(b.day));
  return MOOD_CHOICES.map(([mood, text]) => [text.toLowerCase(), list.filter((m) => m.mood === mood).map((m) => dayText(m.day).split(" ")[0])] as const)
    .filter(([, days]) => days.length).map(([text, days]) => `${text} ${days.join(" ")}`).join(", ");
});
const adherence = (r: ReviewRecord) => resultOf(r.period_start)?.adherence ?? null;
const toWeek = (week: string) => ({ name: "athlete", params: { id: props.athleteId, tab: "piano" }, query: { settimana: week } });
</script>

<template>
  <LoadError v-if="reviews.loadError && !list.length" :text="reviews.loadError" :busy="reviews.loading" @retry="reviews.load(athleteId)" />
  <p v-else-if="!review && (reviews.loading || list.length)" class="nx-empty" role="status">Caricamento…</p>
  <div v-else-if="!review" class="nx-empty">
    <p class="nx-empty-title">Nessun feedback</p>
    <p>Arriva il lunedì, per la settimana appena conclusa, se aveva sedute approvate.</p>
  </div>
  <div v-else v-show="reducing" id="riduci-qui" class="nx-instead"></div>
  <section v-if="review" v-show="!reducing" class="nx-week nx-feedback both">
    <div class="nx-week-list">
      <header class="nx-week-head">
        <button type="button" class="nx-arrow" aria-label="Feedback prima" :disabled="at >= list.length - 1" @click="show(list[at + 1])"><ChevronLeft :size="20" aria-hidden="true" /></button>
        <h2 aria-live="polite"><span class="visually-hidden">Feedback </span>{{ weekSpan(start, true) }}</h2>
        <button type="button" class="nx-arrow" aria-label="Feedback dopo" :disabled="at <= 0" @click="show(list[at - 1])"><ChevronRight :size="20" aria-hidden="true" /></button>
        <span v-if="phase" class="nx-phase">{{ phase }}</span>
        <RouterLink class="nx-link" :to="toWeek(start)">Apri la settimana</RouterLink>
      </header>
      <LoadError v-if="reviews.stale && !reviews.loadError" text="Feedback non aggiornati: vedi gli ultimi letti." @retry="readAgain" />
      <LoadError v-if="store.loadError" :text="store.loadError" :busy="store.loading" @retry="store.reload()" />
      <template v-if="result?.sessions.length">
        <div class="nx-week-sum">
          <span v-if="result.due"><b>{{ doneText(result) }}</b><template v-if="restText(result.counts)">, {{ restText(result.counts) }}</template></span>
          <span v-else-if="restText(result.counts)">{{ restText(result.counts) }}</span>
          <span v-if="result.due"><b>{{ hoursText(result.minutes) }}</b> di {{ hoursText(result.planned) }}
            <PopMenu kind="info" trigger-class="nx-info" label="Che cosa conta">
              <template #trigger><Info :size="16" aria-hidden="true" /></template>
              <p>In parte: molto più corta del previsto. Senza attività: non è arrivato niente, può averla fatta senza registrarla.</p>
              <p>Facile: conta l'RPE. Qualità: conta la media di ogni ripetuta, o i minuti in zona.</p>
              <p>Quelle mai inviate, senza dati o in un giorno assente non contano, né qui né nelle ore.</p>
            </PopMenu>
          </span>
        </div>
        <SessionRows v-if="off.length || result.extras.length" :athlete-id="athleteId" :sessions="off" :extras="result.extras" :pace="pace" :scale="scale" head actions :after-rpe="afterRpe" />
        <div class="nx-folds">
          <details v-if="fine.length" :key="`bene-${start}`" class="nx-fold">
            <summary>{{ fineText }}</summary>
            <SessionRows :athlete-id="athleteId" :sessions="fine" :pace="pace" :scale="scale" />
          </details>
          <div v-if="showNext && !store.loadError" class="nx-fact-row">
            <span>La settimana che inizia</span>
            <span v-if="!next">Carico le sedute…</span>
            <span v-else><RouterLink class="nx-link" :to="toWeek(nextStart)">{{ nextText }}</RouterLink>
              <PopMenu v-if="nextSports" kind="info" trigger-class="nx-info" label="Le ore per sport"><template #trigger><Info :size="16" aria-hidden="true" /></template><p>{{ nextSports }}.</p></PopMenu>
            </span>
          </div>
        </div>
      </template>
      <p v-else-if="!store.isLoadedFor(athleteId) && !store.loadError" class="nx-empty">Carico le sedute…</p>
      <p v-else-if="!store.loadError" class="nx-empty">Nessuna seduta in questa settimana.</p>
      <!-- Anche senza sedute: i dati di quella settimana restano. -->
      <div class="nx-folds">
        <details v-if="input" class="nx-fold nx-other">
          <summary>Altri dati</summary>
          <div>
            <FeedbackWeekData :input="input" part="sports" />
            <AdherenceTrend :reviews="list" :selected="review.id" :pct-of="adherence" @open="(id) => show(list.find((r) => r.id === id))" />
            <FeedbackWeekData :input="input" part="rest" :moods="moods" :limits="limits" />
          </div>
        </details>
      </div>
    </div>
    <div class="nx-week-side">
      <!-- La chiave e' la settimana: «Rigenera» crea una versione nuova, ma il riquadro resta quello. -->
      <FeedbackMessage :key="start" v-model:reducing="reducing" :review="review" :latest="latest" :changed="changed" :next="next" :mostly-missed="mostlyMissed" />
    </div>
  </section>
</template>
