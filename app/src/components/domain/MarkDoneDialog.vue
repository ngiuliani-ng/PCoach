<script setup lang="ts">
// Conferma di «Segna come svolta» con l'RPE (ADR 0049, 0054): la fatica percepita dall'atleta, da 1 a
// 10, scelta con un cursore. L'RPE e' obbligatorio: all'apertura non c'e' un valore e la conferma resta
// disabilitata finche' il coach non ne sceglie uno. Si apre sopra il pannello della seduta con la classe
// del dialog di conferma, cosi' il pannello cede Esc e Tab (useModalFocus); all'apertura il focus va sul
// cursore, alla chiusura torna a chi lo aveva aperto. Lo stesso dialogo chiede l'RPE che manca a un'attivita'
// (AddRpe, ADR 0086), con la sua spiegazione (`info`). Le parole sono quelle di Garmin, con sotto che cosa si sente;
// «Copia la spiegazione per l'atleta» copia il messaggio che gli spiega la scala (ADR 0087).
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { Copy } from "lucide-vue-next";
import { RPE_ATHLETE_MESSAGE, rpeFeel, rpeLabel } from "../../domain/rpe";
import { copyToClipboardFallback } from "../../services/claude";
import InfoToggle from "../ui/InfoToggle.vue";
import type { FieldHelpKey } from "../../help/fieldHelp";

const props = withDefaults(defineProps<{ title: string; initial?: number | null; heading?: string; confirmLabel?: string; info?: FieldHelpKey }>(), {
  initial: null,
  heading: "",
  confirmLabel: "Segna come svolta",
  info: "workout.rpe"
});
const emit = defineEmits<{ (e: "confirm", rpe: number): void; (e: "cancel"): void }>();

const rpe = ref<number | null>(props.initial);
const infoId = computed(() => `info-${props.info.replace(/[^a-z0-9]/gi, "-")}`);
const boxEl = ref<HTMLElement | null>(null);
const rangeEl = ref<HTMLInputElement | null>(null);
let returnFocus: HTMLElement | null = null;

const valueText = computed(() => (rpe.value == null ? "Nessun valore scelto" : `${rpe.value}, ${rpeLabel(rpe.value)}: ${rpeFeel(rpe.value)}`));
// Riempimento della traccia fino al cursore (1 = 0%, 10 = 100%).
const fill = computed(() => (rpe.value == null ? 0 : ((rpe.value - 1) / 9) * 100));

onMounted(async () => {
  returnFocus = document.activeElement as HTMLElement | null;
  await nextTick();
  rangeEl.value?.focus();
});
onBeforeUnmount(() => returnFocus?.focus?.());

function onInput(event: Event) {
  rpe.value = Number((event.target as HTMLInputElement).value);
}
// Senza valore il cursore e' fermo a 5 ma non conta: il primo tasto freccia o Home/End sceglie un
// valore anche se coincide con quello mostrato, cosi' la tastiera non resta bloccata.
function onRangeKeydown(event: KeyboardEvent) {
  if (rpe.value != null) return;
  const first: Record<string, number> = { ArrowLeft: 4, ArrowDown: 4, ArrowRight: 6, ArrowUp: 6, Home: 1, End: 10, PageDown: 1, PageUp: 10 };
  if (!(event.key in first)) return;
  event.preventDefault();
  rpe.value = first[event.key];
}
// Un clic sul cursore gia' a 5 non genera «input»: lo sceglie comunque.
function onRangePointerUp() {
  if (rpe.value == null && rangeEl.value) rpe.value = Number(rangeEl.value.value);
}

// L'esito sta accanto al pulsante: un toast resterebbe sotto il dialogo, e sul telefono non si vedrebbe.
const copyResult = ref("");
async function copyMessage() {
  copyResult.value = "";
  copyResult.value = (await copyToClipboardFallback(RPE_ATHLETE_MESSAGE)) ? "Copiato" : "Copia non riuscita";
}

