<script setup lang="ts">
// Le settimane del Percorso (ADR 0093): chiaro il previsto, scuro lo svolto. Dove c'e' spazio una colonna per settimana,
// con le fasi sotto e le gare nel loro giorno; sul telefono una riga per settimana, da tre settimane fa. Mai uno scorrimento di lato.
import { computed, ref } from "vue";
import { addDaysISO, daysBetween } from "@shared/workouts/calendar.ts";
import { hourTicks, phaseSpans, showsDone, type PathWeek } from "../../domain/pathWeeks";
import { hoursText } from "../../domain/sessionText";
import { weekSpan } from "../../domain/squad";
import type { WeekResult } from "../../domain/weekResult";
import { formatDate, fromTo } from "../../constants";
import InfoTip from "../ui/InfoTip.vue";
import PathWeekDetail from "./PathWeekDetail.vue";
import RaceBadge from "./RaceBadge.vue";

const props = defineProps<{ weeks: PathWeek[]; resultOf: (start: string) => WeekResult | null; athleteId: string }>();
const now = computed(() => props.weeks.find((w) => w.now) ?? props.weeks[0]);

const max = computed(() => Math.max(60, ...props.weeks.flatMap((w) => [w.planned ?? 0, w.done ?? 0])));
const ticks = computed(() => hourTicks(max.value));
const pct = (m: number | null) => `${((m ?? 0) / max.value) * 100}%`;
const phases = computed(() => phaseSpans(props.weeks));

// ---------- Colonne ----------
const picked = ref<string | null>(null);
const chosen = computed(() => props.weeks.find((w) => w.start === picked.value) ?? now.value);
/** Con tante settimane si scrive una data ogni due o tre; quella di oggi sempre. */
const every = computed(() => Math.ceil(props.weeks.length / 16));
const nowAt = computed(() => props.weeks.indexOf(now.value));
const dated = (i: number) => (i - nowAt.value) % every.value === 0;
const day = (w: PathWeek) => String(Number(w.start.slice(8)));
const month = (w: PathWeek) => formatDate(w.start, false).split(" ")[1];
/** Il mese solo dove cambia. */
const newMonth = (i: number) => {
  const before = props.weeks.slice(0, i).filter((_, k) => dated(k)).at(-1);
  return !before || before.start.slice(0, 7) !== props.weeks[i].start.slice(0, 7);
};
function label(w: PathWeek): string {
  const hours = w.planned === null ? "nessuna seduta" : !showsDone(w) ? `previste ${hoursText(w.planned)}` : `svolte ${hoursText(w.done!)} di ${hoursText(w.planned)}`;
  return [`Settimana ${weekSpan(w.start)}${w.now ? ", in corso" : ""}`, w.phase, w.meta?.reduced ? "ridotta" : "", hours, ...w.races.map((r) => `gara ${r.priority}: ${r.name}`)].filter(Boolean).join(", ");
}

/** Le gare stanno nel loro giorno, con una linea fino in fondo. Il nome si scrive dove c'e' posto; quello della gara A e' il titolo della pagina. */
const marks = computed(() => {
  const list = props.weeks;
  const all = list.flatMap((w, i) => w.races.map((r) => ({ r, i, at: ((i + (daysBetween(w.start, r.date) + 0.5) / 7) / list.length) * 100 })));
  return all.map((m, k) => {
    const room = (all[k + 1]?.at ?? 100) - m.at;
    return { ...m, badge: all[k - 1]?.i !== m.i, name: m.r.priority !== "A" && room >= 18, room };
  });
});

/** Sotto una colonna sola il nome intero non ci sta. */
const SHORT: Record<string, string> = { Scarico: "Scar.", Tapering: "Taper.", Raccordo: "Racc." };

// ---------- Righe ----------
const RECENT = 3;
const rows = computed(() => props.weeks.slice(Math.max(0, nowAt.value - RECENT)));
const opened = ref<string | null>(null);
</script>

