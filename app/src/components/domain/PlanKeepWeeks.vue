<script setup lang="ts">
// Le sedute da tenere prima di chiedere un piano (ADR 0094): una settimana aperta alla volta, un tocco sulla seduta la
// tiene o la lascia rifare. Con «Solo la qualità» si scelgono solo quelle da riscrivere.
import { computed, ref } from "vue";
import { Check, ChevronDown } from "lucide-vue-next";
import type { PlanMaker } from "../../composables/usePlanMaker";
import { usePhone } from "../../composables/usePhone";
import { disciplineIcon, disciplineLabel, formatDate } from "../../constants";
import { isQuality } from "../../domain/qualityGuide";
import { isForcedKeep } from "../../domain/regeneration";
import { dayText, hoursText, mainWork, minutesOf } from "../../domain/sessionText";
import { weekScale } from "../../domain/sessionShape";
import { weekName } from "../../domain/weekMinutes";
import { useWorkoutsStore, type WorkoutRecord } from "../../stores/workouts";
import RaceBadge from "./RaceBadge.vue";
import SessionShape from "./SessionShape.vue";

const props = defineProps<{ m: PlanMaker }>();
const store = useWorkoutsStore();
const phone = usePhone();

/** Una seduta che il coach puo' scegliere: non svolta, non bloccata dove il blocco vale da se', e che la richiesta tocca. */
const asks = (w: WorkoutRecord) => !isForcedKeep(w) && (props.m.scoped === "all" || !w.locked) && (props.m.scoped !== "quality" || isQuality(w));
const held = (w: WorkoutRecord) => props.m.isStill(w);
const TODO = { all: "da rifare", minutes: "da cambiare", quality: "da riscrivere" } as const;

const list = computed(() => props.m.candidates as WorkoutRecord[]);
const weeks = computed(() => props.m.planned.map((w) => {
  const items = list.value.filter((x) => x.planned_date >= w.from && x.planned_date <= w.to).sort((a, b) => a.planned_date.localeCompare(b.planned_date) || a.slot - b.slot);
  const mine = items.filter(asks);
  const kept = mine.filter(held);
  const dates = [...new Set([...items.map((x) => x.planned_date), ...(w.races ?? []).map((r) => r.date)])].sort();
  return {
    week: w, items, mine, kept, redo: mine.filter((x) => !held(x)), minutes: items.reduce((t, x) => t + minutesOf(x, props.m.pace), 0),
    days: dates.map((date) => ({ date, races: (w.races ?? []).filter((r) => r.date === date), items: items.filter((x) => x.planned_date === date) }))
  };
}));
const top = computed(() => Math.max(60, ...weeks.value.map((w) => w.minutes)));
const scale = computed(() => weekScale(list.value.map((w) => minutesOf(w, props.m.pace))));
const chosen = ref<string | null>(null);
const open = computed(() => chosen.value ?? (phone.value ? "" : weeks.value.find((w) => w.items.length)?.week.weekStart ?? ""));
const toggle = (start: string) => { chosen.value = open.value === start ? "" : start; };

/** Un tocco le tiene tutte; un altro le lascia rifare. */
function setAll(items: WorkoutRecord[]) {
  const keep = !items.every(held);
  for (const w of items) props.m.keep[w.id] = keep;
}
const sports = computed(() => props.m.disciplines.map((d) => ({ sport: d, items: list.value.filter((w) => w.discipline === d && asks(w)) })).filter((s) => s.items.length));
/** Perche' resta senza che il coach lo scelga, o a che punto e'. */
function stateOf(w: WorkoutRecord): string {
  if (w.completed_at) return "svolta";
  if (w.locked) return "bloccata";
  if (w.needs_review) return "da verificare";
  if (w.status === "draft") return "bozza";
  return store.syncRows[w.id]?.remote_event_id != null ? "inviata" : "non inviata";
}
</script>

