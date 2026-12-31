<script setup lang="ts">
// «Rigenera» (ADR 0093): che cosa correggere, se il coach vuole dirlo. La frase va a Claude con i dati e non si salva.
import { ref } from "vue";
import { X } from "lucide-vue-next";
import { COACH_NOTE_MAX } from "@shared/feedback/output.ts";
import { useModalFocus } from "../../composables/useModalFocus";

defineProps<{ name: string; approved: boolean }>();
const emit = defineEmits<{ (e: "close"): void; (e: "confirm"): void }>();
const note = defineModel<string>("note", { required: true });
const root = ref<HTMLElement | null>(null);
const field = ref<HTMLElement | null>(null);
useModalFocus(root, () => emit("close"), field);
</script>

<template>
  <div class="nx-veil" @click.self="emit('close')">
    <form ref="root" class="nx-dialog" role="dialog" aria-modal="true" aria-labelledby="rewrite-title" @submit.prevent="emit('confirm')">
      <header>
        <h2 id="rewrite-title">Rigenera il messaggio</h2>
        <button type="button" class="nx-close" aria-label="Chiudi" @click="emit('close')"><X :size="20" aria-hidden="true" /></button>
      </header>
      <label class="nx-field"><span>Che cosa correggere</span><textarea ref="field" v-model="note" rows="3" :maxlength="COACH_NOTE_MAX" aria-describedby="rewrite-note" placeholder="Facoltativo"></textarea></label>
      <div id="rewrite-note" class="nx-dialog-notes nx-note">
        <p>Va a Claude: niente motivi di salute.</p>
        <p>Claude rilegge i dati della settimana. Il testo di adesso si può riprendere.<template v-if="approved"> {{ name }} ha quello approvato finché non approvi il nuovo.</template></p>
      </div>
      <footer>
        <button type="button" class="nx-button" @click="emit('close')">Annulla</button>
        <button type="submit" class="nx-button solid">Rigenera</button>
      </footer>
    </form>
  </div>
</template>
