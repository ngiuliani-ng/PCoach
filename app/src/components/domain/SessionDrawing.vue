<script setup lang="ts">
// La seduta aperta, disegnata larga quanto la sua metà (ADR 0109): sotto ogni blocco la zona e i minuti; un tocco sul blocco, o
// sulle sue parole, scrive watt o passo e l'indicazione per l'atleta. In palestra sotto stanno gli esercizi.
import { computed, ref, watch } from "vue";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { blockSeconds, type WorkoutContent, type WorkoutStep, zoneLabel } from "@shared/workouts/structure.ts";
import { gymSets } from "../../domain/sessionShape";
import { minutesOf, stepLength } from "../../domain/sessionText";
import SessionParts from "./SessionParts.vue";
import SessionShape from "./SessionShape.vue";

type Session = Pick<WorkoutContent, "planned_date" | "discipline" | "duration_min" | "structure" | "primary_target" | "notes_for_athlete">;
const props = defineProps<{
  athleteId: string; workout: Session; pace?: PaceContext | null;
  /** Minuti che occupano tutta la larghezza: di solito i suoi. */
  scale: number;
  done?: number | null; hollow?: boolean; was?: Session | null;
}>();

const minutes = computed(() => minutesOf(props.workout, props.pace));
const width = computed(() => Math.min(100, (minutes.value / props.scale) * 100));
const word = (s: WorkoutStep) => zoneLabel(s.target) || "–";
/** Un blocco per colonna, larga quanto dura. Quelli troppo stretti per le parole restano da toccare. */
const blocks = computed(() => (props.workout.structure?.steps ?? []).map((b) => ({
  share: blockSeconds(b, props.workout.discipline, props.pace),
  words: b.kind === "step" ? [{ zone: word(b), text: stepLength(b) }] : b.steps.map((s, i) => ({ zone: word(s), text: i ? stepLength(s) : `${b.count} × ${stepLength(s)}` }))
})).filter((b) => b.share > 0));
const sets = computed(() => (props.workout.discipline === "strength" ? gymSets(props.workout.notes_for_athlete) : []));
const columns = (shares: number[]) => shares.map((n) => `minmax(0, ${Math.round(n)}fr)`).join(" ");

const picked = ref<number | null>(null);
watch(() => blocks.value.length, () => { picked.value = null; });
const pick = (i: number) => { picked.value = picked.value === i ? null : i; };
function pickAt(e: MouseEvent) {
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const all = blocks.value.reduce((t, b) => t + b.share, 0);
  let left = ((e.clientX - box.left) / box.width / (width.value / 100)) * all;
  const i = blocks.value.findIndex((b) => (left -= b.share) < 0);
  if (i >= 0) pick(i);
}
</script>

<template>
  <div class="nx-drawing">
    <div :class="{ 'nx-drawn': blocks.length }" @click="pickAt"><SessionShape :workout="workout" :was="was" :scale="scale" :pace="pace" :height="240" :done="done" :hollow="hollow" fit /></div>
    <ol v-if="blocks.length" class="nx-blocks" aria-label="Blocchi" :style="{ width: `${width}%`, gridTemplateColumns: columns(blocks.map((b) => b.share)) }">
      <li v-for="(b, i) in blocks" :key="i"><button type="button" :aria-expanded="picked === i" @click="pick(i)"><span v-for="(t, j) in b.words" :key="j"><b>{{ t.zone }}</b> <small>{{ t.text }}</small></span></button></li>
    </ol>
    <ul v-else-if="sets.length" class="nx-blocks" aria-label="Esercizi" :style="{ width: `${width}%`, gridTemplateColumns: columns(sets.map((s) => s.sets)) }">
      <li v-for="(s, i) in sets" :key="i"><b>{{ s.scheme }}</b> <small>{{ s.name }}</small></li>
    </ul>
    <SessionParts v-if="picked !== null" role="status" :athlete-id="athleteId" :workout="workout" :pace="pace" :only="picked" />
  </div>
</template>
