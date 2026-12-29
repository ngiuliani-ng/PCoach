<script setup lang="ts">
// Profilo › Fattori di vita: cio' che chiede piu' prudenza con i carichi. Il calo degli allenamenti lo dice lo storico (ADR 0074).
import { computed } from "vue";
import { useAthletesStore } from "../../stores/athletes";
import { LIFESTYLE_FACTOR_OPTIONS } from "../../constants";

const athletes = useAthletesStore();
const profile = computed(() => athletes.currentProfile!);

function toggleLifestyleFactor(value: string) {
  const list = profile.value.training_status?.lifestyle_factors || [];
  const idx = list.indexOf(value as never);
  if (idx >= 0) list.splice(idx, 1);
  else list.push(value as never);
  if (profile.value.training_status) profile.value.training_status.lifestyle_factors = list;
}
</script>

<template>
  <div class="checkbox-grid">
    <label v-for="[v, l] in LIFESTYLE_FACTOR_OPTIONS" :key="v" class="checkbox-line">
      <input
        type="checkbox"
        :checked="(profile.training_status!.lifestyle_factors || []).includes(v as never)"
        @change="toggleLifestyleFactor(v)"
      />
      {{ l }}
    </label>
  </div>
  <label class="field">
    <span class="field-label">Nota sui fattori di vita</span>
    <textarea v-model="profile.training_status!.lifestyle_factors_note"></textarea>
  </label>
</template>
