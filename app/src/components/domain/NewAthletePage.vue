<script setup lang="ts">
// Un atleta nuovo in quattro passi (ADR 0095), con solo cio' che serve al primo piano. A sinistra che cosa si sa gia' e che
// cosa succede senza il resto. La bozza e' la scheda in modifica dello store: uscendo PCoach chiede se salvarla.
import { computed, nextTick, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ChevronLeft, Minus, Plus } from "../ui/icons";
import { DAY_LABELS, disciplineLabel, EVENT_DISCIPLINE_OPTIONS, formatDate, LEVEL_OPTIONS, OBJECTIVE_OPTIONS, TRAINING_SPORT_OPTIONS } from "../../constants";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { afterLeaving } from "../../composables/useLeaving";
import { usePhone } from "../../composables/usePhone";
import { useShellAction } from "../../composables/useShellAction";
import { showResultToast } from "../../composables/useToast";
import { useToday } from "../../composables/useToday";
import { useZoneChange } from "../../composables/useZoneChange";
import { MAIN_THRESHOLD, profileErrors, type ThresholdSport } from "../../domain/profileErrors";
import { logOf, setObjective, THRESHOLD_EXAMPLE, THRESHOLD_NAME, THRESHOLD_SPORTS, THRESHOLD_UNIT } from "../../domain/profileView";
import { hoursText } from "../../domain/sessionText";
import { useAthletesStore } from "../../stores/athletes";
import FactRow from "../ui/FactRow.vue";
import FormField from "../ui/FormField.vue";
import InfoTip from "../ui/InfoTip.vue";
import PasswordField from "../ui/PasswordField.vue";

const athletes = useAthletesStore();
const route = useRoute();
const router = useRouter();
const phone = usePhone();
const today = useToday();
const { saveProfile } = useZoneChange();
const STEPS = ["Chi è", "Quanto vale", "Per che cosa", "Quando"];
const p = computed(() => athletes.currentProfile!);
const step = computed(() => Math.min(4, Math.max(1, Number(route.query.passo) || 1)));
const heading = ref<HTMLElement | null>(null);
/** Passo con i controlli gia' chiesti: gli errori si vedono solo li'. */
const tried = ref(0);
const go = (n: number) => router.push({ query: n > 1 ? { passo: String(n) } : {} });
watch(step, async () => { await nextTick(); window.scrollTo({ top: 0 }); heading.value?.focus({ preventScroll: true }); });

// ---------- Chi e' ----------
const has = (sport: string) => p.value.disciplines.some((d) => d.sport === sport);
const level = ref<string>(p.value.disciplines[0]?.level ?? "principiante");
function toggle(sport: string, on: boolean) {
  const rest = p.value.disciplines.filter((d) => d.sport !== sport);
  const all = on ? [...rest, { sport, level: level.value }] : rest;
  p.value.disciplines = TRAINING_SPORT_OPTIONS.flatMap(([v]) => all.filter((d) => d.sport === v)) as never;
  // Una soglia scritta per uno sport tolto non resta nella scheda senza che si veda.
  if (!on && THRESHOLD_SPORTS.some((s) => s === sport)) logOf(p.value, sport as ThresholdSport).splice(0);
}
watch(level, (v) => p.value.disciplines.forEach((d) => { d.level = v as never; }));

// ---------- Quanto vale ----------
const sports = computed(() => THRESHOLD_SPORTS.filter(has));
const threshold = (s: ThresholdSport) => logOf(p.value, s)[0]?.[MAIN_THRESHOLD[s]];
function setThreshold(s: ThresholdSport, v: unknown) {
  const log = logOf(p.value, s);
  if (v === undefined || v === "") log.splice(0);
  else if (log[0]) log[0][MAIN_THRESHOLD[s]] = v;
  else log.push({ date: today.value, source: "manual", note: "", [MAIN_THRESHOLD[s]]: v });
}
const WHAT = { running: "Il passo che tiene per circa un'ora di gara.", cycling: "La potenza che tiene per circa un'ora.", swimming: "Il passo che tiene a lungo in vasca, ricavato da due prove, 400 e 200 m." };
const key = computed(() => p.value.integrations?.intervals_icu_api_key?.trim() ?? "");

// ---------- Per che cosa ----------
const race = computed(() => p.value.goals.target_events?.[0] ?? null);
let kept: NonNullable<typeof race.value> | null = null;
function setRace(on: boolean) {
  if (on === !!race.value) return;
  if (on) {
    p.value.goals.target_events = [kept ?? { name: "", date: "", discipline: sports.value.length === 3 ? "triathlon" : sports.value[0] ?? "running", distance_or_duration: "", priority: "A", target_result: "" }];
    setObjective(p.value, "preparazione_gara");
  } else {
    kept = race.value;
    p.value.goals.target_events = [];
    setObjective(p.value, "forma_fisica_generale");
  }
}
const OBJECTIVES = OBJECTIVE_OPTIONS.filter(([v]) => v !== "preparazione_gara" && v !== "altro");

