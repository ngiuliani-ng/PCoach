<script setup lang="ts">
// Lo sforzo percepito da 1 a 10, con le parole di Garmin (ADR 0087): lo sceglie l'atleta, o il coach per lui. Nessun numero
// è scelto in partenza.
import { CircleAlert } from "lucide-vue-next";
import { RPE_SCALE, rpeFeel, rpeLabel } from "../../domain/rpe";

defineProps<{ legend: string; wrong?: string }>();
const rpe = defineModel<number | null>({ required: true });
</script>

<template>
  <fieldset class="nx-pick">
    <legend>{{ legend }}<slot /></legend>
    <div class="nx-efforts"><label v-for="n in 10" :key="n"><input v-model="rpe" type="radio" name="sforzo" :value="n" :aria-label="`${n}, ${rpeLabel(n).toLowerCase()}`" /><span>{{ n }}</span></label></div>
    <p v-if="wrong" class="nx-wrong" role="alert"><CircleAlert :size="18" aria-hidden="true" />{{ wrong }}</p>
    <p v-else class="nx-effort-word" aria-live="polite"><template v-if="rpe"><b>{{ rpeLabel(rpe) }}</b>, {{ rpeFeel(rpe) }}</template><template v-else>Tocca un numero</template></p>
  </fieldset>
  <details class="nx-efforts-all"><summary>Tutti i livelli</summary><ul><li v-for="l in RPE_SCALE" :key="l.from"><b>{{ l.from === l.to ? l.from : `${l.from}–${l.to}` }}</b><span><b>{{ l.label }}</b>, {{ l.feel }}</span></li></ul></details>
</template>
