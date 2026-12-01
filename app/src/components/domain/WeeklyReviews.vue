<script setup lang="ts">
// Feedback settimanale dell'atleta (ADR 0019, ADR 0038): l'elenco delle settimane, una per riga
// (FeedbackWeek.vue). I feedback li prepara solo il server, ogni lunedì; il coach li corregge,
// rigenera e approva: il messaggio approvato è quello definitivo per l'atleta.
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useQueryLayer } from "../../composables/useQueryLayer";
import IconButton from "../ui/IconButton.vue";
import FeedbackWeek from "./FeedbackWeek.vue";
import { useReviewsStore } from "../../stores/reviews";
import { Info } from "lucide-vue-next";

defineProps<{ athleteId: string | null }>();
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
const list = computed(() => (showAll.value ? reviews.current : reviews.current.slice(0, VISIBLE)));

// Link a una settimana precisa (?feedback=ID, dalla pagina «Da fare» e dalle anomalie: audit UX-14).
const route = useRoute();
const guideLayer = useQueryLayer("guida");
const focusedId = computed(() => (typeof route.query.feedback === "string" ? route.query.feedback : null));
watch(
  [focusedId, () => reviews.current.length],
  async ([id]) => {
    if (!id || !reviews.current.length) return;
    const i = reviews.current.findIndex((r) => r.id === id);
    if (i < 0) return;
    if (i >= VISIBLE) showAll.value = true;
    await nextTick();
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(`feedback-${id}`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  },
  { immediate: true }
);
</script>

<template>
  <section class="block" id="sec-feedback">
    <!-- L'icona Info sta accanto al titolo, non all'estremo destro (ADR 0059). -->
    <div class="section-head title-with-info">
      <h2 class="section-title">Feedback settimanale</h2>
      <IconButton label="Guida: Feedback settimanale" @click="guideLayer.open('feedback')"><Info :size="18" aria-hidden="true" /></IconButton>
    </div>

    <p v-if="reviews.loading && !reviews.current.length" class="helper-text">Caricamento…</p>
    <p v-else-if="!reviews.current.length" class="helper-text">Nessun feedback ancora per questo atleta: PCoach lo prepara ogni lunedì per la settimana appena conclusa.</p>
    <ul v-else class="feedback-list">
      <FeedbackWeek v-for="r in list" :key="r.id" :review="r" :focused="focusedId === r.id" />
    </ul>
    <button v-if="reviews.current.length > VISIBLE" type="button" class="link-btn" @click="showAll = !showAll">
      {{ showAll ? "Mostra solo i più recenti" : `Mostra tutti (${reviews.current.length})` }}
    </button>
  </section>
</template>
