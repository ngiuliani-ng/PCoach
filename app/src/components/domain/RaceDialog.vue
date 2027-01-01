<script lang="ts">
export interface RaceSend { from: string; to: string; only: string[]; races: string[] }
</script>
<script setup lang="ts">
// Prima di mandare una gara (ADR 0099): dove va, e le sedute di quel giorno e del giorno prima. Le toglie il coach, se vuole.
import { computed, ref } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
import { ArrowRight, CircleAlert, X } from "lucide-vue-next";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import type { RaceTask } from "@shared/workouts/raceEvent.ts";
import { disciplineIcon, disciplineLabel } from "../../constants";
import { isActiveStatus } from "../../domain/regeneration";
import { dayMonthText, hoursText, minutesOf } from "../../domain/sessionText";
import { useAthletesStore } from "../../stores/athletes";
import { useWorkoutsStore } from "../../stores/workouts";
import { useModalFocus } from "../../composables/useModalFocus";
import { useToday } from "../../composables/useToday";
import RaceBadge from "./RaceBadge.vue";

const props = defineProps<{ athleteId: string; tasks: RaceTask[] }>();
const emit = defineEmits<{ (e: "close"): void; (e: "saved", send: RaceSend): void }>();
const store = useWorkoutsStore();
const athletes = useAthletesStore();
const today = useToday();
const root = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
const busy = ref(false);
const message = ref("");
useModalFocus(root, () => { if (!busy.value) emit("close"); }, heading);
onBeforeRouteUpdate((to) => to.query.dialogo !== undefined || !busy.value);
onBeforeRouteLeave(() => !busy.value);

const pace = computed(() => athletes.paceContexts[props.athleteId] ?? null);
const name = computed(() => athletes.athletes[props.athleteId]?.identity?.nome?.trim() || "l'atleta");
/** Le sedute vicine contano per una gara nuova o spostata. */
const near = (t: RaceTask) => (!t.date || t.date === t.before ? [] : store.workouts
  .filter((w) => isActiveStatus(w.status) && !w.completed_at && w.planned_date >= today.value && (w.planned_date === t.date || w.planned_date === addDaysISO(t.date!, -1)))
  .sort((a, b) => a.planned_date.localeCompare(b.planned_date)));
const off = ref<string[]>([]);
/** Sedute gia' annullate qui, da togliere anche dal calendario: restano se una dopo non riesce e si riprova. */
const gone = new Set<string>();
const removing = computed(() => props.tasks.every((t) => t.op === "delete"));
const title = computed(() => (props.tasks.length > 1 ? `${props.tasks.length} gare per ${name.value}` : removing.value ? `Togli la gara dal calendario di ${name.value}` : `Una gara per ${name.value}`));

async function confirm() {
  if (busy.value) return;
  busy.value = true;
  message.value = "";
  for (const id of off.value) {
    if (!store.byId(id) || !isActiveStatus(store.byId(id)!.status)) continue;
    const res = await store.cancel(id, "Tolta per la gara");
    if (!res.ok) { message.value = `${res.message} La gara non è partita.`; busy.value = false; return; }
    // Una mai inviata non ha niente da togliere dal calendario.
    if (store.syncRows[id]?.remote_event_id != null) gone.add(id);
  }
  busy.value = false;
  const days = props.tasks.flatMap((t) => [t.date, t.before]).filter((d): d is string => !!d).sort();
  emit("saved", { from: days[0], to: days.at(-1)!, only: [...gone], races: props.tasks.map((t) => t.id) });
}
</script>

<template>
  <div class="nx-veil" @click.self="!busy && emit('close')">
    <div ref="root" class="nx-dialog nx-absence" role="dialog" aria-modal="true" aria-labelledby="race-title">
      <header>
        <h2 id="race-title" ref="heading" tabindex="-1">{{ title }}</h2>
        <button v-if="!busy" type="button" class="nx-close" aria-label="Chiudi" @click="emit('close')"><X :size="20" aria-hidden="true" /></button>
      </header>
      <p v-if="message" class="nx-recheck" role="alert"><CircleAlert :size="20" aria-hidden="true" />{{ message }}</p>
      <section v-for="t in tasks" :key="t.id" class="nx-absence-week">
        <p class="nx-race-line"><RaceBadge v-if="t.priority" :priority="t.priority" /><b>{{ t.name }}</b>{{ " " }}<span><s v-if="t.before && t.before !== t.date">{{ dayMonthText(t.before) }}</s><ArrowRight v-if="t.before && t.before !== t.date" :size="16" aria-label="diventa" />{{ t.date ? dayMonthText(t.date) : "tolta" }}</span></p>
        <template v-if="near(t).length">
          <h3>Quel giorno e il giorno prima</h3>
          <ul class="nx-absence-rows">
            <li v-for="w in near(t)" :key="w.id">
              <div>
                <p class="nx-line-title"><component :is="disciplineIcon(w.discipline)" :size="19" aria-hidden="true" /><span class="visually-hidden">{{ disciplineLabel(w.discipline) }}: </span>{{ w.title }}</p>
                <p class="nx-note">{{ dayMonthText(w.planned_date) }}, {{ hoursText(minutesOf(w, pace)) }}</p>
              </div>
              <label class="nx-check"><input v-model="off" type="checkbox" :value="w.id" :disabled="busy" /><span>Togli<span class="visually-hidden"> {{ w.title }}</span></span></label>
            </li>
          </ul>
        </template>
      </section>
      <footer>
        <button type="button" class="nx-button solid" :disabled="busy" @click="confirm">{{ busy ? "Salvo…" : removing ? "Togli" : "Invia" }}</button>
        <button type="button" class="nx-button" :disabled="busy" @click="emit('close')">Non ora</button>
      </footer>
    </div>
  </div>
</template>
