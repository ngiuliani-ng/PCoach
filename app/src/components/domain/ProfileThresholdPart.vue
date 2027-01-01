<script setup lang="ts">
// Scheda, una soglia (ADR 0095): quanto vale oggi, le differenze con Intervals.icu, le zone che ne vengono e le rilevazioni
// di prima. Le vecchie danno watt e passi delle sedute passate: si correggono solo se lo si chiede.
import { computed, nextTick, ref, toRaw, watch } from "vue";
import { Plus } from "lucide-vue-next";
import { parsePace, formatPace } from "@shared/workouts/thresholds.ts";
import { zoneCountOf } from "@shared/workouts/zones.ts";
import { BIKE_THRESHOLD_FIELDS, formatDate, RUN_THRESHOLD_FIELDS, SOURCE_OPTIONS, SWIM_THRESHOLD_FIELDS } from "../../constants";
import type { Anomaly } from "../../composables/useAthleteAnomalies";
import { useToday } from "../../composables/useToday";
import { MAIN_THRESHOLD, type ThresholdSport } from "../../domain/profileErrors";
import { logOf, sportsWithThreshold, THRESHOLD_EXAMPLE, THRESHOLD_NAME, THRESHOLD_SPORTS, THRESHOLD_UNIT, thresholdCell, type Entry } from "../../domain/profileView";
import { useAthletesStore } from "../../stores/athletes";
import { useSettingsStore } from "../../stores/settings";
import FormField from "../ui/FormField.vue";
import InfoTip from "../ui/InfoTip.vue";
import ZoneScale from "./ZoneScale.vue";

const props = defineProps<{ sport: ThresholdSport; errors: Record<string, string>; anomalies: Anomaly[]; busy: boolean }>();
const emit = defineEmits<{ open: [part: string] }>();
const athletes = useAthletesStore();
const settings = useSettingsStore();
const today = useToday();
const root = ref<HTMLElement | null>(null);
const FIELDS = { running: RUN_THRESHOLD_FIELDS, cycling: BIKE_THRESHOLD_FIELDS, swimming: SWIM_THRESHOLD_FIELDS };
const key = computed(() => MAIN_THRESHOLD[props.sport]);
const profile = computed(() => athletes.currentProfile!);
const rows = computed(() => logOf(profile.value, props.sport));
const shown = computed(() => rows.value.map((row, index) => ({ row, index })).reverse());
const cell = computed(() => thresholdCell(profile.value, props.sport, today.value));
const origins = computed(() => FIELDS[props.sport].find((f) => f.key === "test_type")?.options);

/** Le rilevazioni aperte per scriverle: una nuova, una da correggere, quella con un errore. */
const editing = ref(new Set<Entry>());
const isOpen = (row: Entry) => editing.value.has(toRaw(row));
const hasMore = (row: Entry) => !!row.note || !!row.test_type || row.source === "intervals_icu_sync";
/** «Altri dati» aperti: all'inizio se c'e' qualcosa, poi solo come vuole chi scrive. Seguendo i valori si chiuderebbero svuotandone uno. */
const more = ref(new Set<Entry>());
const setMore = (row: Entry, on: boolean) => { const next = new Set(more.value); if (on) next.add(toRaw(row)); else next.delete(toRaw(row)); more.value = next; };
const edit = (row: Entry) => { if (!isOpen(row)) setMore(row, hasMore(row)); editing.value = new Set([...editing.value, toRaw(row)]); };
watch(() => athletes.baselineSnapshot, () => { editing.value = new Set(); });
watch(() => props.errors, (e) => rows.value.forEach((r, i) => { if (Object.keys(e).some((p) => p.startsWith(`thresholds.${props.sport}.${i}.`))) edit(r); }), { immediate: true });
const focusValue = (i: number) => void nextTick(() => root.value?.querySelector<HTMLElement>(`[data-path="thresholds.${props.sport}.${i}.${key.value}"]`)?.focus());
function correct(row: Entry, i: number) { edit(row); focusValue(i); }
function add() {
  const before = rows.value.at(-1);
  // La FC di soglia di solito non cambia con il passo: resta quella di prima, da correggere se serve.
  const row: Entry = { date: today.value, source: "manual", note: "", ...(props.sport === "running" && before?.lthr_bpm ? { lthr_bpm: before.lthr_bpm } : {}) };
  rows.value.push(row);
  edit(rows.value.at(-1)!);
  focusValue(rows.value.length - 1);
}
const set = (row: Entry, k: string, v: unknown) => { if (v === undefined || v === "") delete row[k]; else row[k] = v; };
/** Gli sport senza soglia in elenco: la loro si puo' scrivere lo stesso. */
const others = computed(() => THRESHOLD_SPORTS.filter((s) => s !== props.sport && !sportsWithThreshold(profile.value).includes(s)));
const brief = (row: Entry) => [
  ...FIELDS[props.sport].filter((f) => row[f.key] !== undefined && row[f.key] !== null && row[f.key] !== "").map((f) => f.brief(f.options?.find(([v]) => v === row[f.key])?.[1] ?? String(row[f.key]))),
  ...(row.source === "intervals_icu_sync" ? ["da Intervals.icu"] : [])
].join(", ") || "nessun valore";

