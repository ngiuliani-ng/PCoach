<script setup lang="ts">
// Le settimane di un piano da chiedere (ADR 0094): com'e' andata prima, poi le nuove con la fase, la gara, le ore di
// adesso e quelle dopo, sport per sport. Una cella toccata si puo' fissare.
import { computed, ref } from "vue";
import { CircleAlert, Info, Lock } from "../ui/icons";
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import type { Discipline } from "@shared/workouts/structure.ts";
import type { PlanMaker } from "../../composables/usePlanMaker";
import { useToday } from "../../composables/useToday";
import { useWeekResults } from "../../composables/useWeekResults";
import { disciplineIcon, disciplineLabel, formatDate, fromTo } from "../../constants";
import type { PlanWeek } from "../../domain/planWeeks";
import { wasPhase } from "../../domain/planView";
import { hoursText, minutesOf } from "../../domain/sessionText";
import { weekMinutes } from "../../domain/weekResult";
import { sportDays } from "../../domain/usualWeeks";
import { useWorkoutsStore } from "../../stores/workouts";
import PopMenu from "../ui/PopMenu.vue";
import RaceBadge from "./RaceBadge.vue";

const props = defineProps<{ m: PlanMaker }>();
const emit = defineEmits<{ (e: "cell", sport: Discipline, week: string): void }>();
const store = useWorkoutsStore();
const today = useToday();
const { resultOf } = useWeekResults();

const day = (date: string) => formatDate(date, false);
const lower = (d: Discipline) => disciplineLabel(d).toLowerCase();

/** Tutto cio' che l'atleta ha fatto in una settimana, anche fuori dal piano: e' da li' che si riparte. */
const trained = (start: string) => Object.values(props.m.history?.weeks.find((w) => w.weekStart === start)?.disciplines ?? {}).reduce((t, d) => t + (d?.minutes ?? 0), 0);
/** Le ultime quattro finite e quelle fra oggi e il periodo: danno la misura alle nuove. */
const past = computed(() => {
  const from = weekStartISO(props.m.fromDate);
  const now = weekStartISO(today.value);
  const last = from < now ? from : now;
  const finished = Array.from({ length: 4 }, (_, i) => addDaysISO(last, -7 * (4 - i)));
  const between: string[] = [];
  for (let s = now; s < from; s = addDaysISO(s, 7)) between.push(s);
  return [...finished, ...between.slice(-2)].flatMap((start) => {
    const r = resultOf(start);
    const plan = r ? weekMinutes(r) : { planned: 0, done: 0 };
    const done = start < now ? Math.max(plan.done, trained(start)) : null;
    return plan.planned || done ? [{ start, planned: plan.planned, done, now: start === now, sessions: r?.due ? `${r.counts.done + r.counts.partial} su ${r.due}` : "" }] : [];
  });
});
const finished = computed(() => past.value.filter((w) => w.done !== null));

const rows = computed(() => props.m.planned.map((w) => {
  const list = props.m.candidates.filter((x) => x.planned_date >= w.from && x.planned_date <= w.to);
  const before = list.length ? Math.round(list.reduce((t, x) => t + minutesOf(x, props.m.pace), 0)) : null;
  const cells = props.m.minutesTable.find((x) => x.weekStart === w.weekStart)?.cells ?? {};
  const known = Object.keys(cells).length > 0;
  const after = known ? props.m.plannedMinutes?.get(w.weekStart) ?? null : null;
  const free = known ? props.m.disciplines.filter((d) => !cells[d] && sportDays(props.m.usual, w.usual, d)?.length !== 0) : [];
  return { week: w, before, after, cells, known, free };
}));
const scale = computed(() => Math.max(60, ...past.value.flatMap((w) => [w.planned, w.done ?? 0]), ...rows.value.flatMap((r) => [r.before ?? 0, r.after ?? 0])));
const width = (minutes: number) => ({ width: `${(minutes / scale.value) * 100}%` });
/** Senza minuti si vede solo come salgono e scendono le settimane. */
const shape = (w: PlanWeek) => {
  const n = Number(/(\d+) di (\d+)/.exec(w.phase)?.[1] ?? 0);
  return w.isDeload || !/^carico/.test(w.phase) ? 50 : 70 + 7 * Math.min(n, 4);
};
const single = computed(() => props.m.disciplines.length === 1);
const freeText = computed(() => (props.m.scoped === "minutes" ? "come ora" : "Claude"));

