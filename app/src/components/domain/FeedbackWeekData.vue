<script setup lang="ts">
// «Altri dati» del feedback (ADR 0046, 0108), dal contratto calcolato da PCoach (feedback_input): i minuti di ogni sport
// in una tabella, il resto in righe con il nome a sinistra e il valore a destra. Solo fatti: nessun colore dice bene o male.
import { computed } from "vue";
import type { FeedbackInput } from "@shared/feedback/contract.ts";
import type { ZoneBands } from "@shared/workouts/intensity.ts";
import { disciplineLabel, formatSigned } from "../../constants";
import { trendText } from "../../domain/feedbackText";
import { hoursText } from "../../domain/sessionText";
import { intensityText } from "../../domain/weekSummary";

/** `part`: la tabella degli sport, o le righe; in mezzo sta l'aderenza (FeedbackPage.vue). */
const props = withDefaults(defineProps<{ input: FeedbackInput; part: "sports" | "rest"; moods?: string; limits?: string[] }>(), { moods: "", limits: () => [] });

interface Volume { planned_min: number; matched_min: number; extra_min: number; volume_ratio: number | null }
interface Intensity { domains: string; bands?: ZoneBands; planned: number[] | null; observed: number[] | null; basis_min: number; reportable: boolean }
interface Compare { week_mean: number; baseline_mean_28d: number | null; change_pct: number | null; week_days: number }
interface Row { name: string; note?: string; value?: string; more?: string; lines?: string[]; wide?: boolean }

const num = (v: number, digits = 0) => v.toLocaleString("it-IT", { minimumFractionDigits: digits, maximumFractionDigits: digits });

// ---------- Minuti per sport ----------
const sports = computed(() => Object.entries((props.input.metrics?.by_discipline ?? {}) as Record<string, Volume>)
  .filter(([, v]) => v.planned_min > 0 || v.matched_min > 0 || v.extra_min > 0)
  .map(([d, v]) => ({
    d, name: disciplineLabel(d), extra: v.extra_min > 0 ? `più ${hoursText(v.extra_min)} fuori dal piano` : "", done: hoursText(v.matched_min),
    ratio: v.planned_min > 0 && v.volume_ratio !== null ? `${Math.round(v.volume_ratio * 100)}%` : "", planned: v.planned_min > 0 ? hoursText(v.planned_min) : "—"
  })));

// ---------- Righe ----------
const shares = (s: number[] | null) => (s ? intensityText(s) : "—");
const rows = computed<Row[]>(() => {
  const out: Row[] = [];
  const t = props.input.metrics?.trend, e = t?.endurance_minutes, said = trendText(t);
  if (t && e && said) out.push({ name: "Rispetto alla settimana prima", note: said.reason, value: said.change ?? "non si confronta", more: [`${hoursText(e.current)} contro ${hoursText(e.previous)}`, said.expected].filter(Boolean).join(", "), wide: true });
  const load = props.input.metrics?.load_status;
  if (load) out.push({ name: "Fitness", value: `${load.ctl_start !== null ? `da ${num(load.ctl_start, 1)} a ` : ""}${num(load.ctl_end, 1)}` });
  if (load && load.atl_end !== null) out.push({ name: "Fatica", value: num(load.atl_end, 1) });
  const rpe = props.input.response?.rpe;
  if (rpe?.of) out.push({ name: "RPE messo", value: `${rpe.rated} attività su ${rpe.of}`, more: rpe.mean !== null ? `medio ${num(rpe.mean, 1)}` : "" });
  for (const [d, v] of Object.entries((props.input.metrics?.intensity ?? {}) as Record<string, Intensity>)) {
    if (v.planned || v.observed) out.push({ name: `Intensità, ${disciplineLabel(d).toLowerCase()}`, note: v.reportable ? "" : `svolta su ${v.basis_min} minuti: troppo pochi per un confronto`, lines: [`prevista: ${shares(v.planned)}`, `svolta: ${shares(v.observed)}`] });
  }
  const w = props.input.response?.wellness;
  if (w) {
    const body = (name: string, c: Compare | null, unit: string, digits = 0) => out.push({
      name, note: c?.baseline_mean_28d != null ? `media di 28 giorni ${num(c.baseline_mean_28d, digits)} ${unit}` : "",
      value: c ? `${num(c.week_mean, digits)} ${unit}` : "nessun dato", more: c?.change_pct != null ? `${formatSigned(c.change_pct)}%` : ""
    });
    body("Sonno", w.sleep_hours as Compare | null, "h", 1);
    body("HRV", w.hrv as Compare | null, "ms");
    body("Frequenza a riposo", w.resting_hr as Compare | null, "bpm");
  }
  if (props.moods) out.push({ name: "Come stava", value: props.moods });
  if (props.limits.length) out.push({ name: "Limiti dei dati", lines: props.limits });
  return out;
});
</script>

<template>
  <table v-if="part === 'sports' && sports.length" class="nx-data-table">
    <caption class="visually-hidden">Minuti per sport</caption>
    <thead><tr><th scope="col">Sport</th><th scope="col">Svolti</th><th scope="col">Previsti</th></tr></thead>
    <tbody>
      <tr v-for="s in sports" :key="s.d">
        <th scope="row">{{ s.name }}<small v-if="s.extra">{{ s.extra }}</small></th>
        <td>{{ s.done }}<small v-if="s.ratio">{{ s.ratio }}</small></td>
        <td>{{ s.planned }}</td>
      </tr>
    </tbody>
  </table>
  <dl v-if="part === 'rest'" class="nx-data-rows">
    <div v-for="r in rows" :key="r.name" :class="{ wide: r.wide || r.lines }">
      <dt>{{ r.name }}<small v-if="r.note">{{ r.note }}</small></dt>
      <dd :class="{ plain: r.lines }"><template v-if="r.lines"><span v-for="l in r.lines" :key="l">{{ l }}</span></template><template v-else>{{ r.value }}<small v-if="r.more">{{ r.more }}</small></template></dd>
    </div>
  </dl>
</template>
