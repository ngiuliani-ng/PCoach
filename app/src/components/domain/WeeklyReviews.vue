<script setup lang="ts">
// Feedback settimanale dell'atleta (ADR 0019, ADR 0038): la settimana piu' recente per intero (FeedbackWeek.vue);
// sotto, chiusi, l'andamento dell'aderenza e le settimane precedenti, una per riga (ADR 0083). I feedback li prepara solo il server, ogni lunedì; il coach li corregge,
// rigenera e approva: il messaggio approvato è quello definitivo per l'atleta.
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useQueryLayer } from "../../composables/useQueryLayer";
import IconButton from "../ui/IconButton.vue";
import FeedbackWeek from "./FeedbackWeek.vue";
import AdherenceTrend from "./AdherenceTrend.vue";
import LoadError from "../ui/LoadError.vue";
import { useReviewsStore } from "../../stores/reviews";
import { ChevronRight, Info } from "lucide-vue-next";

const props = defineProps<{ athleteId: string | null }>();
const reviews = useReviewsStore();

// I feedback li legge la scheda (AthleteEditor, ADR 0046): servono anche al numero sulla tab e alle anomalie.

// Valutazioni in preparazione sul server: si rileggono da sole ogni 30 secondi finche' ce n'e' una.
const REFRESH_MS = 30_000;
const preparing = computed(() => reviews.current.some((r) => r.status === "pending" || r.status === "analyzed"));
let timer: ReturnType<typeof setInterval> | null = null;
watch(preparing, (on) => {
  if (timer) clearInterval(timer);
  timer = on ? setInterval(() => void reviews.refresh(), REFRESH_MS) : null;
}, { immediate: true });
onBeforeUnmount(() => { if (timer) clearInterval(timer); });

const VISIBLE = 4;
const showAll = ref(false);
const latest = computed(() => reviews.current[0] ?? null);
const previous = computed(() => reviews.current.slice(1));
const list = computed(() => (showAll.value ? previous.value : previous.value.slice(0, VISIBLE)));
// Una settimana vecchia che aspetta il coach non resta nascosta.
const historyOpen = ref(false);
const waiting = computed(() => previous.value.filter((r) => !["approved", "skipped"].includes(r.status)).length);
watch(waiting, (n) => { if (n) historyOpen.value = true; }, { immediate: true });

// Link a una settimana precisa (?feedback=ID, dalla pagina «Da fare» e dalle anomalie: audit UX-14).
const route = useRoute();
const router = useRouter();
/** Quante volte il grafico ha richiesto la settimana gia' aperta dal link: richiusa, si riapre. */
const again = ref(0);
/** Un clic su una settimana del grafico la apre nell'elenco, come un link «Apri il feedback». */
function openWeek(id: string) {
  if (focusedId.value === id) again.value++;
  else void router.replace({ query: { ...route.query, feedback: id } });
}
const guideLayer = useQueryLayer("guida");
/** Settimana di un link gia' cercata rileggendo l'elenco. */
let asked: string | null = null;
const focusedId = computed(() => (typeof route.query.feedback === "string" ? route.query.feedback : null));
watch(
  [focusedId, () => reviews.current.map((r) => r.id).join(), () => reviews.loading, again],
  async ([id]) => {
    if (!id || reviews.loading || reviews.athleteId !== props.athleteId) return;
    const i = reviews.current.findIndex((r) => r.id === id);
    // Una settimana arrivata dopo l'apertura della scheda non e' ancora nell'elenco: si rilegge una volta.
    if (i < 0) {
      if (asked !== id) { asked = id; void reviews.refresh(); }
      return;
    }
    if (i > 0) historyOpen.value = true;
    if (i > VISIBLE) showAll.value = true;
    await nextTick();
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(`feedback-${id}`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  },
  { immediate: true }
);
</script>

<template>
  <section class="block" id="sec-feedback">
    <div class="section-head">
      <h2 class="section-title">Feedback settimanale</h2>
      <IconButton label="Guida: Feedback settimanale" @click="guideLayer.open('feedback')"><Info :size="16" aria-hidden="true" /></IconButton>
    </div>

    <LoadError v-if="reviews.loadError && !reviews.current.length" :text="reviews.loadError" :busy="reviews.loading" @retry="reviews.load(athleteId)" />
    <p v-if="reviews.loading && !reviews.current.length" class="helper-text">Caricamento…</p>
    <p v-else-if="!reviews.current.length && !reviews.loadError" class="helper-text">Nessun feedback ancora per questo atleta: PCoach lo prepara ogni lunedì per la settimana appena conclusa.</p>
    <template v-if="reviews.current.length">
      <ul class="feedback-list">
        <!-- La chiave e' la settimana: «Rigenera» crea una riga nuova, ma il riquadro resta quello. -->
        <FeedbackWeek :key="latest!.period_start" :review="latest!" :focused="focusedId === latest!.id" :again="again" latest />
      </ul>
      <details v-if="previous.length" class="detail feedback-history" :open="historyOpen" @toggle="historyOpen = ($event.target as HTMLDetailsElement).open">
        <summary><ChevronRight :size="16" class="detail-caret" aria-hidden="true" /><span class="detail-title">Settimane precedenti</span><span class="detail-sum">{{ previous.length }}</span></summary>
        <AdherenceTrend :reviews="reviews.current" :selected="focusedId" @open="openWeek" />
        <ul class="feedback-list">
          <FeedbackWeek v-for="r in list" :key="r.period_start" :review="r" :focused="focusedId === r.id" :again="again" />
        </ul>
        <button v-if="previous.length > VISIBLE" type="button" class="link-btn" @click="showAll = !showAll">
          {{ showAll ? "Mostra solo le più recenti" : `Mostra tutte (${previous.length})` }}
        </button>
      </details>
    </template>
  </section>
</template>
