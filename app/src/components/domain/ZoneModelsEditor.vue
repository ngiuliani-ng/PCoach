<script setup lang="ts">
// Modelli di zone per allineare Intervals.icu a PCoach (ADR 0029): per ogni misura e sistema di
// zone, un modello noto (preset) o limiti personalizzati, in percentuale della soglia. Spiegazione e
// fonti dei modelli nella guida della sezione, ripristino in SettingsPanel. Una misura alla volta, scelta
// con un selettore a segmenti (ADR 0060).
import { ref, watch } from "vue";
import { useSettingsStore } from "../../stores/settings";
import { boundsError, presetsFor, ZONE_MODEL_INFO, ZONE_MODEL_KEYS, ZONE_PRESETS, type ZoneModelKey } from "@shared/workouts/zoneModels.ts";
import type { ZoneCount } from "@shared/workouts/zones.ts";
import { zoneColor } from "../../domain/zoneTargets";
import { domainsText, intensityBands } from "@shared/workouts/intensity.ts";

const settings = useSettingsStore();

const model = (key: ZoneModelKey, n: ZoneCount) => settings.settings.zone_models[key][n]!;

const presetOf = (key: ZoneModelKey, id: string) => ZONE_PRESETS[key].find((p) => p.id === id);

function choosePreset(key: ZoneModelKey, n: ZoneCount, id: string) {
  const p = presetOf(key, id);
  settings.settings.zone_models[key][n] = p ? { preset: p.id, bounds: [...p.bounds] } : { preset: "custom", bounds: [...model(key, n).bounds] };
}

/** Un limite cambiato a mano rende il modello personalizzato, salvo che torni uguale a un preset. */
function setBound(key: ZoneModelKey, n: ZoneCount, i: number, value: number) {
  const bounds = [...model(key, n).bounds];
  bounds[i] = value;
  const same = presetsFor(key, n).find((p) => p.bounds.length === bounds.length && p.bounds.every((b, j) => b === bounds[j]));
  settings.settings.zone_models[key][n] = { preset: same?.id ?? "custom", bounds };
}

/** Nomi brevi delle misure nel selettore: stanno in una riga, o in due sul telefono. */
const SHORT: Record<ZoneModelKey, string> = { cycling_power: "Potenza bici", cycling_hr: "FC bici", running_pace: "Passo corsa", swimming_pace: "Passo nuoto" };
const current = ref<ZoneModelKey>(ZONE_MODEL_KEYS[0]);
// Una misura con un limite non valido si seleziona da sola, cosi' l'errore sotto i campi si vede (audit A-14);
// se la misura mostrata ha l'errore, resta quella.
const invalidKeys = () => ZONE_MODEL_KEYS.filter((key) => ZONE_MODEL_INFO[key].counts.some((n) => boundsError(key, n, model(key, n).bounds)));
watch(invalidKeys, (keys) => { if (keys.length && !keys.includes(current.value)) current.value = keys[0]; }, { immediate: true });
</script>

<template>
  <div class="segmented zone-measure" role="group" aria-label="Misura">
    <button v-for="k in ZONE_MODEL_KEYS" :key="k" type="button" :aria-pressed="current === k" @click="current = k">{{ SHORT[k] }}</button>
  </div>
  <div v-for="key in [current]" :key="key" class="zone-models">
    <p class="zone-unit">{{ ZONE_MODEL_INFO[key].label }}: limiti in {{ ZONE_MODEL_INFO[key].unit }}.</p>
    <div v-for="n in ZONE_MODEL_INFO[key].counts" :key="n" class="zone-model">
      <label class="field">
        <span class="field-label">Modello a {{ n }} zone</span>
        <select :value="model(key, n).preset" @change="choosePreset(key, n, ($event.target as HTMLSelectElement).value)">
          <option v-for="p in presetsFor(key, n)" :key="p.id" :value="p.id">{{ p.label }}</option>
          <option value="custom">Personalizzato</option>
        </select>
      </label>
      <div class="zone-bounds" role="group" :aria-label="`${ZONE_MODEL_INFO[key].label}, ${n} zone: limiti in percentuale`">
        <label v-for="(b, i) in model(key, n).bounds" :key="i" class="field">
          <span class="field-label"><i class="zone-swatch" :style="{ background: zoneColor(i + 1) }" aria-hidden="true"></i>Z{{ i + 1 }} fino a</span>
          <input type="number" step="0.1" :value="b" :aria-invalid="!!boundsError(key, n, model(key, n).bounds)"
            @input="setBound(key, n, i, Number(($event.target as HTMLInputElement).value))" />
        </label>
        <span class="zone-bounds-last helper-text"><i class="zone-swatch" :style="{ background: zoneColor(n) }" aria-hidden="true"></i>Z{{ n }} oltre</span>
      </div>
      <p v-if="boundsError(key, n, model(key, n).bounds)" class="error-text helper-text">{{ boundsError(key, n, model(key, n).bounds) }}</p>
      <!-- Domini d'intensita' ricavati dai limiti (ADR 0050): cambiano con il modello. -->
      <p v-else class="zone-domains">Intensità: {{ domainsText(intensityBands(settings.settings.zone_models, key, n)) }}</p>
    </div>
  </div>
</template>
