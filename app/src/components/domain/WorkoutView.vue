<script setup lang="ts">
// Seduta in sola lettura (ADR 0047, 0049): è come si apre il pannello. Obiettivo, le cifre della seduta
// (durata, distanza, intensità alta), la struttura con la barra delle zone collegata all'elenco degli
// step (zona e, se la scheda ha la soglia, watt o passo), il tempo per zona, l'esecuzione (slot del
// pannello) e le note per l'atleta. Data e disciplina sono nell'intestazione del pannello.
import { computed, ref } from "vue";
import type { WorkoutBlock, WorkoutContent, WorkoutStep } from "@shared/workouts/structure.ts";
import { blockSeconds, hasZoneRange, stepSeconds, timeByZone, workoutDistance, workoutTotals, zoneLabel } from "@shared/workouts/structure.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { firstHighZone, type ZoneBands } from "@shared/workouts/intensity.ts";
import { formatDate } from "../../constants";
import { ROLE_LABELS, TARGET_LABELS, formatMeters, formatMinutes } from "../../domain/workoutState";
import { missingScaleNote, scaleFor, targetRange, thresholdLabel, zoneColor, type ZoneScales } from "../../domain/zoneTargets";
import StructureBar from "./StructureBar.vue";

const props = defineProps<{
  content: WorkoutContent;
  pace?: PaceContext | null;
  scales?: ZoneScales | null;
  /** Domini di intensità del sistema di zone dell'atleta (Impostazioni), per «Intensità alta». */
  bands?: ZoneBands | null;
}>();

const strength = computed(() => props.content.discipline === "strength");
const blocks = computed(() => props.content.structure?.steps ?? []);
const totals = computed(() => workoutTotals(props.content, props.pace));
const metric = computed(() => props.content.primary_target);
// Soglia usata, con la data della rilevazione: quella valida nel giorno della seduta (ADR 0047).
const basis = computed(() => {
  const label = thresholdLabel(props.content.discipline, metric.value, props.scales);
  const since = scaleFor(props.content.discipline, metric.value, props.scales)?.since;
  return label && since ? `${label}, rilevazione del ${formatDate(since)}` : label;
});
const note = computed(() => missingScaleNote(props.content.discipline, metric.value, props.scales));

// ---------- Cifre (ADR 0051): etichetta, valore e una riga che dice da dove viene il numero ----------
const zoneTimes = computed(() => timeByZone(props.content, props.pace));
const durationText = computed(() => {
  if (strength.value) return props.content.duration_min ? formatMinutes(props.content.duration_min * 60) : "Non indicata";
  return formatMinutes(totals.value.seconds);
});
// La parte di durata stimata dagli step a distanza, e con quale passo.
const durationDetail = computed(() => {
  const t = totals.value;
  if (strength.value || !t.distanceSeconds) return null;
  const how = t.paceFromThreshold ? "" : " con un passo medio";
  return t.allDistance ? `stimata dal passo delle zone${how}` : `${formatMinutes(t.distanceSeconds)} stimati dai ${formatMeters(t.meters)}${how}`;
});
// Distanza totale: esatta, stimata dal passo delle zone (corsa e nuoto con la soglia) o assente.
const distance = computed(() => (strength.value ? null : workoutDistance(props.content, props.pace)));
const high = computed(() => {
  const b = props.bands;
  const first = b ? firstHighZone(b) : null;
  if (strength.value || !b || first === null || !blocks.value.length) return null;
  const seconds = zoneTimes.value.filter((z) => z.zone !== null && z.zone >= first).reduce((t, z) => t + z.seconds, 0);
  const share = totals.value.seconds ? Math.round((seconds / totals.value.seconds) * 100) : 0;
  return { value: formatMinutes(seconds), detail: `Z${first} e oltre, ${share}%` };
});
const splitRanges = computed(() => hasZoneRange(props.content.structure));

// ---------- Tempo per zona: una riga per zona presente, dalla più bassa ----------
const zoneRows = computed(() => {
  const total = zoneTimes.value.reduce((t, z) => t + z.seconds, 0) || 1;
  return zoneTimes.value.map((z) => ({
    key: z.zone ?? "none",
    name: z.zone ? `Z${z.zone}` : "Senza zona",
    color: zoneColor(z.zone),
    minutes: formatMinutes(z.seconds),
    share: Math.round((z.seconds / total) * 100),
    width: (z.seconds / total) * 100
  }));
});

// ---------- Step ----------
function duration(step: WorkoutStep): string {
  if (step.duration.type === "distance") return formatMeters(step.duration.meters);
  const s = step.duration.seconds;
  if (s % 60 === 0) return formatMinutes(s);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}
