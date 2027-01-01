<script setup lang="ts">
// Riepilogo prima di «Applica e invia» (ADR 0094): i numeri, che cosa non parte e che cosa l'atleta vede ancora. Prima di
// applicare si controllano chiave, zone e soglie: se bloccano l'invio, il piano si puo' applicare lo stesso.
import { computed, onMounted, ref } from "vue";
import { CircleAlert, LoaderCircle, X } from "lucide-vue-next";
import { weekStartISO } from "@shared/workouts/calendar.ts";
import { usesSweetSpot } from "@shared/workouts/structure.ts";
import { localSyncState } from "@shared/workouts/sync.ts";
import { useModalFocus } from "../../composables/useModalFocus";
import type { PlanMaker } from "../../composables/usePlanMaker";
import { finalOf, leftBehind, planCounts, type PlanWeekView } from "../../domain/planView";
import { dayText } from "../../domain/sessionText";
import { previewWeek } from "../../services/intervalsSync";
import { useWorkoutsStore } from "../../stores/workouts";

const props = defineProps<{ m: PlanMaker; weeks: PlanWeekView[] }>();
const emit = defineEmits<{ (e: "close"): void; (e: "send", remove: string[]): void; (e: "apply"): void }>();
const store = useWorkoutsStore();
const root = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
useModalFocus(root, () => emit("close"), heading);

const phase = ref<"reading" | "ready" | "blocked" | "error">("reading");
const message = ref("");
/** Sweet Spot diverso da Intervals.icu: ferma solo le sedute che lo usano. */
const sweetSpot = ref("");
async function check() {
  phase.value = "reading";
  const res = await previewWeek(props.m.athleteId, weekStartISO(props.m.fromDate));
  if (!res.ok) { message.value = res.error; phase.value = "error"; return; }
  // La lettura puo' aver riconosciuto sedute svolte: i numeri si rifanno.
  if (res.data.completed) await store.reload();
  message.value = res.data.blocked ?? "";
  sweetSpot.value = res.data.blocked_sweet_spot ?? "";
  phase.value = message.value ? "blocked" : "ready";
}
onMounted(check);

const name = computed(() => props.m.profile.identity?.nome?.trim() || "l'atleta");
const n = computed(() => planCounts(props.weeks));
const title = computed(() => (phase.value === "blocked" ? "Non si può ancora inviare" : phase.value === "error" ? "Calendario non letto" : `${props.m.scoped === "all" ? "Nuovo piano" : "Modifiche"} per ${name.value}`));
/** Sedute che restano com'erano e che questo invio trova: gia' approvate e non ancora arrivate, oppure bozze. */
const kept = computed(() => {
  const list = props.weeks.flatMap((w) => w.items).flatMap((i) => (i.kind === "keep" && i.old && !i.old.completed_at ? [store.byId(i.old.id)] : [])).filter((w) => !!w);
  return {
    ready: list.filter((w) => w.status === "approved" && !w.needs_review && ["none", "outdated", "error"].includes(localSyncState(w, store.syncRows[w.id]) ?? "")).length,
    drafts: list.filter((w) => w.status === "draft").length
  };
});
const sweet = computed(() => (sweetSpot.value ? props.weeks.flatMap((w) => w.items).filter((i) => i.kind !== "keep" && !i.neu?.needs_review && usesSweetSpot(finalOf(i)?.structure)).length : 0));
const lines = computed(() => {
  const { added, changed, removed, held } = n.value;
  const all = props.m.scoped === "all";
  return [
    { n: all ? added + changed : changed, one: all ? "seduta nuova" : "seduta cambiata", more: all ? "sedute nuove" : "sedute cambiate" },
    { n: removed, one: "tolta", more: "tolte" },
    { n: kept.value.ready, one: "già approvata, parte anche lei", more: "già approvate, partono anche loro" },
    { n: held, one: "non parte: da verificare", more: "non partono: da verificare" },
    { n: sweet.value, one: "non parte: Sweet Spot diverso", more: "non partono: Sweet Spot diverso" },
    { n: kept.value.drafts, one: "bozza di prima, resta da approvare", more: "bozze di prima, restano da approvare" }
  ].filter((l) => l.n);
});
/** L'atleta le vede ancora, perche' quella nuova e' da verificare. */
const old = computed(() => leftBehind(props.weeks, (id) => store.syncRows[id]?.remote_event_id != null));
const remove = ref<string[]>([]);
const toggle = (id: string) => { remove.value = remove.value.includes(id) ? remove.value.filter((x) => x !== id) : [...remove.value, id]; };
</script>

<template>
  <div class="nx-veil" @click.self="emit('close')">
    <div ref="root" class="nx-dialog nx-apply" role="dialog" aria-modal="true" aria-labelledby="applica-titolo">
      <header>
        <h2 id="applica-titolo" ref="heading" tabindex="-1">{{ title }}</h2>
        <button type="button" class="nx-close" aria-label="Chiudi" @click="emit('close')"><X :size="20" aria-hidden="true" /></button>
      </header>
      <p v-if="phase === 'blocked' || phase === 'error'" class="nx-reason" role="alert"><CircleAlert :size="20" aria-hidden="true" />{{ message }}</p>
      <p v-else-if="!lines.length" class="nx-note">Nessuna seduta cambia: si aggiornano i minuti delle settimane.</p>
      <ul v-else class="nx-numbers"><li v-for="l in lines" :key="l.one"><b>{{ l.n }}</b> {{ l.n === 1 ? l.one : l.more }}</li></ul>
      <ul v-if="phase !== 'blocked' && phase !== 'error' && old.length" class="nx-old">
        <li v-for="w in old" :key="w.id"><span>Resta la vecchia: <b>{{ w.title }}</b>, {{ dayText(w.planned_date) }}</span> <button v-if="m.scoped === 'all'" type="button" class="nx-link" :aria-pressed="remove.includes(w.id)" @click="toggle(w.id)">{{ remove.includes(w.id) ? "Si toglie. Lasciala" : "Toglila" }}</button></li>
      </ul>
      <p v-if="phase === 'ready' && sweet" class="nx-note">{{ sweetSpot }}</p>
      <p v-if="phase === 'blocked' || phase === 'error'" class="nx-note">Puoi applicare il piano adesso e inviarlo dopo.</p>
      <footer>
        <button v-if="phase === 'error'" type="button" class="nx-button solid" @click="check">Riprova</button>
        <button v-else-if="phase === 'blocked'" type="button" class="nx-button solid" @click="emit('apply')">Applica senza inviare</button>
        <button v-else type="button" class="nx-button solid" :disabled="phase === 'reading'" @click="emit('send', remove)"><LoaderCircle v-if="phase === 'reading'" class="spin" :size="18" aria-hidden="true" />{{ phase === "reading" ? "Controllo il calendario" : "Conferma e invia" }}</button>
        <button v-if="phase === 'error'" type="button" class="nx-button" @click="emit('apply')">Applica senza inviare</button>
        <button v-else type="button" class="nx-button" @click="emit('close')">Annulla</button>
      </footer>
    </div>
  </div>
</template>