<template>
  <div class="nx-keep">
    <p v-if="sports.length" class="nx-keep-sports" role="group" aria-label="Tieni tutte le sedute di uno sport">
      <span class="nx-gray">Tieni tutte:</span>
      <button v-for="s in sports" :key="s.sport" type="button" class="nx-link" :aria-pressed="s.items.every(held)" @click="setAll(s.items)"><Check v-if="s.items.every(held)" :size="16" aria-hidden="true" />{{ disciplineLabel(s.sport) }}</button>
    </p>
    <ol class="nx-plan-weeks">
      <li v-for="w in weeks" :key="w.week.weekStart" :class="{ open: open === w.week.weekStart && w.items.length }" :data-week="w.week.weekStart">
        <component :is="w.items.length ? 'button' : 'div'" class="nx-plan-line" :type="w.items.length ? 'button' : undefined" :aria-expanded="w.items.length ? open === w.week.weekStart : undefined" @click="w.items.length && toggle(w.week.weekStart)">
          <span class="nx-when">{{ formatDate(w.week.from, false) }}<small>{{ weekName(w.week, m.minutesTable) }}</small></span>
          <span class="nx-hours-bar" aria-hidden="true"><i class="planned" :style="{ width: `${(w.minutes / top) * 100}%` }"></i></span>
          <span class="nx-row-time">{{ w.minutes ? hoursText(w.minutes) : "" }}</span>
          <ChevronDown v-if="w.items.length" :size="18" aria-hidden="true" /><span v-else></span>
          <span class="nx-plan-words">
            <b v-if="w.kept.length" class="nx-kept"><Check :size="16" aria-hidden="true" />{{ w.redo.length ? (w.kept.length === 1 ? "1 tenuta" : `${w.kept.length} tenute`) : "tutte tenute" }}</b>
            <span v-if="w.redo.length" class="nx-gray">{{ w.redo.length }} {{ TODO[m.scoped] }}</span>
            <span v-if="!w.mine.length" class="nx-gray">{{ w.items.length ? "restano come sono" : "nessuna seduta" }}</span>
          </span>
        </component>
        <template v-if="open === w.week.weekStart && w.items.length">
          <ol class="nx-days-list">
            <li v-for="d in w.days" :key="d.date">
              <p class="nx-day">{{ dayText(d.date).split(" ")[0] }}<b>{{ dayText(d.date).split(" ")[1] }}</b></p>
              <div class="nx-day-items">
                <p v-for="r in d.races" :key="r.name" class="nx-day-race"><RaceBadge :priority="r.priority" /><b>{{ r.name }}</b></p>
                <component :is="asks(x) ? 'button' : 'div'" v-for="x in d.items" :key="x.id" class="nx-row check" :type="asks(x) ? 'button' : undefined" :role="asks(x) ? 'checkbox' : undefined" :aria-checked="asks(x) ? held(x) : undefined" @click="asks(x) && (m.keep[x.id] = !held(x))">
                  <SessionShape :workout="x" :scale="scale" :pace="m.pace" :height="30" />
                  <span class="nx-row-text">
                    <span class="nx-row-title"><component :is="disciplineIcon(x.discipline)" :size="19" aria-hidden="true" /><span class="visually-hidden">{{ disciplineLabel(x.discipline) }}: </span>{{ x.title }}</span>
                    <span class="nx-row-sub"><b v-if="!asks(x)">resta</b><b v-else-if="held(x)">tenuta</b><span v-if="mainWork(x, m.pace)">{{ mainWork(x, m.pace) }}</span><span>{{ stateOf(x) }}</span></span>
                  </span>
                  <span class="nx-row-time">{{ hoursText(minutesOf(x, m.pace)) }}</span>
                  <i v-if="asks(x)" class="nx-box" aria-hidden="true"><Check :size="17" /></i><span v-else></span>
                </component>
              </div>
            </li>
          </ol>
          <p v-if="w.mine.length" class="nx-plan-foot"><button type="button" class="nx-link" @click="setAll(w.mine)">{{ w.redo.length ? (m.scoped === "quality" ? "Tieni tutta la qualità della settimana" : "Tieni tutta la settimana") : "Non tenerne nessuna" }}</button></p>
        </template>
      </li>
    </ol>
  </div>
</template>
