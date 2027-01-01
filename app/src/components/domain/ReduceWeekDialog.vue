<script setup lang="ts">
// «Riduci la settimana» (ADR 0083): prima e dopo di ogni seduta, poi applica e invia come «Applica e invia».
// Nulla cambia finche' il coach non conferma.
import { computed, ref, shallowRef } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
import { useWorkoutsStore } from "../../stores/workouts";
import { useAthletesStore } from "../../stores/athletes";
import { useSettingsStore } from "../../stores/settings";
import { useModalFocus } from "../../composables/useModalFocus";
import { useSendPlan } from "../../composables/useSendPlan";
import { showToast } from "../../composables/useToast";
import { isAway } from "@shared/workouts/absences.ts";
import { nextUi } from "../../composables/useNextUi";
import { useAbsencesStore } from "../../stores/absences";
import { reducePayload, reduceWeek, restorePayload, restoreWeek, weekAhead, type ReduceEvent, type Reduction, type Restoration } from "../../domain/reduceWeek";
import { formatMinutes } from "../../domain/workoutState";
import { formatDate, todayISO } from "../../constants";
import UpdatePreview from "./UpdatePreview.vue";
import SendReport from "./SendReport.vue";
import { CloudUpload, RotateCcw, X } from "lucide-vue-next";

const props = defineProps<{ athleteId: string; start: string; /** «Torna com'era»: rimette le sedute com'erano prima di ridurle (ADR 0097). */ undo?: boolean }>();
const emit = defineEmits<{ (e: "close"): void; (e: "reduced", keptQuality: boolean): void; (e: "restored"): void }>();
const store = useWorkoutsStore();
const athletes = useAthletesStore();
const settings = useSettingsStore();
const root = ref<HTMLElement | null>(null);
const { state: sendState, running, canRetry, run, retry } = useSendPlan();
const applying = ref(false);
const sending = ref(false);
const busy = () => applying.value || running.value;
useModalFocus(root, () => { if (!busy()) emit("close"); });
onBeforeRouteUpdate((to) => to.query.dialogo !== undefined || !busy());
onBeforeRouteLeave(() => !busy());

const keepQuality = ref(false);
const week = computed(() => weekAhead({ plans: store.plans, workouts: store.workouts, start: props.start, today: todayISO() }));
const pace = computed(() => athletes.paceContexts[props.athleteId] ?? null);
// Applicata la riduzione le sedute cambiano: l'anteprima resta quella confermata.
const applied = shallowRef<Reduction | null>(null);
const plan = computed<Reduction>(() => applied.value ?? reduceWeek({
  week: week.value, workouts: store.workouts, keepQuality: keepQuality.value, rules: settings.savedLoadRules, today: todayISO(), pace: pace.value
}));
// ---------- «Torna com'era» ----------
const events = ref<ReduceEvent[] | null>(null);
const unread = ref(false);
async function readEvents() {
  unread.value = false;
  events.value = await store.reductions(week.value.active.map((w) => w.id));
  unread.value = !events.value;
}
if (props.undo) void readEvents();
const off = computed(() => useAbsencesStore().offOf(props.athleteId));
const restored = shallowRef<Restoration | null>(null);
const back = computed<Restoration>(() => restored.value ?? restoreWeek({ week: week.value, events: events.value ?? [], off: off.value, pace: pace.value }));
const backTotal = (k: "before" | "after") => back.value.changes.reduce((t, c) => t + c[k], 0);

const hasKey = computed(() => !!athletes.athletes[props.athleteId]?.integrations?.intervals_icu_api_key?.trim());
const canApply = computed(() => !applying.value && (props.undo ? week.value.state === "reduced" && back.value.changes.length > 0 : week.value.state === "ok" && plan.value.changes.length > 0));

async function apply(andSend: boolean) {
  if (!canApply.value) return;
  const { from, end, planId } = week.value;
  const mine = plan.value;
  const undone = back.value;
  applying.value = true;
  const res = await store.applyUpdates(props.undo ? restorePayload(props.athleteId, undone, planId) : reducePayload(props.athleteId, mine, planId));
  applying.value = false;
  if (!res.ok) { showToast(res.message, "error"); return; }
  if (props.undo) { restored.value = undone; emit("restored"); } else { applied.value = mine; emit("reduced", keepQuality.value); }
  if (!andSend) {
    showToast(props.undo ? "Settimana com'era. Le sedute si inviano dalla Settimana." : nextUi.value ? "Settimana ridotta. Le sedute si inviano dalla Settimana." : "Settimana ridotta. Le sedute si inviano con «Sincronizza settimana» nel Piano.");
    emit("close");
    return;
  }
  sending.value = true;
  await run({ athleteId: props.athleteId, from, to: end, approve: (props.undo ? undone : mine).changes.map((c) => c.old.id) });
}
</script>