/** Tempo stimato di uno step a distanza: «circa 9 min». */
function estimate(step: WorkoutStep): string | null {
  if (step.duration.type !== "distance") return null;
  return `circa ${formatMinutes(stepSeconds(step, props.content.discipline, props.pace))}`;
}
const absolute = (step: WorkoutStep) => targetRange(step.target, props.content.discipline, metric.value, props.scales);
const zoneText = (step: WorkoutStep) => zoneLabel(step.target) || "Senza zona";
function isRepeat(b: WorkoutBlock): b is Extract<WorkoutBlock, { kind: "repeat" }> {
  return b.kind === "repeat";
}
const repeatTitle = (b: Extract<WorkoutBlock, { kind: "repeat" }>) => (b.label ? `${b.count} × ${b.label}` : `${b.count} ×`);
const repeatTotal = (b: WorkoutBlock) => `${formatMinutes(blockSeconds(b, props.content.discipline, props.pace))} in tutto`;

// Barra ed elenco si evidenziano a vicenda: la chiave è l'indice del blocco, o «blocco.step» in una ripetuta.
const hoverKey = ref<string | null>(null);
function describe(step: WorkoutStep): string[] {
  const abs = absolute(step);
  return [duration(step), [ROLE_LABELS[step.role], zoneText(step), abs].filter(Boolean).join(", ")];
}
</script>

<template>
  <div class="wv">
    <p v-if="content.objective" class="wv-objective">{{ content.objective }}</p>

    <dl class="wv-figures">
      <div>
        <dt>Durata</dt>
        <dd>{{ durationText }}</dd>
        <dd v-if="durationDetail" class="wv-figure-detail">{{ durationDetail }}</dd>
      </div>
      <div v-if="distance">
        <dt>Distanza</dt>
        <dd>{{ distance.estimated ? "circa " : "" }}{{ formatMeters(distance.meters) }}</dd>
        <dd v-if="distance.estimated" class="wv-figure-detail">stimata dal passo delle zone</dd>
      </div>
      <div v-if="high">
        <dt>Intensità alta</dt>
        <dd>{{ high.value }}</dd>
        <dd class="wv-figure-detail">{{ high.detail }}</dd>
      </div>
    </dl>

    <section v-if="!strength" class="drawer-section">
      <h2>Struttura</h2>
      <p v-if="!blocks.length" class="helper-text">Nessuno step.</p>
      <template v-else>
        <StructureBar :discipline="content.discipline" :structure="content.structure" :pace="pace" interactive
          :highlight="hoverKey" :describe="describe" @hover="hoverKey = $event" />
        <p v-if="TARGET_LABELS[metric]" class="wv-basis">
          Target in {{ TARGET_LABELS[metric].toLowerCase() }}<template v-if="basis">: {{ basis }}</template><template v-else-if="note">. {{ note }}</template>
        </p>
        <ol class="wv-list unit">
          <li v-for="(block, i) in blocks" :key="i">
            <div v-if="isRepeat(block)" class="wv-repeat">
              <p class="wv-repeat-head">
                <strong>{{ repeatTitle(block) }}</strong>
                <span class="wv-muted">{{ repeatTotal(block) }}</span>
              </p>
              <ol class="wv-sublist">
                <li v-for="(step, j) in block.steps" :key="j" class="wv-step" :class="{ on: hoverKey === `${i}.${j}` }"
                  @pointerenter="hoverKey = `${i}.${j}`" @pointerleave="hoverKey = null">
                  <span class="wv-stripe" :style="{ background: zoneColor(step.target) }" aria-hidden="true"></span>
                  <span class="wv-dur">{{ duration(step) }}<span v-if="estimate(step)" class="wv-muted">{{ estimate(step) }}</span></span>
                  <span class="wv-what">
                    <span class="wv-role">{{ ROLE_LABELS[step.role] }}</span>
                    <span v-if="step.cue" class="wv-muted">{{ step.cue }}</span>
                  </span>
                  <span class="wv-target">
                    <span class="wv-zone">{{ zoneText(step) }}</span>
                    <span v-if="absolute(step)" class="wv-muted">{{ absolute(step) }}</span>
                  </span>
                </li>
              </ol>
            </div>
            <div v-else class="wv-step" :class="{ on: hoverKey === String(i) }" @pointerenter="hoverKey = String(i)" @pointerleave="hoverKey = null">
              <span class="wv-stripe" :style="{ background: zoneColor(block.target) }" aria-hidden="true"></span>
              <span class="wv-dur">{{ duration(block) }}<span v-if="estimate(block)" class="wv-muted">{{ estimate(block) }}</span></span>
              <span class="wv-what">
                <span class="wv-role">{{ ROLE_LABELS[block.role] }}</span>
                <span v-if="block.cue" class="wv-muted">{{ block.cue }}</span>
              </span>
              <span class="wv-target">
                <span class="wv-zone">{{ zoneText(block) }}</span>
                <span v-if="absolute(block)" class="wv-muted">{{ absolute(block) }}</span>
              </span>
            </div>
          </li>
        </ol>
      </template>
    </section>

    <section v-if="zoneRows.length > 1" class="drawer-section">
      <h2>Tempo per zona</h2>
      <ul class="wv-zones">
        <li v-for="z in zoneRows" :key="z.key">
          <span class="wv-zone-name">{{ z.name }}</span>
          <span class="wv-zone-track" aria-hidden="true"><span :style="{ width: z.width + '%', background: z.color }"></span></span>
          <span class="wv-zone-value">{{ z.minutes }}</span>
          <span class="wv-zone-share">{{ z.share }}%</span>
        </li>
      </ul>
      <p v-if="splitRanges" class="wv-basis">Uno step con un intervallo di zone conta in parti uguali in ciascuna, come nel feedback.</p>
    </section>

    <slot name="execution" />

    <section class="drawer-section">
      <h2>{{ strength ? "Esercizi e istruzioni per l'atleta" : "Note per l'atleta" }}</h2>
      <p v-if="content.notes_for_athlete" class="wv-notes">{{ content.notes_for_athlete }}</p>
      <p v-else class="helper-text">Nessuna nota.</p>
    </section>
  </div>
