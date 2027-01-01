<script setup lang="ts">
// In che misura si scrivono le sedute nuove di uno sport (ADR 0105), e quante in piano sono ancora nell'altra.
import { computed, nextTick, ref, watch } from "vue";
import { measuresOf } from "@shared/workouts/measures.ts";
import { heartOf, type HeartSport } from "@shared/workouts/thresholds.ts";
import { type MeasureMemory, measureMemories } from "../../composables/measureMemory";
import { showToast } from "../../composables/useToast";
import { useToday } from "../../composables/useToday";
import { backPayload, measureSwitch, MEASURE_NAME, type MeasureSwitch, switchPayload } from "../../domain/measureSwitch";
import { useAthletesStore } from "../../stores/athletes";
import { useWorkoutsStore } from "../../stores/workouts";
import InfoTip from "../ui/InfoTip.vue";

const props = defineProps<{ sport: HeartSport }>();
const athletes = useAthletesStore();
const workouts = useWorkoutsStore();
const today = useToday();
const TEXT = {
  cycling: { legend: "Sedute di bici a", first: ["power", "Potenza"], info: "Come si scrivono le sedute nuove. Nella singola seduta puoi sempre scegliere diversamente. Prima di passare tutto a frequenza prova una seduta: su alcuni ciclocomputer i battiti non arrivano giusti." },
  running: { legend: "Corsa facile a", first: ["pace", "Passo"], info: "Vale per le sedute tutte in Z1 e Z2: nelle ripetute e negli allunghi il cuore arriva tardi, e restano a passo. Per il trail apri la seduta, scegli «Frequenza cardiaca» e scrivi i minuti: in salita il passo non dice niente." }
} as const;
const text = computed(() => TEXT[props.sport]);
const thresholds = computed(() => athletes.currentProfile!.physiological_thresholds ??= {});
const measures = computed(() => measuresOf(thresholds.value));
const saved = computed(() => measuresOf(athletes.athletes[athletes.currentId ?? ""]?.physiological_thresholds)[props.sport]);
const key = computed(() => `${athletes.currentId}|${props.sport}`);
const memory = computed<MeasureMemory>(() => measureMemories[key.value] ?? {});
const remember = (change: MeasureMemory) => { measureMemories[key.value] = { ...memory.value, ...change }; };
// Chi salva puo' essere un'altra parte della Scheda, o un altro dispositivo: conta l'ultima misura salvata vista da qui.
watch([key, saved], () => {
  const { seen } = memory.value;
  if (seen !== saved.value) remember(seen === undefined ? { seen: saved.value } : { seen: saved.value, was: seen });
}, { immediate: true });
function choose(v: string) {
  const mine = (thresholds.value[props.sport] ??= {}) as { measure?: string };
  if (v === "hr") mine.measure = "hr"; else delete mine.measure;
}
const noHeart = computed(() => measures.value[props.sport] === "hr" && heartOf(thresholds.value, props.sport).lthr === null);

