<script setup lang="ts">
// Percorso (ADR 0093): dove sta andando l'atleta. In testa la gara A, poi le settimane fin la' con previsto e svolto, e a
// destra il carico. Da qui si prosegue il piano, si ripianifica e si apre lo Storico.
import { computed } from "vue";
import { useRouter } from "vue-router";
import { raceSize } from "../../domain/profileView";
import { mainRace, pathWeeks } from "../../domain/pathWeeks";
import { raceEvents } from "../../domain/planWeeks";
import { isActiveStatus } from "../../domain/regeneration";
import { weekMinutes } from "../../domain/weekResult";
import { formatLongDate, fromTo } from "../../constants";
import { useAthletesStore } from "../../stores/athletes";
import { useWorkoutsStore } from "../../stores/workouts";
import { useIntervalsSync } from "../../composables/useIntervalsSync";
import { useSavedProfile } from "../../composables/useSavedProfile";
import { useWeekResults } from "../../composables/useWeekResults";
import LoadError from "../ui/LoadError.vue";
import LoadMetricsChart from "./LoadMetricsChart.vue";
import PathChart from "./PathChart.vue";
import RaceBadge from "./RaceBadge.vue";

const props = defineProps<{ athleteId: string }>();
const emit = defineEmits<{ (e: "go-profile", section: string): void }>();
const store = useWorkoutsStore();
const athletes = useAthletesStore();
const router = useRouter();
const sync = useIntervalsSync();
const { today, resultOf, sessionsOf } = useWeekResults();
const profile = computed(() => athletes.athletes[props.athleteId]);

// ---------- Gara e piano ----------
const races = computed(() => raceEvents(profile.value?.goals?.target_events));
const goal = computed(() => mainRace(races.value, today.value));
const event = computed(() => profile.value?.goals?.target_events?.find((e) => e.date === goal.value?.date && ((e.name ?? "").trim() || "gara") === goal.value?.name));
const planEnd = computed(() => (store.activePlan?.end_date && store.activePlan.end_date >= today.value ? store.activePlan.end_date : null));
const title = computed(() => goal.value?.name ?? (planEnd.value ? `Piano fino ${fromTo(planEnd.value, "al")}` : "Nessun piano"));
const ready = computed(() => store.isLoadedFor(props.athleteId));

const weeks = computed(() => pathWeeks({
  plans: store.plans, races: races.value, today: today.value, sessionWeeks: [...sessionsOf.value].filter(([, list]) => list.some((w) => isActiveStatus(w.status))).map(([start]) => start),
  minutesOf: (start) => { const r = resultOf(start); return r?.sessions.length ? weekMinutes(r) : { planned: null, done: 0 }; }
}));

const hasSessions = computed(() => store.workouts.some((w) => isActiveStatus(w.status)));
const askToSave = useSavedProfile();
async function plan(dialogo: "genera" | "prosegui" | "ripianifica") {
  if (await askToSave()) void router.push({ name: "athlete", params: { id: props.athleteId, tab: "piano" }, query: { dialogo } });
}

// ---------- Carico ----------
const log = computed(() => (profile.value?.training_status?.load_metrics_log ?? []) as { date: string; tsb?: number | null }[]);
const hasKey = computed(() => !!profile.value?.integrations?.intervals_icu_api_key?.trim());
</script>

<template>
  <section class="nx-week nx-way both">
    <div class="nx-week-list">
      <LoadError v-if="store.loadError && !ready" :text="store.loadError" :busy="store.loading" @retry="store.reload()" />
      <p v-else-if="!ready" class="nx-empty" role="status">Carico il piano…</p>
      <template v-else>
        <header class="nx-goal">
          <h2><RaceBadge v-if="goal" priority="A" />{{ title }}</h2>
          <div class="nx-goal-line"><p v-if="goal" class="nx-session-facts">
            <span>{{ formatLongDate(goal.date) }}</span><span v-if="raceSize(event)">{{ raceSize(event) }}</span><span v-if="event?.target_result">obiettivo <b>{{ event.target_result }}</b></span>
          </p>
          <div class="nx-command-row">
            <template v-if="hasSessions">
              <button type="button" class="nx-button" @click="plan('prosegui')">Prosegui il piano</button>
              <button type="button" class="nx-button" @click="plan('ripianifica')">Ripianifica</button>
            </template>
            <button v-else type="button" class="nx-button" @click="plan('genera')">Genera il piano</button>
            <RouterLink v-if="store.workouts.length" class="nx-link" :to="{ query: { vista: 'storico' } }">Storico</RouterLink>
          </div></div>
        </header>
        <PathChart v-if="weeks.length" :weeks="weeks" :result-of="resultOf" :athlete-id="athleteId" />
      </template>
    </div>
    <div class="nx-week-side">
      <LoadMetricsChart :log="log as never" :races="races" :today="today">
        <template #empty>
          <p v-if="!hasKey">Il carico arriva da Intervals.icu: <button type="button" class="nx-link" @click="emit('go-profile', 'sec-intervals')">aggiungi la chiave nella scheda</button>.</p>
          <p v-else-if="sync.isSyncing(athleteId)">Leggo i dati da Intervals.icu…</p>
          <p v-else>Intervals.icu non ha ancora dati di carico per questo atleta.</p>
        </template>
      </LoadMetricsChart>
    </div>
  </section>
</template>
