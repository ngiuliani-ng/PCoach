<script setup lang="ts">
// Il disegno di una seduta (ADR 0092): larga quanto dura rispetto a `scale`, alta quanto la zona. E' decorativo: titolo,
// durata e lavoro si leggono accanto. Sotto, la barra scura dice i minuti svolti.
import { computed } from "vue";
import type { WorkoutContent } from "@shared/workouts/structure.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { sessionShape } from "../../domain/sessionShape";
import { zoneColor } from "../../domain/zoneTargets";

const props = withDefaults(defineProps<{
  workout: Pick<WorkoutContent, "discipline" | "duration_min" | "structure"> & Partial<Pick<WorkoutContent, "notes_for_athlete">>;
  /** Minuti che occupano tutta la larghezza. */
  scale: number;
  pace?: PaceContext | null;
  height?: number;
  /** Minuti svolti. */
  done?: number | null;
  /** Solo il contorno: tolta, o senza attivita'. */
  hollow?: boolean;
  /** Il disegno e' alto quanto il suo blocco piu' alto: una seduta facile non lascia un vuoto sopra. */
  fit?: boolean;
  /** Com'era prima: una sagoma chiara dietro (ADR 0094). */
  was?: Pick<WorkoutContent, "discipline" | "duration_min" | "structure"> | null;
}>(), { height: 34 });

/** Larghezza del foglio in unita' sue: il disegno si adatta alla colonna senza misurarla. */
const W = 1000;
const MIN_BAR = 7;
const shape = computed(() => sessionShape(props.workout, W / props.scale, props.height, props.pace, MIN_BAR));
const before = computed(() => (props.was ? sessionShape(props.was, W / props.scale, props.height, props.pace, MIN_BAR).bars : []));
const top = computed(() => (props.fit ? props.height - Math.max(props.height * 0.35, ...[...shape.value.bars, ...before.value].map((b) => b.height)) : 0));
/** La barra dei minuti svolti cresce con il disegno. */
const bar = computed(() => (props.height > 100 ? 12 : 4));
const doneWidth = computed(() => Math.min(W, ((props.done ?? 0) / props.scale) * W));
</script>

<template>
  <svg class="nx-shape" :class="{ hollow }" :viewBox="`0 ${top} ${W} ${height + bar + 2 - top}`" preserveAspectRatio="none" :style="{ height: `${height + bar + 2 - top}px` }" aria-hidden="true">
    <rect v-for="(b, i) in before" :key="`prima-${i}`" class="nx-shape-was" :x="b.x" :y="height - b.height" :width="b.width" :height="b.height" />
    <rect v-for="(b, i) in shape.bars" :key="i" :x="b.x" :y="height - b.height" :width="b.width" :height="b.height" :fill="hollow ? 'none' : b.zone === null ? 'var(--neutral)' : zoneColor(b.zone)" />
    <rect v-if="doneWidth" class="nx-shape-done" x="0" :y="height + 2" :width="doneWidth" :height="bar" />
  </svg>
</template>
