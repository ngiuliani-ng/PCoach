<script setup lang="ts">
// La seduta scelta nella Settimana (ADR 0092): disegno, parti, nota e i comandi di tutti i giorni. Giorno e durata si
// salvano subito in PCoach; all'atleta non arriva nulla senza il riepilogo. Il resto e' in «Modifica la seduta».
import { computed, onBeforeUnmount, ref, toRef, watch } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute } from "vue-router";
import { ChevronLeft, ChevronRight, CircleAlert, Minus, Plus } from "lucide-vue-next";
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import { blockSeconds, contentOf, hasZoneRange, stepSeconds, timeByZone, validateWorkout, workoutDistance, workoutTotals, zoneLabel, type WorkoutContent, type WorkoutStep } from "@shared/workouts/structure.ts";
import { firstHighZone } from "@shared/workouts/intensity.ts";
import { manualLoad } from "@shared/workouts/manualActivity.ts";
import { nextMinutesStep, MINUTES_STEP, sessionMinutes, withMinutes } from "../../domain/sessionMinutes";
import { dayText, hoursText, mainWork, minutesOf } from "../../domain/sessionText";
import { rowWord } from "../../domain/weekRow";
import { workoutBands } from "../../domain/weekSummary";
import { activitySummary, formatMeters, lacksRpe, ROLE_LABELS, TARGET_LABELS } from "../../domain/workoutState";
import { missingScaleNote, scaleFor, targetRange, thresholdLabel, zoneColor } from "../../domain/zoneTargets";
import { isActiveStatus } from "../../domain/regeneration";
import { disciplineIcon, formatDate, formatLongDate } from "../../constants";
import { useAthletesStore } from "../../stores/athletes";
import { useSettingsStore } from "../../stores/settings";
import { useWorkoutsStore, type WorkoutRecord } from "../../stores/workouts";
import { showToast } from "../../composables/useToast";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { useMarkDone } from "../../composables/useMarkDone";
import { useSessionChecks } from "../../composables/useSessionChecks";
import { useToday } from "../../composables/useToday";
import { useWeekResults } from "../../composables/useWeekResults";
import { inLine, savedHere } from "../../composables/useSaveLine";
import { leaveAfter, useUnsaved } from "../../composables/useUnsaved";
import ActivityChoiceDialog from "./ActivityChoiceDialog.vue";
import SessionHistory from "./SessionHistory.vue";
import SessionShape from "./SessionShape.vue";
import MarkDoneDialog from "./MarkDoneDialog.vue";
import AddRpe from "./AddRpe.vue";

const props = defineProps<{ workoutId: string; previous: string | null; next: string | null; back: string }>();
const emit = defineEmits<{ (e: "open", id: string): void; (e: "back"): void; (e: "edit"): void; (e: "send", id: string): void }>();
const store = useWorkoutsStore();
const athletes = useAthletesStore();
const settings = useSettingsStore();

const today = useToday();
const { profile, pace, limits, dayIssue, reviewPatch } = useSessionChecks(toRef(props, "workoutId"));
const w = computed<WorkoutRecord>(() => store.byId(props.workoutId)!);
const row = computed(() => store.syncRows[props.workoutId]);
const { nowOf } = useWeekResults();
const counted = computed(() => (w.value ? nowOf(w.value) : null));
const word = computed(() => rowWord(w.value, row.value, today.value, store.neverSent(w.value), counted.value?.group));
/** Il feedback ha riconosciuto l'attivita', ma non con certezza: sulla seduta non c'e' scritto nulla (ADR 0090). */
const uncertain = computed(() => !w.value.completed_at && (counted.value?.group === "done" || counted.value?.group === "partial"));
const closed = computed(() => !isActiveStatus(w.value.status));
const done = computed(() => !!w.value.completed_at);
/** Si sposta e si accorcia cio' che l'atleta deve ancora fare. */
const editable = computed(() => !closed.value && !done.value && w.value.planned_date >= today.value);
const canMarkDone = computed(() => w.value.status === "approved" && !done.value && w.value.planned_date <= today.value);
const hasKey = computed(() => !!profile.value?.integrations?.intervals_icu_api_key?.trim());
const canSendAlone = computed(() => hasKey.value && editable.value && !w.value.needs_review && (word.value?.text === "bozza" || word.value?.text === "da inviare" || word.value?.text === "non partita"));

