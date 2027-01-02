<script setup lang="ts">
// La Scheda da leggere (ADR 0095): quanto vale, per che cosa si prepara, quando puo' allenarsi e che cosa sapere. Ogni riga
// apre la sua parte accanto.
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { Check, Plus } from "../ui/icons";
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import { DISCIPLINE_ICONS, disciplineLabel, formatDate, INTENSITY_OPTIONS, LEVEL_OPTIONS, LIFESTYLE_FACTOR_OPTIONS, OBJECTIVE_OPTIONS } from "../../constants";
import { daysSpan, limitText, limitWhen } from "../../domain/absenceChanges";
import { accessLine } from "../../domain/access";
import { useAbsencesStore } from "../../stores/absences";
import { useAccessStore } from "../../stores/access";
import { useAthletesStore } from "../../stores/athletes";
import { useProposalsStore } from "../../stores/proposals";
import { useRacesStore } from "../../stores/races";
import { useWorkoutsStore } from "../../stores/workouts";
import { useIntervalsSync } from "../../composables/useIntervalsSync";
import { useMethodology } from "../../composables/useMethodology";
import { useToday } from "../../composables/useToday";
import { isPastEvent } from "../../domain/athlete";
import { hasTwoWeeks, usualFinder, usualNames } from "../../domain/usualWeeks";
import { changedRows, sportsWithThreshold, THRESHOLD_UNIT, thresholdCell, weekDays } from "../../domain/profileView";
import { isAlready, proposalPart, raceNameOf } from "../../domain/proposals";
import { isActiveStatus } from "../../domain/regeneration";
import { hoursText } from "../../domain/sessionText";
import type { RaceAsk } from "@shared/access/proposals.ts";
import { workoutTotals, type WorkoutContent } from "@shared/workouts/structure.ts";
import FactRow from "../ui/FactRow.vue";
import InfoTip from "../ui/InfoTip.vue";
import RaceBadge from "./RaceBadge.vue";
import SessionShape from "./SessionShape.vue";

const props = defineProps<{
  /** Parte aperta accanto. */
  open: string | null;
  /** Differenze con Intervals.icu, per sport: «4:10 /km su Intervals.icu». */
  differences: Partial<Record<string, string>>;
  keyText: string;
  keyStrong: boolean;
  /** Righe con un valore da correggere. */
  wrong: Set<string>;
}>();
const emit = defineEmits<{ open: [part: string]; race: [] }>();

const athletes = useAthletesStore();
const workouts = useWorkoutsStore();
const today = useToday();
const { own, known, values: method } = useMethodology();
const p = computed(() => athletes.currentProfile!);
const changed = computed(() => changedRows(p.value, athletes.athletes[athletes.currentId ?? ""]));
const labelOf = (options: readonly (readonly [string, string])[], v: unknown) => options.find(([k]) => k === v)?.[1] ?? "";

const cells = computed(() => sportsWithThreshold(p.value).map((s) => {
  const cell = thresholdCell(p.value, s, today.value);
  const other = athletes.isDirty ? undefined : props.differences[s];
  return { ...cell, ...(other ? { note: other, strong: true } : {}) };
}));

// ---------- Gare ----------
const showPast = ref(false);
const races = computed(() => (p.value.goals.target_events ?? []).map((e, i) => ({ e, part: `gara-${i}`, past: isPastEvent(e, today.value) }))
  .sort((a, b) => (a.e.date || "9").localeCompare(b.e.date || "9")));
