<script setup lang="ts">
// Le parti di una seduta a parole (ADR 0092): ruolo, durata, zona e che cosa leggera' l'atleta. Le usano la Settimana e
// la proposta di un piano.
import { computed } from "vue";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { blockSeconds, stepSeconds, zoneLabel, type WorkoutContent, type WorkoutStep } from "@shared/workouts/structure.ts";
import { hoursText } from "../../domain/sessionText";
import { formatMeters, ROLE_LABELS } from "../../domain/workoutState";
import { targetRange } from "../../domain/zoneTargets";
import { useAthletesStore } from "../../stores/athletes";

const props = defineProps<{ athleteId: string; workout: Pick<WorkoutContent, "planned_date" | "discipline" | "structure" | "primary_target">; pace?: PaceContext | null }>();
const athletes = useAthletesStore();
const scales = computed(() => athletes.zoneScalesAt(props.athleteId, props.workout.planned_date));
const length = (s: WorkoutStep) => (s.duration.type === "distance" ? formatMeters(s.duration.meters) : s.duration.seconds < 60 ? `${s.duration.seconds} s` : s.duration.seconds % 60 ? `${Math.floor(s.duration.seconds / 60)}:${String(s.duration.seconds % 60).padStart(2, "0")} min` : hoursText(s.duration.seconds / 60));
const zone = (s: WorkoutStep) => (s.target?.sweet_spot ? "Sweet Spot" : zoneLabel(s.target));
const range = (s: WorkoutStep) => targetRange(s.target, props.workout.discipline, props.workout.primary_target, scales.value);
const guess = (s: WorkoutStep) => (s.duration.type === "distance" ? `circa ${hoursText(stepSeconds(s, props.workout.discipline, props.pace) / 60)}` : "");
const describe = (s: WorkoutStep) => ({ what: `${length(s)} ${zone(s) || "senza zona"}`, how: [guess(s), range(s), s.cue].filter(Boolean).join(". ") });
const parts = computed(() => (props.workout.structure?.steps ?? []).map((b) => b.kind === "step"
  ? { name: ROLE_LABELS[b.role] ?? "", total: "", steps: [describe(b)] }
  : { name: `${b.count} volte${b.label ? `, ${b.label}` : ""}`, total: `${hoursText(blockSeconds(b, props.workout.discipline, props.pace) / 60)} in tutto`, steps: b.steps.map(describe) }));
</script>

<template>
  <ol v-if="parts.length" class="nx-parts">
    <li v-for="(p, i) in parts" :key="i"><span>{{ p.name }}<small v-if="p.total">{{ p.total }}</small></span><div><p v-for="(s, j) in p.steps" :key="j"><b>{{ s.what }}</b><small v-if="s.how">{{ s.how }}</small></p></div></li>
  </ol>
</template>