// ---------- Un salvataggio alla volta, in ordine ----------
let saved = w.value.revision;
/** Mentre salva da qui, la revisione nuova e' la sua: non e' una modifica arrivata da un'altra parte. */
let own = false;
async function save(patch: Partial<WorkoutRecord>) {
  own = true;
  const r = await store.update(props.workoutId, patch, null, saved);
  own = false;
  if (r.ok) savedHere.set(props.workoutId, (saved = r.value.revision));
  else if (r.conflict) restart();
  return r;
}
/** Un comando aspetta cio' che si sta salvando; se quello non riesce, si ferma. */
async function run(job: () => Promise<void>) {
  await inLine(props.workoutId, async () => {
    if (!(await saveMinutes())) return;
    own = true;
    try { await job(); } finally { own = false; }
    const now = store.byId(props.workoutId);
    if (now && now.revision !== saved) restart();
  });
}

// ---------- Durata: si salva quando il coach smette di toccare ----------
const SAVE_MS = 600;
const base = ref<WorkoutContent>(contentOf(w.value));
/** Passi da 5 minuti da `base`, scelti e salvati: `base` resta la stessa, cosi' tornando indietro la seduta e' identica. */
const at = ref(0);
const savedAt = ref(0);
const waiting = computed(() => at.value !== savedAt.value);
function restart() {
  const now = store.byId(props.workoutId);
  if (!now) return;
  saved = now.revision;
  base.value = contentOf(now);
  at.value = savedAt.value = 0;
}
// Cambiata da un'altra parte: si riparte da com'e' adesso. Con un passo in sospeso lo dice il salvataggio.
watch(() => w.value?.revision, (r) => {
  if (r === undefined || r === saved || own) return;
  if (!waiting.value) return restart();
  // Salvata da qui prima di riaprire il riquadro: il passo toccato adesso si aggiunge a quella.
  if (r === savedHere.get(props.workoutId)) { const more = at.value - savedAt.value; restart(); at.value = more; }
});
const rules = computed(() => settings.savedLoadRules);
const start = computed(() => sessionMinutes(base.value, pace.value));
const shown = computed<WorkoutContent>(() => (at.value ? withMinutes(base.value, start.value + at.value * MINUTES_STEP, rules.value, pace.value) : base.value));
const less = computed(() => nextMinutesStep(base.value, at.value, -1, rules.value, pace.value));
const more = computed(() => nextMinutesStep(base.value, at.value, 1, rules.value, pace.value));
const minutes = computed(() => minutesOf(shown.value, pace.value));
let timer: ReturnType<typeof setTimeout> | undefined;
function step(to: number | null) {
  if (to === null) return;
  at.value = to;
  clearTimeout(timer);
  timer = setTimeout(() => void flush(), SAVE_MS);
}
/** Salva finche' c'e' un passo in sospeso, compresi quelli toccati nel frattempo. */
async function saveMinutes(): Promise<boolean> {
  while (waiting.value) {
    clearTimeout(timer);
    if (!w.value) return false;
    const goal = at.value;
    const { title, structure, duration_min } = shown.value;
    const r = await save({ title, structure, duration_min, ...reviewPatch({ ...shown.value, planned_date: w.value.planned_date }) });
    if (r.ok) { savedAt.value = goal; continue; }
    if (!r.conflict) at.value = savedAt.value;
    showToast(r.message, "error");
    return false;
  }
  return true;
}
const flush = () => inLine(props.workoutId, saveMinutes);
onBeforeUnmount(() => void flush());
// Cambiando atleta le sedute di questo escono dalla memoria: prima si salva.
const route = useRoute();
onBeforeRouteUpdate((to) => to.params.id === route.params.id || leaveAfter(flush().then(() => true)));
onBeforeRouteLeave(() => leaveAfter(flush().then(() => true)));

// ---------- Giorno ----------
const week = computed(() => Array.from({ length: 7 }, (_, i) => addDaysISO(weekStartISO(w.value.planned_date), i)));
/** Il giorno scelto finche' non e' salvato; se non si salva torna quello di prima. */
const going = ref<string | null>(null);
const day = computed(() => going.value ?? w.value.planned_date);
useUnsaved(computed(() => waiting.value || going.value !== null));
let failures = 0;
const issue = computed(() => (editable.value ? dayIssue({ ...shown.value, planned_date: day.value }) : null));
async function moveTo(to: string) {
  going.value = to;
  await run(async () => {
    // Con piu' giorni scelti di seguito vale l'ultimo.
    if (going.value !== to || to === w.value.planned_date) return;
    const r = await save({ planned_date: to, slot: store.freeSlot(to, props.workoutId), ...reviewPatch({ ...shown.value, planned_date: to }) });
    if (!r.ok) { failures++; showToast(r.message, "error"); }
  });
  if (going.value === to) going.value = null;
}