// ---------- Quando ----------
const days = computed(() => p.value.constraints.days_available);
const weekend = (d: string | undefined) => d === "sabato" || d === "domenica";
const limit = (end: boolean) => days.value.find((d) => weekend(d.day) === end)?.max_duration_minutes;
const setLimit = (end: boolean, v: number | undefined) => days.value.forEach((d) => { if (weekend(d.day) === end) d.max_duration_minutes = v; });
const count = computed(() => p.value.constraints.sessions_per_week_target || 0);
function stepCount(by: number) {
  const n = count.value ? count.value + by : Math.max(1, days.value.filter((d) => d.active).length - 1);
  if (n > 0) p.value.constraints.sessions_per_week_target = n; else delete p.value.constraints.sessions_per_week_target;
}
const active = computed(() => days.value.filter((d) => d.active));

// ---------- Controlli ----------
function wrongIn(n: number): Record<string, string> {
  const out: Record<string, string> = {};
  const all = Object.fromEntries(profileErrors(p.value, null, today.value).map((e) => [e.path, e.text]));
  if (n === 1) { if (!p.value.identity.nome?.trim()) out.name = "Serve il nome."; if (!p.value.disciplines.length) out.sports = "Scegli almeno uno sport."; }
  if (n === 2) for (const s of sports.value) { const e = all[`thresholds.${s}.0.${MAIN_THRESHOLD[s]}`]; if (e) out[s] = e; }
  if (n === 3 && race.value) {
    if (!race.value.name?.trim()) out.race = "Manca il nome.";
    if (!race.value.date) out.date = "Serve la data."; else if (race.value.date <= today.value) out.date = "La gara è già passata.";
    const e = all["races.0.elevation_m"]; if (e) out.elevation = e;
  }
  if (n === 4) {
    if (!active.value.length) out.days = "Serve almeno un giorno.";
    days.value.forEach((d, i) => { const e = all[`days.${i}.max_duration_minutes`]; if (e) out[weekend(d.day) ? "weekend" : "week"] = e; });
  }
  return out;
}
const errors = computed(() => (tried.value === step.value ? wrongIn(step.value) : {}));
/** Il primo passo con qualcosa da correggere, fino a `n`: si apre, con il fuoco sul campo. */
async function stopAt(n: number): Promise<boolean> {
  for (let s = 1; s <= n; s++) {
    const first = Object.keys(wrongIn(s))[0];
    if (!first) continue;
    tried.value = s;
    if (s !== step.value) await go(s);
    await nextTick();
    document.querySelector<HTMLElement>(`[data-path="${first}"]`)?.focus();
    return true;
  }
  return false;
}
async function next() { if (!(await stopAt(step.value))) { tried.value = 0; await go(step.value + 1); } }

const saving = ref(false);
async function create(plan: boolean) {
  if (saving.value || (await stopAt(4))) return;
  saving.value = true;
  const result = await saveProfile();
  saving.value = false;
  if (!result.ok || !plan) showResultToast(result);
  if (!result.ok || !athletes.currentId) return;
  await router.replace({ name: "athlete", params: { id: athletes.currentId, tab: plan ? "piano" : "profilo" }, query: plan ? { dialogo: "genera" } : {} });
}
// «Salva e continua» uscendo: se manca qualcosa si resta, sul passo da correggere.
watch(() => [athletes.rejected.attempts, athletes.nameRequiredAttempts], ([a, b], [x, y]) => { if (a > x || b > y) afterLeaving(() => void stopAt(4)); });
async function restart() {
  if (!(await confirmDialog("Cancellare tutto quello che hai scritto in questi passi?", { confirmLabel: "Cancella e ricomincia", cancelLabel: "Resta" }))) return;
   kept = null; tried.value = 0; level.value = "principiante"; athletes.newAthlete(); if (step.value > 1) await go(1); }
useShellAction(computed(() => true));

const labelOf = (options: readonly (readonly [string, string])[], v: unknown) => options.find(([k]) => k === v)?.[1] ?? "";
const time = computed(() => [[false, "lun–ven"], [true, "sab e dom"]].map(([end, t]) => { const v = limit(end as boolean); return typeof v === "number" && v ? `${t} ${hoursText(v)}` : ""; }).filter(Boolean).join(", "));
</script>

