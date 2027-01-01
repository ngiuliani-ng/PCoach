<script setup lang="ts">
// «Come si fa un piano», aperta dalla Settimana o scegliendo il piano (ADR 0085, 0095). Sta nell'indirizzo (?guida=piano):
// «indietro» la chiude.
import { ref } from "vue";
import { X } from "lucide-vue-next";
import { useModalFocus } from "../../composables/useModalFocus";
import PlanGuide from "./PlanGuide.vue";

const emit = defineEmits<{ (e: "close"): void }>();
const root = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
useModalFocus(root, () => emit("close"), heading);
</script>

<template>
  <div class="nx-veil" @click.self="emit('close')">
    <div ref="root" class="nx-dialog" role="dialog" aria-modal="true" aria-labelledby="plan-guide-title">
      <header>
        <h2 id="plan-guide-title" ref="heading" tabindex="-1">Come si fa un piano</h2>
        <button type="button" class="nx-close" aria-label="Chiudi" @click="emit('close')"><X :size="20" aria-hidden="true" /></button>
      </header>
      <PlanGuide />
      <footer><button type="button" class="nx-button solid" @click="emit('close')">Ho capito</button></footer>
    </div>
  </div>
</template>