// ---------- Sedute in piano ----------
const busy = ref(false);
const line = ref<HTMLElement | null>(null);
const mine = computed(() => workouts.workouts.filter((w) => w.athlete_id === athletes.currentId));
/** Con modifiche da salvare, o con la scheda cambiata altrove, non si sa ancora quale misura vale. */
const settled = computed(() => !athletes.isDirty && measures.value[props.sport] === saved.value);
// Da passo o potenza, una seduta a frequenza puo' essere voluta: si propone solo se la misura e' appena cambiata.
const changed = computed(() => memory.value.was !== undefined && memory.value.was !== saved.value);
const todo = computed(() => {
  if (!settled.value || !(changed.value || saved.value === "hr")) return null;
  const s = measureSwitch(props.sport, measures.value, mine.value, today.value);
  return s.move.length || s.freed.length || (changed.value && s.sweet.length) ? s : null;
});
// Niente da passare: il cambio e' chiuso, e una seduta scritta piu' tardi in un'altra misura e' una scelta.
watch(() => changed.value && settled.value && workouts.isLoadedFor(athletes.currentId) && !todo.value, (closed) => { if (closed) remember({ was: undefined }); }, { immediate: true });
/** Finche' almeno una e' ancora come l'ha lasciata il passaggio. `move`, `sweet`, `freed`: quante se ne rimettono. */
const undo = computed(() => {
  const u = memory.value.undo;
  if (!u || !settled.value || u.what.to !== saved.value) return null;
  const ids = new Set(backPayload("", u.what, mine.value, u.after).items.map((x) => x.id));
  const left = (list: { id: string }[]) => list.filter((w) => ids.has(w.id));
  return ids.size ? { ...u, n: ids.size, move: left(u.what.move), sweet: left(u.what.sweet), freed: left(u.what.freed) } : null;
});
const plan = (n: number) => (n === 1 ? "Una seduta in piano" : `${n} sedute in piano`);
const todoText = computed(() => {
  const s = todo.value;
  if (!s) return "";
  const [move, sweet, freed] = [s.move.length, s.sweet.length, s.freed.length];
  return [
    move && `${plan(move)} ${move === 1 ? "è" : "sono"} a ${MEASURE_NAME[s.from]}.`,
    sweet && `${!move ? plan(sweet) : sweet === 1 ? "Un'altra" : `Altre ${sweet}`} ${sweet === 1 ? "ha" : "hanno"} lo Sweet Spot, che vale solo in potenza: ${sweet === 1 ? "sarà" : "saranno"} da verificare.`,
    freed && `${!move ? plan(freed) : freed === 1 ? "Un'altra" : `Altre ${freed}`} con lo Sweet Spot non ${freed === 1 ? "sarà" : "saranno"} più da verificare.`
  ].filter(Boolean).join(" ");
});
const todoLabel = computed(() => {
  const s = todo.value!;
  return s.move.length ? `${s.move.length === 1 ? "Passala" : "Passale"} a ${MEASURE_NAME[s.to]}` : s.sweet.length ? "Segna da verificare" : "Togli «da verificare»";
});
const undoText = computed(() => {
  const { move, sweet, freed, what: { to } } = undo.value!;
  const wait = mine.value.some((w) => move.some((m) => m.id === w.id) && workouts.syncRows[w.id]?.synced_revision !== w.revision);
  if (move.length) return `${move.length === 1 ? "Una seduta è passata" : `${move.length} sedute sono passate`} a ${MEASURE_NAME[to]}${!wait ? "" : move.length === 1 ? ": va inviata" : ": vanno inviate"}.`;
  return sweet.length ? `${sweet.length === 1 ? "Una seduta è" : `${sweet.length} sedute sono`} da verificare.` : `${freed.length === 1 ? "Una seduta non è" : `${freed.length} sedute non sono`} più da verificare.`;
});

async function run(make: (id: string) => ReturnType<typeof switchPayload>, done: (n: number) => void) {
  const id = athletes.currentId;
  if (!id || busy.value) return;
  const payload = make(id);
  if (!payload.items.length) { showToast("Nel frattempo le sedute sono cambiate.", "error"); return; }
  busy.value = true;
  const res = await workouts.applyUpdates(payload);
  busy.value = false;
  if (!res.ok) { showToast(res.message, "error"); return; }
  if (athletes.currentId !== id) return;
  done(payload.items.length);
  // Il pulsante toccato non c'e' piu': il fuoco va a quello che l'ha sostituito.
  void nextTick(() => line.value?.querySelector<HTMLElement>("button")?.focus());
}
function pass(s: MeasureSwitch) {
  // Letta adesso: appena le sedute sono passate, il cambio risulta gia' chiuso.
  const { was } = memory.value;
  return run((id) => switchPayload(id, s), () => {
    const ids = new Set([...s.move, ...s.sweet, ...s.freed].map((w) => w.id));
    remember({ undo: { what: s, after: new Map(mine.value.filter((w) => ids.has(w.id)).map((w) => [w.id, w.revision])), was }, was: undefined });
  });
}
const back = (u: NonNullable<typeof undo.value>) => run((id) => backPayload(id, u.what, mine.value, u.after), (n) => {
  remember({ undo: undefined, was: u.was });
  showToast(n === 1 ? "Una seduta riportata com'era." : `${n} sedute riportate com'erano.`);
});
</script>

<template>
  <fieldset class="nx-pick">
    <legend>{{ text.legend }}<InfoTip :label="text.legend" :text="text.info" /></legend>
    <div class="nx-choices short"><label v-for="[v, l] in [text.first, ['hr', 'Frequenza']]" :key="v"><input type="radio" :name="`misura-${sport}`" :value="v" :checked="measures[sport] === v" @change="choose(v)" /><span>{{ l }}</span></label></div>
    <p v-if="noHeart" class="nx-note">Manca la FC di soglia: senza, le sedute a frequenza non partono.</p>
    <div ref="line">
      <p v-if="undo" class="nx-note" role="status">{{ undoText }} <button type="button" class="nx-link" :disabled="busy" @click="back(undo)">{{ undo.n === 1 ? "Rimettila com'era" : "Rimettile com'erano" }}</button></p>
      <p v-if="todo" class="nx-note">{{ todoText }} <button type="button" class="nx-link" :disabled="busy" @click="pass(todo)">{{ todoLabel }}</button></p>
    </div>
  </fieldset>
</template>
