<script setup lang="ts">
// Elenco breve o spiegazione che si apre accanto al suo pulsante (ADR 0091). Usa il popover del browser: si chiude con
// Esc, con un tocco fuori e, su Android, con «indietro». Con `kind="info"` il contenuto è solo testo.
import { computed, onBeforeUnmount, ref, useId, watch } from "vue";
import { useRoute } from "vue-router";

const props = withDefaults(defineProps<{ label?: string; kind?: "menu" | "info"; triggerClass?: string; /** Un testo lungo: scorre, anche da tastiera. */ panelClass?: string }>(), { kind: "menu" });
const id = useId();
const open = ref(false);
const trigger = ref<HTMLButtonElement | null>(null);
const panel = ref<HTMLElement | null>(null);
const isMenu = computed(() => props.kind === "menu");
const GAP = 8;
const EDGE = 12;

/** Sotto il pulsante, o sopra se sotto non c'è posto, sempre dentro lo schermo. */
function place() {
  const b = trigger.value?.getBoundingClientRect();
  const p = panel.value;
  if (!b || !p) return;
  const left = isMenu.value ? b.left - 10 : b.left + b.width / 2 - p.offsetWidth / 2;
  const fits = b.bottom + GAP + p.offsetHeight <= window.innerHeight - GAP;
  const top = fits || b.top - GAP - p.offsetHeight < 0 ? Math.min(b.bottom + GAP, Math.max(GAP, window.innerHeight - p.offsetHeight - GAP)) : b.top - GAP - p.offsetHeight;
  p.style.left = `${Math.max(EDGE, Math.min(document.body.getBoundingClientRect().right - p.offsetWidth - EDGE, left))}px`;
  p.style.top = `${top}px`;
}
let frame = 0;
function onBeforeToggle(e: Event) {
  if ((e as ToggleEvent).newState === "open") frame = requestAnimationFrame(place);
}
function onToggle(e: Event) {
  open.value = (e as ToggleEvent).newState === "open";
  if (!open.value) return;
  place();
  if (isMenu.value) (panel.value?.querySelector<HTMLElement>("[aria-current]") ?? panel.value?.querySelector<HTMLElement>("a, button"))?.focus();
}
function close() {
  if (panel.value?.matches(":popover-open")) panel.value.hidePopover();
}
function onClick(e: MouseEvent) {
  if ((e.target as HTMLElement).closest("a, button")) close();
}
function onKeydown(e: KeyboardEvent) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step || !panel.value) return;
  const list = [...panel.value.querySelectorAll<HTMLElement>("a, button")];
  if (!list.length) return;
  e.preventDefault();
  list[(list.indexOf(document.activeElement as HTMLElement) + step + list.length) % list.length].focus();
}
// Con Tab oltre l'ultima voce l'elenco non resta aperto sopra la pagina.
function onFocusOut(e: FocusEvent) {
  const to = e.relatedTarget as Node | null;
  if (isMenu.value && to && !panel.value?.contains(to) && to !== trigger.value) close();
}
const route = useRoute();
watch(() => route.fullPath, close);
onBeforeUnmount(() => cancelAnimationFrame(frame));
</script>

<template>
  <button ref="trigger" type="button" :class="triggerClass" :popovertarget="id" :aria-expanded="open" :aria-label="label"><slot name="trigger" /></button>
  <div :id="id" ref="panel" popover="auto" class="nx-pop" :class="[kind, panelClass]" :tabindex="panelClass ? 0 : undefined" :role="isMenu ? undefined : 'status'" @beforetoggle="onBeforeToggle" @toggle="onToggle" @click="onClick" @keydown="onKeydown" @focusout="onFocusOut">
    <slot />
  </div>
</template>
