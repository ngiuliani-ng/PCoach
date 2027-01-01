<script setup lang="ts">
// Le settimane di una proposta (ADR 0094): una riga ciascuna con le ore prima e dopo e la qualita' a parole; se ne apre
// una alla volta, con le sue sedute.
import { computed, ref } from "vue";
import { ChevronDown, CircleAlert } from "lucide-vue-next";
import type { PlanMaker } from "../../composables/usePlanMaker";
import { disciplineIcon, disciplineLabel, formatDate } from "../../constants";
import { finalOf, qualityWords, wasText, type PlanItem, type PlanWeekView } from "../../domain/planView";
import { dayText, hoursText, mainWork, minutesOf } from "../../domain/sessionText";
import { weekScale } from "../../domain/sessionShape";
import { weekName } from "../../domain/weekMinutes";
import RaceBadge from "./RaceBadge.vue";
import SessionShape from "./SessionShape.vue";

const props = defineProps<{ m: PlanMaker; weeks: PlanWeekView[]; /** Settimana aperta. */ open: string; /** Riga scelta: una seduta o «w…». */ selected: string | null }>();
const emit = defineEmits<{ (e: "toggle", week: string): void; (e: "open", key: string): void }>();

const top = computed(() => Math.max(60, ...props.weeks.flatMap((w) => [w.before ?? 0, w.after])));
const width = (minutes: number) => ({ width: `${(minutes / top.value) * 100}%` });
const scale = computed(() => weekScale(props.weeks.flatMap((w) => w.items.flatMap((i) => [i.old, i.neu, i.aside].flatMap((x) => (x ? [minutesOf(x, props.m.pace)] : []))))));
/** Quella che si disegna: anche una tolta o esclusa si riconosce da com'era. */
const drawn = (i: PlanItem) => finalOf(i) ?? i.old ?? i.aside!;
const gone = (i: PlanItem) => !finalOf(i);
const before = (i: PlanItem) => (i.kind === "replace" && wasText(i.old!, i.neu!, props.m.pace) ? i.old : null);
function wordOf(i: PlanItem): string {
  if (i.kind === "remove") return "tolta";
  if (i.kind === "out") return "esclusa";
  if (i.kind !== "keep") return "";
  if (i.aside || i.stayed) return "resta quella di ora";
  return i.old!.completed_at ? "svolta" : "resta";
}
const daysOf = (w: PlanWeekView) => {
  const races = w.week.races ?? [];
  return [...new Set([...w.items.map((i) => i.date), ...races.map((r) => r.date)])].sort().map((date) => ({ date, races: races.filter((r) => r.date === date), items: w.items.filter((i) => i.date === date) }));
};
/** Gli avvisi della settimana e quelli delle sue sedute, con il giorno. */
const notesOf = (w: PlanWeekView) => [...w.notes, ...w.items.filter((i) => i.issue).map((i) => `${dayText(i.date)}, ${drawn(i).title}: ${i.issue}`)];
const more = ref<string | null>(null);
const wordsBefore = (w: PlanWeekView) => (w.before !== null && Math.abs(w.before - w.after) >= 5 ? `era ${hoursText(w.before)}` : "");
</script>

<template>
  <ol class="nx-plan-weeks">
    <li v-for="w in weeks" :key="w.start" :class="{ open: open === w.start }" :data-week="w.start">
      <button type="button" class="nx-plan-line" :aria-expanded="open === w.start" @click="emit('toggle', w.start)">
        <span class="nx-when">{{ formatDate(w.week.from, false) }}<small>{{ weekName(w.week, m.minutesTable) }}</small></span>
        <span class="nx-hours-bar" aria-hidden="true"><i v-if="w.before" class="planned" :style="width(w.before)"></i><i v-if="w.after" class="next" :class="{ over: w.before }" :style="width(w.after)"></i></span>
        <span class="nx-row-time"><small v-if="wordsBefore(w)">{{ wordsBefore(w) }}</small>{{ hoursText(w.after) }}</span>
        <ChevronDown :size="18" aria-hidden="true" />
        <span class="nx-plan-words">
          <template v-if="open !== w.start"><span v-for="q in qualityWords(w)" :key="q.key"><span class="nx-gray">{{ q.day }}</span> <b>{{ q.title }}</b></span></template>
          <span v-for="r in w.week.races ?? []" :key="r.name + r.date"><span class="nx-gray">{{ dayText(r.date).split(" ")[0] }}</span> <RaceBadge :priority="r.priority" /> {{ r.name }}</span>
          <span v-if="open !== w.start && !qualityWords(w).length" class="nx-gray">{{ w.items.some((i) => !gone(i)) ? "tutte facili" : "nessuna seduta" }}</span>
        </span>
      </button>
      <div v-if="notesOf(w).length" class="nx-plan-notes">
        <p v-for="n in more === w.start ? notesOf(w) : notesOf(w).slice(0, 1)" :key="n"><CircleAlert :size="18" aria-hidden="true" /><span>{{ n }}</span></p>
        <button v-if="notesOf(w).length > 1" type="button" class="nx-link" :aria-expanded="more === w.start" @click="more = more === w.start ? null : w.start">{{ more === w.start ? "meno" : `+${notesOf(w).length - 1}` }}<span class="visually-hidden"> avvisi</span></button>
      </div>
      <template v-if="open === w.start">
        <ol class="nx-days-list">
          <li v-for="d in daysOf(w)" :key="d.date">
            <p class="nx-day">{{ dayText(d.date).split(" ")[0] }}<b>{{ dayText(d.date).split(" ")[1] }}</b></p>
            <div class="nx-day-items">
              <p v-for="r in d.races" :key="r.name" class="nx-day-race"><RaceBadge :priority="r.priority" /><b>{{ r.name }}</b></p>
              <button v-for="i in d.items" :key="i.key" type="button" class="nx-row" :class="{ removed: gone(i) }" :data-voce="i.key" :aria-current="selected === i.key ? 'true' : undefined" @click="emit('open', i.key)">
                <SessionShape :workout="drawn(i)" :was="before(i)" :scale="scale" :pace="m.pace" :height="30" :hollow="gone(i)" />
                <span class="nx-row-text">
                  <span class="nx-row-title"><component :is="disciplineIcon(drawn(i).discipline)" :size="19" aria-hidden="true" /><span class="visually-hidden">{{ disciplineLabel(drawn(i).discipline) }}: </span>{{ drawn(i).title }}</span>
                  <span class="nx-row-sub">
                    <b v-if="wordOf(i)">{{ wordOf(i) }}</b><b v-if="i.issue" class="nx-look"><CircleAlert :size="16" aria-hidden="true" />da guardare</b>
                    <span v-if="!gone(i) && mainWork(drawn(i), m.pace)">{{ mainWork(drawn(i), m.pace) }}</span><span v-if="before(i)">{{ wasText(i.old!, i.neu!, m.pace) }}</span>
                  </span>
                </span>
                <span class="nx-row-time">{{ hoursText(minutesOf(drawn(i), m.pace)) }}</span>
              </button>
            </div>
          </li>
        </ol>
        <p v-if="w.items.length" class="nx-plan-foot"><button type="button" class="nx-link" :data-voce="`w${w.start}`" @click="emit('open', `w${w.start}`)">{{ m.scoped === "quality" || !m.minutesOn ? "Riassunto della settimana" : "Cambia i minuti della settimana" }}</button></p>
      </template>
    </li>
  </ol>
</template>
