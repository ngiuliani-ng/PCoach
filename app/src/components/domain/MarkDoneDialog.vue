<script setup lang="ts">
// Conferma di «Segna come svolta» con l'RPE (ADR 0049): la fatica percepita dall'atleta, da 1 a 10,
// oppure nessun valore. Si apre sopra il pannello della seduta con la classe del dialog di conferma, cosi'
// il pannello cede Esc e Tab (useModalFocus); all'apertura il focus va su «Annulla», alla chiusura torna
// a chi lo aveva aperto.
import { nextTick, onBeforeUnmount, onMounted, ref } from "vue";

const props = defineProps<{ title: string }>();
const emit = defineEmits<{ (e: "confirm", rpe: number | null): void; (e: "cancel"): void }>();

const rpe = ref<number | null>(null);
const boxEl = ref<HTMLElement | null>(null);
const cancelEl = ref<HTMLButtonElement | null>(null);
let returnFocus: HTMLElement | null = null;

onMounted(async () => {
  returnFocus = document.activeElement as HTMLElement | null;
  await nextTick();
  cancelEl.value?.focus();
});
onBeforeUnmount(() => returnFocus?.focus?.());

function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    emit("cancel");
    return;
  }
  if (event.key !== "Tab" || !boxEl.value) return;
  const items = boxEl.value.querySelectorAll<HTMLElement>("button");
  const first = items[0];
  const last = items[items.length - 1];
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
  <div class="confirm-overlay" @click.self="emit('cancel')">
    <div ref="boxEl" class="confirm-box done-box" role="dialog" aria-modal="true" aria-labelledby="done-title" @keydown="onKeydown">
      <h2 id="done-title" class="done-title">Segnare «{{ props.title }}» come svolta?</h2>
      <p id="done-rpe-label" class="done-label">Fatica percepita dall'atleta (RPE)</p>
      <div class="rpe-grid" role="group" aria-labelledby="done-rpe-label">
        <button v-for="n in 10" :key="n" type="button" :aria-pressed="rpe === n" @click="rpe = n">{{ n }}</button>
        <button type="button" class="rpe-none" :aria-pressed="rpe === null" @click="rpe = null">Senza RPE</button>
      </div>
      <p class="helper-text">1 molto facile, 10 sforzo massimo. Va con la seduta alla prossima generazione del piano.</p>
      <div class="confirm-actions">
        <button ref="cancelEl" type="button" class="secondary" @click="emit('cancel')">Annulla</button>
        <button type="button" class="primary" @click="emit('confirm', rpe)">Segna come svolta</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.done-box { max-width: 420px; }
.done-title { margin: 0 0 var(--sp-4); font-size: var(--fs-md); font-weight: 600; }
/* Due classi: devono prevalere su «.confirm-box p». */
.done-box .done-label { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); color: var(--text-muted); }
.rpe-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: var(--sp-1); }
.rpe-grid button {
  min-height: 36px;
  border: 1px solid var(--border-control);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--text);
  font-size: var(--fs-sm);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.rpe-grid button:hover { background: var(--surface-2); }
.rpe-grid button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--accent-contrast); }
.rpe-grid .rpe-none { grid-column: 1 / -1; }
.done-box .helper-text { margin: var(--sp-2) 0 var(--sp-5); }
@media (pointer: coarse) { .rpe-grid button { min-height: 44px; } }
</style>
