<script setup lang="ts">
// Le parti di una seduta a parole (ADR 0092): ruolo, durata, zona e che cosa leggera' l'atleta. Le usano la Settimana e
// la proposta di un piano.
import { computed } from "vue";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { blockSeconds, stepSeconds, zoneLabel, type WorkoutContent, type WorkoutStep } from "@shared/workouts/structure.ts";
import { hoursText, stepLength } from "../../domain/sessionText";
import { ROLE_LABELS } from "../../domain/workoutState";
import { targetRange } from "../../domain/zoneTargets";
import { useAthletesStore } from "../../stores/athletes";

const props = defineProps<{ athleteId: string; workout: Pick<WorkoutContent, "planned_date" | "discipline" | "structure" | "primary_target">; pace?: PaceContext | null; /** Solo questo blocco. */ only?: number }>();
const athletes = useAthletesStore();
const scales = computed(() => athletes.zoneScalesAt(props.athleteId, props.workout.planned_date));
const zone = (s: WorkoutStep) => (s.target?.sweet_spot ? "Sweet Spot" : zoneLabel(s.target));
const range = (s: WorkoutStep) => targetRange(s.target, props.workout.discipline, props.workout.primary_target, scales.value);
const guess = (s: WorkoutStep) => (s.duration.type === "distance" ? `circa ${hoursText(stepSeconds(s, props.workout.discipline, props.pace) / 60)}` : "");
const describe = (s: WorkoutStep) => ({ what: `${stepLength(s)} ${zone(s) || "senza zona"}`, how: [guess(s), range(s), s.cue].filter(Boolean).join(". ") });
const parts = computed(() => (props.workout.structure?.steps ?? []).map((b) => b.kind === "step"
  ? { name: ROLE_LABELS[b.role] ?? "", total: "", steps: [describe(b)] }
  : { name: `${b.count} volte${b.label ? `, ${b.label}` : ""}`, total: `${hoursText(blockSeconds(b, props.workout.discipline, props.pace) / 60)} in tutto`, steps: b.steps.map(describe) }));
</script>

<template>
  <ol v-if="parts.length" class="nx-parts">
    <li v-for="(p, i) in only === undefined ? parts : parts.slice(only, only + 1)" :key="i"><span>{{ p.name }}<small v-if="p.total">{{ p.total }}</small></span><div><p v-for="(s, j) in p.steps" :key="j"><b>{{ s.what }}</b><small v-if="s.how">{{ s.how }}</small></p></div></li>
  </ol>
</template>
