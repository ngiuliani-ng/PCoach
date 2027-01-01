<script setup lang="ts">
// Le sedute di una settimana passata, giorno per giorno (ADR 0093): disegno, com'e' andata e minuti. Le usano il Feedback
// e lo Storico. Toccandone una si apre nella sua settimana. In coda ai giorni, le attivita' fatte in piu'.
import { computed } from "vue";
import { disciplineIcon, disciplineLabel } from "../../constants";
import { sessionNote, type ExtraActivity, type SessionNow } from "../../domain/weekResult";
import { dayText, hoursText, offPlan } from "../../domain/sessionText";
import { lacksRpe } from "../../domain/workoutState";
import { weekScale } from "../../domain/sessionShape";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { useAthletesStore } from "../../stores/athletes";
import { useWorkoutsStore, type WorkoutRecord } from "../../stores/workouts";
import AddRpe from "./AddRpe.vue";
import MarkDoneLink from "./MarkDoneLink.vue";
import InfoTip from "../ui/InfoTip.vue";
import SessionShape from "./SessionShape.vue";

const props = defineProps<{
  athleteId: string;
  sessions: SessionNow[];
  extras?: ExtraActivity[];
  /** Annullate e sostituite: si vedono, non contano. */
  closed?: WorkoutRecord[];
  pace: PaceContext | null;
  /** Minuti che occupano tutta la larghezza del disegno; altrimenti la seduta piu' lunga dell'elenco. */
  scale?: number;
  /** In testa: quanto è larga un'ora e che cos'è la colonna dell'RPE. */
  head?: boolean;
  /** «Aggiungi RPE» e «Segna come svolta» accanto alla seduta. */
  actions?: boolean;
  /** Dopo un RPE salvato: il fuoco va al prossimo che manca, o dove dice la pagina. */
  afterRpe?: () => void;
}>();
const store = useWorkoutsStore();
const athletes = useAthletesStore();

interface Row { key: string; date: string; live: WorkoutRecord | null; discipline: string; title: string; word: string; note: string; minutes: number | null; planned: number | null; rpe: number | null; hollow: boolean; now: SessionNow | null; removed: boolean }
const rows = computed<Row[]>(() => [
  ...props.sessions.map((s): Row => ({
    key: s.id, date: s.date, live: store.byId(s.id) ?? null, discipline: s.discipline, title: s.title, word: s.word, note: sessionNote(s), minutes: s.minutes, planned: s.planned || null, rpe: s.rpe,
    hollow: s.group === "missing" || s.group === "unsent" || s.group === "nodata" || s.group === "away", now: s, removed: false
  })),
  ...(props.closed ?? []).map((w): Row => ({ key: w.id, date: w.planned_date, live: w, discipline: w.discipline, title: w.title, word: w.status === "cancelled" ? "annullata" : "sostituita", note: "", minutes: null, planned: null, rpe: null, hollow: true, now: null, removed: true })),
  ...(props.extras ?? []).map((a): Row => ({ key: a.id, date: a.date, live: null, discipline: a.discipline, title: a.label, word: "in più", note: "", minutes: a.minutes, planned: null, rpe: null, hollow: false, now: null, removed: false }))
].sort((a, b) => a.date.localeCompare(b.date)));
const days = computed(() => [...new Set(rows.value.map((r) => r.date))].map((date) => ({ date, items: rows.value.filter((r) => r.date === date) })));
const scale = computed(() => props.scale ?? weekScale(rows.value.flatMap((r) => [r.minutes ?? 0, r.planned ?? 0])));
/** La colonna dell'RPE c'è se almeno una seduta ne ha uno; sul telefono sta sotto il titolo. */
const rated = computed(() => rows.value.some((r) => r.rpe !== null));
const hasKey = computed(() => !!athletes.athletes[props.athleteId]?.integrations?.intervals_icu_api_key?.trim());
const asksRpe = (r: Row) => props.actions && hasKey.value && r.now?.noRpe && lacksRpe(r.live);
const canMark = (r: Row) => props.actions && r.now?.group === "missing" && r.live?.status === "approved" && !r.live.completed_at;
const link = (r: Row) => ({ name: "athlete", params: { id: props.athleteId, tab: "piano" }, query: { seduta: r.key } });
</script>

<template>
  <div class="nx-past" :class="{ rated }">
    <div v-if="head" class="nx-rows-head">
      <p class="nx-hour" aria-hidden="true"><i :style="{ width: `${Math.min(100, (60 / scale) * 100)}%` }"></i>1 h</p>
      <p v-if="rated" class="nx-rpe-head">RPE<InfoTip label="RPE" text="Quanto è stata dura per l'atleta, da 1 (molto leggero) a 10 (massimo). Una seduta facile sta entro 4." /></p>
    </div>
    <ol class="nx-days-list">
      <li v-for="d in days" :key="d.date">
        <p class="nx-day">{{ dayText(d.date).split(" ")[0] }}<b>{{ dayText(d.date).split(" ")[1] }}</b></p>
        <div class="nx-day-items">
          <div v-for="r in d.items" :key="r.key" class="nx-past-item">
            <component :is="r.live ? 'RouterLink' : 'div'" class="nx-row" :class="{ removed: r.removed }" v-bind="r.live ? { to: link(r) } : {}">
              <SessionShape v-if="r.live" :workout="r.live" :scale="scale" :pace="pace" :height="30" :done="r.minutes" :hollow="r.hollow" />
              <span v-else class="nx-extra" aria-hidden="true"><i v-if="r.minutes" :style="{ width: `${Math.min(100, (r.minutes / scale) * 100)}%` }"></i></span>
              <span class="nx-row-text">
                <span class="nx-row-title"><component :is="disciplineIcon(r.discipline)" :size="19" aria-hidden="true" /><span class="visually-hidden">{{ disciplineLabel(r.discipline) }}: </span>{{ r.title }}</span>
                <span class="nx-row-sub"><component :is="disciplineIcon(r.discipline)" class="nx-narrow" :size="17" aria-hidden="true" /><b v-if="r.word" :class="{ 'visually-hidden': r.now?.group === 'pending' }">{{ r.word }}</b><span v-if="r.rpe !== null" class="nx-narrow">RPE {{ r.rpe }}</span><span v-if="r.note">{{ r.note }}</span></span>
              </span>
              <span v-if="r.minutes !== null || r.planned" class="nx-row-time">{{ hoursText(r.minutes ?? r.planned!) }}<small v-if="r.minutes !== null && r.planned && offPlan(r.minutes, r.planned)">di {{ hoursText(r.planned) }}</small></span>
              <span v-if="r.rpe !== null" class="nx-row-rpe"><span class="visually-hidden">RPE </span>{{ r.rpe }}</span>
            </component>
            <p v-if="asksRpe(r)" class="nx-past-more"><AddRpe :workout-id="r.key" :title="r.title" :after="afterRpe" /></p>
            <p v-else-if="canMark(r)" class="nx-past-more"><MarkDoneLink :workout-id="r.key" :title="r.title" /></p>
          </div>
        </div>
      </li>
    </ol>
  </div>
</template>
