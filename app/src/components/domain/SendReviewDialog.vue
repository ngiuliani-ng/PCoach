<script setup lang="ts">
// Riepilogo prima di ogni invio (ADR 0092): che cosa cambia per l'atleta, che cosa c'e' da decidere e che cosa non parte.
// Nulla arriva all'atleta senza «Conferma e invia». Lettura, controllo e invio: composables/useSendReview.ts.
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
import { ArrowRight, Check, CircleAlert, LoaderCircle, X } from "lucide-vue-next";
import type { Choice, ReviewDecision, ReviewHold, ReviewRow } from "../../domain/sendReview";
import { availabilityIssues } from "../../domain/availability";
import { useAbsencesStore } from "../../stores/absences";
import { daysSpan } from "../../domain/absenceChanges";
import { dayText, hoursText, mainWork, minutesOf, versionChanges } from "../../domain/sessionText";
import { weekScale } from "../../domain/sessionShape";
import { isActiveStatus } from "../../domain/regeneration";
import { disciplineIcon } from "../../constants";
import { useToday } from "../../composables/useToday";
import { useAthletesStore } from "../../stores/athletes";
import { useWorkoutsStore, type WorkoutRecord } from "../../stores/workouts";
import { useModalFocus } from "../../composables/useModalFocus";
import { useSendReview } from "../../composables/useSendReview";
import { diffName, UNREAD_SETTINGS } from "@shared/workouts/icuDiff.ts";
import SessionShape from "./SessionShape.vue";

const props = defineProps<{ athleteId: string; from: string; to: string; only?: string[]; /** Gia' confermato in un'altra finestra (ADR 0097). */ confirmed?: boolean }>();
const emit = defineEmits<{ (e: "close"): void }>();
const store = useWorkoutsStore();
const athletes = useAthletesStore();
const { state, review, steps, partCount, busy, done, failed, failedAbsences, open, reopen, confirm, retry } = useSendReview();

const root = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
useModalFocus(root, () => { if (!busy.value) emit("close"); }, heading);
// Mentre invia la finestra resta aperta, anche con «indietro».
onBeforeRouteUpdate((to) => to.query.dialogo !== undefined || !busy.value);
onBeforeRouteLeave(() => !busy.value);
onMounted(() => void open({ athleteId: props.athleteId, from: props.from, to: props.to, only: props.only, confirmed: props.confirmed }));

const today = useToday();
const name = computed(() => athletes.athletes[props.athleteId]?.identity?.nome?.trim() || "l'atleta");
const pace = computed(() => athletes.paceContexts[props.athleteId] ?? null);
/** Una seduta eliminata altrove a finestra aperta si mostra com'era, fino alla prossima lettura. */
const known = new Map<string, WorkoutRecord>();
function w(id: string): WorkoutRecord {
  const now = store.byId(id);
  if (now) known.set(id, now);
  return now ?? known.get(id)!;
}
const minutes = (id: string) => minutesOf(w(id), pace.value);
const scale = computed(() => weekScale([...review.value.rows, ...review.value.decisions].map((r) => minutes(r.workoutId))));

const title = computed(() => {
  const { rows } = review.value;
  const away = state.absences.length;
  if (state.phase === "done" && !rows.length && !done.value && !failed.value.length && away) return failedAbsences.value.length ? "Assenza non partita" : "Calendario aggiornato";
  if (state.phase === "done") return `${done.value === 1 ? "1 inviata" : `${done.value} inviate`}${failed.value.length ? `, ${failed.value.length === 1 ? "1 non partita" : `${failed.value.length} non partite`}` : ""}`;
  if (state.phase === "reading") return `Leggo il calendario di ${name.value}`;
  if (state.phase === "error") return "Calendario non letto";
  if (!rows.length && away) return `Un'assenza per ${name.value}`;
  if (!rows.length) return review.value.decisions.length ? `Da decidere per ${name.value}` : "Niente da inviare";
  // Le stesse parole del pulsante che apre la finestra: «sedute» se ce n'e' di nuove, «modifiche» se no.
  const fresh = rows.filter((r) => r.kind === "new").length;
  if (rows.length === 1) return `${fresh ? "Una seduta nuova" : "Una modifica"} per ${name.value}`;
  return `${rows.length} ${fresh === rows.length ? "sedute nuove" : fresh ? "sedute" : "modifiche"} per ${name.value}`;
});

