<script setup lang="ts">
// Aderenza delle ultime 8 settimane nel feedback (ADR 0046, 0108): una colonna per settimana, il numero sotto la colonna
// e la data sotto il numero, quindi niente assi. Ogni colonna è un pulsante che apre quella settimana.
import { computed } from "vue";
import type { ReviewRecord } from "../../stores/reviews";
import { adherenceOf, coachAdherence } from "@shared/feedback/adherence.ts";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import { formatDate } from "../../constants";
import { reviewStatusLabel } from "../../domain/feedbackText";
import InfoTip from "../ui/InfoTip.vue";

/** `pctOf`: l'aderenza com'e' adesso, se la pagina la conta dalle sedute (ADR 0093); altrimenti quella del feedback. */
const props = defineProps<{ reviews: ReviewRecord[]; selected?: string | null; pctOf?: (r: ReviewRecord) => number | null }>();
const emit = defineEmits<{ open: [id: string] }>();

const WEEKS = 8;
/** Altezza di una settimana al 100%. */
const FULL = 60;

interface Week { id: string; pct: number | null; adherence: string; status: string; day: string; month: string; range: string }

const weeks = computed<Week[]>(() => {
  // L'ultima revisione di ogni settimana.
  const latest = new Map<string, ReviewRecord>();
  for (const r of props.reviews) {
    const prev = latest.get(r.period_start);
    if (!prev || r.revision > prev.revision) latest.set(r.period_start, r);
  }
  return [...latest.values()]
    .sort((a, b) => a.period_start.localeCompare(b.period_start))
    .slice(-WEEKS)
    .map((r) => {
      const a = r.input?.metrics ? adherenceOf(r.input.metrics) : null, short = formatDate(r.period_start, false);
      return {
        id: r.id,
        pct: props.pctOf ? props.pctOf(r) : a?.pct ?? null,
        adherence: props.pctOf ? (props.pctOf(r) === null ? "Aderenza non calcolabile" : `Aderenza ${props.pctOf(r)}%`) : a ? coachAdherence(a) : "Aderenza non ancora calcolata",
        status: reviewStatusLabel(r),
        day: short.split(" ")[0], month: short.split(" ")[1] ?? "",
        range: `${short} – ${formatDate(addDaysISO(r.period_start, 6))}`
      };
    });
});
const shown = computed(() => { const r = props.reviews.find((x) => x.id === props.selected); return r && props.pctOf ? props.pctOf(r) : weeks.value.find((w) => w.id === props.selected)?.pct ?? null; });
</script>

<template>
  <section class="nx-adherence" aria-labelledby="trend-title">
    <h3><span id="trend-title">Aderenza {{ shown === null ? "non calcolabile" : `${shown}%` }}</span><InfoTip label="Che cos'è l'aderenza" :text="`Sedute svolte su quelle previste, settimana per settimana.\nIn parte e senza attività non contano come svolte; assenze e sedute senza dati restano fuori.`" /></h3>
    <ol v-if="weeks.some((w) => w.pct !== null)">
      <li v-for="w in weeks" :key="w.id">
        <button type="button" :aria-current="selected === w.id ? 'true' : undefined" :aria-label="`Settimana ${w.range}: ${w.adherence}. ${w.status}. Apri il feedback`" @click="emit('open', w.id)">
          <i aria-hidden="true" :style="{ height: `${Math.max(2, ((w.pct ?? 0) / 100) * FULL)}px` }"></i>
          <b aria-hidden="true">{{ w.pct ?? "–" }}</b>
          <small aria-hidden="true">{{ w.day }}<br />{{ w.month }}</small>
        </button>
      </li>
    </ol>
  </section>
</template>