// ---------- Togli, rimetti, svolta ----------
const remove = () => run(async () => {
  const r = await store.cancel(props.workoutId, "");
  showToast(r.ok ? "Seduta tolta." : r.message, r.ok ? "info" : "error");
});
/** Se il calendario ha ancora quella approvata torna com'era; altrimenti rientra come bozza. */
const putBack = () => run(async () => {
  const still = row.value?.pending_delete && row.value.remote_event_id != null;
  const r = still ? await store.update(props.workoutId, { status: "approved", slot: store.freeSlot(w.value.planned_date, props.workoutId) }, "Rimessa") : await store.restore(props.workoutId);
  showToast(r.ok ? (still ? "Seduta rimessa." : "Seduta rimessa come bozza.") : r.message, r.ok ? "info" : "error");
});
/** Una bozza che l'atleta non ha mai avuto non lascia traccia: si elimina. */
const neverHad = computed(() => w.value.status === "draft" && !row.value);
async function deleteDraft() {
  if (!(await confirmDialog("Eliminare questa bozza? L'atleta non l'ha mai avuta, e non resta nello storico.", { confirmLabel: "Elimina la bozza", cancelLabel: "Mantieni" }))) return;
  await run(async () => {
    const r = await store.deleteDraft(props.workoutId);
    showToast(r.ok ? "Bozza eliminata." : r.message, r.ok ? "info" : "error");
  });
}
/** Manca qualcosa per poterla inviare: un nome, una durata, una zona. */
const broken = computed(() => !closed.value && !done.value && Object.keys(validateWorkout(w.value)).length > 0);
/** Approvata adesso, inviata quando il coach vuole. */
const canApprove = computed(() => w.value.status === "draft" && !w.value.needs_review && !broken.value);
const approve = () => run(async () => {
  const r = await store.approve([props.workoutId]);
  showToast(r.ok ? "Seduta approvata." : r.message, r.ok ? "info" : "error");
});
/** Il coach ha letto il motivo e la tiene com'e': puo' partire. */
const canAccept = computed(() => !!w.value.needs_review && !closed.value && !broken.value);
const accept = () => run(async () => {
  const r = await save({ needs_review: null });
  if (!r.ok) showToast(r.message, "error");
});
const canReset = computed(() => word.value?.text === "da inviare" && row.value?.remote_event_id != null && row.value.synced_revision > 0);
const resetting = ref(false);
async function toSent() {
  resetting.value = true;
  try {
    await run(async () => {
      const r = await store.backToSent(props.workoutId);
      showToast(r.ok ? "È di nuovo quella che ha l'atleta." : r.message, r.ok ? "info" : "error");
    });
  } finally { resetting.value = false; }
}
/** Prima di andare altrove si finisce di salvare; se qualcosa non e' andato si resta. */
async function settled(): Promise<boolean> {
  const before = failures;
  return (await flush()) && failures === before;
}
async function send() {
  if (await settled()) emit("send", props.workoutId);
}
async function edit() {
  if (await settled()) emit("edit");
}
const marking = ref(false);
const tellDone = useMarkDone();
const markDone = (rpe: number) => run(async () => {
  marking.value = false;
  await tellDone(props.workoutId, rpe);
});

// ---------- Com'e' andata ----------
const manual = computed(() => done.value && w.value.completion_source === "manual");
const chosenCount = computed(() => (done.value && !manual.value ? w.value.activity_choice?.included.length ?? 0 : 0));
/** Il carico registrato su Intervals.icu per una seduta segnata a mano. */
const load = computed(() => (w.value.activity_rpe != null ? manualLoad(minutes.value, w.value.activity_rpe) : null));
const choosing = ref(false);
const canChoose = computed(() => hasKey.value && !manual.value && w.value.status === "approved" && (done.value || w.value.planned_date <= today.value));
const markUndone = () => run(async () => {
  const r = await store.markUndone(props.workoutId);
  if (!r.ok) return showToast(r.message, "error");
  if (r.value.left) showToast("Seduta non svolta. Senza chiave l'attività resta su Intervals.icu: toglila da lì.", "error");
});
const registering = ref(false);
const register = (rpe: number) => run(async () => {
  registering.value = false;
  const r = await store.markDone(props.workoutId, rpe);
  if (!r.ok) return showToast(r.message, "error");
  if (r.value.icu === "failed") showToast(`Non registrata su Intervals.icu: ${r.value.icuMessage}`, "error");
  else showToast("Seduta registrata su Intervals.icu.");
});
async function choose() { choosing.value = await settled(); }
function onChosen() {
  choosing.value = false;
  showToast(w.value.completed_at ? "Attività della seduta aggiornate." : "La seduta non risulta svolta.");
}

