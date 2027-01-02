<script setup lang="ts">
// Scheda, una gara (ADR 0095). Le gare si vedono con qualunque obiettivo; una passata si legge, e si corregge se lo si chiede.
import { computed, ref, watch } from "vue";
import { Minus, Plus } from "../ui/icons";
import { disciplineLabel, EVENT_DISCIPLINE_OPTIONS, formatDate } from "../../constants";
import { raceId } from "@shared/workouts/raceEvent.ts";
import { keepFocus } from "../../composables/keepFocus";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { useToday } from "../../composables/useToday";
import { isPastEvent } from "../../domain/athlete";
import { DEFAULT_TAPER_WEEKS } from "../../domain/planWeeks";
import { meters, setObjective } from "../../domain/profileView";
import { useAthletesStore } from "../../stores/athletes";
import { useSettingsStore } from "../../stores/settings";
import { useRoute, useRouter } from "vue-router";
import { useRacesStore } from "../../stores/races";
import FormField from "../ui/FormField.vue";
import InfoTip from "../ui/InfoTip.vue";

const props = defineProps<{ index: number; errors: Record<string, string>; /** La chiave c'e' e vale: la gara puo' andare sul calendario. */ hasKey: boolean }>();
const emit = defineEmits<{ removed: [] }>();
const athletes = useAthletesStore();
const settings = useSettingsStore();
const today = useToday();
const goals = computed(() => athletes.currentProfile!.goals);
const race = computed(() => goals.value.target_events![props.index]);

/** Passata secondo la scheda salvata, non mentre si scrive una data. */
const locked = ref(false);
watch(() => [props.index, athletes.baselineSnapshot], () => {
  const r = race.value;
  locked.value = !!r && isPastEvent(r, today.value) && (athletes.athletes[athletes.currentId ?? ""]?.goals.target_events ?? []).some((x) => x.date === r.date && x.name === r.name);
}, { immediate: true });

const standard = computed(() => DEFAULT_TAPER_WEEKS[race.value.priority ?? "C"] ?? 0);
const taper = computed(() => race.value.taper_weeks ?? standard.value);
function step(by: number) {
  const n = taper.value + by;
  if (n === standard.value) delete race.value.taper_weeks; else race.value.taper_weeks = n;
}
const weeks = (n: number) => (n === 1 ? "1 settimana" : `${n} settimane`);
const facts = computed(() => [
  ["Data", formatDate(race.value.date)], ["Sport", disciplineLabel(race.value.discipline)], ["Distanza o durata", race.value.distance_or_duration], ["Dislivello", race.value.elevation_m ? meters(race.value.elevation_m) : ""], ["Priorità", race.value.priority],
  ["Obiettivo", race.value.target_result], ["Tapering", taper.value ? `${weeks(taper.value)}${race.value.taper_volume_decrease_pct ? `, −${race.value.taper_volume_decrease_pct}%` : ""}` : ""]
].filter(([, v]) => v));
const err = (k: string) => props.errors[`races.${props.index}.${k}`];
/** Un errore lo apre; correggendolo resta aperto, o il campo sparirebbe alla prima cifra giusta. */
const taperOpen = ref(false);
watch(() => !!(err("taper_weeks") || err("taper_volume_decrease_pct")), (bad) => { if (bad) taperOpen.value = true; }, { immediate: true });
const route = useRoute();
const router = useRouter();
const store = useRacesStore();
/** Salvata, ma sul calendario non c'e' o e' diversa. Con modifiche in corso lo chiede «Salva». */
const task = computed(() => (props.hasKey && !athletes.isDirty ? store.tasksOf(athletes.currentId, today.value).find((t) => t.id === race.value.id) ?? null : null));
const send = () => void router.push({ query: { ...route.query, dialogo: "gara", gara: race.value.id } });
/** Una gara gia' salvata non sparisce con un tocco: il pulsante sta vicino ai campi che si stanno scrivendo. */
async function remove(e: Event) {
  const focus = keepFocus(e);
  const r = race.value;
  const saved = (athletes.athletes[athletes.currentId ?? ""]?.goals.target_events ?? []).some((x) => raceId(x) === r.id);
  if (saved && !(await confirmDialog(`Togliere ${r.name?.trim() ? `«${r.name.trim()}»` : "questa gara"} dalla scheda?`, { confirmLabel: "Togli la gara", cancelLabel: "Mantieni" }))) return;
  const i = goals.value.target_events!.indexOf(r);
  if (i < 0) return;
  goals.value.target_events!.splice(i, 1);
  emit("removed");
  await focus();
}
</script>