<template>
  <section class="nx-week nx-profile nx-new chosen">
    <Teleport defer to="#shell-actions">
      <template v-if="step === 4">
        <button type="button" class="nx-button solid" :disabled="saving" @click="create(true)">Genera il piano</button>
        <button type="button" class="nx-button second" :disabled="saving" @click="create(false)">Solo salva</button>
      </template>
      <button v-else type="button" class="nx-button solid" @click="next">Avanti</button>
    </Teleport>

    <div class="nx-week-list">
      <h2 class="nx-side-title">Per il primo piano</h2>
      <div class="nx-facts">
        <FactRow name="Nome" part="1" :open="!phone && step === 1" @open="go(1)"><b v-if="p.identity.nome?.trim()">{{ [p.identity.nome, p.identity.cognome].filter(Boolean).join(" ") }}</b><span v-else class="nx-gray">serve per continuare</span></FactRow>
        <FactRow name="Sport" part="1" :open="!phone && step === 1" @open="go(1)"><template v-if="p.disciplines.length"><b>{{ p.disciplines.map((d) => disciplineLabel(d.sport).toLowerCase()).join(", ") }}</b><span class="nx-gray">{{ labelOf(LEVEL_OPTIONS, level).toLowerCase() }}</span></template><span v-else class="nx-gray">serve per continuare</span></FactRow>
        <FactRow v-for="s in sports" :key="s" :name="THRESHOLD_NAME[s]" part="2" :open="!phone && step === 2" @open="go(2)"><b v-if="threshold(s)">{{ threshold(s) }} {{ THRESHOLD_UNIT[s] }}</b><span v-else class="nx-gray">{{ s === "cycling" ? "senza: la bici va in frequenza cardiaca" : "senza: il piano si scrive, ma le sedute non partono" }}</span></FactRow>
        <FactRow name="Intervals.icu" part="2" :open="!phone && step === 2" @open="go(2)"><b v-if="key">chiave inserita</b><span v-else class="nx-gray">senza: Claude non sa quanto si allena oggi e parte prudente</span></FactRow>
        <FactRow :name="race ? 'Gara' : 'Obiettivo'" part="3" :open="!phone && step === 3" @open="go(3)"><template v-if="race"><b>{{ race.name?.trim() || "senza nome" }}</b><span class="nx-gray">{{ formatDate(race.date) || "senza data" }}</span></template><b v-else>{{ labelOf(OBJECTIVE_OPTIONS, p.goals.primary_objective) }}</b></FactRow>
        <FactRow name="Giorni" part="4" :open="!phone && step === 4" @open="go(4)"><b>{{ active.length === 7 ? "tutti" : active.map((d) => d.day!.slice(0, 3)).join(", ") || "nessuno" }}</b></FactRow>
        <FactRow name="Tempo" part="4" :open="!phone && step === 4" @open="go(4)"><b v-if="time">{{ time }}</b><span v-else class="nx-gray">senza: nessun limite, sedute lunghe anche nei giorni di lavoro</span></FactRow>
        <FactRow name="Sedute" part="4" :open="!phone && step === 4" @open="go(4)"><b v-if="count">{{ count }} a settimana</b><span v-else class="nx-gray">senza: le decide Claude</span></FactRow>
      </div>
      <p v-if="athletes.isDirty" class="nx-command-row"><button type="button" class="nx-link" @click="restart">Ricomincia</button></p>
    </div>

    <div class="nx-week-side">
      <button v-if="step > 1" type="button" class="nx-back always" @click="go(step - 1)"><ChevronLeft :size="20" aria-hidden="true" />{{ STEPS[step - 2] }}</button>
      <h2 ref="heading" class="nx-side-title" tabindex="-1">{{ STEPS[step - 1] }}<small>{{ step }} di 4</small></h2>
      <div class="nx-part">
        <template v-if="step === 1">
          <div class="nx-fields">
            <FormField label="Nome" path="name" :error="errors.name" :model-value="p.identity.nome" @update:model-value="p.identity.nome = $event" />
            <FormField label="Cognome" :model-value="p.identity.cognome" @update:model-value="p.identity.cognome = $event" />
          </div>
          <fieldset class="nx-pick">
            <legend>Sport</legend>
            <div class="nx-checks"><label v-for="([v, l], i) in TRAINING_SPORT_OPTIONS" :key="v" class="nx-check"><input type="checkbox" :data-path="i ? undefined : 'sports'" :checked="has(v)" @change="toggle(v, ($event.target as HTMLInputElement).checked)" />{{ l }}</label></div>
            <p v-if="errors.sports" class="nx-wrong" role="alert">{{ errors.sports }}</p>
          </fieldset>
          <fieldset class="nx-pick">
            <legend>Livello<InfoTip label="Il livello" text="Uno per tutti gli sport: si può cambiare sport per sport nella Scheda." /></legend>
            <div class="nx-choices"><label v-for="[v, l] in LEVEL_OPTIONS" :key="v"><input v-model="level" type="radio" name="livello" :value="v" /><span>{{ l }}</span></label></div>
          </fieldset>
        </template>

        <template v-else-if="step === 2">
          <p v-if="!sports.length" class="nx-gray">Per la palestra non serve una soglia.</p>
          <FormField v-for="s in sports" :key="s" :label="`${disciplineLabel(s)}, ${s === 'running' ? 'passo di soglia' : THRESHOLD_NAME[s]}`" :type="s === 'cycling' ? 'number' : 'text'" :unit="THRESHOLD_UNIT[s]" :placeholder="THRESHOLD_EXAMPLE[s]" :path="s" :error="errors[s]"
            :model-value="threshold(s)" @update:model-value="setThreshold(s, $event)"><InfoTip :label="THRESHOLD_NAME[s]" :text="WHAT[s]" /></FormField>
          <div class="nx-field">
            <span class="nx-field-name"><label for="chiave-nuovo">Chiave Intervals.icu</label><InfoTip label="La chiave" text="Collega l'account dell'atleta: PCoach legge carico e attività e invia le sedute. Si copia da Intervals.icu, Impostazioni, Sviluppatore. Claude non la riceve." /></span>
            <PasswordField input-id="chiave-nuovo" :model-value="(p.integrations?.intervals_icu_api_key as string)" @update:model-value="(p.integrations ??= {}).intervals_icu_api_key = $event" />
          </div>
        </template>

        <template v-else-if="step === 3">
          <fieldset class="nx-pick">
            <legend>Ha una gara?</legend>
            <div class="nx-choices short"><label v-for="[v, l] in [[true, 'Sì'], [false, 'No']] as const" :key="l"><input type="radio" name="gara" :checked="!!race === v" @change="setRace(v)" /><span>{{ l }}</span></label></div>
          </fieldset>
          <template v-if="race">
            <FormField label="Nome della gara" path="race" :error="errors.race" :model-value="race.name" @update:model-value="race.name = $event" />
            <div class="nx-fields">
              <FormField label="Data" type="date" path="date" :error="errors.date" :model-value="race.date" @update:model-value="race.date = $event" />
              <FormField label="Sport" type="select" :options="EVENT_DISCIPLINE_OPTIONS" :model-value="race.discipline" @update:model-value="race.discipline = $event" />
              <FormField label="Distanza o durata" :model-value="race.distance_or_duration" @update:model-value="race.distance_or_duration = $event" />
              <FormField v-if="race.discipline !== 'swimming' || race.elevation_m" label="Dislivello" type="number" unit="m" placeholder="Facoltativo" path="elevation" :error="errors.elevation" :model-value="race.elevation_m" @update:model-value="race.elevation_m = $event" />
              <FormField label="Obiettivo" placeholder="Facoltativo" :model-value="race.target_result" @update:model-value="race.target_result = $event" />
            </div>
          </template>
          <FormField v-else label="Obiettivo" type="select" :options="OBJECTIVES" :model-value="p.goals.primary_objective" @update:model-value="setObjective(p, $event)" />
        </template>

        <template v-else>
          <fieldset class="nx-pick">
            <legend>Giorni in cui può allenarsi</legend>
            <div class="nx-toggle-days"><label v-for="(d, i) in days" :key="d.day"><input v-model="d.active" type="checkbox" :data-path="i ? undefined : 'days'" /><span aria-hidden="true">{{ d.day!.slice(0, 3) }}</span><span class="visually-hidden">{{ DAY_LABELS[i][1] }}</span></label></div>
            <p v-if="errors.days" class="nx-wrong" role="alert">{{ errors.days }}</p>
          </fieldset>
          <div class="nx-fields">
            <FormField label="Lun–ven, fino a" type="number" unit="min" path="week" :error="errors.week" :model-value="limit(false)" @update:model-value="setLimit(false, $event)"><InfoTip label="Il tempo al giorno" text="Il tempo di un giorno intero. Giorno per giorno si cambia poi nella Scheda." /></FormField>
            <FormField label="Sab e dom, fino a" type="number" unit="min" path="weekend" :error="errors.weekend" :model-value="limit(true)" @update:model-value="setLimit(true, $event)" />
          </div>
          <div class="nx-stepper long" role="group" aria-label="Sedute a settimana">
            <span>Sedute a settimana</span>
            <button type="button" aria-label="Una seduta in meno" :disabled="!count" @click="stepCount(-1)"><Minus :size="20" aria-hidden="true" /></button>
            <output aria-live="polite">{{ count || "le decide Claude" }}</output>
            <button type="button" aria-label="Una seduta in più" :disabled="count >= 21" @click="stepCount(1)"><Plus :size="20" aria-hidden="true" /></button>
          </div>
        </template>
      </div>
    </div>
  </section>
</template>
