<script setup lang="ts">
// Lo sforzo percepito di una seduta, chiesto al coach nella pagina, sotto la seduta (ADR 0049, 0086, 0109): «Segna come
// svolta», «Aggiungi RPE» e «Registra su Intervals.icu». È obbligatorio e nessun numero è scelto in partenza. «Copia la
// spiegazione per l'atleta» copia il messaggio che gli spiega come votare (ADR 0087).
import { computed, ref } from "vue";
import { Copy } from "../ui/icons";
import { useInlineFocus } from "../../composables/useInlineFocus";
import { RPE_ATHLETE_MESSAGE } from "../../domain/rpe";
import { FIELD_HELP, type FieldHelp } from "../../help/fieldHelp";
import { copyToClipboardFallback } from "../../services/claude";
import EffortPick from "../ui/EffortPick.vue";
import InfoTip from "../ui/InfoTip.vue";

const props = withDefaults(defineProps<{ title: string; initial?: number | null; action?: string; confirmLabel?: string; info?: "workout.rpe" | "workout.rpe_add" }>(), {
  initial: null, action: "Segna come svolta", confirmLabel: "Segna come svolta", info: "workout.rpe"
});
const emit = defineEmits<{ (e: "confirm", rpe: number): void; (e: "cancel"): void }>();
const heading = ref<HTMLElement | null>(null);
useInlineFocus(heading, () => emit("cancel"));

const rpe = ref<number | null>(props.initial);
const help = computed(() => { const h = FIELD_HELP[props.info] as FieldHelp; return [h.text, ...(h.points ?? [])].join("\n"); });

const copied = ref("");
async function copyMessage() {
  copied.value = "";
  copied.value = (await copyToClipboardFallback(RPE_ATHLETE_MESSAGE)) ? "Copiata" : "Copia non riuscita";
}
</script>

<template>
  <form class="nx-effort" :aria-label="`${action}: ${title}`" @submit.prevent="rpe && emit('confirm', rpe)">
    <h3 ref="heading" tabindex="-1">{{ action }}</h3>
    <EffortPick v-model="rpe" legend="Quanto è stata dura per l'atleta"><InfoTip label="Fatica percepita (RPE)" :text="help" /></EffortPick>
    <p><button type="button" class="nx-link" @click="copyMessage"><Copy :size="18" aria-hidden="true" />Copia la spiegazione per l'atleta</button> <span class="nx-gray" role="status">{{ copied }}</span></p>
    <p class="nx-command-row">
      <button type="submit" class="nx-button solid" :disabled="!rpe">{{ confirmLabel }}</button>
      <button type="button" class="nx-button" @click="emit('cancel')">Annulla</button>
    </p>
  </form>
</template>
