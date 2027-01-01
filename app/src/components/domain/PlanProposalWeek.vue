<script setup lang="ts">
// Una settimana della proposta, sport per sport (ADR 0094): quanto cambia, e i minuti da ritoccare senza chiedere di
// nuovo a Claude. Un valore toccato resta fisso, come nelle scelte.
import { computed } from "vue";
import { ArrowRight, ChevronLeft, CircleAlert, Info, Minus, Plus } from "lucide-vue-next";
import type { Discipline } from "@shared/workouts/structure.ts";
import type { PlanMaker } from "../../composables/usePlanMaker";
import { disciplineIcon, disciplineLabel } from "../../constants";
import { finalOf, type PlanWeekView } from "../../domain/planView";
import { hoursText, minutesOf } from "../../domain/sessionText";
import { weekSpan } from "../../domain/squad";
import { weekName } from "../../domain/weekMinutes";
import PopMenu from "../ui/PopMenu.vue";

const props = defineProps<{ m: PlanMaker; week: PlanWeekView }>();
const emit = defineEmits<{ (e: "back"): void; (e: "sport", sport: Discipline): void }>();
const STEP = 10;

const cells = computed(() => props.m.minutesTable.find((x) => x.weekStart === props.week.start)?.cells ?? {});
const canChange = computed(() => props.m.scoped !== "quality" && props.m.minutesOn);
const rows = computed(() => {
  const now = props.week.items.map(finalOf).filter((x) => x !== null);
  const old = props.m.candidates.filter((x) => x.planned_date >= props.week.week.from && x.planned_date <= props.week.week.to);
  const sum = (list: { discipline: string }[], d: Discipline) => Math.round((list as Parameters<typeof minutesOf>[0][]).filter((x) => x.discipline === d).reduce((t, x) => t + minutesOf(x, props.m.pace), 0));
  return props.m.disciplines.map((d) => {
    const minutes = sum(now, d);
    const before = sum(old, d);
    const n = now.filter((x) => x.discipline === d).length;
    const goal = canChange.value ? cells.value[d]?.total ?? null : null;
    return {
      sport: d, minutes, goal,
      text: [n === 1 ? "1 seduta" : `${n} sedute`, old.length && Math.abs(before - minutes) >= 5 ? `era ${hoursText(before)}` : "", goal !== null && Math.abs(goal - minutes) >= STEP ? `le sedute arrivano a ${hoursText(minutes)}` : ""].filter(Boolean).join(", ")
    };
  });
});
const fixed = computed(() => props.m.disciplines.some((d) => props.m.targets.own[d]?.[props.week.start]));
function step(d: Discipline, by: number) {
  const { own } = props.m.targets;
  const cell = cells.value[d]!;
  const total = Math.max(STEP, cell.total + by);
  const now = own[d]?.[props.week.start];
  own[d] = { ...own[d], [props.week.start]: { ...now, total, ...(cell.long && cell.long > total ? { long: total } : {}) } };
}
function release() {
  const { own } = props.m.targets;
  for (const d of props.m.disciplines) {
    if (!own[d]?.[props.week.start]) continue;
    const { [props.week.start]: _mine, ...others } = own[d]!;
    if (Object.keys(others).length) own[d] = others; else delete own[d];
  }
}
const hard = computed(() => props.m.hardWeeks.find((x) => x.start === props.week.start) ?? null);
</script>

<template>
  <article class="nx-session" :aria-label="`Settimana ${weekSpan(week.start)}`">
    <div class="nx-session-nav"><button type="button" class="nx-back" @click="emit('back')"><ChevronLeft :size="20" aria-hidden="true" />Proposta</button></div>
    <h2>{{ weekSpan(week.start) }}</h2>
    <p class="nx-session-facts"><span v-if="weekName(week.week, m.minutesTable)">{{ weekName(week.week, m.minutesTable) }}</span>
      <span v-if="week.before !== null && Math.abs(week.before - week.after) >= 5" class="nx-turn"><span class="nx-gray">{{ hoursText(week.before) }}</span><ArrowRight :size="16" aria-label="diventa" /><b>{{ hoursText(week.after) }}</b></span><b v-else>{{ hoursText(week.after) }}</b></p>
    <p v-for="n in week.notes" :key="n" class="nx-reason"><CircleAlert :size="20" aria-hidden="true" />{{ n }}</p>
    <ul class="nx-levels">
      <li v-for="r in rows" :key="r.sport">
        <div><b><component :is="disciplineIcon(r.sport)" :size="19" aria-hidden="true" />{{ disciplineLabel(r.sport) }}</b><button v-if="canChange" type="button" class="nx-link" :aria-label="`${disciplineLabel(r.sport)}, scrivi i minuti: ${r.text}`" @click="emit('sport', r.sport)">{{ r.text }}</button><span v-else class="nx-note">{{ r.text }}</span></div>
        <div v-if="r.goal !== null" class="nx-stepper" role="group" :aria-label="`${disciplineLabel(r.sport)}, minuti della settimana`">
          <button type="button" :aria-label="`${disciplineLabel(r.sport)}, 10 minuti in meno`" :disabled="r.goal <= STEP" @click="step(r.sport, -STEP)"><Minus :size="20" aria-hidden="true" /></button>
          <output aria-live="polite">{{ hoursText(r.goal) }}</output>
          <button type="button" :aria-label="`${disciplineLabel(r.sport)}, 10 minuti in più`" @click="step(r.sport, STEP)"><Plus :size="20" aria-hidden="true" /></button>
        </div>
        <b v-else-if="r.minutes">{{ hoursText(r.minutes) }}</b>
      </li>
    </ul>
    <p v-if="hard" class="nx-session-facts"><span>Da Z4 in su
      <PopMenu kind="info" trigger-class="nx-info" label="Da Z4 in su"><template #trigger><Info :size="16" aria-hidden="true" /></template><p>Minuti da Z4 in su di tutte le discipline insieme, prima e dopo.</p></PopMenu></span>
      <span v-if="hard.before !== null && hard.before !== hard.after" class="nx-turn"><span class="nx-gray">{{ hoursText(hard.before) }}</span><ArrowRight :size="16" aria-label="diventa" /><b>{{ hoursText(hard.after) }}</b></span><b v-else>{{ hoursText(hard.after) }}</b></p>
    <p v-if="fixed && canChange"><button type="button" class="nx-link" @click="release">Rimetti i minuti calcolati</button></p>
  </article>
</template>