<template>
  <div class="sheet-backdrop" @click="!busy() && emit('close')"></div>
  <div class="dialog-wrap">
    <div ref="root" class="dialog-box" role="dialog" aria-modal="true" aria-labelledby="reduce-title">
      <header class="dialog-head">
        <div>
          <h2 id="reduce-title">{{ undo ? "Torna com'era" : "Riduci la settimana" }}</h2>
          <p>{{ sending ? `La settimana è ${undo ? "com'era" : "ridotta"}. ${running ? "Ora va a Intervals.icu." : "Ecco com'è andato l'invio."}` : `Dal ${formatDate(week.from, false)} al ${formatDate(week.end, false)}. Nulla cambia finché non confermi.` }}</p>
        </div>
        <button v-if="!busy()" type="button" class="icon-btn" aria-label="Chiudi" @click="emit('close')"><X :size="18" aria-hidden="true" /></button>
      </header>
      <div class="dialog-body">
        <SendReport v-if="sending" :send="sendState" />
        <template v-else-if="undo">
          <p v-if="unread" role="alert">Non riesco a leggere com'erano le sedute. <button type="button" class="link-btn" @click="readEvents">Riprova</button></p>
          <p v-else-if="!events" role="status">Leggo com'erano le sedute…</p>
          <template v-else>
            <p v-if="back.changes.length" class="summary-line">Da {{ formatMinutes(backTotal("before") * 60) }} a {{ formatMinutes(backTotal("after") * 60) }}</p>
            <UpdatePreview v-if="back.changes.length" :changes="back.changes" structure />
            <p v-else>Nessuna seduta da rimettere.</p>
            <ul v-if="back.kept.length" class="reduce-kept"><li v-for="w in back.kept" :key="w.id">{{ w.title }}, {{ formatDate(w.planned_date, false) }}: {{ isAway(off, w.planned_date, w.discipline) ? "quel giorno è assente, resta ridotta" : "cambiata dopo, resta" }}</li></ul>
          </template>
        </template>
        <p v-else-if="!applied && week.state !== 'ok'">Questa settimana non si può ridurre: è già leggera o non ha sedute da svolgere.</p>
        <template v-else>
          <p class="summary-line">Corsa, bici e nuoto: da {{ formatMinutes(plan.before * 60) }} a {{ formatMinutes(plan.after * 60) }}</p>
          <label class="checkbox-line"><input type="checkbox" v-model="keepQuality" :disabled="applying" />Tieni la qualità: si accorciano solo le parti facili</label>
          <p v-if="week.lightNext" class="drawer-note warn" role="note">La settimana dopo è già leggera: riducendo questa sarebbero due di fila.</p>
          <div v-if="plan.warnings.length" class="drawer-note warn proposal-warnings" role="note">
            <strong>Nelle settimane dopo</strong>
            <ul><li v-for="w in plan.warnings" :key="w">{{ w }}</li></ul>
          </div>
          <UpdatePreview v-if="plan.changes.length" :changes="plan.changes" structure />
          <p v-else>Nessuna seduta si può accorciare: sono già a 20 minuti o fatte solo di lavoro intenso.</p>
          <p class="helper-text">Palestra, sedute svolte e bloccate restano come sono. Le settimane dopo non cambiano.</p>
          <p v-if="!hasKey" class="helper-text">Per inviare le sedute serve la chiave Intervals.icu dell'atleta, nella scheda.</p>
        </template>
      </div>
      <footer class="dialog-foot">
        <template v-if="!sending">
          <button type="button" class="secondary" :disabled="applying" @click="emit('close')">Annulla</button>
          <button type="button" :class="hasKey ? 'secondary' : 'primary'" :disabled="!canApply" @click="apply(false)">{{ undo ? "Rimetti senza inviare" : "Riduci senza inviare" }}</button>
          <button v-if="hasKey" type="button" class="primary" :disabled="!canApply" @click="apply(true)"><CloudUpload :size="16" aria-hidden="true" />{{ applying ? "Salvataggio…" : undo ? "Rimetti e invia" : "Riduci e invia" }}</button>
        </template>
        <button v-else-if="running" type="button" class="secondary" disabled>Invio in corso…</button>
        <template v-else>
          <button v-if="canRetry" type="button" class="secondary" @click="retry"><RotateCcw :size="16" aria-hidden="true" />Riprova</button>
          <button type="button" class="primary" @click="emit('close')">Chiudi</button>
        </template>
      </footer>
    </div>
  </div>
</template>
