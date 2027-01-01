<script setup lang="ts">
// Sedute che cambiano, com'erano e come diventano (ADR 0083): il disegno di prima sta chiaro dietro quello nuovo. Le stesse
// righe del riepilogo prima dell'invio.
import { computed } from "vue";
import { ArrowRight } from "lucide-vue-next";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { disciplineIcon } from "../../constants";
import type { WorkoutUpdate } from "../../domain/replanScope";
import { weekScale } from "../../domain/sessionShape";
import { dayText, hoursText, mainWork, versionChanges } from "../../domain/sessionText";
import SessionShape from "./SessionShape.vue";

const props = defineProps<{ changes: WorkoutUpdate[]; pace: PaceContext | null }>();
const rows = computed(() => [...props.changes].sort((a, b) => a.old.planned_date.localeCompare(b.old.planned_date)));
const scale = computed(() => weekScale(props.changes.flatMap((c) => [c.before, c.after])));
</script>

<template>
  <ul class="nx-lines nx-review">
    <li v-for="c in rows" :key="c.old.id">
      <SessionShape :workout="c.neu" :was="c.old" :scale="scale" :pace="pace" :height="30" />
      <div>
        <p class="nx-line-title"><component :is="disciplineIcon(c.neu.discipline)" :size="19" aria-hidden="true" />{{ c.neu.title }}</p>
        <p class="nx-changes">
          <span class="whole">{{ dayText(c.neu.planned_date) }}<template v-if="c.before === c.after">, {{ hoursText(c.after) }}</template><template v-if="mainWork(c.neu, pace) && mainWork(c.neu, pace) === mainWork(c.old, pace)">, {{ mainWork(c.neu, pace) }}</template></span>
          <span v-for="x in versionChanges(c.old, c.neu, pace ?? undefined)" :key="x.key"><template v-if="x.from"><s>{{ x.from }}</s> <ArrowRight :size="16" aria-label="diventa" /> </template><b>{{ x.to }}</b></span>
        </p>
        <p v-if="c.neu.needs_review" class="nx-note">{{ c.neu.needs_review }}</p>
      </div>
    </li>
  </ul>
</template>