const past = computed(() => races.value.filter((r) => r.past));
const raceStore = useRacesStore();
/** Senza una chiave che vale non parte niente: lo dice la sua riga. Vale quella salvata, che e' quella che usa il server. */
const sync = useIntervalsSync();
const canSend = computed(() => !!athletes.athletes[athletes.currentId ?? ""]?.integrations?.intervals_icu_api_key?.trim() && sync.savedStatusFor(athletes.currentId) !== "invalid");
const late = computed(() => (!canSend.value ? [] : raceStore.tasksOf(athletes.currentId, today.value)));
const lateOf = (id: string | undefined) => { const t = late.value.find((x) => x.id === id && x.op !== "delete"); return !t ? "" : t.error ? "non arrivata sul calendario" : t.before ? "da aggiornare sul calendario" : "da inviare"; };
const watch = computed(() => { const w = raceStore.watchOf(athletes.currentId); return !w ? "" : w.state === "on" ? `${w.service} acceso` : w.state === "off" ? "invio all'orologio spento" : "orologio: non si sa"; });
const toRemove = computed(() => late.value.filter((t) => t.op === "delete"));
const found = computed(() => raceStore.foundOf(athletes.currentId, p.value.goals.target_events));
const foundText = computed(() => { const [n, changed] = [found.value.length, found.value.filter((f) => f.race).length]; return !changed ? `${n} solo sul suo calendario` : changed < n ? `${n} da decidere` : n === 1 ? "1 cambiata sul suo calendario" : `${n} cambiate sul suo calendario`; });
const route = useRoute();
const router = useRouter();
const removeThere = () => void router.push({ query: { ...route.query, dialogo: "gara", gara: toRemove.value.map((t) => t.id).join(",") } });
// ---------- Che cosa chiede l'atleta ----------
const asks = computed(() => useProposalsStore().openOf(athletes.currentId).filter((x) => !isAlready(x, p.value)));
const asked = (kind: string) => asks.value.some((x) => x.kind === kind);
/** Una gara che nella scheda non c'e' ancora. */
const newRaces = computed(() => asks.value.filter((x) => x.kind === "race" && !races.value.some((r) => r.e.id === x.race_id)).map((x) => ({ part: proposalPart(x), name: raceNameOf(x), date: (x.value as RaceAsk).date })));
const shownRaces = computed(() => races.value.filter((r) => !r.past || showPast.value || r.part === props.open));
/** Le gare come si leggono; una che l'atleta chiede sta al suo posto per data, e quelle della scheda non si spostano mentre si scrive. */
const raceRows = computed(() => {
  const list = shownRaces.value.map(({ e, part }) => ({
    part, priority: (e.priority ?? "C") as typeof e.priority, name: e.name?.trim() || "Gara senza nome", date: e.date ?? "",
    facts: [e.distance_or_duration, e.target_result && `obiettivo ${e.target_result}`].filter(Boolean).join(", "), asked: asks.value.some((x) => x.race_id === e.id), late: lateOf(e.id)
  }));
  for (const r of newRaces.value) {
    const at = list.findIndex((x) => x.date > r.date);
    list.splice(at < 0 ? list.length : at, 0, { ...r, priority: undefined, facts: "", asked: true, late: "" });
  }
  return list;
});

// ---------- Settimana ----------
const monday = computed(() => weekStartISO(today.value));
const pace = computed(() => (athletes.currentId ? athletes.paceContexts[athletes.currentId] : null));
const minutes = (w: WorkoutContent) => Math.round(workoutTotals(w, pace.value).seconds / 60);
const week = computed(() => workouts.workouts.filter((w) => isActiveStatus(w.status) && w.planned_date >= monday.value && w.planned_date <= addDaysISO(monday.value, 6)));
const scale = computed(() => Math.max(60, ...week.value.map(minutes)));
const days = computed(() => weekDays(p.value, monday.value, usualFinder(p.value.constraints, workouts.plans, workouts.workouts)(monday.value)).map((d) => ({ ...d, sessions: week.value.filter((w) => w.planned_date === d.date) })));
const sessions = computed(() => p.value.constraints.sessions_per_week_target);
const usual = computed(() => (hasTwoWeeks(p.value.constraints) ? Object.values(usualNames(p.value.constraints)) : null));

const objective = computed(() => { const g = p.value.goals; return (g.primary_objective === "altro" && g.primary_objective_detail) || labelOf(OBJECTIVE_OPTIONS, g.primary_objective); });
const second = computed(() => { const g = p.value.goals; return ((g.secondary_objective === "altro" && g.secondary_objective_detail) || labelOf(OBJECTIVE_OPTIONS, g.secondary_objective)).toLowerCase(); });
const factors = computed(() => (p.value.training_status?.lifestyle_factors ?? []).map((f) => labelOf(LIFESTYLE_FACTOR_OPTIONS, f)).filter(Boolean).join(", ").toLowerCase().replace(/^./, (c) => c.toUpperCase()));
const notes = computed(() => [p.value.training_status?.lifestyle_factors_note, p.value.notes_free_text].map((t) => t?.trim()).filter(Boolean));
const levels = computed(() => [...new Set(p.value.disciplines.map((d) => labelOf(LEVEL_OPTIONS, d.level).toLowerCase()))].filter(Boolean));
const person = computed(() => { const i = p.value.identity; return [typeof i.birth_year === "number" ? `${Number(today.value.slice(0, 4)) - i.birth_year} anni` : "", i.weight_kg ? `${String(i.weight_kg).replace(".", ",")} kg` : ""].filter(Boolean).join(", "); });
// ---------- Assenze e limiti ----------
const store = useAbsencesStore();
const off = computed(() => { const o = store.offOf(athletes.currentId); return [
  ...o.absences.filter((a) => a.end_date >= today.value).map((a) => ({ key: a.id, text: daysSpan(a.start_date, a.end_date), note: a.max_minutes ? `al massimo ${a.max_minutes} min` : "assente" })),
  ...o.limits.filter((l) => l.end_date >= today.value).map((l) => ({ key: l.id, text: limitText(l), note: limitWhen(l, today.value) }))
]; });
const foundCount = computed(() => store.found[athletes.currentId ?? ""]?.length ?? 0);
// ---------- Accesso ----------
const access = useAccessStore();
const entry = computed(() => (access.loaded ? accessLine(access.rowOf(athletes.currentId), new Date().toISOString()) : { text: "", strong: false }));
const DAY = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];
</script>

