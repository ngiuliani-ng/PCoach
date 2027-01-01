<script setup lang="ts">
// I minuti in ogni zona di una seduta, la distanza e la somma delle zone alte (ADR 0092): un tocco sotto il disegno, nella
// seduta aperta e mentre la si modifica.
import { computed } from "vue";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { firstHighZone } from "@shared/workouts/intensity.ts";
import { hasZoneRange, timeByZone, workoutDistance, workoutTotals, type Discipline, type WorkoutContent } from "@shared/workouts/structure.ts";
import { fromTo } from "../../constants";
import { hoursText } from "../../domain/sessionText";
import { workoutBands } from "../../domain/weekSummary";
import { formatMeters, TARGET_LABELS } from "../../domain/workoutState";
import { missingScaleNote, scaleFor, thresholdLabel, zoneColor } from "../../domain/zoneTargets";
import { useAthletesStore } from "../../stores/athletes";
import { useSettingsStore } from "../../stores/settings";

const props = defineProps<{ athleteId: string; workout: WorkoutContent; pace: PaceContext | null; limits: Partial<Record<Discipline, number>> }>();
const athletes = useAthletesStore();
const settings = useSettingsStore();

const times = computed(() => timeByZone(props.workout, props.pace));
const zones = computed(() => {
  const top = Math.max(1, ...times.value.map((z) => z.seconds));
  const all = times.value.reduce((t, z) => t + z.seconds, 0) || 1;
  return times.value.map((z) => ({ zone: z.zone, name: z.zone ? `Z${z.zone}` : "Senza zona", time: `${hoursText(z.seconds / 60)}, ${Math.round((z.seconds / all) * 100)}%`, width: (z.seconds / top) * 100 }));
});
const totals = computed(() => {
  const d = workoutDistance(props.workout, props.pace);
  const bands = workoutBands(props.workout, settings.settings.zone_models, props.limits);
  const first = bands ? firstHighZone(bands) : null;
  const high = first === null ? 0 : times.value.reduce((t, z) => t + (z.zone !== null && z.zone >= first ? z.seconds : 0), 0);
  return [d?.meters ? `${d.estimated ? "circa " : ""}${formatMeters(d.meters)}` : "", first === null ? "" : `Z${first} e oltre: ${hoursText(high / 60)}`].filter(Boolean);
});
const scales = computed(() => athletes.zoneScalesAt(props.athleteId, props.workout.planned_date));
/** Da dove vengono watt, passo e minuti stimati. */
const sources = computed(() => {
  const { discipline, primary_target: metric } = props.workout;
  const label = thresholdLabel(discipline, metric, scales.value);
  const since = scaleFor(discipline, metric, scales.value)?.since;
  const t = workoutTotals(props.workout, props.pace);
  return [
    label ? `${label}${since ? `, rilevazione ${fromTo(since, "del", true)}` : ""}.` : missingScaleNote(discipline, metric, scales.value) ?? (TARGET_LABELS[metric] ? `Zone in ${TARGET_LABELS[metric].toLowerCase()}.` : ""),
    t.distanceSeconds ? `${t.allDistance ? "Durata stimata" : `${hoursText(t.distanceSeconds / 60)} stimati dai ${formatMeters(t.meters)}`} ${t.paceFromThreshold ? "dal passo delle zone" : "con un passo medio"}.` : "",
    hasZoneRange(props.workout.structure) ? "Un blocco su più zone conta in parti uguali in ciascuna." : ""
  ].filter(Boolean);
});
</script>

<template>
  <div class="nx-in-zones">
    <p v-if="totals.length" class="nx-session-facts"><span v-for="t in totals" :key="t">{{ t }}</span></p>
    <ul class="nx-zone-times"><li v-for="z in zones" :key="z.name"><b>{{ z.name }}</b><i :style="{ width: `${z.width}%`, background: zoneColor(z.zone) }" aria-hidden="true"></i><span>{{ z.time }}</span></li></ul>
    <p v-if="sources.length" class="nx-note">{{ sources.join(" ") }}</p>
  </div>
</template>
