<script setup lang="ts">
// La settimana scelta nel Percorso, in una riga (ADR 0093): fase, ore, sedute, gare e il link per aprirla.
import { computed } from "vue";
import { Info } from "lucide-vue-next";
import { phaseInfo, showsDone, type PathWeek } from "../../domain/pathWeeks";
import { dayText, hoursText } from "../../domain/sessionText";
import { weekSpan } from "../../domain/squad";
import { doneText, restText, type WeekResult } from "../../domain/weekResult";
import PopMenu from "../ui/PopMenu.vue";
import RaceBadge from "./RaceBadge.vue";

const props = defineProps<{ week: PathWeek; result: WeekResult | null; athleteId: string }>();
const sessions = computed(() => props.result?.sessions.length ?? 0);
const counts = computed(() => (!props.result ? "" : [doneText(props.result), restText(props.result.counts)].filter(Boolean).join(", ")));
</script>

<template>
  <div class="nx-path-detail">
    <b class="nx-path-span">{{ weekSpan(week.start, true) }}</b>
    <span v-if="week.phase || week.meta?.reduced">{{ [week.phase, week.meta?.reduced ? "ridotta" : ""].filter(Boolean).join(", ") }}
      <PopMenu v-if="phaseInfo(week)" kind="info" trigger-class="nx-info" label="Che cosa vuol dire questa fase"><template #trigger><Info :size="16" aria-hidden="true" /></template><p>{{ phaseInfo(week) }}</p><p v-if="week.plan">Piano: {{ week.plan }}.</p></PopMenu>
    </span>
    <span v-if="!sessions">nessuna seduta</span>
    <template v-else>
      <span v-if="showsDone(week)"><b>{{ hoursText(week.done!) }}</b> di {{ hoursText(week.planned ?? 0) }}</span>
      <span v-else><b>{{ hoursText(week.planned ?? 0) }}</b></span>
      <span>{{ week.past || week.now ? counts : sessions === 1 ? "1 seduta" : `${sessions} sedute` }}</span>
    </template>
    <span v-for="r in week.races" :key="r.date + r.name" class="nx-path-goal"><RaceBadge :priority="r.priority" />{{ r.name }}, {{ dayText(r.date) }}</span>
    <RouterLink class="nx-link" :to="{ name: 'athlete', params: { id: athleteId, tab: 'piano' }, query: { settimana: week.start } }">Apri la settimana</RouterLink>
  </div>
</template>
