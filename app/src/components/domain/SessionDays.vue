<script setup lang="ts">
// I sette giorni attorno alla seduta che si modifica (ADR 0109): ogni giorno con il disegno delle sue sedute; un tocco la
// sposta lì. Un giorno passato si sceglie solo da «Data, sport e obiettivo».
import { computed } from "vue";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import type { WorkoutContent } from "@shared/workouts/structure.ts";
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import { isActiveStatus } from "../../domain/regeneration";
import { weekScale } from "../../domain/sessionShape";
import { dayText, minutesOf } from "../../domain/sessionText";
import { useWorkoutsStore } from "../../stores/workouts";
import SessionShape from "./SessionShape.vue";

const props = defineProps<{ workoutId: string; /** La seduta com'è adesso, anche non ancora salvata. */ draft: WorkoutContent; pace: PaceContext | null; today: string }>();
const emit = defineEmits<{ (e: "move", date: string): void }>();
const store = useWorkoutsStore();

const start = computed(() => weekStartISO(props.draft.planned_date));
const days = computed(() => Array.from({ length: 7 }, (_, i) => addDaysISO(start.value, i)).map((date) => {
  const others = store.workouts.filter((x) => x.id !== props.workoutId && x.planned_date === date && isActiveStatus(x.status)).sort((a, b) => a.slot - b.slot);
  const all: { id: string; w: WorkoutContent }[] = [...others.map((w) => ({ id: w.id, w })), ...(date === props.draft.planned_date ? [{ id: props.workoutId, w: props.draft }] : [])];
  const [name, number] = dayText(date).split(" ");
  return { date, name, number, all, label: `${name} ${number}${all.length ? `: ${all.map((x) => x.w.title).join(", ")}` : ""}` };
}));
const scale = computed(() => weekScale(days.value.flatMap((d) => d.all.map((x) => minutesOf(x.w, props.pace)))));
</script>

<template>
  <fieldset class="nx-days nx-week-strip">
    <legend class="visually-hidden">Giorno della seduta</legend>
    <label v-for="d in days" :key="d.date">
      <input type="radio" name="giorno-modifica" :value="d.date" :checked="d.date === draft.planned_date" :disabled="d.date < today && d.date !== draft.planned_date" :aria-label="d.label" @change="emit('move', d.date)" />
      <span :class="{ today: d.date === today }"><em>{{ d.date === today ? "oggi" : d.name }}<b>{{ d.number }}</b></em><SessionShape v-for="x in d.all" :key="x.id" :workout="x.w" :scale="scale" :pace="pace" :height="16" /></span>
    </label>
  </fieldset>
</template>
