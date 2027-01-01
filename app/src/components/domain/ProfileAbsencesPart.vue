<script setup lang="ts">
// Scheda, assenze e limiti (ADR 0097): quelli che valgono o devono cominciare, quelli che l'atleta ha scritto sul suo
// calendario, i passati. Si salvano da soli, con le loro sedute: «Salva» della Scheda non c'entra.
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { Plus } from "lucide-vue-next";
import { absenceToSend, type AbsenceRow, type FoundAbsence } from "@shared/workouts/absenceEvent.ts";
import { daysBetween } from "@shared/workouts/calendar.ts";
import { daysSpan, KIND_LABELS, limitText, limitWhen } from "../../domain/absenceChanges";
import { useToday } from "../../composables/useToday";
import { showToast } from "../../composables/useToast";
import { useAbsencesStore } from "../../stores/absences";

const props = defineProps<{ athleteId: string; hasKey: boolean }>();
const absences = useAbsencesStore();
const route = useRoute();
const router = useRouter();
const today = useToday();
const open = (dialogo: string, assenza: string) => void router.push({ query: { ...route.query, dialogo, assenza } });

const mine = computed(() => absences.absences.filter((a) => a.athlete_id === props.athleteId && !a.pending_delete));
const limits = computed(() => absences.limits.filter((l) => l.athlete_id === props.athleteId));
const now = computed(() => [...mine.value.filter((a) => a.end_date >= today.value).map((a) => lineOf(a)), ...limits.value.filter((l) => l.end_date >= today.value).map(limitLine)]);
const past = computed(() => [...mine.value.filter((a) => a.end_date < today.value).map((a) => lineOf(a)), ...limits.value.filter((l) => l.end_date < today.value).map(limitLine)]);
const found = computed(() => absences.found[props.athleteId] ?? []);
/** Gia' aggiunta, ma l'atleta ha cambiato le date. */
const isChange = (f: FoundAbsence) => mine.value.some((a) => a.remote_event_id === f.id);
const days = (a: { start_date: string; end_date: string }) => { const n = daysBetween(a.start_date, a.end_date) + 1; return n === 1 ? "1 giorno" : `${n} giorni`; };
function lineOf(a: AbsenceRow) {
  const late = props.hasKey && absenceToSend(a, today.value);
  return { key: a.id, kind: "assenza", text: daysSpan(a.start_date, a.end_date), note: [a.kind ? KIND_LABELS[a.kind] : "", a.max_minutes ? `al massimo ${a.max_minutes} min al giorno` : days(a)].filter(Boolean).join(", "), state: late ? (a.last_error ? "non arrivata sul calendario" : "da inviare") : "", bad: !!a.last_error && late };
}
const limitLine = (l: (typeof limits.value)[number]) => ({ key: l.id, kind: "limite", text: limitText(l), note: limitWhen(l, today.value), state: "", bad: false });
const showPast = ref(false);
const busy = ref(0);
async function ignore(f: FoundAbsence) {
  busy.value = f.id;
  if (!(await absences.ignore(props.athleteId, f.id))) showToast("Non sono riuscito a salvare: riprova.", "error");
  busy.value = 0;
}
</script>

<template>
  <div class="nx-part">
    <p v-if="absences.error && !absences.loaded" class="nx-wrong" role="alert">{{ absences.error }} <button type="button" class="nx-link" @click="absences.refresh()">Riprova</button></p>
    <ul v-if="now.length" class="nx-off-list">
      <li v-for="x in now" :key="x.key"><button type="button" @click="open(x.kind, x.key)"><b>{{ x.text }}</b><span>{{ x.note }}</span><small v-if="x.state" :class="{ bad: x.bad }">{{ x.state }}</small></button></li>
    </ul>
    <p v-else-if="absences.loaded" class="nx-gray">Nessuna assenza e nessun limite.</p>
    <div v-for="f in found" :key="f.id" class="nx-alert" role="status">
      <b>Sul suo calendario: {{ isChange(f) ? "ora" : "assente" }}, {{ daysSpan(f.start_date, f.end_date) }}</b>
      <p class="nx-command-row"><button type="button" class="nx-button" @click="open('assenza', `cal-${f.id}`)">{{ isChange(f) ? "Aggiorna" : "Aggiungi" }}</button><button type="button" class="nx-link" :disabled="busy === f.id" @click="ignore(f)">Ignora</button></p>
    </div>
    <p class="nx-command-row">
      <button type="button" class="nx-button" @click="open('assenza', today)"><Plus :size="18" aria-hidden="true" />Aggiungi assenza</button>
      <button type="button" class="nx-button" @click="open('limite', 'nuovo')"><Plus :size="18" aria-hidden="true" />Aggiungi limite</button>
    </p>
    <template v-if="past.length">
      <p class="nx-command-row"><button type="button" class="nx-link" :aria-expanded="showPast" @click="showPast = !showPast">{{ showPast ? "Nascondi" : past.length === 1 ? "1 passata" : `${past.length} passate` }}</button></p>
      <ul v-if="showPast" class="nx-off-list"><li v-for="x in past" :key="x.key"><button type="button" @click="open(x.kind, x.key)"><b>{{ x.text }}</b><span>{{ x.note }}</span></button></li></ul>
    </template>
  </div>
</template>
