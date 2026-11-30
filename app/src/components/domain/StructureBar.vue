<script setup lang="ts">
// Struttura di una seduta come barre per zona (l'elemento visivamente forte della pagina,
// ADR 0016): larghezza proporzionale alla durata, colore e altezza dalla zona (ADR 0048: l'altezza e'
// la codifica che non dipende dal colore). Il testo equivalente e' nell'aria-label e, nel pannello,
// nell'elenco degli step; nella variante "mini" la barra e' piatta e decorativa, e lunga quanto la
// durata rispetto alla seduta piu' lunga della lista (`scale`, ADR 0055).
// Con `interactive` (ADR 0049) ogni segmento ha un tooltip e la barra segnala quale step e' sotto il
// puntatore (`hover`); `highlight` evidenzia i segmenti di uno step, anche di tutte le ripetizioni.
import { computed, ref } from "vue";
import type { Discipline, WorkoutStep, WorkoutStructure } from "@shared/workouts/structure.ts";
import { flattenSteps, peakZone, stepSeconds } from "@shared/workouts/structure.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { zoneColor } from "../../domain/zoneTargets";
import { formatMinutes } from "../../domain/workoutState";

const props = defineProps<{
  discipline: Discipline;
  structure: WorkoutStructure | null;
  pace?: PaceContext | null;
  variant?: "mini" | "full";
  /** Solo "mini": lunghezza in rapporto al riferimento della lista, da 0 a 1 (ADR 0055). */
  scale?: number;
  interactive?: boolean;
  /** Chiave dello step da evidenziare: indice del blocco, o «blocco.step» dentro una ripetuta. */
  highlight?: string | null;
  /** Righe del tooltip di uno step: la prima e' il valore, in evidenza. */
  describe?: (step: WorkoutStep) => string[];
}>();
const emit = defineEmits<{ (e: "hover", key: string | null): void }>();

interface Segment { key: string; step: WorkoutStep; seconds: number; grow: number; left: number; color: string; height: number }

// Segmenti in ordine, con la chiave dello step da cui vengono: le ripetizioni di uno step condividono la chiave.
const segments = computed<Segment[]>(() => {
  const out: Omit<Segment, "grow" | "left">[] = [];
  const add = (key: string, step: WorkoutStep) => {
    const zone = peakZone(step.target);
    // Altezza dalla zona, fino al 100% per Z7; senza zona la piu' bassa.
    out.push({ key, step, seconds: stepSeconds(step, props.discipline, props.pace), color: zoneColor(zone), height: zone ? 20 + (zone / 7) * 80 : 16 });
  };
  (props.structure?.steps ?? []).forEach((block, i) => {
    if (block.kind === "step") add(String(i), block);
    else for (let r = 0; r < block.count; r++) block.steps.forEach((s, j) => add(`${i}.${j}`, s));
  });
  const total = out.reduce((t, s) => t + s.seconds, 0) || 1;
  let acc = 0;
  return out.map((s) => {
    const seg = { ...s, grow: (s.seconds / total) * 100, left: (acc / total) * 100 };
    acc += s.seconds;
    return seg;
  });
});
const totalSeconds = computed(() => segments.value.reduce((t, s) => t + s.seconds, 0));
const label = computed(() => `Struttura: ${flattenSteps(props.structure).length} step, ${formatMinutes(totalSeconds.value)}`);

