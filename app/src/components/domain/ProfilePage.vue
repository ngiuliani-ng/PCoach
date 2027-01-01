<script setup lang="ts">
// La Scheda (ADR 0095): a sinistra si legge l'atleta, a destra si apre una parte sola. «Salva» e
// «Annulla» stanno nella testata e compaiono con le modifiche (AthleteEditor). La parte aperta sta nell'indirizzo (?parte=).
import { computed, nextTick, onMounted, ref, toRaw, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ChevronLeft } from "../ui/icons";
import { disciplineIcon, disciplineLabel } from "../../constants";
import type { IcuAlignment } from "../../composables/useIcuAlignment";
import { afterLeaving } from "../../composables/useLeaving";
import { useMethodology } from "../../composables/useMethodology";
import { usePhone } from "../../composables/usePhone";
import { useQueryLayer } from "../../composables/useQueryLayer";
import { useToday } from "../../composables/useToday";
import { parseLoadPattern } from "../../domain/planWeeks";
import { profileErrors } from "../../domain/profileErrors";
import type { GuideKey } from "../../help/guide";
import { isNamedPart, PART_TITLES, partOfError, partOfSection, raceOfPart, rowOfPart, sportOfPart, sportsWithThreshold, thresholdCell, type NamedPart } from "../../domain/profileView";
import { type CoachProposal, isAlready, proposalOfPart, raceNameOf } from "../../domain/proposals";
import { useAthletesStore } from "../../stores/athletes";
import { useProposalsStore } from "../../stores/proposals";
import PartGuide from "./PartGuide.vue";
import AbsenceFlow from "./AbsenceFlow.vue";
import ProfileAbsencesPart from "./ProfileAbsencesPart.vue";
import ProfileAccessPart from "./ProfileAccessPart.vue";
import ProfileFoundRaces from "./ProfileFoundRaces.vue";
import RaceFlow from "./RaceFlow.vue";
import ProfileDaysPart from "./ProfileDaysPart.vue";
import ProfileMorePart from "./ProfileMorePart.vue";
import ProfileProposal from "./ProfileProposal.vue";
import ProfileRacePart from "./ProfileRacePart.vue";
import ProfileRows from "./ProfileRows.vue";
import ProfileThresholdPart from "./ProfileThresholdPart.vue";

const props = defineProps<{ alignment: IcuAlignment; keyText: string; keyInvalid: boolean; hasKey: boolean; /** Modifiche appena annullate: si possono rimettere. */ discarded: boolean }>();
const emit = defineEmits<{ export: []; remove: []; restore: [] }>();
const athletes = useAthletesStore();
const proposals = useProposalsStore();
const route = useRoute();
const router = useRouter();
const phone = usePhone();
const today = useToday();
const { values: method } = useMethodology();
const layer = useQueryLayer("parte", ["sezione", "disciplina", "campo"]);
const p = computed(() => athletes.currentProfile!);

// ---------- Parte aperta ----------
const exists = (x: string | null) => (isNamedPart(x) && (x !== "accesso" || !!athletes.currentId)) || !!sportOfPart(x) || (raceOfPart(x) !== null && !!p.value.goals.target_events?.[raceOfPart(x)!]);
/** Le richieste dell'atleta ancora da decidere (ADR 0104). Una gara si apre al suo posto nella scheda; se non c'e', la richiesta da sola. */
const asks = computed(() => proposals.openOf(athletes.currentId).filter((x) => !isAlready(x, athletes.athletes[athletes.currentId!])));
function racePart(x: string | null): string | null {
  const id = proposalOfPart(x);
  const ask = id && proposals.rows.find((r) => r.id === id && r.athlete_id === athletes.currentId);
  if (!ask) return id === null ? x : null;
  const i = (p.value.goals.target_events ?? []).findIndex((e) => e.id === ask.race_id);
  return i >= 0 ? `gara-${i}` : ask.state === "open" ? x : null;
}
const asked = computed(() => {
  const x = racePart(layer.value.value ?? partOfSection(route.query.sezione, route.query.disciplina, sportsWithThreshold(p.value)));
  return exists(x) || proposalOfPart(x) ? x : null;
});
/** Sul computer una parte e' sempre aperta: cio' che e' fermo, altrimenti la prima soglia. Scelta all'arrivo, poi sta ferma: «indietro» torna li'. */
function firstPart(): string {
  if (props.keyInvalid) return "intervals";
  const sports = sportsWithThreshold(p.value);
  const stuck = sports.find((s) => { const c = thresholdCell(p.value, s, today.value); return !c.value && c.strong; }) ?? sports.find((s) => difference.value[s]);
  if (stuck) return `soglia-${stuck}`;
  if (!parseLoadPattern(method.value.load_deload_pattern)) return "metodologia";
  return sports[0] ? `soglia-${sports[0]}` : "discipline";
}
/** Una differenza che ferma delle sedute si vede anche nella riga della soglia. */
const difference = computed(() => Object.fromEntries(props.alignment.compares.value.flatMap((c) => {
  const r = c.rows.find((x) => x.used);
  if (!r) return [];
  const { value, intervals } = r.d;
  const what = value === "bounds" || value === "hr_bounds" ? "limiti diversi" : value === "sweet_spot" ? "Sweet Spot diverso" : value === "lthr" ? `FC di soglia ${intervals ?? "che manca"}` : intervals ?? "manca";
  return [[c.sport, `${what} su Intervals.icu`]];
})) as Partial<Record<string, string>>);
/** Mai una gara: toglierla lascerebbe aperta una parte che non c'e' piu'. */
const first = ref(firstPart());
const part = computed(() => asked.value ?? (phone.value ? null : first.value));
const sport = computed(() => sportOfPart(part.value));
const race = computed(() => raceOfPart(part.value));
/** Cio' che chiede l'atleta nella parte aperta. */
const askHere = computed(() => asks.value.filter((x) => (part.value === "giorni" ? x.kind === "days" : part.value === "sapere" ? x.kind === "about" : race.value !== null ? x.race_id && x.race_id === p.value.goals.target_events![race.value].id : x.id === proposalOfPart(part.value))));
const title = computed(() => (sport.value ? disciplineLabel(sport.value) : race.value !== null ? p.value.goals.target_events![race.value].name?.trim() || "Gara nuova" : isNamedPart(part.value) ? PART_TITLES[part.value] : askHere.value[0] ? raceNameOf(askHere.value[0]) : ""));

