<script setup lang="ts">
// Minuti da scrivere (ADR 0094): uno sport in una settimana di carico, con sedute e lungo, oppure una sola settimana di
// uno sport, che resta fissa. Un campo vuoto lascia decidere a PCoach o a Claude.
import { computed, ref } from "vue";
import { X } from "lucide-vue-next";
import type { Discipline } from "@shared/workouts/structure.ts";
import { useModalFocus } from "../../composables/useModalFocus";
import type { PlanMaker } from "../../composables/usePlanMaker";
import { DAY_LABELS, disciplineLabel } from "../../constants";
import { hasLong } from "../../domain/minutesPlan";
import { hoursText } from "../../domain/sessionText";
import { weekSpan } from "../../domain/squad";

const props = defineProps<{ m: PlanMaker; sport: Discipline; /** Lunedi' della settimana da fissare; senza, il livello. */ week: string | null }>();
const emit = defineEmits<{ (e: "close"): void; /** Dai minuti di una settimana a quelli di tutte. */ (e: "level"): void }>();
const root = ref<HTMLElement | null>(null);
const first = ref<HTMLElement | null>(null);
useModalFocus(root, () => emit("close"), first);

const t = props.m.targets;
const name = disciplineLabel(props.sport);
const auto = computed(() => (props.week ? props.m.calculated(props.sport, props.week) : null));
const now = props.week ? props.m.minutesTable.find((w) => w.weekStart === props.week)?.cells[props.sport] : t.level[props.sport];
const total = ref(now ? String(now.total) : "");
const long = ref(now?.long ? String(now.long) : "");
const sessions = ref(t.sessions[props.sport] ? String(t.sessions[props.sport]) : "");
const day = ref(t.longDay[props.sport] === undefined ? "" : String(t.longDay[props.sport]));
const withLong = computed(() => hasLong(props.sport) && (!props.week || auto.value?.cell?.long != null || !!now?.long));
/** null: campo vuoto. */
const read = (v: string | number) => { const n = Math.round(Number(v)); return String(v).trim() === "" || !Number.isFinite(n) ? null : Math.max(0, n); };

function setOwn(value: { total?: number | null; long?: number | null } | null) {
  const { [props.week!]: _old, ...others } = t.own[props.sport] ?? {};
  const next = value ? { ...others, [props.week!]: value } : others;
  if (Object.keys(next).length) t.own[props.sport] = next; else delete t.own[props.sport];
}
function save() {
  const minutes = read(total.value);
  const longest = withLong.value ? read(long.value) || null : null;
  const fits = longest === null || !minutes ? longest : Math.min(longest, minutes);
  if (props.week) {
    const c = auto.value?.cell;
    // Gli stessi di PCoach: la settimana torna a seguire i conti.
    const same = minutes === null || (!!c && minutes === c.total && (!withLong.value || fits === c.long));
    setOwn(same ? null : { total: minutes, ...(withLong.value ? { long: minutes ? fits : null } : {}) });
  } else {
    if (!minutes) { delete t.level[props.sport]; delete t.own[props.sport]; delete t.sessions[props.sport]; delete t.longDay[props.sport]; }
    else {
      t.level[props.sport] = { total: minutes, long: fits };
      const n = read(sessions.value);
      if (n) t.sessions[props.sport] = n; else delete t.sessions[props.sport];
      if (fits && day.value !== "") t.longDay[props.sport] = Number(day.value); else delete t.longDay[props.sport];
    }
    props.m.levelEdited = true;
  }
  emit("close");
}
/** Nessun vincolo per questa settimana. */
function free() {
  setOwn({ total: null, long: null });
  emit("close");
}
const minutesScope = computed(() => props.m.scoped === "minutes");
</script>

<template>
  <div class="nx-veil" @click.self="emit('close')">
    <form ref="root" class="nx-dialog" role="dialog" aria-modal="true" aria-labelledby="minuti-titolo" @submit.prevent="save">
      <header>
        <h2 id="minuti-titolo">{{ name }}, {{ week ? weekSpan(week) : "una settimana di carico" }}</h2>
        <button type="button" class="nx-close" aria-label="Chiudi" @click="emit('close')"><X :size="20" aria-hidden="true" /></button>
      </header>
      <div class="nx-fields">
        <label class="nx-field"><span>Minuti</span><input ref="first" v-model="total" type="number" inputmode="numeric" min="0" step="any" aria-describedby="minuti-nota" /></label>
        <label v-if="!week" class="nx-field"><span>Sedute</span><input v-model="sessions" type="number" inputmode="numeric" min="1" max="14" step="1" /></label>
        <label v-if="withLong" class="nx-field"><span>Di cui lungo, minuti</span><input v-model="long" type="number" inputmode="numeric" min="0" step="any" /></label>
        <label v-if="withLong && !week" class="nx-field"><span>Giorno del lungo</span>
          <select v-model="day"><option value="">Nessun giorno</option><option v-for="([, label], i) in DAY_LABELS" :key="i" :value="String(i)">{{ label.toLowerCase() }}</option></select></label>
      </div>
      <div id="minuti-nota" class="nx-dialog-notes nx-note">
        <template v-if="week">
          <p v-if="auto?.cell">Calcolati: {{ hoursText(auto.cell.total) }}<template v-if="auto.cell.long">, lungo {{ hoursText(auto.cell.long) }}</template><template v-if="auto.why">. Da dove vengono: {{ auto.why }}</template>.</p>
          <p>Vuoto: tornano quelli calcolati. 0: niente {{ name.toLowerCase() }} quella settimana.</p>
        </template>
        <p v-else>Vuoto: {{ minutesScope ? "le sedute di questo sport restano come sono" : "decide Claude" }}.</p>
      </div>
      <p v-if="week" class="nx-command-row"><button type="button" class="nx-link" @click="free">{{ minutesScope ? "Lascia le sedute come sono" : "Lascia decidere a Claude" }}</button><button v-if="m.step === 'preview'" type="button" class="nx-link" @click="emit('level')">Sedute, lungo e settimana di carico</button></p>
      <footer>
        <button type="button" class="nx-button" @click="emit('close')">Annulla</button>
        <button type="submit" class="nx-button solid">{{ week ? "Fissa" : "Salva" }}</button>
      </footer>
    </form>
  </div>
</template>