// Asse minimo: inizio, fine e le tacche «tonde» in mezzo, lontane dagli estremi.
function tickText(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m / 60} h`;
}
const ticks = computed(() => {
  const total = totalSeconds.value;
  if (!total) return [];
  const minutes = total / 60;
  const step = [5, 10, 15, 30, 60].find((s) => minutes / s <= 4) ?? 120;
  const inner: { at: number; text: string }[] = [];
  for (let m = step; m < minutes; m += step) {
    const at = ((m * 60) / total) * 100;
    if (at > 12 && at < 88) inner.push({ at, text: tickText(m * 60) });
  }
  return [{ at: 0, text: "0" }, ...inner, { at: 100, text: tickText(total) }];
});

// Tooltip: il segmento sotto il puntatore (mouse o tocco).
const active = ref<number | null>(null);
const activeSeg = computed(() => (active.value === null ? null : segments.value[active.value] ?? null));
const shownKey = computed(() => activeSeg.value?.key ?? props.highlight ?? null);
function onPointer(event: PointerEvent) {
  if (!props.interactive) return;
  const el = (event.target as HTMLElement).closest<HTMLElement>("[data-seg]");
  const i = el ? Number(el.dataset.seg) : null;
  if (i === active.value) return;
  active.value = i;
  emit("hover", i === null ? null : segments.value[i].key);
}
function onLeave() {
  if (!props.interactive) return;
  active.value = null;
  emit("hover", null);
}
const tipLines = computed(() => (activeSeg.value && props.describe ? props.describe(activeSeg.value.step) : []));
const tipLeft = computed(() => (activeSeg.value ? Math.min(85, Math.max(15, activeSeg.value.left + activeSeg.value.grow / 2)) : 0));
</script>

<template>
  <div v-if="variant === 'mini'" class="structure-mini" aria-hidden="true" :style="{ '--mini-scale': Math.min(1, Math.max(0, scale ?? 1)) }">
    <span v-for="(s, i) in segments" :key="i" :style="{ flexGrow: s.grow, background: s.color }"></span>
  </div>
  <div v-else-if="segments.length" class="structure-chart">
    <div class="structure-bar" :class="{ 'has-focus': interactive && shownKey !== null }" role="img" :aria-label="label"
      @pointermove="onPointer" @pointerdown="onPointer" @pointerleave="onLeave">
      <span v-for="(s, i) in segments" :key="i" class="structure-col" :class="{ on: shownKey === s.key }" :data-seg="i" :style="{ flexGrow: s.grow }">
        <span class="structure-seg" :style="{ background: s.color, height: s.height + '%' }"></span>
      </span>
    </div>
    <div v-if="tipLines.length" class="structure-tip" aria-hidden="true" :style="{ left: tipLeft + '%' }">
      <strong>{{ tipLines[0] }}</strong>
      <span v-for="(line, i) in tipLines.slice(1)" :key="i">{{ line }}</span>
    </div>
    <div class="structure-axis" aria-hidden="true">
      <span v-for="t in ticks" :key="t.at" :style="{ left: t.at + '%' }" :class="{ start: t.at === 0, end: t.at === 100 }">{{ t.text }}</span>
    </div>
  </div>
</template>

<style scoped>
.structure-mini {
  display: flex;
  height: 8px;
  /* La barra intera (420px o la colonna, se piu' stretta) e' la seduta piu' lunga della lista. */
  width: calc(min(420px, 100%) * var(--mini-scale, 1));
  margin-top: var(--sp-2);
  border-radius: 3px;
  overflow: hidden;
  background: var(--surface-2);
}
.structure-mini span { min-width: 3px; }
/* 2px nel colore della superficie fra zone vicine (ADR 0048): si distinguono anche a 8px. */
.structure-mini span + span { border-left: 2px solid var(--surface); }
.structure-chart { position: relative; }
.structure-bar {
  display: flex;
  align-items: stretch;
  gap: 2px;
  height: 72px;
  padding: var(--sp-2) var(--sp-2) 0;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  touch-action: pan-y;
}
/* Colonna alta quanto la barra: tutta l'altezza e' area del puntatore, non solo il segmento colorato. */
.structure-col { display: flex; align-items: flex-end; min-width: 3px; }
.structure-seg { width: 100%; border-radius: 3px 3px 0 0; transition: opacity 0.12s; }
.structure-bar.has-focus .structure-col:not(.on) .structure-seg { opacity: 0.35; }
.structure-tip {
  position: absolute;
  bottom: calc(100% - var(--sp-2));
  transform: translateX(-50%);
  z-index: 2;
  display: flex;
  flex-direction: column;
  padding: var(--sp-1) var(--sp-2);
  font-size: var(--fs-xs);
  color: var(--text-muted);
  white-space: nowrap;
  pointer-events: none;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
}
.structure-tip strong { color: var(--text); font-size: var(--fs-sm); }
.structure-axis { position: relative; height: 18px; margin: 2px var(--sp-2) 0; font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
.structure-axis span { position: absolute; top: 0; transform: translateX(-50%); white-space: nowrap; }
.structure-axis .start { transform: none; }
.structure-axis .end { transform: translateX(-100%); }
@media (prefers-reduced-motion: reduce) { .structure-seg { transition: none; } }
</style>
