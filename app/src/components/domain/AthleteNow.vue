<script setup lang="ts">
// Come sta l'atleta, in una riga (ADR 0093): la settimana conclusa, la forma e la gara, con gli stessi numeri di Squadra.
// Sonno, HRV e frequenza a riposo ci sono solo se si sono mossi davvero.
import { computed } from "vue";
import { useRoute } from "vue-router";
import { Info } from "lucide-vue-next";
import { bodyChanges } from "../../domain/feedbackText";
import { raceText, weekSpan } from "../../domain/squad";
import { formatDate, formatSigned } from "../../constants";
import { useWeekResults } from "../../composables/useWeekResults";
import { useToday } from "../../composables/useToday";
import { limitText, limitWhen } from "../../domain/absenceChanges";
import { useAbsencesStore } from "../../stores/absences";
import { lowText } from "../../domain/athleteReports";
import { useReportsStore } from "../../stores/reports";
import { useReviewsStore } from "../../stores/reviews";
import { useTodoStore } from "../../stores/todo";
import { useWorkoutsStore } from "../../stores/workouts";
import PopMenu from "../ui/PopMenu.vue";

const props = defineProps<{ athleteId: string }>();
const todo = useTodoStore();
const reviews = useReviewsStore();
const workouts = useWorkoutsStore();
const route = useRoute();
const { reviewOf, resultOf } = useWeekResults();

const row = computed(() => todo.squad.find((r) => r.id === props.athleteId) ?? null);
const start = computed(() => todo.lastWeek?.start ?? "");
/** Nel feedback di quella settimana gli stessi numeri sono gia' sotto, in grande. */
const openWeek = computed(() => (route.params.tab !== "feedback" ? "" : (reviews.reviews.find((r) => r.id === route.query.feedback) ?? reviews.current[0])?.period_start ?? ""));
const week = computed(() => {
  const w = (workouts.isLoadedFor(props.athleteId) ? resultOf(start.value)?.counts : null) ?? row.value?.week;
  if (!w || start.value === openWeek.value || !(w.done + w.partial + w.missing)) return "";
  return [w.done === 1 ? "1 svolta" : `${w.done} svolte`, w.partial && `${w.partial} in parte`, w.missing && `${w.missing} senza attività`].filter(Boolean).join(", ");
});
const harder = computed(() => start.value === openWeek.value ? 0 : resultOf(start.value)?.sessions.filter((s) => /più dura/.test(s.word)).length ?? 0);
const body = computed(() => bodyChanges(reviewOf.value.get(start.value)?.input));
const race = computed(() => raceText(row.value?.race ?? null));
/** Assente, o con un limite: cio' che vale oggi, con il resto in Scheda (ADR 0097). */
const today = useToday();
const offNow = computed(() => {
  const o = useAbsencesStore().offOf(props.athleteId);
  const away = row.value?.away;
  return [...(away ? [away.startsWith("torna") ? `assente, ${away}` : away] : []), ...o.limits.filter((l) => l.start_date <= today.value && l.end_date >= today.value).map((l) => `${lower(limitText(l))} ${limitWhen(l, today.value)}`)];
});
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const off = computed(() => offNow.value[0] ?? "");
const offMore = computed(() => Math.max(0, offNow.value.length - 1));
/** «così così da 3 giorni»: solo le eccezioni (ADR 0103). */
const low = computed(() => lowText(useReportsStore().moods[props.athleteId] ?? [], today.value));
const shown = computed(() => !!(low.value || week.value || row.value?.form || race.value || off.value || body.value.length || harder.value));
</script>

<template>
  <p v-if="shown" class="nx-now" aria-label="Come sta">
    <span v-if="low"><b>{{ low }}</b></span>
    <span v-if="week"><span class="nx-gray">{{ weekSpan(start, true) }}</span> <b>{{ week }}</b></span>
    <span v-if="harder"><b>{{ harder === 1 ? "1 facile più dura" : `${harder} facili più dure` }}</b></span>
    <span v-if="row?.form">forma <b>{{ formatSigned(row.form.value) }}</b><span v-if="row.form.since" class="nx-gray"> al {{ formatDate(row.form.since, false) }}</span></span>
    <span v-for="b in body" :key="b.name">{{ b.name }} <b>{{ b.change }}</b></span>
    <span v-if="race"><b>{{ race }}</b></span>
    <span v-if="off"><b>{{ off }}</b><span v-if="offMore" class="nx-gray"> +{{ offMore }}</span></span>
    <PopMenu kind="info" trigger-class="nx-info" label="Come si legge questa riga">
      <template #trigger><Info :size="16" aria-hidden="true" /></template>
      <p>Forma: sopra zero è riposato, sotto zero ha caricato da poco.</p>
      <p>Sonno e HRV compaiono se nella settimana conclusa sono cambiati di almeno il 10% sulla media di 28 giorni, la frequenza a riposo del 5%.</p>
    </PopMenu>
  </p>
</template>
