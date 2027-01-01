<script setup lang="ts">
// Le zone disegnate come nelle sedute (ADR 0095): piu' alta e' piu' intensa. Sotto, dove finisce ogni zona, in watt, in
// passo o in percentuale: lo scrive `write`.
import { computed } from "vue";
import { zoneColor } from "../../domain/zoneTargets";

const props = defineProps<{ bounds: number[]; write: (pct: number) => string; note?: string | null }>();
const zones = computed(() => [...props.bounds.map((b, i) => ({ n: i + 1, to: props.write(b) })), { n: props.bounds.length + 1, to: "" }]);
</script>

<template>
  <div class="nx-scale">
    <ol :style="{ '--n': zones.length }">
      <li v-for="z in zones" :key="z.n"><span class="visually-hidden">Z{{ z.n }} {{ z.to ? `fino a ${z.to}` : "oltre" }}</span>
        <b aria-hidden="true">Z{{ z.n }}</b><i :style="{ height: `${14 + z.n * 12}px`, background: zoneColor(z.n) }" aria-hidden="true"></i><small aria-hidden="true">{{ z.to || " " }}</small></li>
    </ol>
    <p v-if="note">{{ note }}</p>
  </div>
</template>