<template>
  <div class="nx-path">
    <div class="nx-path-chart">
      <p class="nx-note">ore a settimana<InfoTip label="Le settimane" text="Chiaro il previsto, scuro lo svolto. Tratteggiata, una settimana ancora senza piano. Tocca una settimana per i suoi numeri." /></p>
      <div class="nx-cols-wrap" :class="{ named: marks.some((m) => m.name) }" :style="{ maxWidth: `${30 + weeks.length * 110}px` }">
        <div class="nx-cols-grid" aria-hidden="true"><span v-for="t in ticks" :key="t" :style="{ bottom: pct(t) }"><i>{{ t / 60 }}</i></span></div>
        <ol class="nx-cols">
          <li v-for="(w, i) in weeks" :key="w.start">
            <button type="button" class="nx-col" :class="{ now: w.now, crowded: weeks.length > 24 }" :aria-pressed="chosen?.start === w.start" :aria-label="label(w)" @click="picked = w.start">
              <span class="nx-col-races" aria-hidden="true"></span>
              <span class="nx-col-area" aria-hidden="true"><i class="planned" :class="{ none: w.planned === null, open: w.planned === null && !w.past }" :style="{ height: pct(w.planned) }"></i><i v-if="w.done" class="done" :style="{ height: pct(w.done) }"></i></span>
              <span class="nx-col-date" aria-hidden="true"><template v-if="dated(i)"><b>{{ day(w) }}</b><small>{{ w.now ? "oggi" : newMonth(i) ? month(w) : "" }}</small></template></span>
            </button>
          </li>
        </ol>
        <div class="nx-marks" aria-hidden="true"><span v-for="m in marks" :key="m.r.date + m.r.name" :class="{ last: m.at > 50 }" :style="{ left: `${m.at}%` }"><RaceBadge v-if="m.badge" :priority="m.r.priority" /><small v-if="m.name" :style="{ width: `calc(${m.room} * var(--one) - 10px)` }"><b>{{ m.r.name }}</b>{{ formatDate(m.r.date, false) }}</small></span></div>
        <ol class="nx-phases" aria-hidden="true"><li v-for="(p, i) in phases" :key="i" :class="{ blank: !p.name }" :style="{ flexGrow: p.span }"><span class="full">{{ p.name }}</span><span class="short">{{ SHORT[p.name] ?? p.name }}</span></li></ol>
      </div>
      <PathWeekDetail v-if="chosen" :week="chosen" :result="resultOf(chosen.start)" :athlete-id="athleteId" />
    </div>

    <ol class="nx-path-rows">
      <li v-for="w in rows" :key="w.start" :class="{ now: w.now }">
        <button type="button" class="nx-week-row" :aria-expanded="opened === w.start" :aria-label="label(w)" @click="opened = opened === w.start ? null : w.start">
          <span class="nx-when">{{ formatDate(w.start, false) }}<small>{{ w.now ? "oggi" : w.phase }}</small></span>
          <span class="nx-hours-bar" aria-hidden="true"><i class="planned" :style="{ width: pct(w.planned) }"></i><i v-if="w.done" class="done" :style="{ width: pct(w.done) }"></i></span>
          <span class="nx-row-time"><template v-if="w.planned !== null">{{ hoursText(showsDone(w) ? w.done! : w.planned) }}<small v-if="showsDone(w)">di {{ hoursText(w.planned) }}</small></template></span>
        </button>
        <PathWeekDetail v-if="opened === w.start" :week="w" :result="resultOf(w.start)" :athlete-id="athleteId" />
        <p v-for="r in w.races" :key="r.name + r.date" class="nx-path-goal line"><RaceBadge :priority="r.priority" /><span>{{ r.name }}</span><span>{{ formatDate(r.date, false) }}</span></p>
      </li>
    </ol>
    <p v-if="weeks.at(-1) && !weeks.at(-1)!.races.length" class="nx-note nx-path-end">Fino {{ fromTo(addDaysISO(weeks.at(-1)!.start, 6), "al") }}.</p>
  </div>
</template>
