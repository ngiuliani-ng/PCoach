<script setup lang="ts">
// Il conto dietro la tabella dei minuti: da dove viene la prima riga e perche' ogni settimana ha quei minuti.
import { computed } from "vue";
import type { LoadProgression } from "@shared/feedback/params.ts";
import { disciplineLabel, formatDate } from "../../constants";
import type { LoadRules } from "../../domain/loadRules";
import type { PlanWeek } from "../../domain/planWeeks";
import { explainWeek, type WeekMinutes } from "../../domain/weekMinutes";
import { ChevronRight } from "lucide-vue-next";

const props = defineProps<{ sums: string[]; weeks: PlanWeek[]; table: WeekMinutes[]; progression: LoadProgression; rules: LoadRules }>();
const rows = computed(() => props.weeks.map((w, index) => ({
  week: w.weekStart, date: formatDate(w.from, false),
  parts: explainWeek({ table: props.table, weeks: props.weeks, index, progression: props.progression, rules: props.rules })
    .map((p) => `${p.disciplines.map((d, i) => (i ? disciplineLabel(d).toLowerCase() : disciplineLabel(d))).join(", ")}: ${p.why}.`)
})).filter((r) => r.parts.length));
</script>

<template>
  <details v-if="rows.length" class="regen-period minutes-why">
    <summary><span class="regen-period-change">Da dove vengono questi minuti<ChevronRight :size="16" class="detail-caret" aria-hidden="true" /></span></summary>
    <template v-if="sums.length">
      <h4>Una settimana di carico</h4>
      <p v-for="s in sums" :key="s">{{ s }}</p>
    </template>
    <h4>Le settimane</h4>
    <dl>
      <div v-for="r in rows" :key="r.week"><dt>{{ r.date }}</dt><dd><span v-for="p in r.parts" :key="p">{{ p }}</span></dd></div>
    </dl>
  </details>
</template>
