<script setup lang="ts">
// Scelta delle attivita' di Intervals.icu che compongono una seduta (ADR 0066). Le attivita' si leggono
// all'apertura. Si apre sopra il pannello della seduta con la classe del dialog di conferma, cosi' il
// pannello cede Esc e Tab (useModalFocus); alla chiusura il focus torna a chi lo aveva aperto.
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import type { RawActivity } from "@shared/feedback/types.ts";
import { useWorkoutsStore } from "../../stores/workouts";
import { useSettingsStore } from "../../stores/settings";
import { activityOptions, choiceTotals, type ActivityOptions } from "../../domain/activityChoice";
import { formatMeters, formatMinutes } from "../../domain/workoutState";
import { formatDate } from "../../constants";

const props = defineProps<{ workoutId: string; plannedSeconds: number }>();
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
const boxEl = ref<HTMLElement | null>(null);
let returnFocus: HTMLElement | null = null;

const totals = computed(() => choiceTotals(list.value?.options ?? [], selected.value));
const totalText = computed(() => {
  if (!selected.value.length) return "Nessuna attività: la seduta non risulta svolta.";
  const parts = [formatMinutes(totals.value.minutes * 60)];
  if (totals.value.meters > 0) parts.push(formatMeters(totals.value.meters));
  return `Totale ${parts.join(", ")}${props.plannedSeconds > 0 ? ` su ${formatMinutes(props.plannedSeconds)} previsti` : ""}.`;
});
const unchanged = computed(() => {
  if (list.value?.missing) return false;
  const before = list.value?.selected ?? [];
  return before.length === selected.value.length && before.every((id) => selected.value.includes(id));
});
// Le stesse attivita' di prima: niente da salvare. Se una e' stata eliminata su Intervals.icu si salva comunque.
const canSave = computed(() => !!list.value && !unchanged.value && !saving.value);

async function load() {
  loading.value = true;
  error.value = "";
  const r = await store.activitiesAround(props.workoutId);
  loading.value = false;
  if (!r.ok) {
    error.value = r.message;
    return;
  }
  raw.value = r.value;
  list.value = activityOptions(workout.value, store.workouts, r.value);
  selected.value = [...list.value.selected];
}
onMounted(async () => {
  returnFocus = document.activeElement as HTMLElement | null;
  await nextTick();
  boxEl.value?.focus();
  await load();
});
onBeforeUnmount(() => returnFocus?.focus?.());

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

function cancel() {
  if (!saving.value) emit("cancel");
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    cancel();
    return;
  }
  if (event.key !== "Tab" || !boxEl.value) return;
  const items = boxEl.value.querySelectorAll<HTMLElement>("input:not(:disabled), button:not(:disabled)");
  const first = items[0];
  const last = items[items.length - 1];
  if (!first) return event.preventDefault();
  if (event.shiftKey && (document.activeElement === first || document.activeElement === boxEl.value)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}
</script>

<template>
  <div class="confirm-overlay" @click.self="cancel">
    <div ref="boxEl" class="confirm-box choice-box" role="dialog" aria-modal="true" aria-labelledby="choice-title" tabindex="-1" @keydown="onKeydown">
      <h2 id="choice-title" class="choice-title">Attività di «{{ workout.title }}»</h2>
      <div aria-live="polite">
        <p v-if="loading" class="choice-note">Leggo le attività da Intervals.icu…</p>
        <p v-if="error" class="choice-note error-text">{{ error }}</p>
      </div>
      <template v-if="list">
        <p v-if="!list.options.length" class="choice-note">Nessuna attività di questa disciplina il {{ formatDate(workout.planned_date, false) }}.</p>
        <ul v-else class="choice-list">
          <li v-for="o in list.options" :key="o.id">
            <label class="checkbox-line choice-line" :class="{ used: o.usedBy }">
              <input v-model="selected" type="checkbox" :value="o.id" :disabled="!!o.usedBy || saving" />
              <span class="choice-text">
                <span class="choice-figures">
                  <strong>{{ o.time }}</strong>
                  <span>{{ formatMinutes(o.minutes * 60) }}</span>
                  <span v-if="o.meters">{{ formatMeters(o.meters) }}</span>
                  <span v-if="o.rpe != null">RPE {{ o.rpe }}</span>
                </span>
                <span class="choice-name">
                  <template v-if="o.date !== workout.planned_date">{{ formatDate(o.date, false) }}. </template>{{ o.name }}<template v-if="o.usedBy"> (già in «{{ o.usedBy }}»)</template>
                </span>
              </span>
            </label>
          </li>
        </ul>
        <p v-if="list.missing" class="choice-note">{{ list.missing === 1 ? "Un'attività della seduta non c'è" : `${list.missing} attività della seduta non ci sono` }} più su Intervals.icu.</p>
        <p v-if="list.options.length || list.missing" class="choice-total" aria-live="polite">{{ totalText }}</p>
        <p v-if="list.unavailable" class="choice-note">{{ list.unavailable === 1 ? "Un'attività di quel giorno è senza dati e non si può usare" : `${list.unavailable} attività di quel giorno sono senza dati e non si possono usare` }}: succede con quelle importate da Strava.</p>
        <p v-if="workout.activity_choice" class="choice-note">
          L'abbinamento l'hai deciso tu. <button type="button" class="link-btn" :disabled="saving" @click="automatic">Torna all'automatico</button>
        </p>
      </template>
      <div class="confirm-actions">
        <button type="button" class="secondary" :disabled="saving" @click="cancel">Annulla</button>
        <button v-if="!loading && !list" type="button" class="primary" @click="load">Riprova</button>
        <button v-else type="button" class="primary" :disabled="!canSave" @click="save">Salva</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.choice-box { max-width: 440px; max-height: 100%; overflow-y: auto; }
.choice-box:focus { outline: none; }
.choice-title { margin: 0 0 var(--sp-4); font-size: var(--fs-md); font-weight: 600; }
.choice-list { list-style: none; margin: 0 0 var(--sp-4); padding: 0; border-top: 1px solid var(--border); }
.choice-list li { border-bottom: 1px solid var(--border); }
.choice-line { padding: var(--sp-2) 0; }
.choice-line.used { cursor: default; color: var(--text-muted); }
.choice-text { min-width: 0; }
.choice-figures { display: flex; flex-wrap: wrap; gap: 0 var(--sp-3); font-variant-numeric: tabular-nums; }
.choice-name { display: block; font-size: var(--fs-sm); color: var(--text-muted); overflow-wrap: anywhere; }
/* Due classi: devono prevalere su «.confirm-box p». */
.choice-box .choice-total { margin: 0 0 var(--sp-4); font-weight: 600; }
.choice-box .choice-note { margin: 0 0 var(--sp-4); font-size: var(--fs-sm); color: var(--text-muted); }
.choice-box .choice-note.error-text { color: var(--danger); }
</style>
