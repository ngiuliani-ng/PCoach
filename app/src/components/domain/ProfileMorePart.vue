<script setup lang="ts">
// Scheda, le parti corte (ADR 0095): obiettivo, che cosa sapere, discipline, metodologia, dati personali, chiave, gestione.
import { computed } from "vue";
import { Check, Plus, X } from "../ui/icons";
import { disciplineIcon, disciplineLabel, INTENSITY_OPTIONS, LEVEL_OPTIONS, LIFESTYLE_FACTOR_OPTIONS, OBJECTIVE_OPTIONS, PERIODIZATION_LABELS, SHARED_OBJECTIVE_OPTIONS, TRAINING_SPORT_OPTIONS } from "../../constants";
import { keepFocus } from "../../composables/keepFocus";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { useMethodology } from "../../composables/useMethodology";
import { useToday } from "../../composables/useToday";
import { practicingSince } from "../../domain/athlete";
import { setObjective, type NamedPart } from "../../domain/profileView";
import { useAthletesStore } from "../../stores/athletes";
import { useRacesStore } from "../../stores/races";
import { showToast } from "../../composables/useToast";
import { useSettingsStore } from "../../stores/settings";
import FormField from "../ui/FormField.vue";
import InfoTip from "../ui/InfoTip.vue";
import LoadError from "../ui/LoadError.vue";
import PasswordField from "../ui/PasswordField.vue";
import MethodologyFields from "./MethodologyFields.vue";

const props = defineProps<{ part: Exclude<NamedPart, "giorni">; errors: Record<string, string>; keyText: string; keyInvalid: boolean; nameMissing: boolean }>();
defineEmits<{ export: []; remove: [] }>();
const athletes = useAthletesStore();
const settings = useSettingsStore();
const today = useToday();
const p = computed(() => athletes.currentProfile!);
const { own, known, values, change, setOwn } = useMethodology();
const methodErrors = computed(() => Object.fromEntries(Object.entries(props.errors).filter(([k]) => k.startsWith("method.")).map(([k, v]) => [k.slice(7), v])));
const seconds = computed<[string, string][]>(() => [["", "Nessuno"], ...SHARED_OBJECTIVE_OPTIONS.filter(([v]) => v !== p.value.goals.primary_objective)]);

const status = computed(() => p.value.training_status!);
function toggle(f: string, on: boolean) {
  const has = new Set<string>(status.value.lifestyle_factors ?? []);
  if (on) has.add(f); else has.delete(f);
  status.value.lifestyle_factors = LIFESTYLE_FACTOR_OPTIONS.map(([v]) => v).filter((v) => has.has(v)) as never;
}

type Discipline = (typeof p.value.disciplines)[number];
const missing = computed(() => TRAINING_SPORT_OPTIONS.filter(([v]) => !p.value.disciplines.some((d) => d.sport === v)));
/** Cio' che non e' un anno resta com'e' scritto: lo segnala il controllo. */
const since = (d: Discipline) => (typeof (d.practicing_since as unknown) === "string" ? d.practicing_since : practicingSince(d, p.value.meta.created_at, today.value) ?? undefined);
function setSince(d: Discipline, v: number | undefined) {
  delete d.years_practice;
  if (v === undefined) delete d.practicing_since; else d.practicing_since = v;
}
const addSport = (sport: string) => p.value.disciplines.push({ sport: sport as Discipline["sport"], level: p.value.disciplines[0]?.level ?? "principiante" });
/** L'invio all'orologio (ADR 0099): si legge, e lo accende l'atleta. */
const races = useRacesStore();
const watch = computed(() => races.watchOf(athletes.currentId));
const acceptWatch = async () => { if (!(await races.acceptWatch(athletes.currentId!))) showToast("Non sono riuscito a salvare: riprova.", "error"); };
const SEX: [string, string][] = [["unspecified", "Non indicato"], ["male", "Maschile"], ["female", "Femminile"]];
/** Uno sport gia' salvato ha livello e storia: non sparisce con un tocco. */
async function removeSport(e: Event, i: number) {
  const focus = keepFocus(e);
  const { sport } = p.value.disciplines[i];
  const saved = athletes.athletes[athletes.currentId ?? ""]?.disciplines.some((d) => d.sport === sport);
  if (saved && !(await confirmDialog(`Togliere ${disciplineLabel(sport).toLowerCase()} dalle discipline?`, { confirmLabel: "Togli", cancelLabel: "Mantieni" }))) return;
  const at = p.value.disciplines.findIndex((d) => d.sport === sport);
  if (at >= 0) p.value.disciplines.splice(at, 1);
  await focus();
}
</script>