</template>

<style scoped>
.wv { display: flex; flex-direction: column; gap: var(--sp-4); }
.wv-objective { margin: 0; max-width: 70ch; }
.wv-muted { display: block; font-size: var(--fs-sm); font-weight: 400; color: var(--text-muted); }

/* Cifre della seduta: testo sulla pagina, senza riquadri; valori a cifre proporzionali. */
.wv-figures { display: flex; flex-wrap: wrap; gap: var(--sp-3) var(--sp-6); margin: 0; }
.wv-figures dt { font-size: var(--fs-xs); color: var(--text-muted); }
.wv-figures div { max-width: 22ch; }
.wv-figures dd { margin: 0; font-size: var(--fs-xl); font-weight: 600; line-height: 1.2; font-variant-numeric: proportional-nums; }
/* Da dove viene il numero: sempre presente quando il valore e' stimato (ADR 0051). */
.wv-figures dd.wv-figure-detail { margin-top: 2px; font-size: var(--fs-xs); font-weight: 400; line-height: 1.35; color: var(--text-muted); }

.wv-basis { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }

/* Elenco degli step: una sola unità, righe separate da filetti; le ripetute sono un gruppo rientrato. */
.wv-list, .wv-sublist { list-style: none; margin: 0; padding: 0; }
.wv-list > li + li { border-top: 1px solid var(--border); }
.wv-step {
  display: grid;
  grid-template-columns: 4px 76px minmax(0, 1fr) auto;
  gap: var(--sp-3);
  align-items: start;
  padding: var(--sp-2) var(--sp-3) var(--sp-2) var(--sp-2);
}
.wv-step.on { background: var(--surface-2); }
.wv-list > li:first-child > .wv-step { border-radius: var(--radius-md) var(--radius-md) 0 0; }
.wv-list > li:last-child > .wv-step { border-radius: 0 0 var(--radius-md) var(--radius-md); }
.wv-stripe { align-self: stretch; border-radius: 2px; }
.wv-dur { font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.wv-what { min-width: 0; }
.wv-role { font-weight: 600; }
.wv-target { text-align: right; }
.wv-zone { font-weight: 600; font-variant-numeric: tabular-nums; }
.wv-target .wv-muted { font-variant-numeric: tabular-nums; white-space: nowrap; }
.wv-repeat { padding: var(--sp-2) 0 var(--sp-1); }
.wv-repeat-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-2); margin: 0 var(--sp-3) var(--sp-1); }
.wv-repeat-head .wv-muted { display: inline; }
.wv-sublist { margin-left: var(--sp-3); border-left: 2px solid var(--border); }
.wv-sublist .wv-step { padding-left: var(--sp-3); }

/* Tempo per zona: un elenco a barre, nome e valori scritti sulla riga. */
.wv-zones { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); font-size: var(--fs-sm); }
.wv-zones li { display: grid; grid-template-columns: 76px minmax(80px, 1fr) 76px 40px; gap: var(--sp-3); align-items: center; }
.wv-zone-name { font-weight: 600; }
.wv-zone-track { height: 8px; border-radius: 4px; background: var(--surface-2); overflow: hidden; }
.wv-zone-track span { display: block; height: 100%; border-radius: 4px; }
.wv-zone-value, .wv-zone-share { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.wv-zone-share { color: var(--text-muted); }

.wv-notes { margin: 0; max-width: 70ch; white-space: pre-line; }

@media (max-width: 480px) {
  .wv-step { grid-template-columns: 4px 72px minmax(0, 1fr); row-gap: var(--sp-1); }
  .wv-target { grid-column: 3; text-align: left; }
  .wv-target .wv-muted { display: inline; margin-left: var(--sp-2); }
}
</style>