const isCut = (w: PlanWeek) => Object.values(props.m.minutesTable.find((x) => x.weekStart === w.weekStart)?.cells ?? {}).some((c) => c.cut);

interface Note { text: string; info: string }
const open = ref<string | null>(null);
function notesOf(w: PlanWeek): Note[] {
  const m = props.m;
  const run = m.minutesOn ? m.minutesTable.find((x) => x.weekStart === w.weekStart)?.cells.running : undefined;
  const was = w.phase === "tapering" ? wasPhase(store.activePlan?.weeks_meta.find((x) => x.week_start === w.weekStart)?.phase, w.phase) : "";
  return [
    ...(m.lightWeeks?.start === w.weekStart && m.scoped !== "quality" ? [{
      text: `${m.lightWeeks.light} settimane leggere su ${m.lightWeeks.total}`,
      info: `Fra lo scarico e il tapering c'è al massimo una settimana di carico. Puoi alzare i minuti dello scarico${m.canRestart && !m.restart ? " o far ripartire il ciclo da carico 1" : ""}.`
    }] : []),
    ...(w.away !== undefined ? [{
      text: w.away ? (w.away === 1 ? "1 giorno assente" : `${w.away} giorni assente`) : "giorni più corti o con un limite",
      info: w.from > w.weekStart ? "Contano le sedute ancora in programma." : isCut(w) ? "Tolti i minuti che di solito cadono in quei giorni: non si recuperano." : "I minuti non calano: in quei giorni di solito non ha sedute."
    }] : []),
    ...(was ? [{ text: was.charAt(0).toUpperCase() + was.slice(1), info: `Diventa tapering per «${w.race?.name}», ${day(w.race!.date)}.` }] : []),
    ...(run?.long && (run.capped || run.aboveCap) ? [{
      text: `Lungo di corsa ${run.capped ? "fermato a" : "oltre il 110%:"} ${hoursText(run.long)}`,
      info: run.capped ? "Al massimo il 110% del più lungo dei 30 giorni prima. Se lo scrivi tu, PCoach avvisa e non lo cambia." : "Supera il 110% del più lungo dei 30 giorni prima. L'hai deciso tu: PCoach non lo cambia."
    }] : [])
  ];
}
</script>

