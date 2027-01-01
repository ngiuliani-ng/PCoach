<script setup lang="ts">
// Profilo › Metodologia: distribuzione dell'intensità, schema di carico e scarico, progressione del carico.
// Senza una metodologia sua mostra quella delle Impostazioni; cambiare un valore gliene da' una sua (ADR 0095).
import { computed } from "vue";
import { useMethodology } from "../../composables/useMethodology";
import { INTENSITY_OPTIONS, numOrNull } from "../../constants";
import { parseLoadPattern } from "../../domain/planWeeks";
import type { IntensityModel } from "@shared/workouts/methodology.ts";

const { own, known, values, changeOrFollow: change, setOwn } = useMethodology();
const pct = (e: Event) => (numOrNull((e.target as HTMLInputElement).value) ?? undefined) as number;

// Due selettori al posto del testo libero (decisione D-UX-2): il valore resta la stringa "N:M" letta
// da parseLoadPattern; un valore salvato non riconosciuto e' segnalato invece di essere ignorato.
const LOAD_WEEKS = [1, 2, 3, 4, 5, 6, 7, 8];
const DELOAD_WEEKS = [1, 2, 3, 4];
const loadPattern = computed(() => parseLoadPattern(values.value.load_deload_pattern));
function setLoadPattern(part: "load" | "deload", raw: string) {
  const current = loadPattern.value ?? { load: 3, deload: 1 };
  const next = { ...current, [part]: Number(raw) };
  change({ load_deload_pattern: `${next.load}:${next.deload}` });
}
</script>

<template>
  <p v-if="!known" class="helper-text" role="status">Le Impostazioni non sono ancora lette: la metodologia di questo atleta viene da lì.</p>
  <template v-else>
  <p class="helper-text"><template v-if="own">Metodologia solo di questo atleta. <button type="button" class="link-btn" @click="setOwn(false)">Torna a quella di tutti</button></template><template v-else>Segue quella delle Impostazioni, uguale per tutti: cambiando un valore ne ha una sua.</template></p>
  <div class="field-row">
    <label class="field">
      <span class="field-label">Distribuzione dell'intensità</span>
      <select :value="values.intensity_distribution_model" @change="change({ intensity_distribution_model: ($event.target as HTMLSelectElement).value as IntensityModel })">
        <option v-for="[v, l] in INTENSITY_OPTIONS" :key="v" :value="v">{{ l }}</option>
      </select>
    </label>
  </div>
  <div class="field-row">
    <label class="field">
      <span class="field-label">Settimane di carico</span>
      <select :value="loadPattern?.load ?? ''" @change="setLoadPattern('load', ($event.target as HTMLSelectElement).value)">
        <option v-if="!loadPattern" value="" disabled>Da scegliere</option>
        <option v-for="n in LOAD_WEEKS" :key="n" :value="n">{{ n }}</option>
      </select>
    </label>
    <label class="field">
      <span class="field-label">Settimane di scarico</span>
      <select :value="loadPattern?.deload ?? ''" @change="setLoadPattern('deload', ($event.target as HTMLSelectElement).value)">
        <option v-if="!loadPattern" value="" disabled>Da scegliere</option>
        <option v-for="n in DELOAD_WEEKS" :key="n" :value="n">{{ n }}</option>
      </select>
    </label>
  </div>
  <p v-if="!loadPattern" class="helper-text error-text">
    Lo schema salvato «{{ values.load_deload_pattern || "vuoto" }}» non è riconosciuto: finché non scegli le settimane, il piano non avrà fasi di carico e scarico.
  </p>
  <div class="field-row">
    <label class="field">
      <span class="field-label">Aumento fra settimane di carico (% minimo)</span>
      <input type="number" min="0" max="50" step="1" :value="values.load_increase_min_pct ?? ''" @input="change({ load_increase_min_pct: pct($event) })" placeholder="predefinito: 5" />
    </label>
    <label class="field">
      <span class="field-label">Aumento fra settimane di carico (% massimo)</span>
      <input type="number" min="0" max="50" step="1" :value="values.load_increase_max_pct ?? ''" @input="change({ load_increase_max_pct: pct($event) })" placeholder="predefinito: 10" />
    </label>
    <label class="field">
      <span class="field-label">Calo nella settimana di scarico (%)</span>
      <input type="number" min="5" max="80" step="1" :value="values.deload_decrease_pct ?? ''" @input="change({ deload_decrease_pct: pct($event) })" placeholder="predefinito: 33" />
    </label>
  </div>
  </template>
</template>
