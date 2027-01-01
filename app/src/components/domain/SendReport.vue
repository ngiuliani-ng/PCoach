<script setup lang="ts">
// Avanzamento ed esito di «Applica e invia» (ADR 0082): una riga per settimana, poi cio' che non e' partito, con il
// motivo e che cosa fare.
import { computed } from "vue";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import { useWorkoutsStore } from "../../stores/workouts";
import type { HoldReason } from "../../domain/sendPlan";
import type { SendState } from "../../composables/useSendPlan";
import { formatDate } from "../../constants";
import { Check, LoaderCircle, TriangleAlert } from "lucide-vue-next";

const props = defineProps<{ send: SendState }>();
const store = useWorkoutsStore();

const HOLDS: [HoldReason, string, string][] = [
  ["review", "Da verificare, restano in bozza", "Aprile dal Piano, correggile e approvale."],
  ["blocked", "Bloccate", "Correggi il motivo, poi invia dal Piano."],
  ["changed", "Cambiate a mano su Intervals.icu", "Non le ho toccate: decidi dal Piano, prima dell'invio."],
  ["missing", "Tolte da Intervals.icu", "Non le ho ricreate: decidi dal Piano, prima dell'invio."],
  ["waiting", "Sedute vecchie che l'atleta vede ancora", "La sostituta non è ancora partita: si tolgono dopo, con un altro invio dal Piano."],
  ["leftover", "Già svolte o passate, ancora sul calendario", "L'atleta le vede in un giorno che deve venire: decidi dal Piano, prima dell'invio, se toglierle."],
  ["draft", "Bozze che hai mantenuto", "Non le ho approvate: fallo tu dal Piano, se vanno bene."]
];
const outcome = (id: string) => props.send.outcomes[id]?.state;
const label = (id: string) => { const w = store.byId(id); return w ? `${formatDate(w.planned_date, false)}, ${w.title || "Seduta senza nome"}` : ""; };

const weeks = computed(() => [...new Set(props.send.steps.map((s) => s.week))].map((week) => {
  const steps = props.send.steps.filter((s) => s.week === week);
  const ok = steps.filter((s) => outcome(s.workoutId) === "ok");
  const removed = ok.filter((s) => s.op === "delete").length;
  const sent = ok.length - removed;
  const ko = steps.filter((s) => outcome(s.workoutId) === "ko").length;
  const text = [
    ...(sent ? [`${sent} ${sent === 1 ? "inviata" : "inviate"}`] : []),
    ...(removed ? [`${removed} ${removed === 1 ? "tolta" : "tolte"}`] : []),
    ...(ko ? [`${ko} non ${ko === 1 ? "riuscita" : "riuscite"}`] : [])
  ].join(", ");
  return { week, text, ko, active: steps.some((s) => outcome(s.workoutId) === "run"), title: `${formatDate(week, false)} – ${formatDate(addDaysISO(week, 6), false)}` };
}));
const done = computed(() => props.send.steps.filter((s) => outcome(s.workoutId) === "ok").length);
const tried = computed(() => props.send.steps.filter((s) => outcome(s.workoutId)).length);
const failures = computed(() => props.send.steps.filter((s) => outcome(s.workoutId) === "ko"));
const readings = computed(() => props.send.steps.filter((s) => props.send.outcomes[s.workoutId]?.warning));
const groups = computed(() => HOLDS.map(([reason, title, action]) => ({ reason, title, action, items: props.send.holds.filter((h) => h.reason === reason) })).filter((g) => g.items.length));
const progress = computed(() => props.send.phase === "approving" ? "Approvo le sedute…"
  : props.send.phase === "reading" ? "Leggo il calendario di Intervals.icu…"
    : `Invio a Intervals.icu, ${Math.min(tried.value, props.send.steps.length)} di ${props.send.steps.length}…`);
const blocked = computed(() => props.send.holds.some((h) => h.reason === "blocked"));
const summary = computed(() => {
  if (props.send.stopped && !done.value) return "Il piano è applicato, ma non è partito nulla.";
  if (props.send.stopped || failures.value.length || (blocked.value && done.value)) return "Il piano è applicato, l'invio non è completo.";
  if (!props.send.steps.length) return blocked.value ? "Il piano è applicato, ma non è partito nulla." : "Il piano è applicato: non c'era nulla da inviare.";
  return groups.value.length ? "Fatto. Restano alcune sedute da guardare." : "Fatto: Intervals.icu è allineato con il piano.";
});
</script>

<template>
  <div class="send-report" aria-live="polite">
    <p v-if="send.phase !== 'done'" class="progress-line"><LoaderCircle :size="18" class="spin" aria-hidden="true" />{{ progress }}</p>
    <p v-else class="summary-line">{{ summary }}</p>
    <div v-if="send.stopped" class="drawer-note error proposal-warnings" role="alert">
      <p>{{ send.stopped }}</p>
      <p>{{ done ? "" : "L'atleta tiene le sedute di prima. " }}Premi «Riprova» quando il problema è risolto, oppure chiudi e invia dal Piano: «Da fare» ti ricorda le sedute delle prossime due settimane.</p>
    </div>
    <ul v-if="weeks.length" class="op-list send-weeks" aria-label="Settimane">
      <li v-for="w in weeks" :key="w.week">
        <LoaderCircle v-if="w.active" :size="16" class="op-icon spin" aria-hidden="true" />
        <TriangleAlert v-else-if="w.ko" :size="16" class="op-icon" aria-hidden="true" />
        <Check v-else-if="w.text" :size="16" class="op-icon" aria-hidden="true" />
        <span v-else aria-hidden="true"></span>
        <span class="op-what">{{ w.title }}</span>
        <span class="outcome" :class="w.active ? 'run' : w.ko ? 'ko' : 'ok'">{{ w.text || (w.active ? "In corso" : send.phase === "done" ? "Nessun invio" : "In attesa") }}</span>
      </li>
    </ul>
  </div>
  <template v-if="send.phase === 'done'">
    <div v-if="failures.length" class="op-group">
      <h3>Non riuscite <span class="count">{{ failures.length }}</span></h3>
      <ul class="op-list scope-list"><li v-for="s in failures" :key="s.workoutId"><strong>{{ label(s.workoutId) }}</strong><span class="op-why">{{ send.outcomes[s.workoutId].error }}</span></li></ul>
    </div>
    <div v-for="g in groups" :key="g.reason" class="op-group">
      <h3>{{ g.title }} <span class="count">{{ g.items.length }}</span></h3>
      <p class="helper-text keep-help">{{ g.action }}</p>
      <ul class="op-list scope-list"><li v-for="h in g.items" :key="h.workoutId"><strong>{{ label(h.workoutId) }}</strong><span v-if="h.detail" class="op-why">{{ h.detail }}</span></li></ul>
    </div>
    <div v-if="readings.length" class="op-group">
      <h3>Inviate, ma da ricontrollare <span class="count">{{ readings.length }}</span></h3>
      <ul class="op-list scope-list"><li v-for="s in readings" :key="s.workoutId"><strong>{{ label(s.workoutId) }}</strong><span class="op-why">{{ send.outcomes[s.workoutId].warning }}</span></li></ul>
    </div>
  </template>
</template>
