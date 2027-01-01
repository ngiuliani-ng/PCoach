<script setup lang="ts">
// «Riduci la settimana» e «Torna com'era» (ADR 0083, 0097), nella pagina al posto delle sedute (ADR 0109): a sinistra prima e
// dopo di ogni seduta, a destra il totale e le scelte, in testata i pulsanti. Nulla cambia finche' il coach non conferma.
import { computed, ref, shallowRef } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
import { useWorkoutsStore } from "../../stores/workouts";
import { useAthletesStore } from "../../stores/athletes";
import { useSettingsStore } from "../../stores/settings";
import { useInlineFocus } from "../../composables/useInlineFocus";
import { useSendPlan } from "../../composables/useSendPlan";
import { useShellAction } from "../../composables/useShellAction";
import { showToast } from "../../composables/useToast";
import { isAway } from "@shared/workouts/absences.ts";
import { useAbsencesStore } from "../../stores/absences";
import { reducedNote, reducePayload, reduceWeek, restorePayload, restoreWeek, weekAhead, type ReduceEvent, type Reduction, type Restoration } from "../../domain/reduceWeek";
import { dayText, hoursText } from "../../domain/sessionText";
import { weekSpan } from "../../domain/squad";
import { todayISO } from "../../constants";
import InfoTip from "../ui/InfoTip.vue";
import SendReport from "./SendReport.vue";
import SessionChanges from "./SessionChanges.vue";
import { ArrowRight, CircleAlert, LoaderCircle } from "../ui/icons";

const props = defineProps<{ athleteId: string; start: string; /** «Torna com'era»: rimette le sedute com'erano prima di ridurle (ADR 0097). */ undo?: boolean; /** Dal Feedback: la frase che si aggiunge al messaggio. */ note?: boolean }>();
const emit = defineEmits<{ (e: "close"): void; (e: "reduced", keptQuality: boolean): void; (e: "restored"): void }>();
const store = useWorkoutsStore();
const athletes = useAthletesStore();
const settings = useSettingsStore();
const heading = ref<HTMLElement | null>(null);
const { state: sendState, running, canRetry, run, retry } = useSendPlan();
const applying = ref(false);
const sending = ref(false);
const busy = () => applying.value || running.value;
useInlineFocus(heading, () => { if (!busy()) emit("close"); });
useShellAction(ref(true));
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
const total = computed(() => {
  const sum = (k: "before" | "after") => back.value.changes.reduce((t, c) => t + c[k], 0);
  return props.undo ? { before: sum("before"), after: sum("after") } : { before: plan.value.before, after: plan.value.after };
});

const hasKey = computed(() => !!athletes.athletes[props.athleteId]?.integrations?.intervals_icu_api_key?.trim());
const changes = computed(() => (props.undo ? back.value : plan.value).changes);
/** C'è qualcosa da mostrare: le sedute di prima sono lette, e la settimana si può ridurre. */
const ready = computed(() => sending.value || (props.undo ? !!events.value : !!applied.value || week.value.state === "ok"));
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
    showToast(`Settimana ${props.undo ? "com'era" : "ridotta"}. Le sedute si inviano dalla Settimana.`);
    emit("close");
    return;
  }
  // Senza averle rilette non si sa che cosa e' cambiato: non parte nulla, e lo si dice.
  applying.value = true;
  if (store.loadError) await store.reload();
  applying.value = false;
  if (store.loadError) {
    showToast(`La settimana è ${props.undo ? "com'era" : "ridotta"}, ma non riesco a rileggere le sedute: non è partito nulla. Invia dalla Settimana.`, "error");
    emit("close");
    return;
  }
  sending.value = true;
  await run({ athleteId: props.athleteId, from, to: end, approve: (props.undo ? undone : mine).changes.map((c) => c.old.id) });
}
</script>