<template>
  <div class="nx-part">
    <template v-if="part === 'obiettivo'">
      <FormField label="Principale" type="select" :options="OBJECTIVE_OPTIONS" :model-value="p.goals.primary_objective" @update:model-value="setObjective(p, $event)"><InfoTip label="L'obiettivo" text="Con «Preparazione gara» Claude costruisce il piano per arrivare al meglio alla gara; con gli altri, per migliorare in modo continuo. Il calo prima di una gara lo decide il suo tapering." /></FormField>
      <FormField v-if="p.goals.primary_objective === 'altro'" label="Quale" :model-value="p.goals.primary_objective_detail" @update:model-value="p.goals.primary_objective_detail = $event" />
      <FormField label="Secondario" type="select" :options="seconds" :model-value="p.goals.secondary_objective" @update:model-value="p.goals.secondary_objective = $event" />
      <FormField v-if="p.goals.secondary_objective === 'altro'" label="Quale secondario" :model-value="p.goals.secondary_objective_detail" @update:model-value="p.goals.secondary_objective_detail = $event" />
      <p class="nx-note">Periodizzazione: {{ (PERIODIZATION_LABELS[p.goals.periodization_model] ?? p.goals.periodization_model).toLowerCase() }}. La decide l'obiettivo principale.</p>
    </template>

    <template v-else-if="part === 'sapere'">
      <fieldset class="nx-pick"><legend>Fattori di vita</legend><div class="nx-checks"><label v-for="[v, l] in LIFESTYLE_FACTOR_OPTIONS" :key="v" class="nx-check"><input type="checkbox" :checked="(status.lifestyle_factors ?? []).includes(v as never)" @change="toggle(v, ($event.target as HTMLInputElement).checked)" />{{ l }}</label></div></fieldset>
      <FormField label="Nota sui fattori di vita" type="area" :rows="2" :model-value="status.lifestyle_factors_note" @update:model-value="status.lifestyle_factors_note = $event"><InfoTip label="Chi la legge" text="Con i fattori di vita la legge anche l'atleta, se entra in PCoach, e può chiederti di cambiarla. Le note libere no." /></FormField>
      <FormField label="Note libere" type="area" :rows="5" :model-value="p.notes_free_text" @update:model-value="p.notes_free_text = $event" />
      <p class="nx-note">Claude legge tutto: niente motivi di salute.</p>
    </template>

    <template v-else-if="part === 'discipline'">
      <section v-for="(d, i) in p.disciplines" :key="d.sport" class="nx-set">
        <h3 class="nx-sport"><component :is="disciplineIcon(d.sport)" :size="20" aria-hidden="true" />{{ disciplineLabel(d.sport) }}<button type="button" class="nx-arrow" :aria-label="`Togli ${disciplineLabel(d.sport).toLowerCase()}`" @click="removeSport($event, i)"><X :size="20" aria-hidden="true" /></button></h3>
        <div class="nx-fields">
          <FormField label="Livello" type="select" :options="LEVEL_OPTIONS" :model-value="d.level" @update:model-value="d.level = $event" />
          <FormField label="Pratica dal" type="number" placeholder="anno" :path="`disciplines.${i}.practicing_since`" :error="errors[`disciplines.${i}.practicing_since`]" :model-value="since(d)" @update:model-value="setSince(d, $event)" />
        </div>
      </section>
      <p v-if="missing.length" class="nx-command-row"><button v-for="[v, l] in missing" :key="v" type="button" class="nx-button" @click="addSport(v)"><Plus :size="18" aria-hidden="true" />{{ l }}</button></p>
    </template>

    <LoadError v-else-if="part === 'metodologia' && !known && settings.loadError" :text="`Questo atleta segue la metodologia delle Impostazioni. ${settings.loadError}`" :busy="settings.loading" @retry="settings.load()" />
    <p v-else-if="part === 'metodologia' && !known" class="nx-wait" role="status">Leggo le Impostazioni</p>
    <template v-else-if="part === 'metodologia'">
      <label class="nx-check"><input type="checkbox" role="switch" :checked="!own" @change="setOwn(!($event.target as HTMLInputElement).checked)" /><span>Come per tutti</span></label>
      <template v-if="!own">
        <dl class="nx-pairs">
          <div><dt>Intensità</dt><dd>{{ INTENSITY_OPTIONS.find(([v]) => v === values.intensity_distribution_model)?.[1] ?? "da scegliere" }}</dd></div>
          <div><dt>Ciclo</dt><dd>{{ values.load_deload_pattern || "da scegliere" }}</dd></div>
          <div><dt>Aumento</dt><dd>{{ values.load_increase_min_pct }}–{{ values.load_increase_max_pct }}%</dd></div>
          <div><dt>Calo nello scarico</dt><dd>{{ values.deload_decrease_pct }}%</dd></div>
        </dl>
        <p><RouterLink class="nx-link" :to="{ name: 'settings', query: { parte: 'metodologia' } }">Cambia per tutti</RouterLink></p>
      </template>
      <MethodologyFields v-else :values="values" :errors="methodErrors" @change="change" />
    </template>

    <template v-else-if="part === 'dati'">
      <div class="nx-fields">
        <FormField label="Nome" path="identity.nome" :error="nameMissing ? 'Serve il nome.' : undefined" :model-value="p.identity.nome" @update:model-value="p.identity.nome = $event" />
        <FormField label="Cognome" :model-value="p.identity.cognome" @update:model-value="p.identity.cognome = $event" />
      </div>
      <FormField label="Email" type="email" path="identity.email" :error="errors['identity.email']" :model-value="p.identity.email" @update:model-value="p.identity.email = $event" />
      <div class="nx-fields">
        <FormField label="Anno di nascita" type="number" path="identity.birth_year" :error="errors['identity.birth_year']" :model-value="p.identity.birth_year" @update:model-value="p.identity.birth_year = $event" />
        <FormField label="Peso" type="number" unit="kg" path="identity.weight_kg" :error="errors['identity.weight_kg']" :model-value="p.identity.weight_kg" @update:model-value="p.identity.weight_kg = $event" />
      </div>
      <FormField label="Sesso biologico" type="select" :options="SEX" :model-value="p.identity.biological_sex" @update:model-value="p.identity.biological_sex = $event" />
      <p class="nx-note">A Claude vanno solo nome, età, sesso e peso.</p>
    </template>

    <template v-else-if="part === 'intervals'">
      <p v-if="keyInvalid" class="nx-alert"><b>Intervals.icu non riconosce la chiave</b><span>Carico, invio e feedback sono fermi: copiala di nuovo.</span></p>
      <dl v-else class="nx-pairs">
        <div><dt>Chiave</dt><dd><span role="status"><Check v-if="keyText === 'Chiave valida'" :size="18" aria-hidden="true" />{{ keyText.replace(/^Chiave /, "") }}</span></dd></div>
        <div v-if="watch"><dt>Invio all'orologio<InfoTip v-if="watch.state === 'unknown'" label="L'invio all'orologio" text="Le sedute le passa Intervals.icu. Per alcuni orologi, come i Polar, non dice se lo fa: chiedi all'atleta se le vede." /></dt><dd>{{ watch.state === "on" ? `${watch.service}, acceso` : watch.state === "unknown" ? "non si sa" : "spento" }}</dd></div>
      </dl>
      <p v-if="watch && !keyInvalid && watch.state === 'off'" class="nx-note">L'invio lo accende l'atleta su Intervals.icu, nelle impostazioni{{ watch.service ? ` di ${watch.service}` : "" }}. <button v-if="races.watchOff(athletes.currentId!)" type="button" class="nx-link" @click="acceptWatch">Va bene così</button></p>
      <div class="nx-field">
        <span class="nx-field-name"><label for="chiave-intervals">Chiave dell'atleta</label><InfoTip label="La chiave" text="Collega l'account dell'atleta: PCoach legge carico e attività e invia le sedute. Si copia da Intervals.icu, Impostazioni, Sviluppatore. Claude non la riceve." /></span>
        <PasswordField input-id="chiave-intervals" data-path="integrations.key" :model-value="(p.integrations?.intervals_icu_api_key as string)" @update:model-value="(p.integrations ??= {}).intervals_icu_api_key = $event" />
      </div>
    </template>

    <template v-else>
      <p class="nx-command-row"><button type="button" class="nx-button" @click="$emit('export')">Esporta la scheda</button><button type="button" class="nx-button" @click="$emit('remove')">Elimina l'atleta</button></p>
      <p class="nx-note">Il file non contiene la chiave di Intervals.icu.</p>
    </template>
  </div>
</template>