// ---------- Che cosa l'atleta ha adesso ----------
/** Bozza o da verificare: finche' non parte, sul calendario resta cio' che c'era. */
const older = computed(() => {
  if (closed.value || done.value || w.value.planned_date < today.value) return "";
  const replaced = store.workouts.find((x) => x.superseded_by === w.value.id && store.syncRows[x.id]?.pending_delete);
  if (replaced) return `Sul calendario c'è ancora «${replaced.title}», ${dayText(replaced.planned_date)}.`;
  return (w.value.status === "draft" || w.value.needs_review) && row.value?.remote_event_id != null ? "Sul calendario c'è ancora quella di prima." : "";
});
const replacement = computed(() => (w.value.superseded_by ? store.byId(w.value.superseded_by) : null));

// ---------- Che cosa c'e' dentro ----------
const zones = computed(() => {
  const list = timeByZone(shown.value, pace.value);
  const top = Math.max(1, ...list.map((z) => z.seconds));
  const all = list.reduce((t, z) => t + z.seconds, 0) || 1;
  return list.map((z) => ({ zone: z.zone, name: z.zone ? `Z${z.zone}` : "Senza zona", time: `${hoursText(z.seconds / 60)}, ${Math.round((z.seconds / all) * 100)}%`, width: (z.seconds / top) * 100 }));
});
/** Distanza e somma delle zone alte: un tocco sotto il disegno, insieme ai minuti in zona. */
const totals = computed(() => {
  const d = workoutDistance(shown.value, pace.value);
  const bands = workoutBands(w.value, settings.settings.zone_models, limits.value);
  const first = bands ? firstHighZone(bands) : null;
  const high = first === null ? 0 : timeByZone(shown.value, pace.value).reduce((t, z) => t + (z.zone !== null && z.zone >= first ? z.seconds : 0), 0);
  return [d ? `${d.estimated ? "circa " : ""}${formatMeters(d.meters)}` : "", first === null ? "" : `Z${first} e oltre: ${hoursText(high / 60)}`].filter(Boolean);
});
/** Da dove vengono watt, passo e minuti stimati. */
const sources = computed(() => {
  const { discipline, primary_target: metric } = w.value;
  const label = thresholdLabel(discipline, metric, scales.value);
  const since = scaleFor(discipline, metric, scales.value)?.since;
  const t = workoutTotals(shown.value, pace.value);
  return [
    label ? `${label}${since ? `, rilevazione del ${formatDate(since)}` : ""}.` : missingScaleNote(discipline, metric, scales.value) ?? (TARGET_LABELS[metric] ? `Zone in ${TARGET_LABELS[metric].toLowerCase()}.` : ""),
    t.distanceSeconds ? `${t.allDistance ? "Durata stimata" : `${hoursText(t.distanceSeconds / 60)} stimati dai ${formatMeters(t.meters)}`} ${t.paceFromThreshold ? "dal passo delle zone" : "con un passo medio"}.` : "",
    hasZoneRange(shown.value.structure) ? "Un blocco su più zone conta in parti uguali in ciascuna." : ""
  ].filter(Boolean);
});
const scales = computed(() => athletes.zoneScalesAt(w.value.athlete_id, w.value.planned_date));
const length = (s: WorkoutStep) => (s.duration.type === "distance" ? formatMeters(s.duration.meters) : s.duration.seconds < 60 ? `${s.duration.seconds} s` : s.duration.seconds % 60 ? `${Math.floor(s.duration.seconds / 60)}:${String(s.duration.seconds % 60).padStart(2, "0")} min` : hoursText(s.duration.seconds / 60));
const zone = (s: WorkoutStep) => (s.target?.sweet_spot ? "Sweet Spot" : zoneLabel(s.target));
const range = (s: WorkoutStep) => targetRange(s.target, w.value.discipline, w.value.primary_target, scales.value);
const guess = (s: WorkoutStep) => (s.duration.type === "distance" ? `circa ${hoursText(stepSeconds(s, w.value.discipline, pace.value) / 60)}` : "");
const describe = (s: WorkoutStep) => ({ what: `${length(s)} ${zone(s) || "senza zona"}`, how: [guess(s), range(s), s.cue].filter(Boolean).join(". ") });
const parts = computed(() => (shown.value.structure?.steps ?? []).map((b) => b.kind === "step"
  ? { name: ROLE_LABELS[b.role] ?? "", total: "", steps: [describe(b)] }
  : { name: `${b.count} volte${b.label ? `, ${b.label}` : ""}`, total: `${hoursText(blockSeconds(b, w.value.discipline, pace.value) / 60)} in tutto`, steps: b.steps.map(describe) }));
