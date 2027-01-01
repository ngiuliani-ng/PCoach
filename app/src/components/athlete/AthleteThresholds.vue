<script setup lang="ts">
// «Le tue soglie» (ADR 0104), da leggere: una riga per sport, e aprendola le zone con i watt, i passi e i battiti delle sedute.
import { computed } from "vue";
import { measuresOf } from "@shared/workouts/measures.ts";
import type { TargetMetric } from "@shared/workouts/structure.ts";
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
    const scale = scales[sport], beats = sport === "swimming" ? undefined : scales[`${sport}_hr`];
    const zonesIn = (metric: TargetMetric, n: number) => Array.from({ length: n + 1 }, (_, i) => ({ n: i + 1, range: (targetRange({ zone: i + 1 } as never, sport, metric, scales) ?? "").replace(/ ?(W|\/km|\/100 m|battiti)$/, "") }));
    const value = entryOf(view.thresholds[sport]?.thresholds_log, MAIN_THRESHOLD[sport], view.today)?.[MAIN_THRESHOLD[sport]];
    const main = scale && { name: THRESHOLD_NAME[sport], value: `${value} ${UNIT[sport]}`, unit: UNIT[sport], since: scale.since, zones: zonesIn(sport === "cycling" ? "power" : "pace", scale.bounds.length) };
    // I battiti solo a chi li segue: se una seduta e' a frequenza, o se non c'e' altro.
    const hr = beats && sport !== "swimming" && (!scale || measuresOf(view.thresholds)[sport] === "hr" || view.sessions.some((s) => s.discipline === sport && s.primary_target === "hr"))
      ? { name: "FC di soglia", value: `${beats.threshold} battiti`, unit: "", since: beats.since, zones: zonesIn("hr", beats.bounds.length) } : null;
    const groups = [main, hr].filter((g) => !!g);
    return groups.length ? [{ sport, groups }] : [];
  });
});
</script>

<template>
  <div v-if="rows.length" class="nx-folds">
    <details v-for="r in rows" :key="r.sport" class="nx-fold">
      <summary>{{ disciplineLabel(r.sport) }}<small>{{ r.groups.map((g) => g.value).join(", ") }}</small></summary>
      <div>
        <template v-for="g in r.groups" :key="g.name">
          <p class="nx-gray">{{ [r.groups.length > 1 ? `${g.name} ${g.value}` : g.name, g.since && `dal ${formatDate(g.since)}`].filter(Boolean).join(", ") }}</p>
          <ol class="nx-own-zones"><li v-for="z in g.zones" :key="z.n"><i :style="{ background: zoneColor(z.n) }" aria-hidden="true"></i><span>{{ z.n }} <small>{{ ZONE_WORDS[z.n - 1] }}</small></span><b>{{ z.range }} <small v-if="g.unit">{{ g.unit }}</small></b></li></ol>
        </template>
      </div>
    </details>
  </div>
  <p v-else class="nx-gray">Il coach non le ha ancora scritte.</p>
</template>
