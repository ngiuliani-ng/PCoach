<script setup lang="ts">
// Prima di generare (ADR 0067, 0070): a sinistra le ore svolte nelle ultime settimane, a destra le fasi
// delle nuove, su una sola linea del tempo. Lo svolto e' una barra piena in scala; le fasi sono un profilo a
// gradini attaccati, perche' dicono l'andamento del ciclo e non un volume, che PCoach qui non conosce.
// Il disegno e' `aria-hidden`: ogni settimana ha una frase intera per i lettori di schermo.
import { computed } from "vue";
import { formatDate } from "../../constants";
import { phaseLevel, type LoadPattern, type PlanWeek } from "../../domain/planWeeks";
import { formatMinutes } from "../../domain/workoutState";
import type { reviewFacts } from "../../services/planPrompt";

const props = defineProps<{
  phases: PlanWeek[];
  pattern: LoadPattern | null;
  /** Dalla piu' recente, come le legge lo store. */
  recent: NonNullable<ReturnType<typeof reviewFacts>>[];
}>();

/** Altezza massima del disegno, senza l'etichetta che gli sta sopra. */
const BAR_PX = 64;
const range = (from: string, to: string) => `${formatDate(from, false)} – ${formatDate(to, false)}`;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const past = computed(() => {
  const max = Math.max(1, ...props.recent.map((r) => r.minutes));
  return [...props.recent].reverse().map((r) => {
    const time = formatMinutes(r.minutes * 60);
    return {
      key: r.start, date: formatDate(r.start, false), time, sessions: `${r.done} su ${r.assigned}`, height: Math.round((r.minutes / max) * BAR_PX),
      text: `${range(r.start, r.end)}: ${time}, ${r.done} ${r.done === 1 ? "seduta svolta" : "sedute svolte"} su ${r.assigned}`
    };
  });
});
const next = computed(() => props.phases.map((w) => ({
  key: w.weekStart, date: formatDate(w.from, false), label: capitalize(w.phase).replace(" di ", "/"), height: Math.round(phaseLevel(w, props.pattern) * BAR_PX),
  text: `${range(w.from, w.to)}: ${capitalize(w.phase)}`
})));
// Colonne della stessa larghezza nelle due meta'; con poche settimane ogni meta' tiene un posto minimo.
const columns = computed(() => {
  const p = Math.max(3, past.value.length);
  const n = past.value.length ? Math.max(4, next.value.length) : next.value.length;
  return { "--past": p, "--next": n, "--halves": `minmax(0, ${p}fr) minmax(0, ${n}fr)` };
});
</script>

<template>
  <div class="weeks-outlook" :class="{ 'with-past': past.length }" :style="columns">
    <section v-if="past.length" class="outlook-past">
      <h3 id="outlook-past">Svolto nelle ultime settimane</h3>
      <ol aria-labelledby="outlook-past">
        <li v-for="w in past" :key="w.key">
          <span class="visually-hidden">{{ w.text }}</span>
          <span class="outlook-area" aria-hidden="true"><strong>{{ w.time }}</strong><span class="outlook-bar" :style="{ height: w.height + 'px' }"></span></span>
          <span class="outlook-date" aria-hidden="true">{{ w.date }}</span>
          <span class="outlook-sessions" aria-hidden="true">{{ w.sessions }}</span>
        </li>
      </ol>
      <p>Ore totali, anche fuori dal piano. Sotto la data, le sedute svolte su quelle assegnate.</p>
    </section>
    <section class="outlook-next">
      <h3 id="outlook-next">Fasi delle settimane</h3>
      <ol aria-labelledby="outlook-next" aria-live="polite">
        <li v-for="w in next" :key="w.key">
          <span class="visually-hidden">{{ w.text }}</span>
          <span class="outlook-area" aria-hidden="true"><strong>{{ w.label }}</strong><span class="outlook-step" :style="{ height: w.height + 'px' }"></span></span>
          <span class="outlook-date" aria-hidden="true">{{ w.date }}</span>
        </li>
      </ol>
      <p>Claude segue queste fasi anche se nelle indicazioni scrivi altro. L'altezza indica l'andamento, non le ore.</p>
    </section>
  </div>
</template>
