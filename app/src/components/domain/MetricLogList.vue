<script setup lang="ts">
// Rilevazioni delle soglie di una disciplina (corsa, bici, nuoto), dalla piu' recente. Nella scheda sono
// salvate dalla meno alla piu' recente: l'ultima e' quella attuale. Le precedenti sono in sola lettura,
// perche' da loro vengono watt e passi delle sedute passate: la matita ne riapre una (ADR 0068).
import { computed, nextTick, ref, shallowRef, watch } from "vue";
import { useAthletesStore } from "../../stores/athletes";
import { formatDate, SOURCE_OPTIONS, todayISO } from "../../constants";
import type { MetricFieldDef } from "../../constants";
import IconButton from "../ui/IconButton.vue";
import { ChevronRight, Pencil, Plus, Trash2 } from "lucide-vue-next";

type LogEntry = Record<string, unknown> & { date: string; source: string; note?: string };

// Le righe sono quelle della scheda aperta nello store: si modificano sul posto, come le gare.
const props = defineProps<{ rows: LogEntry[]; fieldDefs: MetricFieldDef[] }>();
const athletes = useAthletesStore();
const root = ref<HTMLElement | null>(null);
const shown = computed(() => props.rows.map((row, index) => ({ row, index })).reverse());

// Attuale e superate secondo la scheda salvata: si decide all'apertura (nuova scheda o «Scarta», che
// ricreano l'elenco) e dopo ogni salvataggio, non mentre si scrive.
const current = shallowRef<LogEntry | null>(null);
const locked = shallowRef(new Set<LogEntry>());
watch(
  () => [props.rows, athletes.baselineSnapshot] as const,
  () => {
    current.value = props.rows.length > 1 ? props.rows.at(-1)! : null;
    locked.value = new Set(props.rows.slice(0, -1).filter((r) => r.date));
  },
  { immediate: true }
);

const title = (row: LogEntry) => (row.date ? `Rilevazione del ${formatDate(row.date)}` : "Rilevazione senza data");
async function focusDate(index: number) {
  await nextTick();
  root.value?.querySelector<HTMLInputElement>(`[data-row="${index}"] input[type="date"]`)?.focus();
}
function correct(row: LogEntry, index: number) {
  locked.value = new Set([...locked.value].filter((r) => r !== row));
  void focusDate(index);
}
function addRow() {
  props.rows.push({ date: todayISO(), source: "manual", note: "" });
  void focusDate(props.rows.length - 1);
}
function removeRow(index: number) {
  props.rows.splice(index, 1);
}
function setField(index: number, key: string, value: unknown) {
  (props.rows[index] as Record<string, unknown>)[key] = value;
}

// Campi spesso vuoti (LTHR, VO2max, tipo di test, nota) dietro «Altri dati», aperto se uno ha un valore (ADR 0060).
const mainFields = () => props.fieldDefs.filter((f) => !f.optional);
const optionalFields = () => props.fieldDefs.filter((f) => f.optional);
const hasOptional = (row: LogEntry) => !!row.note || optionalFields().some((f) => row[f.key] != null && row[f.key] !== "");

/** "4:21 /km, LTHR 172, VO2max 55, time trial in campo". */
function summary(row: LogEntry): string {
  const parts = props.fieldDefs
    .filter((f) => row[f.key] != null && row[f.key] !== "")
    .map((f) => f.brief(f.options?.find(([v]) => v === row[f.key])?.[1] ?? String(row[f.key])));
  if (row.source === "intervals_icu_sync") parts.push("da Intervals.icu");
  return parts.join(", ") || "Nessun valore";
}
</script>

<template>
  <div ref="root">
    <p v-if="!rows.length" class="helper-text">Nessuna rilevazione.</p>
    <template v-for="{ row, index } in shown" :key="index">
      <div v-if="locked.has(row)" class="unit">
        <div class="unit-head">
          <span class="unit-title">{{ title(row) }}</span>
          <IconButton :label="`Correggi la rilevazione del ${formatDate(row.date)}`" @click="correct(row, index)">
            <Pencil :size="16" aria-hidden="true" />
          </IconButton>
        </div>
        <p class="field-static">{{ summary(row) }}</p>
        <p v-if="row.note" class="helper-text metric-note">{{ row.note }}</p>
      </div>
      <div v-else class="unit" :data-row="index">
        <div class="unit-head">
          <span class="unit-title">{{ title(row) }}<span v-if="row === current" class="w-badge">Attuale</span></span>
          <IconButton :label="`Rimuovi rilevazione del ${formatDate(row.date) || 'giorno non indicato'}`" @click="removeRow(index)">
            <Trash2 :size="16" aria-hidden="true" />
          </IconButton>
        </div>
        <div class="field-row metric-fields">
          <label class="field">
            <span class="field-label">Data</span>
            <input type="date" :value="row.date" @change="setField(index, 'date', ($event.target as HTMLInputElement).value)" />
          </label>
          <label class="field">
            <span class="field-label">Fonte</span>
            <select :value="row.source" @change="setField(index, 'source', ($event.target as HTMLSelectElement).value)">
              <option v-for="[v, l] in SOURCE_OPTIONS" :key="v" :value="v">{{ l }}</option>
            </select>
          </label>
          <label v-for="f in mainFields()" :key="f.key" class="field">
            <span class="field-label">{{ f.label }}</span>
            <input
              v-if="f.type !== 'select'"
              :type="f.type"
              :value="row[f.key] ?? ''"
              @change="setField(index, f.key, f.type === 'number' ? ($event.target as HTMLInputElement).valueAsNumber || null : ($event.target as HTMLInputElement).value)"
            />
            <select v-else :value="row[f.key] ?? ''" @change="setField(index, f.key, ($event.target as HTMLSelectElement).value)">
              <option value=""></option>
              <option v-for="[v, l] in f.options" :key="v" :value="v">{{ l }}</option>
            </select>
          </label>
        </div>
        <details class="metric-more" :open="hasOptional(row)">
          <summary><ChevronRight :size="16" class="detail-caret" aria-hidden="true" />Altri dati</summary>
          <div class="field-row metric-fields">
            <label v-for="f in optionalFields()" :key="f.key" class="field">
              <span class="field-label">{{ f.label }}</span>
              <input
                v-if="f.type !== 'select'"
                :type="f.type"
                :value="row[f.key] ?? ''"
                @change="setField(index, f.key, f.type === 'number' ? ($event.target as HTMLInputElement).valueAsNumber || null : ($event.target as HTMLInputElement).value)"
              />
              <select v-else :value="row[f.key] ?? ''" @change="setField(index, f.key, ($event.target as HTMLSelectElement).value)">
                <option value=""></option>
                <option v-for="[v, l] in f.options" :key="v" :value="v">{{ l }}</option>
              </select>
            </label>
          </div>
          <label class="field">
            <span class="field-label">Nota</span>
            <input type="text" :value="row.note ?? ''" @change="setField(index, 'note', ($event.target as HTMLInputElement).value)" />
          </label>
        </details>
      </div>
    </template>
    <button type="button" class="add-row" @click="addRow"><Plus :size="16" aria-hidden="true" />Aggiungi rilevazione</button>
  </div>
</template>