function confirm() {
  if (rpe.value != null) emit("confirm", rpe.value);
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    emit("cancel");
    return;
  }
  if (event.key !== "Tab" || !boxEl.value) return;
  const items = boxEl.value.querySelectorAll<HTMLElement>("input, button:not(:disabled)");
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
      <h2 id="done-title" class="done-title">{{ props.heading || `Segnare «${props.title}» come svolta?` }}</h2>
      <!-- La spiegazione sta dietro l'icona Info (ADR 0058): il dialogo chiede solo il valore. -->
      <div class="label-with-info done-label"><label for="done-rpe">Fatica percepita dall'atleta (RPE)</label><InfoToggle :field="props.info" label="Fatica percepita" /></div>
      <p class="rpe-value" :class="{ unset: rpe == null }" aria-hidden="true">
        <template v-if="rpe != null"><strong>{{ rpe }}</strong> {{ rpeLabel(rpe) }}</template>
        <template v-else>Scegli un valore</template>
      </p>
      <p class="rpe-feel" aria-hidden="true">{{ rpe != null ? `«${rpeFeel(rpe)}»` : "" }}</p>
      <input
        id="done-rpe"
        ref="rangeEl"
        class="rpe-range"
        :class="{ unset: rpe == null }"
        type="range"
        min="1"
        max="10"
        step="1"
        :value="rpe ?? 5"
        :aria-valuetext="valueText"
        :aria-describedby="infoId"
        :style="{ '--fill': fill + '%' }"
        @input="onInput"
        @keydown="onRangeKeydown"
        @pointerup="onRangePointerUp"
      />
      <ol class="rpe-ticks" aria-hidden="true">
        <li v-for="n in 10" :key="n" :class="{ on: rpe === n }">{{ n }}</li>
      </ol>
      <p class="rpe-ends" aria-hidden="true"><span>{{ rpeLabel(1) }}</span><span>{{ rpeLabel(10) }}</span></p>
      <div class="rpe-copy">
        <button type="button" class="link-btn" @click="copyMessage"><Copy :size="16" aria-hidden="true" />Copia la spiegazione per l'atleta</button>
        <span role="status">{{ copyResult }}</span>
      </div>
      <div class="confirm-actions">
        <button type="button" class="secondary" @click="emit('cancel')">Annulla</button>
        <button type="button" class="primary" :disabled="rpe == null" @click="confirm">{{ props.confirmLabel }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.done-box { max-width: 440px; }
.done-title { margin: 0 0 var(--sp-4); font-size: var(--fs-md); font-weight: 600; }
.done-label { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); color: var(--text-muted); }
/* Due classi: devono prevalere su «.confirm-box p». */
.done-box .rpe-value { margin: 0 0 var(--sp-2); min-height: 1.75em; font-size: var(--fs-md); color: var(--text); }
.done-box .rpe-value strong { font-size: 1.5em; line-height: 1; font-variant-numeric: tabular-nums; margin-right: var(--sp-1); }
.done-box .rpe-value.unset { color: var(--text-muted); }
/* Due righe sempre riservate: scorrendo il cursore il dialogo non cambia altezza. */
.done-box .rpe-feel { margin: 0 0 var(--sp-2); min-height: 3em; line-height: 1.5; font-size: var(--fs-sm); color: var(--text-muted); }
.rpe-copy { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1) var(--sp-3); margin-bottom: var(--sp-5); font-size: var(--fs-sm); }
.rpe-copy .link-btn { display: inline-flex; align-items: center; gap: var(--sp-1); }
.rpe-copy [role="status"] { color: var(--text-muted); }

.rpe-range {
  --fill: 0%;
  width: 100%;
  height: 32px;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  appearance: none;
  -webkit-appearance: none;
}
.rpe-range:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; border-radius: var(--radius-sm); }
.rpe-range::-webkit-slider-runnable-track {
  height: 6px;
  border-radius: 3px;
  background: linear-gradient(to right, var(--accent) var(--fill), var(--border-control) var(--fill));
}
.rpe-range::-moz-range-track { height: 6px; border-radius: 3px; background: var(--border-control); }
.rpe-range::-moz-range-progress { height: 6px; border-radius: 3px; background: var(--accent); }
.rpe-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 22px;
  height: 22px;
  margin-top: -8px;
  border: 2px solid var(--accent);
  border-radius: 50%;
  background: var(--surface);
}
.rpe-range::-moz-range-thumb { width: 18px; height: 18px; border: 2px solid var(--accent); border-radius: 50%; background: var(--surface); }
/* Senza valore non c'e' il pallino: nessun valore e' preselezionato, nemmeno a vista (ADR 0058). */
.rpe-range.unset::-webkit-slider-thumb { opacity: 0; }
.rpe-range.unset::-moz-range-thumb { opacity: 0; }
.rpe-range.unset::-moz-range-progress { background: transparent; }

/* Numeri allineati ai centri delle posizioni del cursore (meta' pollice di margine ai lati). */
.rpe-ticks {
  display: flex;
  justify-content: space-between;
  margin: var(--sp-1) 0 0;
  padding: 0 4px;
  list-style: none;
  font-size: var(--fs-xs, var(--fs-sm));
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}
.rpe-ticks li { width: 14px; text-align: center; }
.rpe-ticks li.on { color: var(--text); font-weight: 600; }
.done-box .rpe-ends { display: flex; justify-content: space-between; margin: var(--sp-1) 0 var(--sp-3); font-size: var(--fs-sm); color: var(--text-muted); }
.done-box .helper-text { margin: var(--sp-3) 0 var(--sp-5); }
@media (pointer: coarse) { .rpe-range { height: 44px; } }
</style>
