<script setup lang="ts">
// Prima di generare (ADR 0067, 0070): a sinistra le ore svolte nelle ultime settimane, a destra le fasi
// delle nuove, su una sola linea del tempo. Lo svolto e' una barra piena in scala; le fasi sono un profilo a
// gradini attaccati finche' i minuti non sono decisi; con i minuti (ADR 0077) sono barre chiare nella stessa scala.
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
  /** Minuti decisi per ogni settimana (lunedi' -> minuti); assente: il disegno mostra solo l'andamento delle fasi. */
  minutes?: Map<string, number> | null;
}>();

/** Altezza massima del disegno, senza l'etichetta che gli sta sopra. */
const BAR_PX = 64;
const range = (from: string, to: string) => `${formatDate(from, false)} – ${formatDate(to, false)}`;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const max = computed(() => Math.max(1, ...props.recent.map((r) => r.minutes), ...(props.minutes?.values() ?? [])));
const past = computed(() => {
  return [...props.recent].reverse().map((r) => {
    const time = formatMinutes(r.minutes * 60);
    return {
      key: r.start, date: formatDate(r.start, false), time, sessions: `${r.done} su ${r.assigned}`, height: Math.round((r.minutes / max.value) * BAR_PX),
      text: `${range(r.start, r.end)}: ${time}, ${r.done} ${r.done === 1 ? "seduta svolta" : "sedute svolte"} su ${r.assigned}${r.partial ? `, ${r.partial} in parte` : ""}`
    };
  });
});
const next = computed(() => props.phases.map((w) => {
  const m = props.minutes?.get(w.weekStart) ?? null;
  const phase = capitalize(w.phase).replace(" di ", "/");
  return {
    key: w.weekStart, date: formatDate(w.from, false), phase, label: m === null ? phase : formatMinutes(m * 60),
    height: Math.round((m === null ? phaseLevel(w, props.pattern) : m / max.value) * BAR_PX),
    text: `${range(w.from, w.to)}: ${capitalize(w.phase)}${m === null ? "" : `, ${formatMinutes(m * 60)}`}`
  };
}));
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
      <p>Ore totali, anche fuori dal piano. Sotto la data, le sedute svolte su quelle assegnate{{ recent.some((r) => r.partial) ? ", senza quelle in parte" : "" }}.</p>
    </section>
    <section class="outlook-next">
      <h3 id="outlook-next">Fasi delle settimane</h3>
      <ol aria-labelledby="outlook-next" aria-live="polite">
        <li v-for="w in next" :key="w.key">
          <span class="visually-hidden">{{ w.text }}</span>
          <span class="outlook-area" aria-hidden="true"><strong>{{ w.label }}</strong><span :class="minutes ? 'outlook-bar planned' : 'outlook-step'" :style="{ height: w.height + 'px' }"></span></span>
          <span class="outlook-date" aria-hidden="true">{{ w.date }}</span>
          <span v-if="minutes" class="outlook-sessions" aria-hidden="true">{{ w.phase }}</span>
        </li>
      </ol>
      <p>Claude segue queste fasi anche se nelle indicazioni scrivi altro. {{ minutes ? "Le ore sono quelle della tabella sotto." : "L'altezza indica l'andamento, non le ore." }}</p>
    </section>
  </div>
</template>
