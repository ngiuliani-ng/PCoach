<script setup lang="ts">
// Azioni secondarie dietro un pulsante (ADR 0056): un pulsante con `aria-expanded` apre l'elenco sotto;
// Esc, un clic fuori o la scelta di un'azione lo chiudono, e Esc riporta il focus al pulsante.
// Con `narrowOnly` il pulsante esiste solo sotto i 480px: sopra, le azioni stanno in riga come pulsanti normali.
import { onBeforeUnmount, ref, watch } from "vue";
import { ChevronDown } from "lucide-vue-next";

const props = defineProps<{ label: string; narrowOnly?: boolean }>();
const open = ref(false);
const root = ref<HTMLElement | null>(null);
const trigger = ref<HTMLButtonElement | null>(null);
const id = `menu-${Math.random().toString(36).slice(2, 9)}`;

function close(refocus = false) {
  open.value = false;
  if (refocus) trigger.value?.focus();
}
function onDocPointer(e: PointerEvent) {
  if (root.value && !root.value.contains(e.target as Node)) close();
}
function onKey(e: KeyboardEvent) {
  if (e.key === "Escape" && open.value) {
    e.stopPropagation();
    close(true);
  }
}
// Una scelta chiude l'elenco: il clic su un'azione, dopo il suo gestore, risale fino al pannello.
function onPanelClick(e: MouseEvent) {
  if ((e.target as HTMLElement).closest("button")) close();
}
watch(open, (v) => {
  if (v) document.addEventListener("pointerdown", onDocPointer);
  else document.removeEventListener("pointerdown", onDocPointer);
});
onBeforeUnmount(() => document.removeEventListener("pointerdown", onDocPointer));
</script>

<template>
  <div ref="root" class="disclosure-menu" :class="{ 'narrow-only': props.narrowOnly, open }" @keydown="onKey">
    <button ref="trigger" type="button" class="secondary disclosure-trigger" :aria-expanded="open" :aria-controls="id" @click="open = !open">
      {{ label }}<ChevronDown :size="16" class="disclosure-caret" aria-hidden="true" />
    </button>
    <div :id="id" class="disclosure-panel" @click="onPanelClick">
      <slot />
    </div>
  </div>
</template>
