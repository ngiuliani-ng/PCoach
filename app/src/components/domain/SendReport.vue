<script setup lang="ts">
// Avanzamento ed esito di «Applica e invia» (ADR 0082): una riga per settimana, poi ciò che non è partito, con il motivo e
// che cosa fare.
import { computed } from "vue";
import { Check, LoaderCircle, TriangleAlert } from "../ui/icons";
import { useWorkoutsStore } from "../../stores/workouts";
import type { HoldReason } from "../../domain/sendPlan";
import type { SendState } from "../../composables/useSendPlan";
import { dayText } from "../../domain/sessionText";
import { weekSpan } from "../../domain/squad";

const props = defineProps<{ send: SendState; /** Che cosa si è appena fatto: «Il piano è applicato». */ did?: string }>();
const store = useWorkoutsStore();

const HOLDS: [HoldReason, string, string][] = [
  ["review", "Da verificare, restano in bozza", "Aprile dalla Settimana, correggile e approvale."],
  ["blocked", "Ferme", "Correggi il motivo, poi inviale dalla Settimana."],
  ["changed", "Cambiate a mano su Intervals.icu", "Non le ho toccate: decidi dalla Settimana, prima dell'invio."],
  ["missing", "Tolte da Intervals.icu", "Non le ho ricreate: decidi dalla Settimana, prima dell'invio."],
  ["waiting", "Sedute vecchie che l'atleta vede ancora", "La sostituta non è ancora partita: si tolgono dopo, con un altro invio dalla Settimana."],
  ["leftover", "Già svolte o passate, ancora sul calendario", "L'atleta le vede in un giorno che deve venire: decidi dalla Settimana, prima dell'invio, se toglierle."],
  ["draft", "Bozze che hai mantenuto", "Non le ho approvate: fallo tu dalla Settimana, se vanno bene."]
];
const outcome = (id: string) => props.send.outcomes[id]?.state;
const label = (id: string) => { const w = store.byId(id); return w ? `${dayText(w.planned_date)}, ${w.title || "seduta senza nome"}` : ""; };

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
  return { week, text, ko, active: steps.some((s) => outcome(s.workoutId) === "run"), title: weekSpan(week, true) };
}));
const done = computed(() => props.send.steps.filter((s) => outcome(s.workoutId) === "ok").length);
const tried = computed(() => props.send.steps.filter((s) => outcome(s.workoutId)).length);
const progress = computed(() => props.send.phase === "approving" ? "Approvo le sedute"
  : props.send.phase === "reading" ? "Leggo il calendario di Intervals.icu"
    : `Invio a Intervals.icu, ${Math.min(tried.value, props.send.steps.length)} di ${props.send.steps.length}`);
const failures = computed(() => props.send.steps.filter((s) => outcome(s.workoutId) === "ko").map((s) => ({ id: s.workoutId, why: props.send.outcomes[s.workoutId].error })));
const readings = computed(() => props.send.steps.filter((s) => props.send.outcomes[s.workoutId]?.warning).map((s) => ({ id: s.workoutId, why: props.send.outcomes[s.workoutId].warning })));
const held = computed(() => HOLDS.map(([reason, title, action]) => ({ title, action, items: props.send.holds.filter((h) => h.reason === reason).map((h) => ({ id: h.workoutId, why: h.detail })) })));
const groups = computed(() => [
  { title: "Non riuscite", action: "", items: failures.value }, ...held.value, { title: "Inviate, ma da ricontrollare", action: "", items: readings.value }
].filter((g) => g.items.length));
const blocked = computed(() => props.send.holds.some((h) => h.reason === "blocked"));
const summary = computed(() => {
  const did = props.did ?? "Il piano è applicato";
  if (props.send.stopped && !done.value) return `${did}, ma non è partito nulla.`;
  if (props.send.stopped || failures.value.length || (blocked.value && done.value)) return `${did}, l'invio non è completo.`;
  if (!props.send.steps.length) return blocked.value ? `${did}, ma non è partito nulla.` : `${did}: non c'era nulla da inviare.`;
  return props.send.holds.length ? "Fatto. Restano alcune sedute da guardare." : "Fatto: Intervals.icu è allineato con il piano.";
});
</script>

<template>
  <div class="nx-outcomes">
    <p v-if="send.phase !== 'done'" class="nx-wait" role="status"><LoaderCircle :size="20" class="spin" aria-hidden="true" />{{ progress }}</p>
    <p v-else role="status"><b>{{ summary }}</b></p>
    <div v-if="send.stopped" role="alert">
      <p class="nx-reason broken"><TriangleAlert :size="20" aria-hidden="true" />{{ send.stopped }}</p>
      <p><template v-if="!done">L'atleta tiene le sedute di prima. </template>Premi «Riprova» quando il problema è risolto, oppure chiudi e invia dalla Settimana: la Squadra ti ricorda le sedute delle prossime due settimane.</p>
    </div>
    <ul v-if="weeks.length" aria-label="Settimane">
      <li v-for="w in weeks" :key="w.week">
        <b>{{ w.title }}</b>
        <span class="nx-outcome" :class="{ ko: w.ko }">
          <LoaderCircle v-if="w.active" :size="18" class="spin" aria-hidden="true" />
          <TriangleAlert v-else-if="w.ko" :size="18" aria-hidden="true" />
          <Check v-else-if="w.text" :size="18" aria-hidden="true" />
          {{ w.text || (w.active ? "Invio" : send.phase === "done" ? "Nessun invio" : "In attesa") }}
        </span>
      </li>
    </ul>
    <template v-if="send.phase === 'done'">
      <section v-for="g in groups" :key="g.title">
        <h3>{{ g.title }}: {{ g.items.length }}</h3>
        <p v-if="g.action" class="nx-note">{{ g.action }}</p>
        <ul><li v-for="x in g.items" :key="x.id"><b>{{ label(x.id) }}</b><span v-if="x.why">{{ x.why }}</span></li></ul>
      </section>
    </template>
  </div>
</template>
