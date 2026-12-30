<script setup lang="ts">
// Anteprima di «Ripianifica» quando cambiano le stesse sedute (ADR 0081): solo i minuti o solo la qualita'. Un giorno
// per riga, come le differenze del piano intero. Per la qualita' si vede anche la struttura di prima e di dopo, e una
// casella dice quali sedute applicare: `skipped` appartiene al dialogo.
import { computed } from "vue";
import { formatDate } from "../../constants";
import { structureText } from "../../domain/qualityGuide";
import type { WorkoutUpdate } from "../../domain/replanScope";
import { formatMinutes } from "../../domain/workoutState";

const props = defineProps<{ changes: WorkoutUpdate[]; structure: boolean; skipped?: string[] }>();
const emit = defineEmits<{ (e: "toggle", id: string): void }>();
const days = computed(() => {
  const byDate = new Map<string, WorkoutUpdate[]>();
  for (const c of props.changes) byDate.set(c.old.planned_date, [...(byDate.get(c.old.planned_date) ?? []), c]);
  return [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([date, items]) => ({ date, items }));
});
const dayLabel = (date: string) => new Intl.DateTimeFormat("it-IT", { weekday: "long" }).format(new Date(date + "T12:00:00"));
</script>

<template>
  <div class="op-list">
    <div v-for="d in days" :key="d.date" class="diff-day">
      <div class="diff-date">{{ dayLabel(d.date) }}<span>{{ formatDate(d.date, false) }}</span></div>
      <div class="diff-items">
        <div v-for="c in d.items" :key="c.old.id" class="diff-item" :class="{ skipped: skipped?.includes(c.old.id) }">
          <label v-if="skipped" class="update-pick"><input type="checkbox" :checked="!skipped.includes(c.old.id)" :aria-label="`Applica «${c.neu.title}», ${dayLabel(d.date)} ${formatDate(d.date, false)}`" @change="emit('toggle', c.old.id)" /></label>
          <span v-if="c.old.title !== c.neu.title" class="old">{{ c.old.title }}</span>
          <span>{{ c.neu.title }}, <template v-if="c.before !== c.after"><s aria-hidden="true">{{ formatMinutes(c.before * 60) }}</s><span class="visually-hidden">prima {{ formatMinutes(c.before * 60) }}, ora </span>&nbsp;</template>{{ formatMinutes(c.after * 60) }}</span>
          <dl v-if="structure" class="diff-structure">
            <div><dt>Prima</dt><dd>{{ structureText(c.old.structure) }}</dd></div>
            <div><dt>Ora</dt><dd>{{ structureText(c.neu.structure) }}</dd></div>
          </dl>
          <span v-if="c.neu.needs_review" class="diff-warn">{{ c.neu.needs_review }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
