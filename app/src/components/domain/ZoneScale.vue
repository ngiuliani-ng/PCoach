<script setup lang="ts">
// Le zone disegnate come nelle sedute (ADR 0095): piu' alta e' piu' intensa. Sotto, dove finisce ogni zona, in watt, in
// passo o in percentuale: lo scrive `write`. Con `bands` si vede anche quali zone contano come intensita' bassa, media e alta.
import { computed } from "vue";
import { domainsText, type ZoneBands } from "@shared/workouts/intensity.ts";
import { zoneColor } from "../../domain/zoneTargets";

const props = defineProps<{ bounds: number[]; write: (pct: number) => string; note?: string | null; bands?: ZoneBands | null }>();
const zones = computed(() => [...props.bounds.map((b, i) => ({ n: i + 1, to: props.write(b) })), { n: props.bounds.length + 1, to: "" }]);
const spans = computed(() => {
  const b = props.bands;
  return b ? [["bassa", b.low_max], ["media", b.moderate_max - b.low_max], ["alta", b.zones - b.moderate_max]].filter(([, n]) => Number(n) > 0) as [string, number][] : [];
});
</script>

<template>
  <div class="nx-zone-scale">
    <ol :style="{ '--n': zones.length }">
      <li v-for="z in zones" :key="z.n"><span class="visually-hidden">Z{{ z.n }} {{ z.to ? `fino a ${z.to}` : "oltre" }}</span>
        <b aria-hidden="true">Z{{ z.n }}</b><i :style="{ height: `${14 + z.n * 12}px`, background: zoneColor(z.n) }" aria-hidden="true"></i><small aria-hidden="true">{{ z.to || " " }}</small></li>
    </ol>
    <template v-if="bands">
      <p class="visually-hidden">Intensità: {{ domainsText(bands) }}</p>
      <ol class="nx-bands" :style="{ '--n': zones.length }" aria-hidden="true"><li v-for="[text, n] in spans" :key="text" :style="{ gridColumn: `span ${n}` }">{{ text }}</li></ol>
    </template>
    <p v-if="note">{{ note }}</p>
  </div>
</template>
