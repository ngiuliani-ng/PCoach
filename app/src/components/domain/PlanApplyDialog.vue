<script setup lang="ts">
// Riepilogo prima di «Applica e invia» (ADR 0094): i numeri, che cosa non parte e che cosa l'atleta vede ancora. Prima di
// applicare si controllano chiave, zone e soglie: con un valore diverso si aggiorna Intervals.icu, o si invia il resto.
import { computed, onMounted, ref } from "vue";
import { ArrowRight, CircleAlert, LoaderCircle, X } from "lucide-vue-next";
import { weekStartISO } from "@shared/workouts/calendar.ts";
import { blockOf, diffName, fixesFor, UNREAD_SETTINGS, type Alignment, type IcuDiff } from "@shared/workouts/icuDiff.ts";
import { localSyncState } from "@shared/workouts/sync.ts";
import { useModalFocus } from "../../composables/useModalFocus";
import type { PlanMaker } from "../../composables/usePlanMaker";
import { finalOf, leftBehind, planCounts, type PlanWeekView } from "../../domain/planView";
import { dayText } from "../../domain/sessionText";
import { previewWeek, writeToIntervals } from "../../services/intervalsSync";
import { useWorkoutsStore } from "../../stores/workouts";

const props = defineProps<{ m: PlanMaker; weeks: PlanWeekView[] }>();
const emit = defineEmits<{ (e: "close"): void; (e: "send", remove: string[]): void; (e: "apply"): void }>();
const store = useWorkoutsStore();
const root = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
/** Mentre si scrive su Intervals.icu non si chiude: il piano resterebbe da applicare, con i valori gia' cambiati. */
const close = () => { if (phase.value !== "writing") emit("close"); };
useModalFocus(root, () => close(), heading);

const phase = ref<"reading" | "ready" | "writing" | "error">("reading");
const message = ref("");
const alignment = ref<Alignment | null>(null);
async function check() {
  phase.value = "reading";
  message.value = "";
  const res = await previewWeek(props.m.athleteId, weekStartISO(props.m.fromDate));
  alignment.value = res.ok ? res.data.alignment ?? null : null;
  const unread = res.ok ? (alignment.value?.read === false ? UNREAD_SETTINGS : "") : res.error;
  if (!res.ok || unread) { message.value = unread; phase.value = "error"; return; }
  // La lettura puo' aver riconosciuto sedute svolte: i numeri si rifanno.
  if (res.data.completed) await store.reload();
  phase.value = "ready";
}
onMounted(check);

const name = computed(() => props.m.profile.identity?.nome?.trim() || "l'atleta");
const n = computed(() => planCounts(props.weeks));
const title = computed(() => (phase.value === "error" ? "Calendario non letto" : `${props.m.scoped === "all" ? "Nuovo piano" : "Modifiche"} per ${name.value}`));
/** Sedute che restano com'erano e che questo invio trova: gia' approvate e non ancora arrivate, oppure bozze. */
const kept = computed(() => {
  const list = props.weeks.flatMap((w) => w.items).flatMap((i) => (i.kind === "keep" && i.old && !i.old.completed_at ? [store.byId(i.old.id)] : [])).filter((w) => !!w);
  return {
    ready: list.filter((w) => w.status === "approved" && !w.needs_review && ["none", "outdated", "error"].includes(localSyncState(w, store.syncRows[w.id]) ?? "")),
    drafts: list.filter((w) => w.status === "draft").length
  };
});
/** Le sedute che partirebbero ma usano un valore diverso da Intervals.icu (ADR 0096). */
const stopped = computed(() => [
  ...props.weeks.flatMap((w) => w.items).flatMap((i) => (i.kind === "keep" || i.neu?.needs_review ? [] : [finalOf(i)])).filter((w) => !!w), ...kept.value.ready
].filter((w) => blockOf(w, alignment.value)));
const fixes = computed(() => [...new Set<IcuDiff>(stopped.value.flatMap((w) => fixesFor(w, alignment.value)))]);
/** Ferme anche aggiornando Intervals.icu: un valore che non si puo' scrivere, una soglia che manca. */
const stuck = computed(() => stopped.value.filter((w) => !fixesFor(w, alignment.value).length));
async function updateAndSend() {
  phase.value = "writing";
  const problem = await writeToIntervals(props.m.athleteId, fixes.value);
  if (!problem) return emit("send", remove.value);
  await check();
  message.value = problem;
}
const lines = computed(() => {
  const { added, changed, removed, held } = n.value;
  const all = props.m.scoped === "all";
  return [
    { n: all ? added + changed : changed, one: all ? "seduta nuova" : "seduta cambiata", more: all ? "sedute nuove" : "sedute cambiate" },
    { n: removed, one: "tolta", more: "tolte" },
    { n: kept.value.ready.length, one: "già approvata, parte anche lei", more: "già approvate, partono anche loro" },
    { n: held, one: "non parte: da verificare", more: "non partono: da verificare" },
    { n: stuck.value.length, one: "non parte", more: "non partono" },
    { n: kept.value.drafts, one: "bozza di prima, resta da approvare", more: "bozze di prima, restano da approvare" }
  ].filter((l) => l.n);
});
/** L'atleta le vede ancora, perche' quella nuova e' da verificare. */
const old = computed(() => leftBehind(props.weeks, (id) => store.syncRows[id]?.remote_event_id != null));
const remove = ref<string[]>([]);
const toggle = (id: string) => { remove.value = remove.value.includes(id) ? remove.value.filter((x) => x !== id) : [...remove.value, id]; };
</script>