const heading = ref<HTMLElement | null>(null);
async function open(x: string) {
  const again = part.value === x;
  if (asked.value !== x) layer.open(x);
  await nextTick();
  if (phone.value && !again) window.scrollTo({ top: 0 });
  heading.value?.focus({ preventScroll: true });
}
// Il router cambia l'indirizzo un attimo dopo: la parte nuova prende il fuoco quando c'e'.
watch(part, async (now) => { if (now && asked.value) { await nextTick(); if (!document.activeElement?.closest(".nx-week-side input, .nx-week-side select, .nx-week-side textarea")) heading.value?.focus({ preventScroll: true }); } });
// Sul telefono, chiusa una parte, si riparte dalla riga che l'aveva aperta.
watch(part, async (now, before) => { if (now || !before) return; await nextTick(); document.querySelector<HTMLElement>(`.nx-week-list [data-part="${before}"]`)?.focus({ preventScroll: true }); });
const GUIDE: Record<NamedPart, GuideKey[]> = {
  obiettivo: ["profilo-obiettivi"], calendario: [], giorni: ["profilo-vincoli"], assenze: [], sapere: ["profilo-stato", "profilo-note"], discipline: ["profilo-discipline"],
  metodologia: ["profilo-metodologia"], dati: ["profilo-identita"], intervals: ["profilo-intervals"], accesso: [], gestione: []
};
const guides = computed<GuideKey[]>(() => (sport.value ? ["profilo-soglie"] : race.value !== null ? ["profilo-obiettivi"] : isNamedPart(part.value) ? GUIDE[part.value] : []));

function addRace() {
  const list = (p.value.goals.target_events ??= []);
  const sports = p.value.disciplines.map((d) => d.sport);
  const main = list.some((e) => e.priority === "A" && (e.date ?? "") >= today.value);
  list.push({ id: crypto.randomUUID(), name: "", date: "", discipline: sports.includes("swimming") && sports.length > 1 ? "triathlon" : sports[0] === "cycling" ? "cycling" : "running", distance_or_duration: "", priority: main ? "B" : "A", target_result: "" } as never);
  void open(`gara-${list.length - 1}`).then(() => focusField("race.name"));
}
/** La gara non c'e' piu': si chiude, o al suo posto ne resterebbe aperta un'altra. */
const onApplied = (x: CoachProposal) => { if (x.kind === "race" && !x.value) onRemovedRace(); };
const onRemovedRace = () => { if (layer.value.value) layer.close(); first.value = firstPart(); };

// ---------- Salvataggio ----------
// Salvando le gare si riordinano per data: quella aperta resta aperta, al suo posto nuovo.
const openRace = computed(() => (race.value === null ? null : toRaw(p.value.goals.target_events?.[race.value]) ?? null));
watch(() => athletes.baselineSnapshot, () => {
  const kept = lastRace;
  if (!kept) return;
  const i = (p.value.goals.target_events ?? []).findIndex((e) => toRaw(e) === kept);
  if (i >= 0 && i !== race.value) afterLeaving(() => void router.replace({ query: { parte: `gara-${i}` } }));
});
let lastRace: object | null = null;
watch([p, part, () => p.value.goals.target_events?.length], () => { lastRace = openRace.value; }, { immediate: true });

