<script setup lang="ts">
// «La settimana che inizia», nel feedback piu' recente (ADR 0083): che cosa c'e' in programma, i segnali della
// settimana passata e «Riduci la settimana». PCoach mostra i fatti e non suggerisce: decide il coach.
import { computed } from "vue";
import { useRouter } from "vue-router";
import { useWorkoutsStore } from "../../stores/workouts";
import { useAthletesStore } from "../../stores/athletes";
import type { ReviewRecord } from "../../stores/reviews";
import { useQueryLayer } from "../../composables/useQueryLayer";
import { useSavedProfile } from "../../composables/useSavedProfile";
import LoadError from "../ui/LoadError.vue";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import { workoutTotals } from "@shared/workouts/structure.ts";
import { weekAhead } from "../../domain/reduceWeek";
import { weekSignals } from "../../domain/feedbackText";
import { formatMinutes } from "../../domain/workoutState";
import { disciplineLabel, formatDate, todayISO } from "../../constants";
import InfoToggle from "../ui/InfoToggle.vue";
import ReduceWeekDialog from "./ReduceWeekDialog.vue";
import { CalendarSync, TrendingDown } from "lucide-vue-next";

const props = defineProps<{ review: ReviewRecord }>();
const emit = defineEmits<{ (e: "reduced", keptQuality: boolean): void }>();
const store = useWorkoutsStore();
const athletes = useAthletesStore();
const router = useRouter();
const layer = useQueryLayer("dialogo");

const ready = computed(() => store.isLoadedFor(props.review.athlete_id));
const start = computed(() => addDaysISO(props.review.period_start, 7));
const week = computed(() => weekAhead({ plans: store.plans, workouts: store.workouts, start: start.value, today: todayISO() }));
const pace = computed(() => athletes.paceContexts[props.review.athlete_id] ?? null);
const minutes = computed(() => {
  const by = new Map<string, number>();
  for (const w of week.value.active) by.set(w.discipline, (by.get(w.discipline) ?? 0) + workoutTotals(w, pace.value).seconds);
  return [...by].map(([d, s]) => `${disciplineLabel(d)} ${formatMinutes(s)}`).join(", ");
});
const signals = computed(() => weekSignals(props.review.input));
/** Meno di metà delle sedute svolte: ridurre non basta, forse va rifatto il piano. */
const mostlyMissed = computed(() => {
  const s = props.review.input?.metrics?.sessions;
  return !!s && s.past > 0 && (s.completed + s.moved) / s.past < 0.5;
});
const NAMES: Record<string, string> = { scarico: "di scarico", tapering: "di tapering", gara: "di gara", raccordo: "leggera", pausa: "di pausa" };
const nameOf = (phase: string) => NAMES[phase] ?? "leggera";
const askToSave = useSavedProfile();
/** Dalla settimana che inizia, non dal lunedi' prossimo (ADR 0088). */
const replan = async () => {
  if (!(await askToSave())) return;
  const from = start.value > todayISO() ? start.value : todayISO();
  void router.push({ name: "athlete", params: { id: props.review.athlete_id, tab: "piano" }, query: { dialogo: "ripianifica", da: from } });
};
</script>

<template>
  <section class="next-week" :aria-labelledby="`next-${review.id}`">
    <h3 :id="`next-${review.id}`">La settimana che inizia</h3>
    <LoadError v-if="!ready && store.loadError" :text="store.loadError" :busy="store.loading" @retry="store.reload()" />
    <p v-else-if="!ready">Carico le sedute…</p>
    <template v-else>
      <p>
        <strong>{{ formatDate(start, false) }} – {{ formatDate(week.end, false) }}</strong><template v-if="week.meta?.label">, {{ week.meta.label }}</template>.
        <template v-if="week.active.length">{{ week.active.length }} {{ week.active.length === 1 ? "seduta" : "sedute" }}: {{ minutes }}.</template>
        <template v-else>Nessuna seduta in programma.</template>
      </p>
      <template v-if="signals.length">
        <p>Dalla settimana passata:</p>
        <ul><li v-for="s in signals" :key="s">{{ s }}</li></ul>
      </template>
      <p v-if="week.state === 'reduced'">Ridotta il {{ formatDate(week.meta!.reduced!.on, false) }}{{ week.meta!.reduced!.kept_quality ? ", tenendo la qualità" : "" }}.</p>
      <p v-else-if="week.state === 'light'">È già una settimana {{ nameOf(week.meta?.phase ?? "") }}: non si riduce.</p>
      <template v-else-if="week.state === 'ok'">
        <p v-if="week.lightNext">La settimana dopo è {{ nameOf(week.lightNext) }}: riducendo questa sarebbero due leggere di fila.</p>
        <div class="review-actions">
          <button type="button" class="secondary" @click="layer.open('riduci')"><TrendingDown :size="16" aria-hidden="true" />Riduci la settimana</button>
          <button v-if="mostlyMissed" type="button" class="secondary" @click="replan"><CalendarSync :size="16" aria-hidden="true" />Ripianifica</button>
          <InfoToggle field="review.reduce" label="Riduci la settimana" />
        </div>
      </template>
    </template>
    <ReduceWeekDialog v-if="ready && layer.value.value === 'riduci'" :athlete-id="review.athlete_id" :start="start" @close="layer.close()" @reduced="emit('reduced', $event)" />
  </section>
</template>