const changes = (r: ReviewRow) => (r.kind === "changed" && r.before ? versionChanges(r.before, w(r.workoutId), pace.value) : []);
/** Limiti dell'atleta superati: si leggono, e la conferma li accetta. */
const issues = computed(() => {
  const active = store.workouts.filter((x) => isActiveStatus(x.status));
  const found = availabilityIssues(active, athletes.athletes[props.athleteId]?.constraints, pace.value, useAbsencesStore().offOf(props.athleteId));
  return new Map([...found].map(([i, text]) => [active[i].id, text]));
});
const issueOf = (r: ReviewRow) => (r.kind === "removed" ? undefined : issues.value.get(r.workoutId));

const total = computed(() => {
  const { rows } = review.value;
  if (rows.length < 2 || rows.some((r) => r.kind === "new" || !r.before)) return null;
  const inside = (x: { planned_date: string }) => x.planned_date >= props.from && x.planned_date <= props.to;
  const after = store.workouts.filter((x) => isActiveStatus(x.status) && inside(x)).reduce((t, x) => t + minutesOf(x, pace.value), 0);
  // Una seduta puo' essere entrata nella settimana o uscita: conta dov'era e dov'e'.
  const before = rows.reduce((t, r) => t + (inside(r.before!) ? minutesOf(r.before!, pace.value) : 0) - (r.kind !== "removed" && inside(w(r.workoutId)) ? minutes(r.workoutId) : 0), after);
  return Math.round(before) === Math.round(after) ? null : { before: hoursText(before), after: hoursText(after) };
});
const touchesToday = computed(() => review.value.rows.some((r) => w(r.workoutId).planned_date === today.value || r.before?.planned_date === today.value));

const HELD: Record<ReviewHold["reason"], string> = {
  review: "da verificare", invalid: "da completare", blocked: "ferma", past: "il suo giorno è passato"
};

function question(d: ReviewDecision): string {
  if (d.kind === "missing") return `${name.value} l'ha tolta dal calendario`;
  if (d.kind === "leftover") return `Sul calendario è ancora ${d.eventDate ? dayText(d.eventDate) : "da fare"}`;
  if (d.kind === "waiting") return "È sostituita, ma la nuova non parte ancora";
  if (d.kind === "removal") return `La togli, ma ${name.value} l'ha cambiata`;
  return d.onlyDay ? `${name.value} l'ha spostata` : `${name.value} l'ha cambiata sul calendario`;
}
function answer(d: ReviewDecision, c: Choice): string {
  if (c === "day") return `${d.onlyDay ? "Suo" : "Quella di PCoach"}, ${dayText(d.eventDate!)}`;
  if (c === "remove") return d.kind === "missing" ? "Lasciala tolta" : "Toglila";
  if (c === "leave") return d.kind === "changed" ? "Lascia la sua" : "Lasciala";
  return d.kind === "missing" ? "Rimettila" : d.onlyDay ? `PCoach, ${dayText(w(d.workoutId).planned_date)}` : "Rimetti quella di PCoach";
}
const choicesOf = (d: ReviewDecision) => (d.onlyDay && d.choices.includes("day") ? d.choices.filter((c) => c !== "leave") : d.choices);
/** Con l'invio partito, le scelte fatte sono righe con il loro esito, come le altre. */
const decided = computed(() => (state.phase === "sending" || state.phase === "done" ? review.value.decisions.filter((d) => steps.value.some((s) => s.workoutId === d.workoutId)) : []));
const lines = computed(() => [
  ...review.value.rows.map((r) => ({ id: r.workoutId, gone: r.kind === "removed", row: r as ReviewRow | null, answer: "" })),
  ...decided.value.map((d) => ({ id: d.workoutId, gone: state.choices[d.workoutId] === "remove", row: null as ReviewRow | null, answer: answer(d, state.choices[d.workoutId]!) }))
]);
const WHY = { retry: "l'invio prima non è riuscito", uncertain: "l'invio prima non ha avuto risposta: controllo che non ci sia già", format: "uguale, ma scritta in modo più preciso per Intervals.icu" };
const icon = (id: string) => disciplineIcon(w(id).discipline);

// Un doppio tocco sul pulsante che apre la finestra non deve confermarla.
let settled = false;
const settling = setTimeout(() => { settled = true; }, 350);
onBeforeUnmount(() => clearTimeout(settling));
function onConfirm(partOnly = false) {
  if (settled) void confirm(partOnly);
}

// ---------- Valori diversi su Intervals.icu (ADR 0096) ----------
const fixing = computed(() => (state.phase === "review" && state.all ? state.part.fixes : []));
/** Le sedute che partono solo aggiornando Intervals.icu. */
const waits = computed(() => { const now = new Set(state.part.rows.map((r) => r.workoutId)); return new Set(fixing.value.length ? state.all!.rows.map((r) => r.workoutId).filter((id) => !now.has(id)) : []); });
const unread = computed(() => state.phase === "review" && review.value.holds.some((h) => h.detail === UNREAD_SETTINGS));
/** Lo sport di una seduta ferma perche' nella scheda manca la soglia. */
const lacking = computed(() => { const h = review.value.holds.find((x) => x.reason === "blocked" && x.detail.startsWith("Manca")); return h ? w(h.workoutId).discipline : null; });
</script>

