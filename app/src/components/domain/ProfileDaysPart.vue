<script setup lang="ts">
// Scheda, disponibilita' (ADR 0095): giorni, tempo massimo, che cosa fa di solito. Prima di salvare dice quali sedute non ci
// stanno piu'. Chi alterna ha due settimane tipo (ADR 0110): si cambiano una alla volta.
import { computed, ref, watch } from "vue";
import { Minus, Plus } from "../ui/icons";
import { DAY_LABELS, formatDate } from "../../constants";
import { useToday } from "../../composables/useToday";
import { unfitWorkouts } from "../../domain/profileWarnings";
import { addSecondWeek, hasTwoWeeks, removeWeek, USUAL, usualDaysOf, usualNames, type UsualWeek } from "../../domain/usualWeeks";
import { useAbsencesStore } from "../../stores/absences";
import { useAthletesStore } from "../../stores/athletes";
import { useWorkoutsStore } from "../../stores/workouts";
import FormField from "../ui/FormField.vue";
import InfoTip from "../ui/InfoTip.vue";

const props = defineProps<{ errors: Record<string, string> }>();
const athletes = useAthletesStore();
const workouts = useWorkoutsStore();
const today = useToday();
const limits = computed(() => athletes.currentProfile!.constraints);
const name = (d: string | undefined) => DAY_LABELS.find(([k]) => k === d)?.[1] ?? "";
const two = computed(() => hasTwoWeeks(limits.value));
const names = computed(() => usualNames(limits.value));
const picked = ref<UsualWeek>(1);
const which = computed<UsualWeek>(() => (two.value ? picked.value : 1));
const days = computed(() => usualDaysOf(limits.value, which.value));
const group = computed(() => (which.value === 2 ? "days2" : "days"));
// Un errore si vede nella sua settimana, anche se se ne guardava un'altra.
watch(() => athletes.rejected.attempts, () => {
  const path = athletes.rejected.path ?? "";
  if (/^days2?\./.test(path)) picked.value = path.startsWith("days2.") ? 2 : 1;
}, { immediate: true });
function add() {
  addSecondWeek(limits.value);
  picked.value = 2;
}
function remove() {
  removeWeek(limits.value, which.value);
  picked.value = 1;
}
function rename(text: string) {
  if (which.value === 2) limits.value.second_week!.name = text; else limits.value.week_name = text;
}
const count = computed(() => limits.value.sessions_per_week_target || 0);
function step(by: number) {
  // Dalla prima volta si parte da un giorno di riposo.
  const n = count.value ? count.value + by : Math.max(1, days.value.filter((d) => d.active).length - 1);
  if (n > 0) limits.value.sessions_per_week_target = n; else delete limits.value.sessions_per_week_target;
}
/** Un giorno spento non tiene un tempo che non e' un numero: il campo non si puo' piu' scrivere. */
function setDay(d: (typeof limits.value.days_available)[number], on: boolean) {
  d.active = on;
  if (!on && typeof d.max_duration_minutes !== "number") delete d.max_duration_minutes;
}
const unfit = computed(() => {
  const id = athletes.currentId;
  if (!id || !workouts.isLoadedFor(id)) return [];
  const ids = new Set(unfitWorkouts(athletes.athletes[id]?.constraints, limits.value, workouts.workouts, today.value, athletes.paceContexts[id], useAbsencesStore().offOf(id), workouts.plans).map((u) => u.id));
  return workouts.workouts.filter((w) => ids.has(w.id));
});
const unfitText = computed(() => {
  const l = unfit.value, rest = l.length - 2;
  return l.slice(0, 2).map((w) => `${w.title}, ${formatDate(w.planned_date, false)}`).join("; ") + (rest > 0 ? `; e ${rest === 1 ? "un'altra" : `altre ${rest}`}` : "");
});
</script>

<template>
  <div class="nx-part">
    <fieldset v-if="two" class="nx-pick">
      <legend>Settimana tipo<InfoTip label="Le due settimane tipo" text="Ognuna ha i suoi giorni, tempi e sport. Quale vale lo scegli settimana per settimana quando fai il piano." /></legend>
      <div class="nx-choices"><label v-for="w in USUAL" :key="w"><input v-model="picked" type="radio" name="settimana-tipo" :value="w" /><span>{{ names[w] }}</span></label></div>
    </fieldset>
    <div v-if="two" class="nx-usual-name">
      <FormField :key="which" label="Nome" :placeholder="which === 2 ? 'Settimana B' : 'Settimana A'" :maxlength="24" :model-value="which === 2 ? limits.second_week?.name : limits.week_name" @update:model-value="rename" />
      <button type="button" class="nx-link" @click="remove">Togli «{{ names[which] }}»</button>
    </div>
    <div class="nx-day-fields">
      <span></span><span class="nx-gray">Massimo, min</span><span class="nx-gray">Di solito fa<InfoTip label="Che cosa fa di solito" text="Per esempio «nuoto di squadra». Per Claude è una preferenza, non un vincolo. Lo legge anche l'atleta, se entra in PCoach." /></span>
      <template v-for="(d, i) in days" :key="group + d.day">
        <label class="nx-check"><input type="checkbox" :checked="d.active" @change="setDay(d, ($event.target as HTMLInputElement).checked)" /><span aria-hidden="true">{{ name(d.day).slice(0, 3).toLowerCase() }}</span><span class="visually-hidden">{{ name(d.day) }}, disponibile</span></label>
        <FormField bare :label="`${name(d.day)}, minuti al massimo`" type="number" placeholder="libero" :disabled="!d.active" :path="`${group}.${i}.max_duration_minutes`" :error="props.errors[`${group}.${i}.max_duration_minutes`]" :model-value="d.max_duration_minutes" @update:model-value="d.max_duration_minutes = $event" />
        <FormField bare :label="`${name(d.day)}, di solito fa`" :disabled="!d.active" :model-value="d.fixed_activity" @update:model-value="d.fixed_activity = $event" />
      </template>
    </div>
    <p v-if="!two" class="nx-command-row"><button type="button" class="nx-link" @click="add">Aggiungi una seconda settimana tipo</button><InfoTip label="A che cosa serve" text="A chi alterna: una settimana in bici e una di corsa, oppure turni diversi. Parte da una copia di questa." /></p>
    <div v-if="unfit.length" class="nx-alert" role="status"><b>{{ unfit.length === 1 ? "Una seduta non ci sta più" : `${unfit.length} sedute non ci stanno più` }}</b><p>{{ unfitText }}. Dopo il salvataggio: da verificare.</p></div>
    <div class="nx-stepper long" role="group" aria-label="Sedute a settimana">
      <span>Sedute a settimana<InfoTip label="Le sedute a settimana" text="Quante in una settimana normale, palestra compresa. Se la proposta di Claude ne ha un altro numero, lo vedi prima di applicarla." /></span>
      <button type="button" aria-label="Una seduta in meno" :disabled="!count" @click="step(-1)"><Minus :size="20" aria-hidden="true" /></button>
      <output aria-live="polite">{{ count || "le decide Claude" }}</output>
      <button type="button" aria-label="Una seduta in più" :disabled="count >= 21" @click="step(1)"><Plus :size="20" aria-hidden="true" /></button>
    </div>
    <p v-if="props.errors.sessions" class="nx-wrong">{{ props.errors.sessions }}</p>
  </div>
</template>