<template>
  <div class="nx-veil" @click.self="close">
    <div ref="root" class="nx-dialog nx-apply" role="dialog" aria-modal="true" aria-labelledby="applica-titolo">
      <header>
        <h2 id="applica-titolo" ref="heading" tabindex="-1">{{ title }}</h2>
        <button v-if="phase !== 'writing'" type="button" class="nx-close" aria-label="Chiudi" @click="close"><X :size="20" aria-hidden="true" /></button>
      </header>
      <p v-if="message && phase !== 'reading'" class="nx-reason" role="alert"><CircleAlert :size="20" aria-hidden="true" />{{ message }}</p>
      <p v-if="phase !== 'error' && !lines.length" class="nx-note">Nessuna seduta cambia: si aggiornano i minuti delle settimane.</p>
      <ul v-else-if="phase !== 'error'" class="nx-numbers"><li v-for="l in lines" :key="l.one"><b>{{ l.n }}</b> {{ l.n === 1 ? l.one : l.more }}</li></ul>
      <ul v-if="phase !== 'error' && old.length" class="nx-old">
        <li v-for="w in old" :key="w.id"><span>Resta la vecchia: <b>{{ w.title }}</b>, {{ dayText(w.planned_date) }}</span> <button v-if="m.scoped === 'all'" type="button" class="nx-link" :aria-pressed="remove.includes(w.id)" @click="toggle(w.id)">{{ remove.includes(w.id) ? "Si toglie. Lasciala" : "Toglila" }}</button></li>
      </ul>
      <p v-for="text in phase === 'error' ? [] : new Set(stuck.map((w) => blockOf(w, alignment)))" :key="text!" class="nx-note">{{ text }}</p>
      <section v-if="phase !== 'error' && fixes.length" class="nx-fixes">
        <h3>Su Intervals.icu</h3>
        <p v-for="d in fixes" :key="d.discipline + d.value" class="nx-total">{{ diffName(d) }} <s>{{ d.intervals ?? "nessun valore" }}</s> <ArrowRight :size="16" aria-label="diventa" /> <b>{{ d.pcoach }}</b></p>
        <p class="nx-note">Senza aggiornare, {{ stopped.length - stuck.length === 1 ? "una seduta non parte" : `${stopped.length - stuck.length} sedute non partono` }}.</p>
      </section>
      <p v-if="phase === 'error'" class="nx-note">Puoi applicare il piano adesso e inviarlo dopo.</p>
      <footer>
        <button v-if="phase === 'error'" type="button" class="nx-button solid" @click="check">Riprova</button>
        <button v-else type="button" class="nx-button solid" :disabled="phase !== 'ready'" @click="fixes.length ? updateAndSend() : emit('send', remove)"><LoaderCircle v-if="phase !== 'ready'" class="spin" :size="18" aria-hidden="true" />{{ phase === "reading" ? "Controllo il calendario" : phase === "writing" ? "Aggiorno Intervals.icu" : fixes.length ? "Aggiorna Intervals.icu e invia" : "Conferma e invia" }}</button>
        <button v-if="phase === 'error'" type="button" class="nx-button" @click="emit('apply')">Applica senza inviare</button>
        <button v-else-if="fixes.length" type="button" class="nx-button" :disabled="phase !== 'ready'" @click="emit('send', remove)">Invia il resto</button>
        <button v-else type="button" class="nx-button" @click="close">Annulla</button>
      </footer>
    </div>
  </div>
</template>