/** Tutti i motivi, anche quando la parola accanto al nome ne dice uno solo. */
const reasons = computed(() => {
  if (closed.value && !row.value?.pending_delete) return [];
  const sending = !done.value && (w.value.planned_date >= today.value || closed.value);
  return [closed.value ? null : w.value.needs_review, sending && row.value?.state === "error" ? row.value.last_error : null, sending && !closed.value ? row.value?.last_warning : null].filter((t): t is string => !!t);
});
</script>

<template>
  <article class="nx-session" :aria-label="w.title">
    <div class="nx-session-nav">
      <button type="button" class="nx-back" @click="emit('back')"><ChevronLeft :size="20" aria-hidden="true" />{{ back }}</button>
      <button type="button" class="nx-arrow" aria-label="Seduta prima" :disabled="!previous" @click="previous && emit('open', previous)"><ChevronLeft :size="20" aria-hidden="true" /></button>
      <button type="button" class="nx-arrow" aria-label="Seduta dopo" :disabled="!next" @click="next && emit('open', next)"><ChevronRight :size="20" aria-hidden="true" /></button>
    </div>
    <h2><component :is="disciplineIcon(w.discipline)" :size="25" aria-hidden="true" />{{ shown.title }}</h2>
    <p class="nx-session-facts">
      <span>{{ formatLongDate(w.planned_date) }}</span>
      <span>{{ hoursText(minutes) }}</span>
      <span v-if="mainWork(shown, pace)">{{ mainWork(shown, pace) }}</span>
      <b v-if="word" :class="word.tone">{{ word.text }}</b>
    </p>
    <p v-if="done && activitySummary(w, minutes * 60)" class="nx-session-facts"><span>{{ activitySummary(w, minutes * 60) }}</span><span v-if="chosenCount">{{ chosenCount === 1 ? "attività scelta da te" : `${chosenCount} attività scelte da te` }}</span></p>
    <p v-for="r in reasons" :key="r" class="nx-reason"><CircleAlert :size="20" aria-hidden="true" />{{ r }}</p>
    <p v-if="broken" class="nx-reason"><CircleAlert :size="20" aria-hidden="true" />Ha dati da correggere: apri «Modifica la seduta».</p>
    <div v-if="canAccept"><button type="button" class="nx-button" @click="accept">Va bene così</button></div>
    <p v-if="older" class="nx-note">{{ older }}</p>
    <p v-if="w.status === 'superseded'" class="nx-note">Sostituita<template v-if="replacement"> da <button type="button" class="nx-link" @click="emit('open', replacement.id)">{{ replacement.title }}, {{ dayText(replacement.planned_date) }}</button></template>.</p>
    <p v-if="word?.text === 'mai inviata'" class="nx-note">Quel giorno l'atleta non l'aveva sul calendario: non conta.</p>
    <p v-if="uncertain" class="nx-note">L'attività è abbinata per giorno e sport, non con certezza.<template v-if="canChoose"> Con «Scegli l'attività» la confermi.</template></p>
    <p v-if="manual && w.completed_activity_id" class="nx-note">Segnata a mano e registrata su Intervals.icu<template v-if="load !== null">, carico {{ load }}</template>.</p>
    <p v-if="manual && !w.completed_activity_id && hasKey" class="nx-note">Segnata a mano: il grafico del carico non la conta. <button type="button" class="nx-link" @click="registering = true">Registrala su Intervals.icu</button></p>

    <SessionShape :workout="shown" :scale="Math.max(minutes, w.activity_minutes ?? 0, 1)" :pace="pace" :height="170" :done="w.activity_minutes ?? counted?.minutes ?? null" :hollow="closed" fit />
    <ol v-if="parts.length" class="nx-parts">
      <li v-for="(p, i) in parts" :key="i"><span>{{ p.name }}<small v-if="p.total">{{ p.total }}</small></span><div><p v-for="(s, j) in p.steps" :key="j"><b>{{ s.what }}</b><small v-if="s.how">{{ s.how }}</small></p></div></li>
    </ol>
    <p v-if="w.objective" class="nx-text">{{ w.objective }}</p>
    <p v-if="w.notes_for_athlete" class="nx-text">«{{ w.notes_for_athlete }}»</p>

    <div class="nx-commands">
      <button v-if="w.status === 'cancelled'" type="button" class="nx-button" @click="putBack">Rimetti la seduta</button>
      <template v-if="editable">
        <fieldset class="nx-days">
          <legend>Giorno</legend>
          <label v-for="d in week" :key="d"><input type="radio" name="giorno-seduta" :value="d" :checked="d === day" :disabled="d < today" @change="moveTo(d)" /><span>{{ dayText(d).split(" ")[0] }}<b>{{ dayText(d).split(" ")[1] }}</b></span></label>
        </fieldset>
        <div v-if="less !== null || more !== null" class="nx-stepper" role="group" aria-label="Durata">
          <span>Durata</span>
          <button type="button" aria-label="Accorcia" :disabled="less === null || resetting" @click="step(less)"><Minus :size="20" aria-hidden="true" /></button>
          <output aria-live="polite">{{ hoursText(minutes) }}</output>
          <button type="button" aria-label="Allunga" :disabled="more === null || resetting" @click="step(more)"><Plus :size="20" aria-hidden="true" /></button>
        </div>
        <p v-if="issue" class="nx-note" role="status">{{ issue }}</p>
      </template>
      <div class="nx-command-row">
        <button v-if="canMarkDone" type="button" class="nx-button" @click="marking = true">Segna come svolta</button>
        <button v-if="canSendAlone" type="button" class="nx-button" @click="send">{{ w.status === "draft" ? "Approva e invia solo questa" : "Invia solo questa" }}</button>
        <button v-if="canChoose" type="button" class="nx-button" @click="choose">{{ done ? "Cambia attività" : "Scegli l'attività" }}</button>
        <button v-if="!closed" type="button" class="nx-button" data-edit @click="edit">Modifica la seduta</button>
        <button v-if="canApprove" type="button" class="nx-link" @click="approve">{{ hasKey ? "Approva senza inviare" : "Approva solo questa" }}</button>
        <button v-if="canReset" type="button" class="nx-link" @click="toSent">Torna a quella che ha l'atleta</button>
        <button v-if="manual" type="button" class="nx-link" @click="markUndone">Non l'ha svolta</button>
        <button v-if="neverHad" type="button" class="nx-link" @click="deleteDraft">Elimina la bozza</button>
        <button v-else-if="!closed && !done" type="button" class="nx-link" @click="remove">Togli la seduta</button>
        <AddRpe v-if="done && lacksRpe(w) && hasKey" :workout-id="w.id" :title="w.title" />
      </div>
      <div>
        <details v-if="parts.length" class="nx-fold">
          <summary>Minuti in zona</summary>
          <p v-if="totals.length" class="nx-session-facts"><span v-for="t in totals" :key="t">{{ t }}</span></p>
          <ul class="nx-zone-times"><li v-for="z in zones" :key="z.name"><b>{{ z.name }}</b><i :style="{ width: `${z.width}%`, background: zoneColor(z.zone) }" aria-hidden="true"></i><span>{{ z.time }}</span></li></ul>
          <p v-if="sources.length" class="nx-note">{{ sources.join(" ") }}</p>
        </details>
        <SessionHistory :workout-id="w.id" />
      </div>
    </div>
    <Teleport to="body">
      <MarkDoneDialog v-if="marking" :title="w.title" @confirm="markDone" @cancel="marking = false" />
      <MarkDoneDialog v-if="registering" :title="w.title" :initial="w.activity_rpe" :heading="`Registrare «${w.title}» su Intervals.icu?`" confirm-label="Registra su Intervals.icu" @confirm="register" @cancel="registering = false" />
      <ActivityChoiceDialog v-if="choosing" :workout-id="w.id" :planned-seconds="minutes * 60" @saved="onChosen" @cancel="choosing = false" />
    </Teleport>
  </article>
</template>
