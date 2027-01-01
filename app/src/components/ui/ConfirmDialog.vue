<script setup lang="ts">
// La domanda di `confirmDialog` e `choiceDialog`: all'apertura il focus va su ciò che lascia tutto com'è, Tab resta dentro,
// Esc annulla e alla chiusura il focus torna a chi l'ha aperta. Sta sopra le altre finestre, che intanto non ascoltano.
import { nextTick, ref, watch } from "vue";
import { useConfirmDialog } from "../../composables/useConfirmDialog";

const { message, visible, choices, cancelLabel, resolve } = useConfirmDialog();
const boxEl = ref<HTMLElement | null>(null);
const cancelEl = ref<HTMLButtonElement | null>(null);
let returnFocusEl: HTMLElement | null = null;

watch(visible, async (isVisible) => {
  if (isVisible) {
    returnFocusEl = document.activeElement as HTMLElement | null;
    await nextTick();
    cancelEl.value?.focus();
  } else {
    returnFocusEl?.focus();
    returnFocusEl = null;
  }
});

function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    resolve(null);
    return;
  }
  if (event.key !== "Tab" || !boxEl.value) return;
  const focusable = boxEl.value.querySelectorAll<HTMLElement>("button");
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}
</script>

<template>
  <div v-if="visible" class="nx-veil nx-asking" @click.self="resolve(null)">
    <div ref="boxEl" class="nx-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-message" @keydown="onKeydown">
      <p id="confirm-message">{{ message }}</p>
      <footer :class="{ many: choices.length > 1 }">
        <button v-for="(c, i) in choices" :key="c.value" type="button" class="nx-button" :class="{ solid: i === 0 }" @click="resolve(c.value)">{{ c.label }}</button>
        <button ref="cancelEl" type="button" class="nx-button" @click="resolve(null)">{{ cancelLabel }}</button>
      </footer>
    </div>
  </div>
</template>
