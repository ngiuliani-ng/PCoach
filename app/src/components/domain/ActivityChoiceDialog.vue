<script setup lang="ts">
// Le attività di Intervals.icu che compongono una seduta (ADR 0066): si leggono all'apertura, decide il coach.
import { computed, onMounted, ref } from "vue";
import { LoaderCircle, TriangleAlert, X } from "../ui/icons";
import type { RawActivity } from "@shared/feedback/types.ts";
import { useModalFocus } from "../../composables/useModalFocus";
import { activityOptions, choiceTotals, type ActivityOptions } from "../../domain/activityChoice";
import { dayText, hoursText } from "../../domain/sessionText";
import { formatMeters } from "../../domain/workoutState";
import { useSettingsStore } from "../../stores/settings";
import { useWorkoutsStore } from "../../stores/workouts";

const props = defineProps<{ workoutId: string; plannedMinutes: number }>();
const emit = defineEmits<{ (e: "saved"): void; (e: "cancel"): void }>();

const store = useWorkoutsStore();
const settings = useSettingsStore();
const workout = computed(() => store.byId(props.workoutId)!);
const raw = ref<RawActivity[]>([]);
const list = ref<ActivityOptions | null>(null);
const selected = ref<string[]>([]);
const loading = ref(true);
const saving = ref(false);
const error = ref("");
const root = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
const cancel = () => { if (!saving.value) emit("cancel"); };
useModalFocus(root, cancel, heading);

const totals = computed(() => choiceTotals(list.value?.options ?? [], selected.value));
const totalText = computed(() => {
  if (!selected.value.length) return "Nessuna attività: la seduta non risulta svolta.";
  const meters = totals.value.meters > 0 ? `, ${formatMeters(totals.value.meters)}` : "";
  return `Totale ${hoursText(totals.value.minutes)}${meters}${props.plannedMinutes > 0 ? ` su ${hoursText(props.plannedMinutes)} previsti` : ""}.`;
});
// Le stesse attivita' di prima: niente da salvare. Se una e' stata eliminata su Intervals.icu si salva comunque.
const unchanged = computed(() => {
  if (list.value?.missing) return false;
  const before = list.value?.selected ?? [];
  return before.length === selected.value.length && before.every((id) => selected.value.includes(id));
});
const canSave = computed(() => !!list.value && !unchanged.value && !saving.value);

async function load() {
  loading.value = true;
  error.value = "";
  const r = await store.activitiesAround(props.workoutId);
  loading.value = false;
  if (!r.ok) { error.value = r.message; return; }
  raw.value = r.value;
  list.value = activityOptions(workout.value, store.workouts, r.value);
  selected.value = [...list.value.selected];
}
onMounted(load);

async function finish(action: () => ReturnType<typeof store.chooseActivities>) {
  saving.value = true;
  error.value = "";
  const r = await action();
  saving.value = false;
  if (r.ok) emit("saved");
  else error.value = r.message;
}
function save() {
  const shown = list.value!.options.filter((o) => !o.usedBy).map((o) => o.id);
  const included = shown.filter((id) => selected.value.includes(id));
  // Le escluse in precedenza e non piu' in elenco (seduta spostata) restano escluse.
  const excluded = [...new Set([...(workout.value.activity_choice?.excluded ?? []), ...shown])].filter((id) => !included.includes(id));
  return finish(() => store.chooseActivities(props.workoutId, { included, excluded }, raw.value, settings.settings.feedback_params));
}
const automatic = () => finish(() => store.automaticActivities(props.workoutId, raw.value, settings.settings.feedback_params));
</script>

<template>
  <div class="nx-veil" @click.self="cancel">
    <form ref="root" class="nx-dialog nx-activities" role="dialog" aria-modal="true" aria-labelledby="choice-title" @submit.prevent="list ? canSave && save() : load()">
      <header>
        <h2 id="choice-title" ref="heading" tabindex="-1">Scegli l'attività</h2>
        <button v-if="!saving" type="button" class="nx-close" aria-label="Chiudi" @click="cancel"><X :size="20" aria-hidden="true" /></button>
      </header>
      <p class="nx-about">{{ workout.title }}, {{ dayText(workout.planned_date) }}</p>
      <p v-if="loading" class="nx-wait" role="status"><LoaderCircle class="spin" :size="20" aria-hidden="true" />Leggo le attività da Intervals.icu</p>
      <p v-if="error" class="nx-reason broken" role="alert"><TriangleAlert :size="20" aria-hidden="true" />{{ error }}</p>
      <template v-if="list">
        <p v-if="!list.options.length">Nessuna attività di questo sport in quei giorni.</p>
        <ul v-else>
          <li v-for="o in list.options" :key="o.id">
            <label class="nx-check">
              <input v-model="selected" type="checkbox" :value="o.id" :disabled="!!o.usedBy || saving" />
              <span>
                <span class="nx-session-facts"><b>{{ o.time }}</b><span>{{ hoursText(o.minutes) }}</span><span v-if="o.meters">{{ formatMeters(o.meters) }}</span><span v-if="o.rpe != null">RPE {{ o.rpe }}</span></span>
                <small><template v-if="o.date !== workout.planned_date">{{ dayText(o.date) }}. </template>{{ o.name }}<template v-if="o.usedBy"> (già in «{{ o.usedBy }}»)</template></small>
              </span>
            </label>
          </li>
        </ul>
        <p v-if="list.missing" class="nx-note">{{ list.missing === 1 ? "Un'attività della seduta non c'è" : `${list.missing} attività della seduta non ci sono` }} più su Intervals.icu.</p>
        <p v-if="list.options.length || list.missing" class="nx-total" aria-live="polite"><b>{{ totalText }}</b></p>
        <p v-if="list.unavailable" class="nx-note">{{ list.unavailable === 1 ? "Un'attività di quel giorno è senza dati e non si può usare" : `${list.unavailable} attività di quel giorno sono senza dati e non si possono usare` }}: succede con quelle importate da Strava.</p>
        <p v-if="workout.activity_choice" class="nx-note">L'abbinamento l'hai deciso tu. <button type="button" class="nx-link" :disabled="saving" @click="automatic">Torna all'automatico</button></p>
      </template>
      <footer>
        <button type="submit" class="nx-button solid" :disabled="list ? !canSave : loading">{{ saving ? "Salvo…" : list || loading ? "Salva" : "Riprova" }}</button>
        <button type="button" class="nx-button" :disabled="saving" @click="cancel">Annulla</button>
      </footer>
    </form>
  </div>
</template>
