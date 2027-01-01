<script setup lang="ts">
// Distribuzione, ciclo e crescita del carico (ADR 0095): gli stessi campi per tutti, nelle Impostazioni, e per un atleta solo.
import { computed } from "vue";
import { Minus, Plus } from "lucide-vue-next";
import { DEFAULT_METHODOLOGY, type Methodology } from "@shared/workouts/methodology.ts";
import { INTENSITY_OPTIONS } from "../../constants";
import { parseLoadPattern } from "../../domain/planWeeks";
import FormField from "../ui/FormField.vue";
import InfoTip from "../ui/InfoTip.vue";

const props = defineProps<{ values: Partial<Methodology>; errors: Record<string, string | undefined> }>();
const emit = defineEmits<{ change: [patch: Partial<Methodology>] }>();

const PARTS = [["load", "Carico", 8], ["deload", "Scarico", 4]] as const;
const cycle = computed(() => parseLoadPattern(props.values.load_deload_pattern));
function step(part: "load" | "deload", by: number) {
  const next = { ...(cycle.value ?? { load: 3, deload: 1 }) };
  if (cycle.value) next[part] += by;
  emit("change", { load_deload_pattern: `${next.load}:${next.deload}` });
}
const weeks = (n: number) => (n === 1 ? "1 settimana" : `${n} settimane`);
const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
/** Una barra per settimana, con la crescita e il calo scelti. */
const bars = computed(() => {
  if (!cycle.value) return [];
  const d = DEFAULT_METHODOLOGY;
  const up = (num(props.values.load_increase_min_pct, d.load_increase_min_pct) + num(props.values.load_increase_max_pct, d.load_increase_max_pct)) / 200;
  const down = num(props.values.deload_decrease_pct, d.deload_decrease_pct) / 100;
  const load = Array.from({ length: cycle.value.load }, (_, i) => (1 + up) ** i);
  const all = [...load.map((h) => ({ h, load: true })), ...Array.from({ length: cycle.value.deload }, () => ({ h: load.at(-1)! * (1 - down), load: false }))];
  const top = Math.max(...all.map((b) => b.h));
  return all.map((b) => ({ ...b, h: Math.max(4, (b.h / top) * 100) }));
});
const PCT = [["load_increase_min_pct", "Aumento minimo"], ["load_increase_max_pct", "Aumento massimo"], ["deload_decrease_pct", "Calo nello scarico"]] as const;
</script>

<template>
  <FormField label="Distribuzione dell'intensità" type="select" :options="INTENSITY_OPTIONS" :model-value="values.intensity_distribution_model" @update:model-value="emit('change', { intensity_distribution_model: $event })">
    <InfoTip label="La distribuzione dell'intensità" text="Come si divide il tempo fra intensità bassa, media e alta.
Polarizzato: 75–80% bassa, 15–20% alta. Piramidale: molta bassa, poi media, poca alta. Soglia: metà media. Misto: piramidale, poi polarizzato nelle ultime 8 settimane prima di una gara A." />
  </FormField>
  <section class="nx-set">
    <h3>Ciclo<InfoTip label="Il ciclo" text="Settimane di carico e poi di scarico. Da qui PCoach ricava la fase di ogni settimana." /></h3>
    <div v-if="!cycle" class="nx-alert"><b>Ciclo non riconosciuto</b><p>Era scritto «{{ values.load_deload_pattern || "vuoto" }}». Finché non lo scegli, il piano non ha settimane di carico e di scarico.</p></div>
    <div v-else class="nx-cycle" aria-hidden="true"><i v-for="(b, i) in bars" :key="i" :class="{ load: b.load }" :style="{ height: `${b.h}%` }"></i></div>
    <div class="nx-steppers">
      <div v-for="[key, label, max] in PARTS" :key="key" class="nx-stepper" role="group" :aria-label="`${label}, settimane`">
        <span>{{ label }}</span>
        <button type="button" :aria-label="`${label}, una settimana in meno`" :disabled="!!cycle && cycle[key] <= 1" @click="step(key, -1)"><Minus :size="20" aria-hidden="true" /></button>
        <output aria-live="polite">{{ cycle ? weeks(cycle[key]) : "da scegliere" }}</output>
        <button type="button" :aria-label="`${label}, una settimana in più`" :disabled="!!cycle && cycle[key] >= max" @click="step(key, 1)"><Plus :size="20" aria-hidden="true" /></button>
      </div>
    </div>
  </section>
  <section class="nx-set">
    <h3>Da una settimana all'altra<InfoTip label="Aumento e calo" text="Quanto crescono i minuti da una settimana di carico alla successiva, e quanto calano nello scarico." /></h3>
    <div class="nx-inline">
      <FormField v-for="[key, label] in PCT" :key="key" :label="label" type="number" unit="%" :placeholder="String(DEFAULT_METHODOLOGY[key])" :path="`method.${key}`" :error="errors[key]"
        :model-value="values[key]" @update:model-value="emit('change', { [key]: $event })" />
    </div>
  </section>
</template>
