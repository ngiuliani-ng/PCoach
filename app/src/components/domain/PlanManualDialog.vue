<script setup lang="ts">
// Claude a mano (ADR 0094): si copia la richiesta, si incolla la risposta. Serve senza la chiave, o se Claude non risponde.
import { ref } from "vue";
import { CircleAlert, Copy, X } from "lucide-vue-next";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { useModalFocus } from "../../composables/useModalFocus";
import type { PlanMaker } from "../../composables/usePlanMaker";

const props = defineProps<{ m: PlanMaker }>();
const root = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
const reading = ref(false);
const copied = ref<boolean | null>(null);
/** Copiata la richiesta, la risposta puo' essere gia' in arrivo da un'altra parte: prima si chiede. */
async function cancel() {
  if (reading.value) return;
  const started = !!copied.value || !!props.m.resumed || !!props.m.pastedText.trim();
  if (started && !(await confirmDialog("Annullare la richiesta? La risposta di Claude non si potrà più incollare.", { confirmLabel: "Annulla la richiesta", cancelLabel: "Continua" }))) return;
  void props.m.cancelRequest();
}
useModalFocus(root, cancel, heading);
async function copy() { copied.value = await props.m.copyPrompt(); }
async function read() {
  if (reading.value) return;
  reading.value = true;
  await props.m.handleResponse(props.m.pastedText);
  reading.value = false;
}
</script>

<template>
  <div class="nx-veil">
    <form ref="root" class="nx-dialog" role="dialog" aria-modal="true" aria-labelledby="mano-titolo" @submit.prevent="read">
      <header>
        <h2 id="mano-titolo" ref="heading" tabindex="-1">Claude a mano</h2>
        <button type="button" class="nx-close" aria-label="Annulla la richiesta" @click="cancel"><X :size="20" aria-hidden="true" /></button>
      </header>
      <div class="nx-manual">
        <p><button type="button" class="nx-button" @click="copy"><Copy :size="18" aria-hidden="true" /><span aria-live="polite">{{ copied === null ? "Copia la richiesta" : copied ? "Copiata" : "Copia non riuscita" }}</span></button></p>
        <details class="nx-fold" :open="copied === false"><summary>Leggi la richiesta</summary><label class="nx-field"><span class="visually-hidden">Richiesta</span><textarea rows="5" readonly :value="m.promptText"></textarea></label></details>
        <label class="nx-field"><span>Risposta di Claude</span><textarea v-model="m.pastedText" rows="5" placeholder="Incollala qui"></textarea></label>
        <p v-if="m.failure" class="nx-reason broken" role="alert"><CircleAlert :size="20" aria-hidden="true" />{{ m.failure }}</p>
      </div>
      <footer>
        <button type="button" class="nx-button" @click="cancel">Annulla</button>
        <button type="submit" class="nx-button solid" :disabled="!m.pastedText.trim() || reading">Leggi la risposta</button>
      </footer>
    </form>
  </div>
</template>