<template>
  <div class="nx-facts">
    <FactRow name="Soglie" tall :changed="changed.has('soglie')" :wrong="wrong.has('soglie')">
      <template #info><InfoTip label="Le soglie" text="Vale la rilevazione più recente: da lì vengono i watt e i passi delle sedute." /></template>
      <div v-if="cells.length" class="nx-values">
        <button v-for="c in cells" :key="c.sport" type="button" class="nx-value" :aria-current="open === `soglia-${c.sport}` ? 'true' : undefined" :data-part="`soglia-${c.sport}`" @click="emit('open', `soglia-${c.sport}`)">
          <span><component :is="DISCIPLINE_ICONS[c.sport]" :size="18" aria-hidden="true" />{{ disciplineLabel(c.sport) }}</span>
          <b v-if="c.value">{{ c.value }} <small>{{ THRESHOLD_UNIT[c.sport] }}</small></b><b v-else class="none">{{ c.strong ? "manca" : "nessun FTP" }}</b>
          <small v-if="c.note" :class="{ strong: c.strong }">{{ c.note }}</small>
        </button>
      </div>
      <span v-else class="nx-gray">{{ p.disciplines.length ? "nessuna: solo palestra" : "nessuno sport: aggiungilo in Discipline" }}</span>
    </FactRow>

    <FactRow name="Gare" tall :changed="changed.has('gare')" :wrong="wrong.has('gare')">
      <template #info><InfoTip label="Le gare" text="A: la gara principale, il piano cala nei giorni prima e poi riparte. B: una tappa. C: un allenamento, il piano non cambia." /></template>
      <div class="nx-races">
        <button v-for="r in raceRows" :key="r.part" type="button" :aria-current="open === r.part ? 'true' : undefined" :data-part="r.part" @click="emit('open', r.part)">
          <RaceBadge v-if="r.priority" :priority="r.priority" /><span v-else></span>
          <span>{{ r.name }}<small v-if="r.facts">{{ r.facts }}</small><small v-if="r.asked" class="late">da confermare</small><small v-if="r.late" class="late">{{ r.late }}</small></span>
          <span>{{ r.date ? formatDate(r.date, r.date.slice(0, 4) !== today.slice(0, 4)) : "senza data" }}</span>
        </button>
        <p class="nx-command-row">
          <button type="button" class="nx-link" @click="emit('race')"><Plus :size="18" aria-hidden="true" />Aggiungi una gara</button>
          <button v-if="past.length" type="button" class="nx-link" :aria-expanded="showPast" @click="showPast = !showPast">{{ showPast ? "Nascondi le passate" : past.length === 1 ? "1 passata" : `${past.length} passate` }}</button>
          <button v-if="found.length" type="button" class="nx-link" data-part="calendario" :aria-current="open === 'calendario' ? 'true' : undefined" @click="emit('open', 'calendario')">{{ foundText }}</button>
          <button v-if="toRemove.length" type="button" class="nx-link" @click="removeThere">{{ toRemove.length === 1 ? "1 da togliere dal calendario" : `${toRemove.length} da togliere dal calendario` }}</button>
        </p>
      </div>
    </FactRow>

    <FactRow name="Obiettivo" part="obiettivo" :open="open === 'obiettivo'" :changed="changed.has('obiettivo')" :wrong="wrong.has('obiettivo')" @open="emit('open', $event)"><b>{{ objective }}</b><span v-if="second" class="nx-gray">poi {{ second }}</span></FactRow>

    <FactRow name="Disponibilità" part="giorni" tall :asked="asked('days')" :open="open === 'giorni'" :changed="changed.has('giorni')" :wrong="wrong.has('giorni')" @open="emit('open', $event)">
      <template #info><InfoTip label="La disponibilità" text="Sotto ogni giorno il tempo massimo, sopra le sedute di questa settimana. Una seduta che non ci sta più torna da verificare." /></template>
      <ol class="nx-seven">
        <li v-for="(d, i) in days" :key="d.day" :class="{ off: !d.limit?.available, now: d.date === today }">
          <span>{{ d.date === today ? "oggi" : DAY[i] }} <b>{{ Number(d.date.slice(8)) }}</b></span>
          <span class="nx-seven-bars"><template v-for="w in d.sessions" :key="w.id"><span class="visually-hidden">{{ w.title }}, {{ hoursText(minutes(w)) }}. </span><SessionShape :workout="w" :scale="scale" :pace="pace" :height="26" fit /></template></span>
          <small>{{ !d.limit?.available ? "no" : d.limit.maxMinutes ? hoursText(d.limit.maxMinutes) : "libero" }}</small>
        </li>
      </ol>
      <span class="nx-gray">{{ sessions ? `${sessions} ${sessions === 1 ? "seduta" : "sedute"} a settimana` : "sedute a settimana: le decide Claude" }}<template v-if="usual">; settimane tipo «{{ usual[0] }}» e «{{ usual[1] }}»</template></span>
    </FactRow>

    <FactRow name="Assenze e limiti" part="assenze" :tall="off.length > 1" :open="open === 'assenze'" @open="emit('open', $event)">
      <div v-if="off.length" class="nx-told"><p v-for="x in off" :key="x.key"><b>{{ x.text }}</b> <span v-if="x.note" class="nx-gray">{{ x.note }}</span></p></div>
      <span v-else class="nx-gray">nessuno</span>
      <small v-if="foundCount" class="nx-off-found">{{ foundCount === 1 ? "1 solo sul suo calendario" : `${foundCount} solo sul suo calendario` }}</small>
    </FactRow>

    <FactRow name="Da sapere" part="sapere" :asked="asked('about')" :tall="!!notes.length" :open="open === 'sapere'" :changed="changed.has('sapere')" :wrong="wrong.has('sapere')" @open="emit('open', $event)">
      <template #info><InfoTip label="Che cosa legge Claude" text="Claude legge fattori e note ogni volta che genera un piano: niente motivi di salute." /></template>
      <div v-if="factors || notes.length" class="nx-told"><b v-if="factors">{{ factors }}</b><p v-for="(t, i) in notes" :key="i">{{ t }}</p></div><span v-else class="nx-gray">niente</span>
    </FactRow>
    <FactRow name="Discipline" part="discipline" :open="open === 'discipline'" :changed="changed.has('discipline')" :wrong="wrong.has('discipline')" @open="emit('open', $event)">
      <b>{{ p.disciplines.map((d) => disciplineLabel(d.sport).toLowerCase()).join(", ") || "nessuna" }}</b><span v-if="levels.length === 1" class="nx-gray">{{ levels[0] }}</span>
    </FactRow>
    <FactRow name="Metodologia" part="metodologia" :open="open === 'metodologia'" :changed="changed.has('metodologia')" :wrong="wrong.has('metodologia')" @open="emit('open', $event)">
      <span v-if="!known" class="nx-gray">come tutti: Impostazioni non lette</span>
      <template v-else><b>{{ labelOf(INTENSITY_OPTIONS, method.intensity_distribution_model) }}</b><span class="nx-gray">ciclo {{ method.load_deload_pattern || "da scegliere" }}, {{ own ? "solo sua" : "come tutti" }}</span></template>
    </FactRow>
    <FactRow name="Dati personali" part="dati" :open="open === 'dati'" :changed="changed.has('dati')" :wrong="wrong.has('dati')" @open="emit('open', $event)"><b v-if="person">{{ person }}</b><span v-else class="nx-gray">da completare</span></FactRow>
    <FactRow name="Intervals.icu" part="intervals" :open="open === 'intervals'" :changed="changed.has('intervals')" :wrong="wrong.has('intervals')" @open="emit('open', $event)"><b v-if="keyStrong">{{ keyText }}</b><span v-else class="nx-ok"><Check v-if="keyText === 'Chiave valida'" :size="17" aria-hidden="true" />{{ keyText }}</span><span v-if="watch && !keyStrong" class="nx-gray">{{ watch }}</span></FactRow>
    <FactRow v-if="athletes.currentId" name="Accesso" part="accesso" :open="open === 'accesso'" @open="emit('open', $event)">
      <template #info><InfoTip label="L'accesso dell'atleta" text="Per far entrare l'atleta in PCoach copi un collegamento e lo mandi tu: PCoach non manda email." /></template>
      <b v-if="entry.strong">{{ entry.text }}</b><span v-else class="nx-gray">{{ entry.text }}</span>
    </FactRow>
    <FactRow name="Esporta, elimina" part="gestione" :open="open === 'gestione'" @open="emit('open', $event)" />
  </div>
</template>