// ---------- Zone ----------
const system = computed({
  get: () => (props.sport === "swimming" ? 7 : zoneCountOf(profile.value.physiological_thresholds?.[props.sport]?.zone_system)),
  set: (n) => { if (props.sport !== "swimming") profile.value.physiological_thresholds![props.sport]!.zone_system = `${n}-zone` as "5-zone"; }
});
const MODEL = { running: "running_pace", cycling: "cycling_power", swimming: "swimming_pace" } as const;
const bounds = computed(() => (settings.savedZoneModels[MODEL[props.sport]] as Record<number, { bounds: number[] } | undefined>)[system.value]?.bounds ?? null);
const threshold = computed(() => (props.sport === "cycling" ? Number(cell.value.value) || null : parsePace(cell.value.value)));
const write = (pct: number) => (props.sport === "cycling" ? String(Math.round((threshold.value! * pct) / 100)) : formatPace((threshold.value! * 100) / pct));
const sweetSpot = computed(() => {
  const s = settings.savedZoneModels.sweet_spot;
  return props.sport === "cycling" && threshold.value ? `Sweet Spot ${Math.round((threshold.value * s.min) / 100)}–${Math.round((threshold.value * s.max) / 100)} W` : null;
});
</script>

<template>
  <div ref="root" class="nx-part">
    <template v-if="!athletes.isDirty">
      <div v-for="a in anomalies" :key="a.key" class="nx-alert">
        <b>{{ a.title }}</b><p>{{ a.detail }}</p>
        <p v-if="a.actions.some((x) => x.kind === 'write')" class="nx-command-row"><button v-for="x in a.actions.filter((x) => x.kind === 'write')" :key="x.label" type="button" class="nx-button" :disabled="busy" @click="x.run">{{ x.label }}</button></p>
        <p v-if="a.key !== 'sweet-spot'" class="nx-note">Finché sono diverse, feedback e invio delle sedute sono fermi.</p>
      </div>
    </template>

    <template v-for="{ row, index } in shown" :key="index">
      <div v-if="index === rows.length - 1 || isOpen(row)" :class="{ 'nx-entry': isOpen(row) }">
        <template v-if="isOpen(row)">
          <h3 v-if="index !== rows.length - 1">Rilevazione di prima</h3>
          <div class="nx-fields">
            <FormField :label="THRESHOLD_NAME[sport]" :type="sport === 'cycling' ? 'number' : 'text'" :unit="THRESHOLD_UNIT[sport]" :placeholder="THRESHOLD_EXAMPLE[sport]" :path="`thresholds.${sport}.${index}.${key}`"
              :error="errors[`thresholds.${sport}.${index}.${key}`]" :model-value="row[key]" @update:model-value="set(row, key, $event)" />
            <FormField label="Data" type="date" :max="today" :path="`thresholds.${sport}.${index}.date`" :error="errors[`thresholds.${sport}.${index}.date`]" :model-value="row.date" @update:model-value="row.date = $event" />
            <FormField v-if="sport === 'running'" label="FC di soglia" type="number" unit="bpm" :path="`thresholds.${sport}.${index}.lthr_bpm`" :error="errors[`thresholds.${sport}.${index}.lthr_bpm`]" :model-value="row.lthr_bpm" @update:model-value="set(row, 'lthr_bpm', $event)" />
          </div>
          <details class="nx-fold" :open="more.has(toRaw(row))" @toggle="setMore(row, ($event.target as HTMLDetailsElement).open)">
            <summary>Altri dati</summary>
            <div class="nx-part">
              <div class="nx-fields">
                <FormField v-if="origins" label="Da dove viene" type="select" :options="[['', 'Non indicato'], ...origins]" :model-value="row.test_type" @update:model-value="set(row, 'test_type', $event)" />
                <FormField label="Fonte" type="select" :options="SOURCE_OPTIONS" :model-value="row.source" @update:model-value="row.source = $event" />
              </div>
              <FormField label="Nota" :model-value="row.note" @update:model-value="row.note = $event" />
            </div>
          </details>
          <p class="nx-command-row"><button type="button" class="nx-link" @click="rows.splice(index, 1)">Togli la rilevazione</button></p>
        </template>
        <template v-else>
          <p class="nx-threshold"><b>{{ cell.value ?? "Nessun valore" }} <small v-if="cell.value">{{ THRESHOLD_UNIT[sport] }}</small></b><span>{{ [row.date ? formatDate(row.date) : "senza data", brief(row).split(", ").slice(1).join(", ")].filter(Boolean).join(", ") }}</span></p>
          <p v-if="row.note" class="nx-gray">{{ row.note }}</p>
          <p class="nx-command-row"><button type="button" class="nx-button" @click="add"><Plus :size="18" aria-hidden="true" />Nuova rilevazione</button><button type="button" class="nx-link" @click="correct(row, index)">Correggi</button></p>
        </template>
      </div>
    </template>
    <div v-if="!rows.length">
      <p>{{ sport === "cycling" ? "Nessun FTP: le sedute si scrivono in frequenza cardiaca." : "Senza questa soglia feedback e invio delle sedute sono fermi." }}</p>
      <p class="nx-command-row"><button type="button" class="nx-button" @click="add"><Plus :size="18" aria-hidden="true" />Aggiungi la soglia</button></p>
    </div>

    <section v-if="sport !== 'swimming' || threshold" class="nx-set">
      <h3>Zone<InfoTip label="Le zone" :text="sport === 'swimming' ? 'Il nuoto ha sempre 7 zone. I limiti stanno nelle Impostazioni.' : 'In quante zone si dividono le sedute. Il numero deve essere uguale su Intervals.icu; i limiti stanno nelle Impostazioni.'" /></h3>
      <div v-if="sport !== 'swimming'" class="nx-choices short" role="group" aria-label="Quante zone"><label v-for="n in [5, 7] as const" :key="n"><input v-model="system" type="radio" :name="`zone-${sport}`" :value="n" /><span>{{ n }} zone</span></label></div>
      <ZoneScale v-if="threshold && bounds" :bounds="bounds" :write="write" :note="sweetSpot" />
    </section>

    <section v-if="shown.slice(1).some((s) => !isOpen(s.row))" class="nx-set">
      <h3>Prima</h3>
      <ul class="nx-older">
        <template v-for="{ row, index } in shown.slice(1)" :key="index"><li v-if="!isOpen(row)"><span>{{ brief(row) }}<small>{{ [row.date ? formatDate(row.date) : "senza data", row.note].filter(Boolean).join(", ") }}</small></span><button type="button" class="nx-link" :aria-label="`Correggi la rilevazione del ${formatDate(row.date) || 'giorno non indicato'}`" @click="correct(row, index)">Correggi</button></li></template>
      </ul>
    </section>
    <p v-if="others.length" class="nx-command-row"><button v-for="s in others" :key="s" type="button" class="nx-link" @click="emit('open', `soglia-${s}`)">Soglia {{ s === "swimming" ? "del nuoto" : s === "cycling" ? "della bici" : "della corsa" }}</button></p>
  </div>
</template>
