<script setup lang="ts">
// «Quale vale?» (ADR 0096): i valori di uno sport diversi fra PCoach e Intervals.icu, tutti insieme, con PCoach gia' scelto.
// Il pulsante dice che cosa cambia. I limiti delle zone e lo Sweet Spot sono uguali per tutti gli atleti: in PCoach si
// cambiano nelle Impostazioni.
import { computed, ref, watch } from "vue";
import type { DiffValue, IcuDiff } from "@shared/workouts/icuDiff.ts";
import { diffText, diffTitle } from "@shared/workouts/icuDiff.ts";
import { modelKeyForMetric } from "@shared/workouts/intensity.ts";
import { ZONE_MODEL_INFO } from "@shared/workouts/zoneModels.ts";
import type { SportCompare } from "../../composables/useIcuAlignment";
import { useToday } from "../../composables/useToday";
import { fromTo } from "../../constants";
import { useSettingsStore } from "../../stores/settings";
import FormField from "../ui/FormField.vue";
import InfoTip from "../ui/InfoTip.vue";

const props = defineProps<{ c: SportCompare; busy: boolean }>();
const emit = defineEmits<{ resolve: [diffs: IcuDiff[], taken: DiffValue[], date: string]; accept: [] }>();
const today = useToday();
const settings = useSettingsStore();
const picks = ref<Partial<Record<DiffValue, "pcoach" | "intervals">>>({});
const date = ref(today.value);
// Altri valori, altra scelta: si riparte da PCoach.
watch(() => JSON.stringify(props.c.rows.map((r) => [r.d.value, r.d.pcoach, r.d.intervals])), () => { picks.value = {}; date.value = today.value; });

const pick = (d: IcuDiff) => (d.take !== null && picks.value[d.value] === "intervals" ? "intervals" : "pcoach");
const one = computed(() => (props.c.rows.length === 1 ? props.c.rows[0] : null));
const taken = computed(() => props.c.rows.filter((r) => pick(r.d) === "intervals").map((r) => r.d));
const kept = computed(() => props.c.rows.filter((r) => pick(r.d) === "pcoach").map((r) => r.d));
const locked = computed(() => kept.value.find((d) => d.locked)?.locked ?? null);
/** Un valore che non si puo' scrivere resta com'e', gli altri si sistemano lo stesso. */
const doable = computed(() => props.c.rows.map((r) => r.d).filter((d) => pick(d) === "intervals" || !d.locked));
const used = computed(() => Math.max(0, ...props.c.rows.map((r) => r.used)));
const sessions = (n: number) => (n === 1 ? "una seduta" : `${n} sedute`);
const needsDate = computed(() => taken.value.some((d) => d.value === "threshold" || d.value === "lthr"));
/** Prima di questa data la rilevazione non varrebbe. */
const since = computed(() => [taken.value.some((d) => d.value === "threshold") ? props.c.since : "", taken.value.some((d) => d.value === "lthr") ? props.c.sinceHr : ""].sort().at(-1)!);
const badDate = computed(() => {
  if (!needsDate.value) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value) || date.value > today.value) return "Da oggi indietro.";
  return date.value < since.value ? `${fromTo(since.value, "Dal", true)}, l'ultima rilevazione, in poi.` : "";
});
const label = computed(() => {
  if (!taken.value.length) return "Aggiorna Intervals.icu";
  if (kept.value.some((d) => !d.locked)) return "Salva le scelte";
  return taken.value.length === 1 ? `Usa ${taken.value[0].intervals}` : "Usa quelli di Intervals.icu";
});
const note = computed(() => {
  if (taken.value.some((d) => d.value === "zones" || d.value === "hr_zones")) return used.value ? "Le sedute da oggi in poi saranno da verificare." : "";
  const it = one.value ? "lo" : "li";
  if (!used.value) return `Nessuna seduta in piano ${it} usa.`;
  return `${used.value === 1 ? `Una seduta ${it} usa` : `${used.value} sedute ${it} usano`}: cambia anche ciò che vede l'atleta.`;
});
/** Con il numero di zone o la FC di soglia su Intervals.icu si riscrivono tutti i limiti di quella scala: prima si leggono. */
const limits = computed(() => [...new Set(kept.value.filter((d) => !d.locked && ["zones", "hr_zones", "lthr"].includes(d.value)).map((d) => modelKeyForMetric(d.discipline, d.value === "zones" ? d.metric : "hr")))]
  .map((key) => `Su Intervals.icu i limiti diventano, in ${ZONE_MODEL_INFO[key].unit}: ${(settings.savedZoneModels[key][props.c.zones as 5 | 7]?.bounds ?? []).map((b, i) => `Z${i + 1} fino a ${b.toLocaleString("it-IT")}`).join(", ")}.`));
