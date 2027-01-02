<script setup lang="ts">
// «Rientra lunedì 18?» (ADR 0097): il coach conferma e guarda le sedute dei primi giorni, o allunga l'assenza. Dopo una pausa
// lunga puo' ripianificare. Senza risposta l'assenza finisce comunque alla sua data.
import { computed, ref } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
import { CircleAlert, X } from "../ui/icons";
import type { AbsenceRow as StoredAbsence } from "@shared/workouts/absenceEvent.ts";
import { pausesIn } from "@shared/workouts/absences.ts";
import { addDaysISO, dayKey, weekStartISO } from "@shared/workouts/calendar.ts";
import { absenceItems, daysSpan, returnQuestion, returnRows, type ToSend } from "../../domain/absenceChanges";
import { isDayIssue, rulesFor } from "../../domain/availability";
import { usualFinder } from "../../domain/usualWeeks";
import { raceEvents } from "../../domain/planWeeks";
import { dayText, hoursText } from "../../domain/sessionText";
import { disciplineIcon, disciplineLabel } from "../../constants";
import { useAbsencesStore } from "../../stores/absences";
import { useAthletesStore } from "../../stores/athletes";
import { useSettingsStore } from "../../stores/settings";
import { useWorkoutsStore, type WorkoutRecord } from "../../stores/workouts";
import { useModalFocus } from "../../composables/useModalFocus";
import { useToday } from "../../composables/useToday";
import { useSavedProfile } from "../../composables/useSavedProfile";
import { showToast } from "../../composables/useToast";
import FormField from "../ui/FormField.vue";

const props = defineProps<{ absence: StoredAbsence }>();
const emit = defineEmits<{ (e: "close"): void; (e: "extend"): void; (e: "replan", from: string): void; (e: "saved", send: ToSend | null): void }>();
const store = useWorkoutsStore();
const absences = useAbsencesStore();
const athletes = useAthletesStore();
const settings = useSettingsStore();
const today = useToday();
const root = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
const busy = ref(false);
const message = ref("");
useModalFocus(root, () => { if (!busy.value) emit("close"); }, heading);
onBeforeRouteUpdate((to) => to.query.dialogo !== undefined || !busy.value);
onBeforeRouteLeave(() => !busy.value);

const id = props.absence.athlete_id;
const profile = athletes.athletes[id];
const pace = computed(() => athletes.paceContexts[id] ?? null);
const back = addDaysISO(props.absence.end_date, 1);
const rows = ref(returnRows({ kind: props.absence.kind, back, workouts: store.workouts as WorkoutRecord[], today: today.value, pace: pace.value }));
/** La pausa vera: riposi e gare non la spezzano, un'attivita' svolta si'. */
const pause = computed(() => {
  const rules = rulesFor(profile?.constraints), usual = usualFinder(profile?.constraints, store.plans, store.workouts);
  const races = new Set(raceEvents(profile?.goals?.target_events).map((r) => r.date));
  const trained = new Set(store.workouts.filter((w) => w.completed_at).map((w) => w.planned_date));
  return pausesIn({ off: absences.offOf(id), from: addDaysISO(props.absence.start_date, -60), to: back, trained, isRest: (d) => races.has(d) || rules(usual(weekStartISO(d)))[dayKey(d)]?.available === false }).find((p) => p.from <= props.absence.end_date && p.to >= props.absence.start_date) ?? null;
});

const askToSave = useSavedProfile();
async function confirm(replan = false) {
  if (busy.value) return;
  // Aperta da Squadra, la scheda con le modifiche puo' essere di un altro atleta.
  if (replan && athletes.currentId === id && !(await askToSave())) return;
  busy.value = true;
  message.value = "";
  const items = replan ? [] : absenceItems({ absenceId: null, rows: rows.value, restores: [], rules: settings.savedLoadRules, pace: pace.value, freeSlot: (d, w, given) => store.freeSlot(d, w, given), isDayIssue, wasSent: () => false })
    .filter((i) => rows.value.find((r) => r.workout.id === i.id)?.choice === "easy");
  if (items.length) {
    const { kind, start_date, end_date, max_minutes } = props.absence;
    const res = await absences.save({ athleteId: id, items, note: "Facile dopo il rientro", absence: { id: props.absence.id, kind, start_date, end_date, max_minutes } });
    if (!res.ok) {
      message.value = res.message;
      rows.value = returnRows({ kind, back, workouts: store.workouts as WorkoutRecord[], today: today.value, pace: pace.value });
      busy.value = false;
      return;
    }
  }
  const done = await absences.confirmReturn(props.absence.id);
  busy.value = false;
  if (!done) { message.value = "Non sono riuscito a salvare la conferma: riprova."; return; }
  if (replan) { emit("replan", back < today.value ? today.value : back); return; }
  showToast("Rientro confermato.");
  const only = items.filter((i) => i.status === "approved").map((i) => i.id);
  const days = items.map((i) => i.planned_date).sort();
  emit("saved", only.length && profile?.integrations?.intervals_icu_api_key?.trim() ? { from: days[0], to: days.at(-1)!, only } : null);
}
</script>

<template>
  <div class="nx-veil" @click.self="!busy && emit('close')">
    <div ref="root" class="nx-dialog nx-absence" role="dialog" aria-modal="true" aria-labelledby="return-title">
      <header>
        <h2 id="return-title" ref="heading" tabindex="-1">{{ returnQuestion(back, today) }}</h2>
        <button v-if="!busy" type="button" class="nx-close" aria-label="Chiudi" @click="emit('close')"><X :size="20" aria-hidden="true" /></button>
      </header>
      <p v-if="message" class="nx-recheck" role="alert"><CircleAlert :size="20" aria-hidden="true" />{{ message }}</p>
      <p>{{ absence.max_minutes ? `Al massimo ${absence.max_minutes} min al giorno` : "Assente" }}, {{ daysSpan(absence.start_date, absence.end_date) }}</p>
      <section v-if="rows.length" class="nx-absence-week">
        <h3>Nei primi giorni</h3>
        <ul class="nx-absence-rows">
          <li v-for="r in rows" :key="r.workout.id">
            <div>
              <p class="nx-line-title"><component :is="disciplineIcon(r.workout.discipline)" :size="19" aria-hidden="true" /><span class="visually-hidden">{{ disciplineLabel(r.workout.discipline) }}: </span>{{ r.workout.title }}</p>
              <p class="nx-note">{{ dayText(r.workout.planned_date) }}, {{ hoursText(r.before) }}</p>
            </div>
            <FormField v-if="r.easyTo !== null" v-model="r.choice as never" :label="`${r.workout.title}, ${dayText(r.workout.planned_date)}`" bare type="select" :options="[['keep', 'Resta com\'è'], ['easy', `facile, ${hoursText(r.easyTo)}`]]" />
            <span v-else class="nx-note">già leggera: resta</span>
          </li>
        </ul>
      </section>
      <p v-else class="nx-note">Nessuna seduta nei primi giorni.</p>
      <p v-if="pause?.prudent" class="nx-return-pause">Pausa di {{ pause.days }} giorni. <button type="button" class="nx-link" :disabled="busy" @click="confirm(true)">Ripianifica più piano</button></p>
      <footer>
        <button type="button" class="nx-button solid" :disabled="busy" @click="confirm()">{{ busy ? "Salvo…" : back <= today ? "Sì, si allena" : "Sì, rientra" }}</button>
        <button type="button" class="nx-button" :disabled="busy" @click="emit('extend')">Allunga</button>
      </footer>
    </div>
  </div>
</template>
