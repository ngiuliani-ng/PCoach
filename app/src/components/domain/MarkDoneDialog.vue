<script setup lang="ts">
// Lo sforzo percepito di una seduta, chiesto al coach (ADR 0049, 0086): «Segna come svolta», «Aggiungi RPE» e «Registra su
// Intervals.icu». È obbligatorio e nessun numero è scelto in partenza. «Copia la spiegazione per l'atleta» copia il
// messaggio che gli spiega come votare (ADR 0087).
import { computed, ref } from "vue";
import { Copy, X } from "lucide-vue-next";
import { useModalFocus } from "../../composables/useModalFocus";
import { RPE_ATHLETE_MESSAGE } from "../../domain/rpe";
import { FIELD_HELP, type FieldHelp } from "../../help/fieldHelp";
import { copyToClipboardFallback } from "../../services/claude";
import EffortPick from "../ui/EffortPick.vue";
import InfoTip from "../ui/InfoTip.vue";

const props = withDefaults(defineProps<{ title: string; initial?: number | null; action?: string; confirmLabel?: string; info?: "workout.rpe" | "workout.rpe_add" }>(), {
  initial: null, action: "Segna come svolta", confirmLabel: "Segna come svolta", info: "workout.rpe"
});
const emit = defineEmits<{ (e: "confirm", rpe: number): void; (e: "cancel"): void }>();
const root = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
useModalFocus(root, () => emit("cancel"), heading);

const rpe = ref<number | null>(props.initial);
const help = computed(() => { const h = FIELD_HELP[props.info] as FieldHelp; return [h.text, ...(h.points ?? [])].join("\n"); });

// L'esito sta accanto al comando: un avviso in basso resterebbe sotto la finestra.
const copied = ref("");
async function copyMessage() {
  copied.value = "";
  copied.value = (await copyToClipboardFallback(RPE_ATHLETE_MESSAGE)) ? "Copiata" : "Copia non riuscita";
}
</script>

<template>
  <div class="nx-veil" @click.self="emit('cancel')">
    <form ref="root" class="nx-dialog nx-say" role="dialog" aria-modal="true" aria-labelledby="done-title" @submit.prevent="rpe && emit('confirm', rpe)">
      <header>
        <h2 id="done-title" ref="heading" tabindex="-1">{{ action }}</h2>
        <button type="button" class="nx-close" aria-label="Chiudi" @click="emit('cancel')"><X :size="20" aria-hidden="true" /></button>
      </header>
      <p class="nx-about">{{ title }}</p>
      <EffortPick v-model="rpe" legend="Quanto è stata dura per l'atleta"><InfoTip label="Fatica percepita (RPE)" :text="help" /></EffortPick>
      <p><button type="button" class="nx-link" @click="copyMessage"><Copy :size="18" aria-hidden="true" />Copia la spiegazione per l'atleta</button> <span class="nx-gray" role="status">{{ copied }}</span></p>
      <footer>
        <button type="submit" class="nx-button solid" :disabled="!rpe">{{ confirmLabel }}</button>
        <button type="button" class="nx-button" @click="emit('cancel')">Annulla</button>
      </footer>
    </form>
  </div>
</template>