/** Gli errori si vedono dopo un salvataggio rifiutato, e spariscono appena il valore torna giusto. */
const tried = ref(false);
const errors = computed<Record<string, string>>(() => (tried.value ? Object.fromEntries(profileErrors(p.value, athletes.athletes[athletes.currentId ?? ""], today.value).map((e) => [e.path, e.text])) : {}));
const wrong = computed(() => new Set([...Object.keys(errors.value).map((path) => rowOfPart(partOfError(path))), ...(nameMissing.value ? ["dati"] : [])]));
const nameMissing = computed(() => athletes.nameRequiredAttempts > 0 && !p.value.identity.nome?.trim());
watch(() => [athletes.currentId, athletes.baselineSnapshot], () => { tried.value = false; });
function focusField(path: string) {
  let tries = 0;
  const go = () => {
    const all = [...document.querySelectorAll<HTMLElement>(`[data-path="${path}"]`)];
    // Il campo puo' stare in una piega chiusa.
    for (const x of all) { const fold = x.closest("details"); if (fold && !fold.open) fold.open = true; }
    const el = all.find((x) => x.offsetParent);
    if (el) { el.scrollIntoView({ block: "center" }); el.focus({ preventScroll: true }); } else if (tries++ < 20) requestAnimationFrame(go);
  };
  requestAnimationFrame(go);
}
const showWrong = (path: string) => afterLeaving(() => { tried.value = true; void open(partOfError(path)).then(() => focusField(path)); });
watch(() => athletes.rejected.attempts, () => { if (athletes.rejected.path) showWrong(athletes.rejected.path); });
watch(() => athletes.nameRequiredAttempts, (n) => { if (n) showWrong("identity.nome"); });
// Arrivando da un'altra pagina: dove si e' provato a salvare (?campo=), o da un link a una parte.
onMounted(() => {
  const field = route.query.campo;
  if (typeof field === "string") { tried.value = true; focusField(field); } else if (route.query.sezione) heading.value?.focus({ preventScroll: true });
});
</script>

<template>
  <section class="nx-week nx-profile" :class="{ chosen: phone && asked }">
    <div class="nx-week-list">
      <h2 class="visually-hidden">Scheda</h2>
      <p v-if="discarded" class="nx-note" role="status">Modifiche annullate. <button type="button" class="nx-link" @click="emit('restore')">Rimetti</button></p>
      <ProfileRows :open="part" :differences="difference" :key-text="keyText" :key-strong="keyInvalid || !hasKey" :wrong="wrong" @open="open" @race="addRace" />
    </div>
    <div class="nx-week-side">
      <template v-if="part">
        <button type="button" class="nx-back" @click="layer.close()"><ChevronLeft :size="20" aria-hidden="true" />Scheda</button>
        <p v-if="discarded && phone" class="nx-note" role="status">Modifiche annullate. <button type="button" class="nx-link" @click="emit('restore')">Rimetti</button></p>
        <div class="nx-side-head"><h2 ref="heading" class="nx-side-title" tabindex="-1"><component :is="disciplineIcon(sport)" v-if="sport" :size="24" aria-hidden="true" />{{ title }}</h2>
          <PartGuide v-if="guides.length" :key="part" :guides="guides" /></div>
        <ProfileProposal v-for="x in askHere" :key="x.id" :proposal="x" @applied="onApplied(x)" />
        <ProfileThresholdPart v-if="sport" :key="`${athletes.currentId}-${sport}`" :sport="sport" :errors="errors" :alignment="alignment" @open="open" />
        <ProfileRacePart v-else-if="race !== null" :key="`gara-${race}`" :index="race" :errors="errors" :has-key="hasKey && !keyInvalid" @removed="onRemovedRace" />
        <ProfileFoundRaces v-else-if="part === 'calendario'" @open="open" />
        <ProfileDaysPart v-else-if="part === 'giorni'" :errors="errors" />
        <ProfileAbsencesPart v-else-if="part === 'assenze'" :athlete-id="athletes.currentId!" :has-key="hasKey" />
        <ProfileAccessPart v-else-if="part === 'accesso'" :athlete-id="athletes.currentId!" @open="(x, field) => void open(x).then(() => field && focusField(field))" />
        <ProfileMorePart v-else-if="isNamedPart(part)" :part="part as Exclude<NamedPart, 'giorni' | 'assenze' | 'calendario' | 'accesso'>" :errors="errors" :key-text="keyText" :key-invalid="keyInvalid" :name-missing="nameMissing" @export="emit('export')" @remove="emit('remove')" />
      </template>
    </div>
    <AbsenceFlow v-if="athletes.currentId" :key="athletes.currentId" :athlete-id="athletes.currentId" />
    <RaceFlow v-if="athletes.currentId" :key="`gare-${athletes.currentId}`" :athlete-id="athletes.currentId" />
  </section>
</template>