<template>
  <section class="nx-week both nx-reduce" aria-labelledby="reduce-title">
    <Teleport defer to="#shell-actions">
      <template v-if="!sending">
        <button type="button" class="nx-button solid" :disabled="!canApply" @click="apply(hasKey)">{{ applying ? "Salvo…" : `${undo ? "Rimetti" : "Riduci"} ${hasKey ? "e invia" : "senza inviare"}` }}</button>
        <button type="button" class="nx-button" :disabled="busy()" @click="emit('close')">Annulla</button>
      </template>
      <button v-else-if="running" type="button" class="nx-button solid" disabled>Invio in corso</button>
      <template v-else>
        <button v-if="canRetry" type="button" class="nx-button solid" @click="retry">Riprova</button>
        <button type="button" class="nx-button" :class="{ solid: !canRetry }" @click="emit('close')">Chiudi</button>
      </template>
    </Teleport>
    <div class="nx-week-side">
      <h2 id="reduce-title" ref="heading" tabindex="-1" class="nx-side-title">{{ undo ? "Torna com'era" : "Riduci la settimana" }}<InfoTip v-if="!undo" label="Che cosa cambia" text="Palestra, sedute svolte e bloccate restano come sono. Le settimane dopo non cambiano." /></h2>
      <p v-if="ready && changes.length" class="nx-total"><s>{{ hoursText(total.before) }}</s> <ArrowRight :size="18" aria-label="diventa" /> <b>{{ hoursText(total.after) }}</b> <span class="nx-gray">{{ undo ? "in tutto" : "di corsa, bici e nuoto" }}</span></p>
      <SendReport v-if="sending" :send="sendState" :did="undo ? 'La settimana è com\'era' : 'La settimana è ridotta'" />
      <template v-else-if="ready">
        <label v-if="!undo" class="nx-check"><input v-model="keepQuality" type="checkbox" role="switch" :disabled="applying" /><span>Tieni la qualità</span><InfoTip label="Tieni la qualità" text="Si accorciano solo le parti facili." /></label>
        <template v-if="!undo">
          <p v-if="week.lightNext" class="nx-reason" role="note"><CircleAlert :size="20" aria-hidden="true" />La settimana dopo è già leggera: riducendo questa sarebbero due di fila.</p>
          <p v-for="w in plan.warnings" :key="w" class="nx-reason" role="note"><CircleAlert :size="20" aria-hidden="true" />{{ w }}</p>
        </template>
        <div v-if="note && changes.length"><b>Si aggiunge al messaggio</b><p class="nx-gray">{{ reducedNote(keepQuality) }}</p></div>
        <p v-if="hasKey && changes.length"><button type="button" class="nx-link" :disabled="!canApply" @click="apply(false)">{{ undo ? "Rimetti senza inviare" : "Riduci senza inviare" }}</button></p>
        <p v-if="!hasKey" class="nx-note">Per inviare serve la chiave Intervals.icu, nella Scheda.</p>
      </template>
    </div>
    <div class="nx-week-list">
      <h3 class="nx-week-head">{{ weekSpan(start, true) }}</h3>
      <template v-if="undo && !events && !sending">
        <p v-if="unread" role="alert">Non riesco a leggere com'erano le sedute. <button type="button" class="nx-link" @click="readEvents">Riprova</button></p>
        <p v-else class="nx-wait" role="status"><LoaderCircle class="spin" :size="20" aria-hidden="true" />Leggo com'erano le sedute</p>
      </template>
      <p v-else-if="!undo && !applied && week.state !== 'ok'">Questa settimana non si può ridurre: è già leggera o non ha sedute da svolgere.</p>
      <template v-else>
        <SessionChanges v-if="changes.length" :changes="changes" :pace="pace" />
        <p v-else>{{ undo ? "Nessuna seduta da rimettere." : "Nessuna seduta si può accorciare: sono già a 20 minuti o fatte solo di lavoro intenso." }}</p>
        <p v-for="w in undo ? back.kept : []" :key="w.id" class="nx-note">{{ w.title }}, {{ dayText(w.planned_date) }}: {{ isAway(off, w.planned_date, w.discipline) ? "quel giorno è assente, resta ridotta" : "cambiata dopo, resta" }}</p>
      </template>
    </div>
  </section>
</template>