<template>
  <div class="nx-part">
    <template v-if="locked">
      <ul class="nx-older"><li v-for="[k, v] in facts" :key="k"><span>{{ k }}</span><b>{{ v }}</b></li></ul>
      <p class="nx-command-row"><button type="button" class="nx-button" @click="locked = false">Correggi</button></p>
    </template>
    <template v-else>
      <p v-if="task" class="nx-note" role="status">{{ task.error ?? (task.op === "create" ? "Non è ancora sul suo calendario." : "Sul suo calendario è diversa.") }} <button type="button" class="nx-link" @click="send">Invia</button></p>
      <FormField label="Nome" path="race.name" :model-value="race.name" @update:model-value="race.name = $event" />
      <div class="nx-fields">
        <FormField label="Data" type="date" :model-value="race.date" @update:model-value="race.date = $event" />
        <FormField label="Sport" type="select" :options="EVENT_DISCIPLINE_OPTIONS" :model-value="race.discipline" @update:model-value="race.discipline = $event" />
      </div>
      <p v-if="!race.date" class="nx-note">Senza data non conta per il piano.</p>
      <fieldset class="nx-pick">
        <legend>Priorità<InfoTip label="La priorità" text="A: la gara principale, il piano cala nei giorni prima e poi riparte. B: una tappa. C: un allenamento, il piano non cambia." /></legend>
        <div class="nx-choices short"><label v-for="k in ['A', 'B', 'C'] as const" :key="k"><input v-model="race.priority" type="radio" name="gara-priorita" :value="k" /><span>{{ k }}</span></label></div>
      </fieldset>
      <div v-if="race.priority === 'A' && goals.primary_objective !== 'preparazione_gara'" class="nx-alert">
        <b>L'obiettivo non è una gara</b><p>Prima della gara il carico cala lo stesso, ma Claude non costruisce il piano per arrivarci al meglio. <button type="button" class="nx-link" @click="setObjective(athletes.currentProfile!, 'preparazione_gara')">Scegli «Preparazione gara»</button></p>
      </div>
      <div class="nx-fields">
        <FormField label="Distanza o durata" :model-value="race.distance_or_duration" @update:model-value="race.distance_or_duration = $event" />
        <FormField v-if="race.discipline !== 'swimming' || race.elevation_m" label="Dislivello" type="number" unit="m" placeholder="Facoltativo" :path="`races.${index}.elevation_m`" :error="err('elevation_m')" :model-value="race.elevation_m" @update:model-value="race.elevation_m = $event" />
        <FormField label="Obiettivo" placeholder="per esempio 1:42:00" :model-value="race.target_result" @update:model-value="race.target_result = $event" />
      </div>
      <details class="nx-fold" :open="taperOpen" @toggle="taperOpen = ($event.target as HTMLDetailsElement).open">
        <summary>Tapering<small>{{ taper ? `${weeks(taper)}, −${race.taper_volume_decrease_pct || settings.savedLoadRules.taper_pct}%` : "nessuno" }}</small></summary>
        <div class="nx-part">
          <div class="nx-stepper" role="group" aria-label="Settimane di tapering">
            <span>Settimane<InfoTip label="Il tapering" text="Le settimane prima della gara in cui i minuti calano. Di partenza: una per una gara A, nessuna per B e C." /></span>
            <button type="button" aria-label="Tapering, una settimana in meno" :disabled="taper <= 0" @click="step(-1)"><Minus :size="20" aria-hidden="true" /></button>
            <output aria-live="polite">{{ taper }}</output>
            <button type="button" aria-label="Tapering, una settimana in più" :disabled="taper >= 4" @click="step(1)"><Plus :size="20" aria-hidden="true" /></button>
          </div>
          <FormField label="Calo dei minuti" type="number" unit="%" :placeholder="String(settings.savedLoadRules.taper_pct)" :path="`races.${index}.taper_volume_decrease_pct`" :error="err('taper_volume_decrease_pct')"
            :model-value="race.taper_volume_decrease_pct" @update:model-value="race.taper_volume_decrease_pct = $event" />
        </div>
      </details>
      <p class="nx-command-row"><button type="button" class="nx-link" @click="remove">Togli la gara</button></p>
    </template>
  </div>
</template>