<template>
  <div class="nx-veil" @click.self="!busy && emit('close')">
    <div ref="root" class="nx-dialog nx-review" role="dialog" aria-modal="true" aria-labelledby="review-title">
      <header>
        <h2 id="review-title" ref="heading" tabindex="-1">{{ title }}</h2>
        <button v-if="!busy" type="button" class="nx-close" aria-label="Chiudi" @click="emit('close')"><X :size="20" aria-hidden="true" /></button>
      </header>

      <p v-if="state.phase === 'reading'" class="nx-wait" role="status"><LoaderCircle class="spin" :size="20" aria-hidden="true" />Un momento…</p>
      <template v-else-if="state.phase === 'error'">
        <p role="alert">{{ state.message }}</p>
      </template>

      <template v-else>
        <p v-if="state.recheck" class="nx-recheck" role="alert"><CircleAlert :size="20" aria-hidden="true" />È cambiato qualcosa: ricontrolla. Non è partito nulla.</p>
        <p v-else-if="state.message" class="nx-recheck" role="alert"><CircleAlert :size="20" aria-hidden="true" />{{ state.message }}</p>

        <section v-if="review.decisions.length && state.phase === 'review'" class="nx-decide">
          <h3>Da decidere</h3>
          <fieldset v-for="d in review.decisions" :key="d.workoutId">
            <legend><component :is="icon(d.workoutId)" :size="19" aria-hidden="true" /><b>{{ w(d.workoutId).title }}</b> <span>{{ question(d) }}</span></legend>
            <div class="nx-choices">
              <label v-for="c in choicesOf(d)" :key="c"><input v-model="state.choices[d.workoutId]" type="radio" :name="`scelta-${d.workoutId}`" :value="c" /><span>{{ answer(d, c) }}</span></label>
            </div>
          </fieldset>
        </section>

        <section v-if="fixing.length" class="nx-fixes">
          <h3>Su Intervals.icu</h3>
          <p v-for="d in fixing" :key="d.discipline + d.value" class="nx-total">{{ diffName(d) }} <s>{{ d.intervals ?? "nessun valore" }}</s> <ArrowRight :size="16" aria-label="diventa" /> <b>{{ d.pcoach }}</b></p>
        </section>

        <ul v-if="state.absences.length" class="nx-away-lines">
          <li v-for="a in state.absences" :key="a.id">
            <p><b>{{ a.max_minutes ? "Poco tempo" : "Assente" }}</b>, <s v-if="a.pending_delete">{{ daysSpan(a.start_date, a.end_date) }}</s><template v-else>{{ daysSpan(a.start_date, a.end_date) }}</template></p>
            <p v-if="state.absenceOutcomes[a.id]" class="nx-outcome" :class="state.absenceOutcomes[a.id].state">
              <LoaderCircle v-if="state.absenceOutcomes[a.id].state === 'run'" class="spin" :size="18" aria-hidden="true" />
              <Check v-else-if="state.absenceOutcomes[a.id].state === 'ok'" :size="18" aria-hidden="true" />
              <CircleAlert v-else :size="18" aria-hidden="true" />
              {{ state.absenceOutcomes[a.id].state === "run" ? "Invio" : state.absenceOutcomes[a.id].state === "ok" ? "Fatto" : state.absenceOutcomes[a.id].error }}
            </p>
          </li>
        </ul>

        <ul v-if="lines.length" class="nx-lines">
          <li v-for="{ id, gone, row: r, answer: chosen } in lines" :key="id">
            <SessionShape :workout="w(id)" :scale="scale" :pace="pace" :height="30" :hollow="gone" />
            <div>
              <p class="nx-line-title"><component :is="icon(id)" :size="19" aria-hidden="true" />{{ w(id).title }}</p>
              <p v-if="!r" class="nx-changes"><b>{{ chosen }}</b></p>
              <p v-else class="nx-changes">
                <template v-if="r.kind === 'removed'"><span><s>{{ dayText((r.before ?? w(r.workoutId)).planned_date) }}, {{ hoursText(minutesOf(r.before ?? w(r.workoutId), pace)) }}</s> <ArrowRight :size="16" aria-label="diventa" /> <b>tolta</b></span></template>
                <template v-else-if="changes(r).length">
                  <span v-for="c in changes(r)" :key="c.key"><template v-if="c.from"><s>{{ c.from }}</s> <ArrowRight :size="16" aria-label="diventa" /> </template><b>{{ c.to }}</b></span>
                </template>
                <template v-else><span class="whole"><b>{{ dayText(w(r.workoutId).planned_date) }}</b>, {{ hoursText(minutes(r.workoutId)) }}<template v-if="mainWork(w(r.workoutId), pace)">, {{ mainWork(w(r.workoutId), pace) }}</template></span><b v-if="r.kind === 'changed'">modificata</b></template>
              </p>
              <p v-if="r?.why" class="nx-note">Di nuovo: {{ WHY[r.why] }}.</p>
              <p v-if="waits.has(id)" class="nx-note">Parte solo se aggiorni Intervals.icu.</p>
              <p v-if="r && issueOf(r)" class="nx-note">{{ issueOf(r) }}</p>
              <p v-if="state.outcomes[id]" class="nx-outcome" :class="state.outcomes[id].state">
                <LoaderCircle v-if="state.outcomes[id].state === 'run'" class="spin" :size="18" aria-hidden="true" />
                <Check v-else-if="state.outcomes[id].state === 'ok'" :size="18" aria-hidden="true" />
                <CircleAlert v-else :size="18" aria-hidden="true" />
                {{ state.outcomes[id].state === "run" ? "Invio" : state.outcomes[id].state === "ok" ? (state.outcomes[id].warning ?? "Fatto") : (state.outcomes[id].error ?? "Non partita") }}
              </p>
            </div>
          </li>
        </ul>
        <p v-if="total" class="nx-total">Settimana <s>{{ total.before }}</s> <ArrowRight :size="16" aria-label="diventa" /> <b>{{ total.after }}</b></p>
        <p v-if="touchesToday && state.phase !== 'done'" class="nx-note">Oggi: avvisa {{ name }}.</p>
        <details v-if="review.holds.length" class="nx-held">
          <summary>Non partono: {{ review.holds.length }}</summary>
          <ul><li v-for="h in review.holds" :key="h.workoutId"><b>{{ w(h.workoutId).title }}</b>, {{ dayText(w(h.workoutId).planned_date) }}: {{ h.detail || HELD[h.reason] }}</li></ul>
          <RouterLink v-if="lacking" class="nx-link" :to="{ name: 'athlete', params: { id: athleteId, tab: 'profilo' }, query: { sezione: 'sec-soglie', disciplina: lacking } }">Aggiungi la soglia</RouterLink>
          <button v-if="unread" type="button" class="nx-link" @click="reopen">Riprova a leggerle</button>
        </details>
        <details v-if="review.same.length && state.phase === 'review'" class="nx-held">
          <summary>Già sul calendario, uguali: {{ review.same.length }}</summary>
          <ul><li v-for="id in review.same" :key="id"><b>{{ w(id).title }}</b>, {{ dayText(w(id).planned_date) }}</li></ul>
        </details>
      </template>

      <footer>
        <template v-if="state.phase === 'review'">
          <button type="button" class="nx-button solid" :disabled="!steps.length && !state.absences.length" @click="onConfirm()">{{ fixing.length ? `Aggiorna Intervals.icu e invia${steps.length > 1 ? ` ${steps.length}` : ""}` : "Conferma e invia" }}</button>
          <button v-if="fixing.length && partCount" type="button" class="nx-button" @click="onConfirm(true)">Invia solo {{ partCount }}</button>
          <button v-else type="button" class="nx-button" @click="emit('close')">Annulla</button>
        </template>
        <button v-else-if="state.phase === 'checking'" type="button" class="nx-button solid" disabled>Ricontrollo</button>
        <p v-else-if="state.phase === 'sending'" class="nx-progress" role="status">Invio {{ Math.min(Object.keys(state.outcomes).length || 1, state.total) }} di {{ state.total }}</p>
        <template v-else-if="state.phase === 'done'">
          <button v-if="failed.length || failedAbsences.length" type="button" class="nx-button solid" @click="retry">Riprova{{ !failed.length ? " l'assenza" : failed.length === 1 ? " 1 seduta" : ` ${failed.length} sedute` }}</button>
          <button type="button" class="nx-button" :class="{ solid: !failed.length && !failedAbsences.length }" @click="emit('close')">Chiudi</button>
        </template>
        <template v-else-if="state.phase === 'error'">
          <button type="button" class="nx-button solid" @click="reopen">Riprova</button>
          <button type="button" class="nx-button" @click="emit('close')">Chiudi</button>
        </template>
      </footer>
    </div>
  </div>
</template>