const short = (s: string) => s.replace(/ \/?(100 m|km)$|\/(km|100 m)$| bpm$/, "");
</script>

<template>
  <div class="nx-alert nx-which">
    <template v-if="one && (one.d.take === null || one.d.shared)">
      <h3>{{ diffTitle(one.d) }}<InfoTip label="La differenza" text="Finché un valore è diverso, le sedute che lo usano non partono; le altre sì. I limiti delle zone e lo Sweet Spot sono uguali per tutti gli atleti: in PCoach si cambiano nelle Impostazioni." /></h3>
      <p>{{ diffText(one.d) }}</p>
    </template>
    <fieldset v-else-if="one">
      <legend>{{ one.d.name }}: quale vale?<InfoTip label="La differenza" text="Finché un valore è diverso, le sedute che lo usano non partono; le altre sì." /></legend>
      <div class="nx-choices">
        <label><input type="radio" :name="`vale-${c.sport}`" :checked="pick(one.d) === 'pcoach'" @change="picks[one.d.value] = 'pcoach'" /><span><b>{{ one.d.pcoach }}</b>in PCoach</span></label>
        <label><input type="radio" :name="`vale-${c.sport}`" :checked="pick(one.d) === 'intervals'" @change="picks[one.d.value] = 'intervals'" /><span><b>{{ one.d.intervals }}</b>su Intervals.icu</span></label>
      </div>
    </fieldset>
    <template v-else>
      <h3>Quale vale?<InfoTip label="Le differenze" text="Finché un valore è diverso, le sedute che lo usano non partono; le altre sì. I limiti delle zone e lo Sweet Spot sono uguali per tutti gli atleti: in PCoach si cambiano nelle Impostazioni." /></h3>
      <p class="nx-which-heads" aria-hidden="true"><span>PCoach</span><span>Intervals.icu</span></p>
      <fieldset v-for="{ d, used: n } in c.rows" :key="d.value" class="nx-which-row">
        <legend>{{ d.name }}<small v-if="n">{{ sessions(n) }}</small></legend>
        <div class="nx-choices" :class="{ many: d.pcoach!.includes(', ') }">
          <label><input type="radio" :name="`vale-${c.sport}-${d.value}`" :checked="pick(d) === 'pcoach'" :aria-label="`${d.name}: ${d.pcoach}, PCoach`" @change="picks[d.value] = 'pcoach'" /><span>{{ short(d.pcoach!) }}</span></label>
          <label><input type="radio" :name="`vale-${c.sport}-${d.value}`" :checked="pick(d) === 'intervals'" :disabled="d.take === null" :aria-label="`${d.name}: ${d.intervals ?? 'manca'}, Intervals.icu`" @change="picks[d.value] = 'intervals'" /><span>{{ d.intervals ? short(d.intervals) : d.value === "zones" || d.value === "hr_zones" ? "mancano" : "manca" }}</span></label>
        </div>
      </fieldset>
    </template>
    <FormField v-if="needsDate" label="Data della rilevazione" type="date" :min="since || undefined" :max="today" :error="badDate || undefined" :model-value="date" @update:model-value="date = $event" />
    <p v-if="note" class="nx-note">{{ note }}</p>
    <p v-for="l in limits" :key="l" class="nx-note">{{ l }}</p>
    <p v-if="locked">{{ locked }}</p>
    <p class="nx-command-row">
      <button v-if="doable.length" type="button" class="nx-button solid" :disabled="busy || !!badDate" @click="emit('resolve', doable, taken.map((d) => d.value), date)">{{ busy ? "Aggiorno" : label }}</button>
      <RouterLink v-if="c.rows.some((r) => r.d.shared)" class="nx-link" :to="{ name: 'settings', query: { parte: 'zone' } }">Cambia quelli di tutti</RouterLink>
      <button v-if="!used" type="button" class="nx-link" @click="emit('accept')">Va bene così</button>
    </p>
  </div>
</template>