<template>
  <div class="nx-plan-rows" :class="{ single: single || !m.minutesOn }" :style="{ '--n': m.disciplines.length }">
    <div class="nx-plan-row head">
      <span></span>
      <span>{{ m.minutesOn || past.length || rows.some((r) => r.before) ? "ore a settimana" : "andamento" }}
        <PopMenu kind="info" trigger-class="nx-info" label="Come si leggono le settimane">
          <template #trigger><Info :size="16" aria-hidden="true" /></template>
          <p>Chiaro: il piano di ora. Nero: svolto, anche fuori dal piano. Grigio: come diventa.</p>
          <p v-if="m.minutesOn">Tocca i minuti di una settimana per cambiarli: restano fissi e i carichi dopo ripartono da lì.</p>
          <p v-for="w in finished" :key="w.start">{{ day(w.start) }}: {{ hoursText(w.done!) }}<template v-if="w.planned"> di {{ hoursText(w.planned) }}</template><template v-if="w.sessions">, {{ w.sessions }} sedute svolte</template>.</p>
        </PopMenu>
      </span>
      <span></span>
      <span v-if="m.minutesOn && !single" class="nx-cells" aria-hidden="true"><span v-for="d in m.disciplines" :key="d">{{ disciplineLabel(d) }}</span></span>
    </div>
    <ol>
      <li v-for="(w, i) in past" :key="w.start" class="nx-plan-row past" :class="{ far: past.length - i > 3 }">
        <span class="nx-when">{{ day(w.start) }}<small v-if="w.now">oggi</small></span>
        <span class="nx-hours-bar" aria-hidden="true"><i class="planned" :style="width(w.planned)"></i><i v-if="w.done" class="done" :style="width(w.done)"></i></span>
        <span class="nx-row-time"><span class="visually-hidden">{{ w.done === null ? "previste " : "svolte " }}</span>{{ hoursText(w.done ?? w.planned) }}</span>
        <span v-if="!single && w.done !== null && w.planned" class="nx-of">di {{ hoursText(w.planned) }}</span>
      </li>
      <template v-for="r in rows" :key="r.week.weekStart">
        <li class="nx-plan-row" :data-week="r.week.weekStart">
          <span class="nx-when">{{ day(r.week.from) }}<small>{{ m.weekTitle(r.week) }}<RaceBadge v-for="race in r.week.races ?? []" :key="race.name + race.date" :priority="race.priority" /></small></span>
          <span v-if="r.known || r.before !== null" class="nx-hours-bar" aria-hidden="true"><i v-if="r.before" class="planned" :style="width(r.before)"></i><i v-if="r.after" class="next" :class="{ over: r.before }" :style="width(r.after)"></i></span>
          <span v-else class="nx-hours-bar" aria-hidden="true"><i class="guess" :style="{ width: `${shape(r.week)}%` }"></i></span>
          <span class="nx-row-time">
            <button v-if="single && r.known" type="button" class="nx-cell" :aria-label="`${disciplineLabel(m.disciplines[0])}, settimana ${fromTo(r.week.weekStart, 'del')}: ${r.cells[m.disciplines[0]] ? hoursText(r.cells[m.disciplines[0]]!.total) : freeText}. Cambia`" @click="emit('cell', m.disciplines[0], r.week.weekStart)">{{ r.after === null ? freeText : hoursText(r.after) }}</button>
            <template v-else-if="r.known">{{ hoursText(r.after ?? 0) }}</template>
            <template v-else-if="r.before !== null">{{ hoursText(r.before) }}</template>
            <small v-if="r.free.length && !single">più {{ r.free.map(lower).join(", ") }}</small>
            <small v-else-if="r.known && r.before !== null && Math.abs(r.before - (r.after ?? 0)) >= 5">era {{ hoursText(r.before) }}</small>
          </span>
          <span v-if="m.minutesOn && !single && r.known" class="nx-cells">
            <button v-for="d in m.disciplines" :key="d" type="button" class="nx-cell" :class="{ own: r.cells[d]?.own }" :aria-label="`${disciplineLabel(d)}, settimana ${fromTo(r.week.weekStart, 'del')}: ${r.cells[d] ? hoursText(r.cells[d]!.total) : freeText}${r.cells[d]?.own ? ', fissati da te' : ''}. Cambia`" @click="emit('cell', d, r.week.weekStart)">
              <component :is="disciplineIcon(d)" class="sport" :size="17" aria-hidden="true" /><Lock v-if="r.cells[d]?.own" :size="14" aria-hidden="true" />{{ r.cells[d] ? hoursText(r.cells[d]!.total) : freeText }}
            </button>
          </span>
        </li>
        <li v-if="notesOf(r.week).length" class="nx-plan-notes">
          <p v-for="n in open === r.week.weekStart ? notesOf(r.week) : notesOf(r.week).slice(0, 1)" :key="n.text">
            <CircleAlert :size="18" aria-hidden="true" /><span>{{ n.text }}
              <PopMenu kind="info" trigger-class="nx-info" :label="`Perché: ${n.text}`"><template #trigger><Info :size="16" aria-hidden="true" /></template><p>{{ n.info }}</p></PopMenu></span>
          </p>
          <button v-if="notesOf(r.week).length > 1" type="button" class="nx-link" :aria-expanded="open === r.week.weekStart" @click="open = open === r.week.weekStart ? null : r.week.weekStart">{{ open === r.week.weekStart ? "meno" : `+${notesOf(r.week).length - 1}` }}<span class="visually-hidden"> avvisi</span></button>
        </li>
      </template>
    </ol>
  </div>
</template>
