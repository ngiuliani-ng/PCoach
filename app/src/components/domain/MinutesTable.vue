<script setup lang="ts">
// Tabella dei minuti (ADR 0077): in cima la riga che decide il coach, una settimana di carico piena; poi sedute e
// giorno del lungo; sotto le settimane calcolate, ogni cella modificabile. Una cella cambiata resta fissa. Sul
// telefono si vede una disciplina alla volta. `targets` appartiene al dialogo e si modifica sul posto.
import { computed, ref } from "vue";
import type { Discipline } from "@shared/workouts/structure.ts";
import { DAY_LABELS, disciplineLabel, formatDate } from "../../constants";
import type { PlanWeek } from "../../domain/planWeeks";
import { hasLong, type MinutesTargets } from "../../domain/minutesPlan";
import type { WeekMinutes } from "../../domain/weekMinutes";

const props = defineProps<{ disciplines: Discipline[]; weeks: PlanWeek[]; table: WeekMinutes[]; targets: MinutesTargets }>();
/** Il coach ha cambiato livello, sedute o giorno del lungo: la proposta di PCoach non li tocca piu'. */
const emit = defineEmits<{ (e: "edit"): void }>();

const shown = ref<Discipline>(props.disciplines[0]);
const current = computed(() => (props.disciplines.includes(shown.value) ? shown.value : props.disciplines[0]));
const cellOf = (weekStart: string, d: Discipline) => props.table.find((w) => w.weekStart === weekStart)?.cells[d];
const name = (d: Discipline) => disciplineLabel(d);
const lower = (d: Discipline) => name(d).toLowerCase();

const NAMES: Record<string, string> = { recupero: "Settimana ridotta", rientro: "Rientro", iniziata: "Settimana iniziata" };
function phaseOf(w: PlanWeek): string {
  const kinds = Object.values(props.table.find((x) => x.weekStart === w.weekStart)?.cells ?? {}).map((c) => c.kind);
  const special = kinds.find((k) => NAMES[k]);
  const phase = w.phase.replace(/ di \d+$/, "");
  return special ? NAMES[special] : phase.charAt(0).toUpperCase() + phase.slice(1);
}

function read(event: Event): number | null {
  const raw = (event.target as HTMLInputElement).value.trim();
  const n = Math.round(Number(raw));
  return raw === "" || !Number.isFinite(n) ? null : Math.max(0, n);
}
function setLevel(d: Discipline, field: "total" | "long", event: Event) {
  const v = read(event);
  if (field === "total" && !v) {
    delete props.targets.level[d];
    delete props.targets.own[d];
  } else {
    const now = props.targets.level[d] ?? { total: 0, long: null };
    props.targets.level[d] = { ...now, [field]: field === "long" && !v ? null : v };
  }
  emit("edit");
}
function setSessions(d: Discipline, event: Event) {
  const v = read(event);
  if (v) props.targets.sessions[d] = v;
  else delete props.targets.sessions[d];
  emit("edit");
}
function setDay(d: Discipline, event: Event) {
  const raw = (event.target as HTMLSelectElement).value;
  if (raw === "") delete props.targets.longDay[d];
  else props.targets.longDay[d] = Number(raw);
  emit("edit");
}
function setCell(d: Discipline, weekStart: string, field: "total" | "long", event: Event) {
  const v = read(event);
  if (v === (cellOf(weekStart, d)?.[field] ?? null)) return;
  props.targets.own[d] = { ...props.targets.own[d], [weekStart]: { ...props.targets.own[d]?.[weekStart], [field]: v } };
}
const changed = computed(() => Object.values(props.targets.own).some((x) => x && Object.keys(x).length));
function undo() {
  for (const d of Object.keys(props.targets.own) as Discipline[]) delete props.targets.own[d];
}
const isOwn = (d: Discipline, weekStart: string, field: "total" | "long") => props.targets.own[d]?.[weekStart]?.[field] !== undefined;
</script>

<template>
  <div class="minutes" :data-shown="current">
    <div v-if="disciplines.length > 1" class="segmented minutes-tabs" role="group" aria-label="Disciplina della tabella">
      <button v-for="d in disciplines" :key="d" type="button" :aria-pressed="current === d" @click="shown = d">{{ name(d) }}</button>
    </div>
    <table class="minutes-table">
      <caption class="visually-hidden">Minuti a settimana per disciplina</caption>
      <thead>
        <tr>
          <th scope="col"><span class="visually-hidden">Settimana</span></th>
          <template v-for="d in disciplines" :key="d">
            <th scope="col" :data-d="d">{{ name(d) }}</th>
            <th v-if="hasLong(d)" scope="col" :data-d="d">Lungo<span class="visually-hidden"> {{ lower(d) }}</span></th>
          </template>
        </tr>
      </thead>
      <tbody>
        <tr class="minutes-level">
          <th scope="row">Una settimana di carico</th>
          <template v-for="d in disciplines" :key="d">
            <td :data-d="d"><input type="number" min="0" step="5" inputmode="numeric" :value="targets.level[d]?.total ?? ''" :aria-label="`Una settimana di carico, ${lower(d)} (min)`" @change="setLevel(d, 'total', $event)" /></td>
            <td v-if="hasLong(d)" :data-d="d"><input type="number" min="0" step="5" inputmode="numeric" :disabled="!targets.level[d]" :value="targets.level[d]?.long ?? ''" :aria-label="`Una settimana di carico, lungo ${lower(d)} (min)`" @change="setLevel(d, 'long', $event)" /></td>
          </template>
        </tr>
        <tr>
          <th scope="row">Sedute, giorno del lungo</th>
          <template v-for="d in disciplines" :key="d">
            <td :data-d="d"><input type="number" min="0" step="1" inputmode="numeric" :disabled="!targets.level[d]" :value="targets.sessions[d] ?? ''" :aria-label="`Sedute a settimana, ${lower(d)}`" @change="setSessions(d, $event)" /></td>
            <td v-if="hasLong(d)" :data-d="d">
              <select :disabled="!targets.level[d]?.long" :value="targets.longDay[d] ?? ''" :aria-label="`Giorno del lungo, ${lower(d)}`" @change="setDay(d, $event)">
                <option value="">–</option>
                <option v-for="([, label], i) in DAY_LABELS" :key="i" :value="i">{{ label.slice(0, 3).toLowerCase() }}</option>
              </select>
            </td>
          </template>
        </tr>
        <tr v-for="w in weeks" :key="w.weekStart">
          <th scope="row">{{ formatDate(w.from, false) }}<span>{{ phaseOf(w) }}</span></th>
          <template v-for="d in disciplines" :key="d">
            <td :data-d="d"><input type="number" min="0" step="5" inputmode="numeric" :class="{ own: isOwn(d, w.weekStart, 'total') }" :disabled="!targets.level[d]" :value="cellOf(w.weekStart, d)?.total ?? ''" :aria-label="`${formatDate(w.from, false)}, ${lower(d)} (min)`" @change="setCell(d, w.weekStart, 'total', $event)" /></td>
            <td v-if="hasLong(d)" :data-d="d"><input type="number" min="0" step="5" inputmode="numeric" :class="{ own: isOwn(d, w.weekStart, 'long') }" :disabled="!targets.level[d]" :value="cellOf(w.weekStart, d)?.long ?? ''" :aria-label="`${formatDate(w.from, false)}, lungo ${lower(d)} (min)`" @change="setCell(d, w.weekStart, 'long', $event)" /></td>
          </template>
        </tr>
      </tbody>
    </table>
    <button v-if="changed" type="button" class="link-btn" @click="undo">Annulla le modifiche alle settimane</button>
  </div>
</template>
