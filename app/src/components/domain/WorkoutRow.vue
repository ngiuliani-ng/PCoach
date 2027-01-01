<script setup lang="ts">
// Riga di una seduta nella settimana o nello storico: icona disciplina, nome, durata,
// obiettivo, barra della struttura e stati. Tutta la riga apre la seduta; "Approva" e'
// un pulsante separato (non annidato) per le bozze valide, in alto a destra: non toglie larghezza alla
// barra, che e' lunga quanto la durata rispetto a `scaleSeconds`, la seduta piu' lunga della lista (ADR 0055).
import { computed } from "vue";
import type { SyncRow } from "@shared/workouts/sync.ts";
import { validateWorkout, workoutDistance, workoutTotals } from "@shared/workouts/structure.ts";
import { useAbsencesStore } from "../../stores/absences";
import { useWorkoutsStore, type WorkoutRecord } from "../../stores/workouts";
import { useAthletesStore } from "../../stores/athletes";
import { disciplineIcon, disciplineLabel, formatDate, todayISO } from "../../constants";
import { rpeLabel } from "../../domain/rpe";
import { execBadgeText, formatMeters, formatMinutes, STATE_LABELS } from "../../domain/workoutState";
import { isActiveStatus } from "../../domain/regeneration";
import StructureBar from "./StructureBar.vue";
import WorkoutBadges from "./WorkoutBadges.vue";
import { Check } from "lucide-vue-next";

const props = defineProps<{ workout: WorkoutRecord; sync?: SyncRow | null; showDate?: boolean; readonly?: boolean; scaleSeconds?: number }>();
const emit = defineEmits<{ (e: "open", id: string): void; (e: "approve", id: string): void }>();

const athletes = useAthletesStore();
const store = useWorkoutsStore();
const offStore = useAbsencesStore();
const pace = computed(() => athletes.paceContexts[props.workout.athlete_id] ?? null);
const totals = computed(() => workoutTotals(props.workout, pace.value));
const barScale = computed(() => (props.scaleSeconds ? totals.value.seconds / props.scaleSeconds : 1));
// La stessa distanza del pannello (ADR 0051): totale, «circa» se stimata, assente se non si puo' stimare.
const distance = computed(() => workoutDistance(props.workout, pace.value));
const active = computed(() => isActiveStatus(props.workout.status));
const canApprove = computed(
  () => !props.readonly && props.workout.status === "draft" && !props.workout.needs_review && !Object.keys(validateWorkout(props.workout)).length
);
const dayText = computed(() => {
  const d = new Date(props.workout.planned_date + "T12:00:00");
  return `${new Intl.DateTimeFormat("it-IT", { weekday: "long" }).format(d)} ${formatDate(props.workout.planned_date, false)}`;
});
// Il nome della riga dice anche esito, RPE e annullamento, che a vista sono badge e titolo barrato (ADR 0056).
const rowName = computed(() => {
  const w = props.workout;
  const parts = [`Apri ${w.title || "Seduta senza nome"}`, dayText.value];
  if (w.status === "cancelled") parts.push(STATE_LABELS.cancelled.toLowerCase());
  if (w.status === "superseded") parts.push(STATE_LABELS.superseded.toLowerCase());
  const exec = execBadgeText(w, todayISO(), totals.value.seconds, store.neverSent(w), offStore.isOut(w));
  if (exec) parts.push(exec.toLowerCase());
  if (w.completed_at && w.activity_rpe != null) parts.push(`RPE ${w.activity_rpe}, ${rpeLabel(w.activity_rpe).toLowerCase()}`.replace(/, $/, ""));
  return parts.join(", ");
});
</script>

<template>
  <div class="w-row" :class="{ inactive: !active, 'has-approve': canApprove }">
    <button type="button" class="w-row-open" :aria-label="rowName" @click="emit('open', workout.id)">
      <component
        :is="disciplineIcon(workout.discipline)"
        :size="16"
        class="w-row-icon"
        role="img"
        :aria-label="disciplineLabel(workout.discipline)"
      />
      <span class="w-row-main">
        <span class="w-row-title">{{ workout.title || "Seduta senza nome" }}</span>
        <span class="w-row-stats">
          <span v-if="showDate">{{ dayText }}</span>
          <span v-if="totals.seconds">{{ formatMinutes(totals.seconds) }}{{ totals.estimated ? " stimati" : "" }}</span>
          <span v-if="distance">{{ distance.estimated ? "circa " : "" }}{{ formatMeters(distance.meters) }}</span>
          <span v-if="workout.objective">{{ workout.objective }}</span>
        </span>
        <StructureBar v-if="workout.structure" :discipline="workout.discipline" :structure="workout.structure" :pace="pace" variant="mini" :scale="barScale" />
        <WorkoutBadges :workout="workout" :sync="sync" row :planned-seconds="totals.seconds" />
      </span>
    </button>
    <button v-if="canApprove" type="button" class="secondary w-row-approve" @click="emit('approve', workout.id)">
      <Check :size="16" aria-hidden="true" />Approva
    </button>
  </div>
</template>
