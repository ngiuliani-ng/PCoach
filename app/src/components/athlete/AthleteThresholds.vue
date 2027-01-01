<script setup lang="ts">
// «Le tue soglie» (ADR 0104), da leggere: una riga per sport, e aprendola le zone con i watt e i passi delle sedute.
import { computed } from "vue";
import { entryOf } from "@shared/workouts/thresholds.ts";
import { disciplineLabel, formatDate } from "../../constants";
import { ZONE_WORDS } from "../../domain/ownSession";
import { MAIN_THRESHOLD } from "../../domain/profileErrors";
import { THRESHOLD_NAME } from "../../domain/profileView";
import { targetRange, zoneColor } from "../../domain/zoneTargets";
import { useOwnStore } from "../../stores/own";

const own = useOwnStore();
const UNIT = { swimming: "ai 100 m", cycling: "W", running: "al km" } as const;
const rows = computed(() => {
  const view = own.view!, scales = own.scalesAt(view.today);
  return (["swimming", "cycling", "running"] as const).flatMap((sport) => {
    const scale = scales[sport];
    if (!scale) return [];
    const metric = sport === "cycling" ? "power" : "pace";
    const value = entryOf(view.thresholds[sport]?.thresholds_log, MAIN_THRESHOLD[sport], view.today)?.[MAIN_THRESHOLD[sport]];
    const zones = Array.from({ length: scale.bounds.length + 1 }, (_, i) => ({ n: i + 1, range: (targetRange({ zone: i + 1 } as never, sport, metric, scales) ?? "").replace(/ ?(W|\/km|\/100 m)$/, "") }));
    return [{ sport, name: THRESHOLD_NAME[sport], value: `${value} ${UNIT[sport]}`, unit: UNIT[sport], since: scale.since, zones }];
  });
});
</script>

<template>
  <div v-if="rows.length" class="nx-folds">
    <details v-for="r in rows" :key="r.sport" class="nx-fold">
      <summary>{{ disciplineLabel(r.sport) }}<small>{{ r.value }}</small></summary>
      <div>
        <p class="nx-gray">{{ r.name }}<template v-if="r.since">, dal {{ formatDate(r.since) }}</template></p>
        <ol class="nx-own-zones"><li v-for="z in r.zones" :key="z.n"><i :style="{ background: zoneColor(z.n) }" aria-hidden="true"></i><span>{{ z.n }} <small>{{ ZONE_WORDS[z.n - 1] }}</small></span><b>{{ z.range }} <small>{{ r.unit }}</small></b></li></ol>
      </div>
    </details>
  </div>
  <p v-else class="nx-gray">Il coach non le ha ancora scritte.</p>
</template>
