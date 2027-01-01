<script setup lang="ts">
// Modifica completa di una seduta (ADR 0092): si tocca un blocco nel disegno e si cambia quello. Ogni modifica si salva
// da sola in PCoach, e l'atleta non riceve nulla senza il riepilogo. Con un errore la modifica non si salva finche' non e'
// corretta, e uscendo la pagina lo chiede.
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, toRaw, toRef, watch } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate, type RouteLocationNormalized } from "vue-router";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronLeft, CircleAlert, Duplicate, Info, Minus, Pencil, Plus, Repeat, TriangleAlert, Undo } from "../ui/icons";
import { DISCIPLINES, STEP_ROLES, allowsSweetSpot, blockSeconds, contentOf, stepSeconds, validateWorkout, workoutDistance, zoneLabel, type Discipline, type StepRole, type WorkoutContent, type WorkoutStructure } from "@shared/workouts/structure.ts";
import { intervalsDescription } from "@shared/workouts/intervals.ts";
import { isISODate } from "@shared/workouts/calendar.ts";
import { hasShortHrWork, measuresOf, SHORT_HR_NOTE, targetMetricOf } from "@shared/workouts/measures.ts";
import type { ZoneDiscipline } from "../../domain/athlete";
import { addBlock, addPart, blockKeys, bumpValue, changeUnit, duplicateBlock, firstKey, followTitle, isRepeat, moveBlock, movePart, parseValue, removeBlock, removePart, seriesOf, setValue, shortLength, shownUnit, stepAt, UNITS, valueIn, withRange, withSweetSpot, withZone, type Unit } from "../../domain/blockEdit";
import { dayText, hoursText, mainWork, minutesOf } from "../../domain/sessionText";
import { rowWord } from "../../domain/weekRow";
import { formatMeters, ROLE_LABELS, TARGET_LABELS } from "../../domain/workoutState";
import { missingScaleNote, targetRange } from "../../domain/zoneTargets";
import { isActiveStatus } from "../../domain/regeneration";
import { disciplineIcon, disciplineLabel } from "../../constants";
import { FIELD_HELP } from "../../help/fieldHelp";
import { useAthletesStore } from "../../stores/athletes";
import { useWorkoutsStore, type WorkoutRecord } from "../../stores/workouts";
import { useSessionChecks } from "../../composables/useSessionChecks";
import { useShellAction } from "../../composables/useShellAction";
import { useToday } from "../../composables/useToday";
import { useWeekResults } from "../../composables/useWeekResults";
import { keepFocus } from "../../composables/keepFocus";
import { leaveAfter, useUnsaved } from "../../composables/useUnsaved";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { showToast } from "../../composables/useToast";
import PopMenu from "../ui/PopMenu.vue";
import SessionHistory from "./SessionHistory.vue";
import SessionDays from "./SessionDays.vue";
import SessionDrawing from "./SessionDrawing.vue";
import SessionShape from "./SessionShape.vue";
import SessionZones from "./SessionZones.vue";

const props = defineProps<{ workoutId: string }>();
const emit = defineEmits<{ (e: "back"): void; (e: "send", id: string): void }>();
const store = useWorkoutsStore();
const athletes = useAthletesStore();
const { profile, pace, limits, dayIssue, zoneProblem, poolProblem, reviewPatch } = useSessionChecks(toRef(props, "workoutId"));
const today = useToday();

const METRIC_HELP = FIELD_HELP["workout.primary_target"];
type Draft = WorkoutContent & { locked: boolean };
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
function draftOf(w: WorkoutRecord): Draft {
  const c = copy(contentOf(w));
  // Una proposta senza blocchi ha una struttura vuota: aprirla non e' una modifica.
  if (c.discipline !== "strength" && !c.structure) c.structure = { version: 2, steps: [] };
  return { ...c, locked: w.locked };
}
const w = computed<WorkoutRecord>(() => store.byId(props.workoutId)!);
const draft = reactive<Draft>(draftOf(w.value));
const structure = computed<WorkoutStructure>(() => draft.structure ?? { version: 2, steps: [] });
const strength = computed(() => draft.discipline === "strength");

// ---------- Blocco scelto ----------
const key = ref(firstKey(structure.value));
const at = computed(() => stepAt(structure.value, key.value));
const step = computed(() => at.value?.step ?? null);
const repeat = computed(() => (isRepeat(at.value?.block) ? at.value!.block : null));
const units = reactive<Record<string, Unit | undefined>>({});
const unit = computed(() => (step.value ? shownUnit(step.value, units[key.value]) : "min"));
/** Il numero mentre lo si scrive: «4,» non deve diventare «4» sotto le dita. */
const typing = ref<string | null>(null);
const lengthText = computed(() => typing.value ?? (step.value && valueIn(step.value, unit.value) ? String(valueIn(step.value, unit.value)).replace(".", ",") : ""));
let series = seriesOf(at.value?.block);
function select(k: string) {
  key.value = k;
  typing.value = null;
  series = seriesOf(at.value?.block);
}

// ---------- Errori ----------
const errors = computed(() => ({ ...validateWorkout(draft), ...(isISODate(draft.planned_date) ? {} : { planned_date: "Scegli un giorno." }) } as Record<string, string>));
const stepError = (k: string) => errors.value[`step:${k}`] ?? "";
const badLength = computed(() => (step.value && !((step.value.duration.type === "time" ? step.value.duration.seconds : step.value.duration.meters) > 0) ? "Scrivi una durata." : ""));
const badZone = computed(() => (!badLength.value && step.value ? stepError(key.value) : ""));
const valid = computed(() => !Object.keys(errors.value).length);
const notes = computed(() => (valid.value ? [zoneProblem(draft), dayIssue(draft), poolProblem(draft)].filter((t): t is string => !!t) : []));
const twice = computed(() => draft.planned_date !== w.value?.planned_date && store.workouts.some((x) => x.athlete_id === w.value?.athlete_id && x.id !== props.workoutId && x.planned_date === draft.planned_date && isActiveStatus(x.status)));

// ---------- Annulla: una modifica alla volta ----------
const text = () => JSON.stringify(draft);
const past = ref<string[]>([]);
let last = text();
let lastAt = 0;
const MERGE_MS = 700;
/** Campo in cui si sta scrivendo: solo le lettere scritte di seguito li' dentro sono una modifica sola. */
let field: EventTarget | null = null;
let lastField: EventTarget | null = null;
// Ascolto diretto: due ascoltatori di Vue sullo stesso tocco, nello stesso istante, si escludono.
const page = ref<HTMLElement | null>(null);
onMounted(() => {
  page.value!.addEventListener("input", (e) => { field = e.target; }, true);
  for (const other of ["click", "focusin"]) page.value!.addEventListener(other, () => { field = null; }, true);
});
/** Com'era aprendo la pagina. */
const opened = ref(last);
function show(state: string) {
  Object.assign(draft, JSON.parse(state));
  if (!at.value) key.value = firstKey(structure.value);
  select(key.value);
  last = text();
  lastAt = 0;
}
function undo() {
  const before = past.value.pop();
  if (!before) return;
  show(before);
  schedule();
}
/** Tutto in un colpo; anche questo si annulla. */
function undoAll() {
  past.value = [...past.value.slice(-49), text()];
  show(opened.value);
  schedule();
}
const canUndoAll = computed(() => past.value.length > 1 && JSON.stringify(draft) !== opened.value);

// ---------- Salvataggio ----------
const SAVE_MS = 1200;
const saving = ref(false);
const failed = ref(false);
/** Qui si e' salvato qualcosa: lo dice la pagina, anche dopo aver annullato tutto. */
const wrote = ref(false);
const savedText = ref(last);
const dirty = computed(() => JSON.stringify(draft) !== savedText.value);
useUnsaved(dirty);
/** La revisione da cui e' partita la modifica: se intanto la seduta e' cambiata altrove, il salvataggio se ne accorge. */
let revision = w.value.revision;
let timer: ReturnType<typeof setTimeout> | undefined;
function schedule() {
  failed.value = false;
  clearTimeout(timer);
  timer = setTimeout(onPause, SAVE_MS);
}
// Una volta sola per ogni azione, anche se cambia piu' campi insieme: «Annulla» torna all'azione prima, mai a meta'.
watch(draft, () => {
  const now = text();
  if (now === last) return;
  const more = field !== null && field === lastField && Date.now() - lastAt <= MERGE_MS;
  lastField = field;
  if (!more) past.value = [...past.value.slice(-49), last];
  // Scritta e tolta subito: non c'e' nulla da annullare, e la prossima modifica ne apre una nuova.
  const nothing = more && past.value.at(-1) === now;
  if (nothing) past.value = past.value.slice(0, -1);
  lastAt = nothing ? 0 : Date.now();
  last = now;
  schedule();
}, { deep: true });

function reset(to: WorkoutRecord) {
  show(JSON.stringify(draftOf(to)));
  savedText.value = opened.value = last;
  past.value = [];
  revision = to.revision;
}
// Cambiata da un'altra parte senza modifiche in sospeso qui: si mostra com'e' adesso.
watch(() => w.value?.revision, (r) => { if (r !== undefined && r !== revision && !saving.value && !dirty.value) reset(w.value); });

let running: Promise<boolean> | null = null;
let conflicts = 0;
const start = () => (running = save().finally(() => { running = null; }));
/** Il coach si e' fermato un momento: si salva, o si aspetta il giro dopo se un salvataggio e' gia' in viaggio. */
function onPause() {
  if (running) schedule();
  else if (dirty.value && valid.value && w.value) void start();
}
/** Salva tutto cio' che c'e', un salvataggio alla volta. Falso se qualcosa non e' salvato, o se vale la versione di un altro. */
async function flush(): Promise<boolean> {
  clearTimeout(timer);
  const seen = conflicts;
  for (;;) {
    if (running) await running;
    else if (seen !== conflicts) return false;
    else if (!dirty.value) return true;
    else if (!valid.value || !w.value || !(await start())) return false;
  }
}
async function save(): Promise<boolean> {
  const sent = text();
  const content = copy(contentOf(draft));
  content.title = content.title.trim();
  const patch: Record<string, unknown> = { ...content, locked: draft.locked, ...reviewPatch(content) };
  if (content.planned_date !== w.value.planned_date) patch.slot = store.freeSlot(content.planned_date, props.workoutId);
  saving.value = true;
  const r = await store.update(props.workoutId, patch, null, revision);
  saving.value = false;
  if (r.ok) {
    revision = r.value.revision;
    savedText.value = sent;
    wrote.value = true;
    failed.value = false;
    return true;
  }
  showToast(r.message, "error");
  // Cambiata altrove nel frattempo: si riparte da quella, che e' gia' stata riletta, e il coach la guarda prima di proseguire.
  if (r.conflict && w.value) { conflicts++; failed.value = false; reset(w.value); return false; }
  failed.value = true;
  return false;
}
onBeforeUnmount(() => { clearTimeout(timer); });
async function retry(e: Event) {
  const focus = keepFocus(e);
  await flush();
  await focus();
}
const status = computed(() => (!valid.value ? "Da correggere: non è salvata" : failed.value ? "Non salvata" : saving.value || dirty.value ? "Salvo…" : wrote.value ? "Salvata" : ""));

let leaving = false;
async function confirmLeave(to: RouteLocationNormalized): Promise<boolean> {
  if (leaving || (to.query.seduta === props.workoutId && to.query.modifica)) return true;
  let answered = false;
  // Con la rete che non risponde la domanda arriva lo stesso.
  if (await leaveAfter(flush().then((ok) => { answered = true; return ok; }))) return true;
  if (!answered || !dirty.value) return false; // ha scelto di restare, o e' cambiata altrove: si resta a guardarla
  const leave = await confirmDialog(valid.value ? "La modifica non è salvata. Uscire lo stesso?" : "C'è un errore da correggere: uscendo, l'ultima modifica si perde.", { confirmLabel: "Esci senza salvare", cancelLabel: "Resta" });
  // Vale per questa uscita: se un'altra pagina la ferma, la prossima volta si chiede di nuovo.
  leaving = leave;
  setTimeout(() => { leaving = false; }, 500);
  return leave;
}
onBeforeRouteUpdate(confirmLeave);
onBeforeRouteLeave(confirmLeave);

// ---------- Modifiche ai blocchi ----------
/** Dopo un cambio alla serie il nome che la cita la segue. */
function linked(change: () => void) {
  change();
  const now = seriesOf(at.value?.block);
  if (!now) return;
  draft.title = followTitle(draft.title, series, now);
  series = now;
}
function onLength(raw: string) {
  typing.value = raw;
  const u = unit.value;
  units[key.value] = u;
  linked(() => setValue(step.value!, parseValue(raw, u), u));
}
function bump(direction: 1 | -1) {
  const u = unit.value;
  typing.value = null;
  units[key.value] = u;
  linked(() => bumpValue(step.value!, direction, u));
}
function onUnit(u: Unit) {
  typing.value = null;
  units[key.value] = u;
  linked(() => changeUnit(step.value!, u, draft.discipline, pace.value));
}
function onZone(zone: number) { if (step.value && zone <= maxZone.value) step.value.target = withZone(step.value.target, zone); }
function setReps(n: number) { if (n >= 1 && n <= 99) linked(() => { repeat.value!.count = n; }); }
/** Il numero mentre lo si scrive: vuoto non e' zero ripetute. */
const repsText = ref<string | null>(null);
function onReps(e: Event) {
  repsText.value = (e.target as HTMLInputElement).value;
  if (/^\d+$/.test(repsText.value)) setReps(Number(repsText.value));
}
const pressReps = (by: number) => { repsText.value = null; setReps(repeat.value!.count + by); };
function setCue(value: string) { if (value.trim()) step.value!.cue = value; else delete step.value!.cue; }
const buttons = ref<HTMLElement | null>(null);
/** Un'azione che sposta la scelta: si apre il blocco giusto e il fuoco lo segue. */
async function act(change: (s: WorkoutStructure, k: string) => string) {
  const s = draft.structure;
  if (!s) return;
  // L'unita' scelta segue il suo blocco, che puo' avere un altro posto.
  const chosen = new Map(Object.keys(units).map((k) => [toRaw(stepAt(s, k)?.step), units[k]]));
  const to = change(s, key.value);
  for (const k of Object.keys(units)) delete units[k];
  for (const k of blockKeys(s)) {
    const u = chosen.get(toRaw(stepAt(s, k)!.step));
    if (u) units[k] = u;
  }
  if (change === duplicateBlock) {
    const i = Number(to.split(".")[0]);
    for (const k of blockKeys(s)) if (Number(k.split(".")[0]) === i - 1 && units[k]) units[k.replace(/^\d+/, String(i))] = units[k];
  }
  select(to);
  await nextTick();
  focusBlock();
}
const focusBlock = () => buttons.value?.querySelector<HTMLElement>(`[data-block="${key.value}"]`)?.focus();
async function onBlockKey(e: KeyboardEvent, k: string) {
  if (e.ctrlKey || e.metaKey) return;
  const arrow = { ArrowLeft: -1, ArrowRight: 1 }[e.key] as 1 | -1 | undefined;
  if (arrow && e.altKey) { e.preventDefault(); select(k); return act((s, x) => moveBlock(s, x, arrow)); }
  if (arrow) {
    e.preventDefault();
    const all = blockKeys(structure.value);
    const to = all[all.indexOf(k) + arrow];
    if (!to) return;
    select(to);
    await nextTick();
    return focusBlock();
  }
  const run = /^[1-7]$/.test(e.key) ? () => onZone(Number(e.key)) : e.key === "+" ? () => bump(1) : e.key === "-" ? () => bump(-1) : null;
  if (run) { e.preventDefault(); select(k); run(); }
  else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); select(k); return act(removeBlock); }
}

// ---------- Il disegno ----------
const minutesIn = (i: number) => Math.max(0.1, blockSeconds(structure.value.steps[i], draft.discipline, pace.value) / 60);
const groups = computed(() => {
  const all = blockKeys(structure.value);
  return structure.value.steps.map((b, i) => ({
    i, minutes: minutesIn(i), times: isRepeat(b) ? b.count : 0,
    shape: { discipline: draft.discipline, duration_min: null, structure: { version: 2 as const, steps: [b] } },
    parts: all.filter((k) => k.split(".")[0] === String(i)).map((k) => {
      const s = stepAt(structure.value, k)!.step;
      const zone = s.target?.sweet_spot ? "SS" : zoneLabel(s.target);
      const seconds = stepSeconds(s, draft.discipline, pace.value);
      return { key: k, zone: zone || "?", length: seconds > 0 ? shortLength(s) : "?", bad: !!stepError(k), label: [isRepeat(b) ? `Ripetuta, ${b.count} volte` : "", ROLE_LABELS[s.role], zone || "senza zona", seconds > 0 ? shortLength(s) : "senza durata", stepError(k) ? "da correggere" : ""].filter(Boolean).join(", ") };
    })
  }));
});
const partCount = computed(() => groups.value.reduce((t, g) => t + Math.max(1, g.parts.length), 0));

// ---------- Zone e numeri ----------
const maxZone = computed(() => limits.value[draft.discipline as ZoneDiscipline] ?? 7);
const zones = computed(() => {
  const top = Math.max(maxZone.value, step.value?.target?.zone_to ?? step.value?.target?.zone ?? 0);
  return Array.from({ length: top }, (_, i) => i + 1);
});
const inZone = (z: number) => { const t = step.value?.target; return !!t && z >= t.zone && z <= (t.zone_to ?? t.zone); };
const scales = computed(() => athletes.zoneScalesAt(w.value?.athlete_id ?? "", isISODate(draft.planned_date) ? draft.planned_date : today.value));
const range = computed(() => targetRange(step.value?.target, draft.discipline, draft.primary_target, scales.value));
const scaleNote = computed(() => missingScaleNote(draft.discipline, draft.primary_target, scales.value));
const shortHr = computed(() => hasShortHrWork(draft, pace.value));
const sweetSpot = computed(() => allowsSweetSpot(draft.discipline, draft.primary_target));

// ---------- Sport ----------
let kept: WorkoutStructure | null = null;
function onSport(d: Discipline) {
  const minutes = Math.round(minutesOf(draft, pace.value)) || 45;
  if (d === "strength") {
    kept = draft.structure;
    Object.assign(draft, { discipline: d, duration_min: minutes, structure: null, primary_target: "none" });
    return;
  }
  const steps: WorkoutStructure = draft.structure?.steps.length ? draft.structure : kept?.steps.length ? kept : { version: 2, steps: [{ kind: "step", role: "steady", duration: { type: "time", seconds: minutes * 60 }, target: { zone: 2 } }] };
  Object.assign(draft, { discipline: d, structure: steps, duration_min: null, primary_target: targetMetricOf({ discipline: d, structure: steps }, measuresOf(profile.value?.physiological_thresholds)) });
  select(at.value ? key.value : firstKey(structure.value));
}

// ---------- In cima ----------
const minutes = computed(() => minutesOf(draft, pace.value));
const distance = computed(() => (strength.value ? null : workoutDistance(draft, pace.value)));
const row = computed(() => store.syncRows[props.workoutId]);
const { nowOf } = useWeekResults();
const word = computed(() => (w.value ? rowWord(w.value, row.value, today.value, store.neverSent(w.value), nowOf(w.value)?.group) : null));
const canSend = computed(() => valid.value && !!profile.value?.integrations?.intervals_icu_api_key?.trim() && !w.value?.completed_at && (w.value?.planned_date ?? "") >= today.value && !w.value?.needs_review && ["bozza", "da inviare", "non partita"].includes(word.value?.text ?? ""));
const canReset = computed(() => word.value?.text === "da inviare" && w.value?.status === "approved" && row.value?.remote_event_id != null && row.value.synced_revision > 0);
useShellAction(canSend);
/** Il coach ha letto il motivo e la tiene com'e': puo' partire. */
async function accept() {
  if (!(await flush())) return;
  const r = await store.update(props.workoutId, { needs_review: null }, null, revision);
  if (!r.ok) showToast(r.message, "error");
}
async function send() { if (await flush()) emit("send", props.workoutId); }
async function toSent() {
  if (!(await flush())) return;
  const r = await store.backToSent(props.workoutId);
  if (r.ok) reset(r.value);
  showToast(r.ok ? "È di nuovo quella che ha l'atleta." : r.message, r.ok ? "info" : "error");
}
const icuText = computed(() => (valid.value ? intervalsDescription(draft) : ""));
const heading = ref<HTMLElement | null>(null);
onMounted(() => heading.value?.focus({ preventScroll: true }));
function onTitle(e: Event) {
  draft.title = (e.target as HTMLTextAreaElement).value.replace(/\s*\n\s*/g, " ");
}
</script>

<template>
  <section ref="page" class="nx-editor" aria-labelledby="editor-title">
    <Teleport v-if="canSend" defer to="#shell-actions"><button type="button" class="nx-button solid" @click="send">{{ w.status === "draft" ? "Approva e invia" : "Invia" }}</button></Teleport>
    <div class="nx-editor-main">
      <div class="nx-editor-nav">
        <button type="button" class="nx-back always" @click="emit('back')"><ChevronLeft :size="20" aria-hidden="true" />Seduta</button>
        <span class="nx-saved" :class="{ broken: !valid || failed }" role="status">{{ status }}</span>
        <button v-if="failed" type="button" class="nx-link" @click="retry">Riprova</button>
        <button type="button" class="nx-button" :disabled="!past.length" aria-label="Annulla l'ultima modifica" @click="undo"><Undo :size="18" aria-hidden="true" />Annulla</button>
        <button v-if="canUndoAll" type="button" class="nx-link" @click="undoAll">Annulla tutto</button>
      </div>
      <h2 id="editor-title" ref="heading" class="visually-hidden" tabindex="-1">Modifica «{{ draft.title }}»</h2>
      <SessionDays :workout-id="workoutId" :draft="isISODate(draft.planned_date) ? draft : { ...draft, planned_date: w.planned_date }" :pace="pace" :today="today" @move="draft.planned_date = $event" />
      <p v-if="twice && !errors.planned_date" class="nx-note">Quel giorno c'è già un'altra seduta: questa diventa la seconda.</p>
      <label class="nx-title-edit">
        <component :is="disciplineIcon(draft.discipline)" :size="25" aria-hidden="true" />
        <textarea rows="1" :value="draft.title" aria-label="Nome della seduta" :aria-invalid="!!errors.title || undefined" :aria-describedby="errors.title ? 'title-error' : undefined" @input="onTitle" @keydown.enter.prevent="($event.target as HTMLElement).blur()"></textarea>
        <Pencil :size="17" class="nx-pencil" aria-hidden="true" />
      </label>
      <p v-if="errors.title" id="title-error" class="nx-wrong"><TriangleAlert :size="18" aria-hidden="true" />Scrivi il nome della seduta.</p>
      <p class="nx-session-facts">
        <span v-if="isISODate(draft.planned_date)">{{ dayText(draft.planned_date) }}</span>
        <b>{{ hoursText(minutes) }}</b>
        <span v-if="mainWork(draft, pace)">{{ mainWork(draft, pace) }}</span>
        <span v-if="distance?.meters">{{ distance.estimated ? "circa " : "" }}{{ formatMeters(distance.meters) }}</span>
        <b v-if="word" :class="word.tone">{{ word.text }}</b>
      </p>
      <template v-if="w.needs_review">
        <p v-if="!notes.includes(w.needs_review)" class="nx-reason"><CircleAlert :size="20" aria-hidden="true" />{{ w.needs_review }}</p>
        <div v-if="valid"><button type="button" class="nx-button" @click="accept">Va bene così</button></div>
      </template>
      <p v-for="n in notes" :key="n" class="nx-reason"><CircleAlert :size="20" aria-hidden="true" />{{ n }}</p>

      <template v-if="!strength">
        <p v-if="errors.structure" class="nx-empty">Nessun blocco.</p>
        <div v-else ref="buttons" class="nx-canvas" role="group" aria-label="Blocchi della seduta" :style="{ '--parts': partCount, '--gaps': groups.length - 1 }">
          <div v-for="g in groups" :key="g.i" class="nx-group" :class="{ here: at?.i === g.i }" :style="{ flexGrow: g.minutes, '--n': g.parts.length }">
            <div class="nx-group-shape" @click="select(g.parts[0]?.key ?? String(g.i))"><SessionShape :workout="g.shape" :scale="g.minutes" :pace="pace" :height="200" /></div>
            <div class="nx-group-keys">
              <button v-for="p in g.parts" :key="p.key" type="button" :data-block="p.key" :class="{ bad: p.bad }" :aria-pressed="p.key === key" :aria-label="p.label" @click="select(p.key)" @keydown="onBlockKey($event, p.key)"><b>{{ p.zone }}</b>{{ p.length }}</button>
            </div>
            <span v-if="g.times" class="nx-times" aria-hidden="true">{{ g.times }} ×</span>
          </div>
        </div>
        <div class="nx-command-row">
          <button type="button" class="nx-button" @click="act((s, k) => addBlock(s, 'step', k))"><Plus :size="18" aria-hidden="true" />Blocco</button>
          <span class="nx-with-info">
            <button type="button" class="nx-button" @click="act((s, k) => addBlock(s, 'repeat', k))"><Repeat :size="18" aria-hidden="true" />Ripetuta</button>
            <PopMenu kind="info" trigger-class="nx-info" label="Come si modifica il disegno">
              <template #trigger><Info :size="16" aria-hidden="true" /></template>
              <p>Tocca un blocco per cambiarlo. Più è alto più è intenso, più è largo più dura.</p>
              <p>Da tastiera, su un blocco: ← → passa a un altro, Alt con ← → lo sposta, 1–7 cambia la zona, + e − la durata, Canc lo toglie.</p>
            </PopMenu>
          </span>
        </div>
      </template>
      <SessionDrawing v-else :athlete-id="w.athlete_id" :workout="draft" :scale="Math.max(minutes, 1)" :pace="pace" />
    </div>

    <div class="nx-week-side">
      <div v-if="strength" class="nx-block">
        <label class="nx-field"><span>Durata in minuti</span><input type="number" inputmode="numeric" min="1" :value="draft.duration_min ?? ''" :aria-invalid="!!errors.duration_min || undefined" @input="draft.duration_min = Math.round(Number(($event.target as HTMLInputElement).value)) || null" /></label>
        <p v-if="errors.duration_min" class="nx-wrong"><TriangleAlert :size="18" aria-hidden="true" />Scrivi la durata in minuti.</p>
      </div>
      <section v-else-if="step && at" class="nx-block" aria-label="Blocco scelto">
        <div class="nx-block-head">
          <h3>{{ repeat ? "Ripetuta" : ROLE_LABELS[step.role] }}</h3>
          <div v-if="repeat" class="nx-stepper" role="group" aria-label="Ripetizioni">
            <button type="button" aria-label="Una volta in meno" :disabled="repeat.count <= 1" @click="pressReps(-1)"><Minus :size="20" aria-hidden="true" /></button>
            <label><input inputmode="numeric" autocomplete="off" :value="repsText ?? repeat.count" @input="onReps" @blur="repsText = null" />{{ repeat.count === 1 ? "volta" : "volte" }}</label>
            <button type="button" aria-label="Una volta in più" @click="pressReps(1)"><Plus :size="20" aria-hidden="true" /></button>
          </div>
        </div>
        <div v-if="repeat && repeat.steps.length > 1" class="nx-toggles" role="group" aria-label="Parti della ripetuta">
          <button v-for="(p, j) in repeat.steps" :key="j" type="button" :aria-pressed="at.j === j" @click="select(`${at.i}.${j}`)">{{ ROLE_LABELS[p.role] }}</button>
        </div>
        <div class="nx-field">
          <span id="length-label">Durata</span>
          <div class="nx-length">
            <button type="button" aria-label="Accorcia il blocco" @click="bump(-1)"><Minus :size="20" aria-hidden="true" /></button>
            <input inputmode="decimal" autocomplete="off" :value="lengthText" aria-labelledby="length-label" :aria-invalid="!!badLength || undefined" :aria-describedby="badLength ? 'length-error' : undefined" @input="onLength(($event.target as HTMLInputElement).value)" @blur="typing = null" />
            <button type="button" aria-label="Allunga il blocco" @click="bump(1)"><Plus :size="20" aria-hidden="true" /></button>
            <select :value="unit" aria-label="Unità" @change="onUnit(($event.target as HTMLSelectElement).value as Unit)"><option v-for="u in UNITS" :key="u" :value="u">{{ u }}</option></select>
          </div>
          <p v-if="badLength" id="length-error" class="nx-wrong"><TriangleAlert :size="18" aria-hidden="true" />{{ badLength }}</p>
        </div>
        <div class="nx-field">
          <span class="nx-zone-label"><span id="zone-label">Zona</span><b v-if="range">{{ range }}</b></span>
          <div class="nx-zones" role="group" aria-labelledby="zone-label" :style="{ '--n': zones.length }">
            <button v-for="z in zones" :key="z" type="button" :aria-pressed="inZone(z)" :disabled="z > maxZone" @click="onZone(z)">Z{{ z }}<i :style="{ background: `var(--zone-${z})` }" aria-hidden="true"></i></button>
          </div>
          <p v-if="badZone" class="nx-wrong"><TriangleAlert :size="18" aria-hidden="true" />{{ badZone }}</p>
          <p v-else-if="scaleNote" class="nx-note">{{ scaleNote }}</p>
          <div class="nx-command-row">
            <label class="nx-check"><input type="checkbox" :checked="!!step.target?.zone_to && !step.target.sweet_spot" @change="step.target = withRange(step.target, ($event.target as HTMLInputElement).checked, maxZone)" />Più zone</label>
            <label v-if="sweetSpot || step.target?.sweet_spot" class="nx-check"><input type="checkbox" :checked="!!step.target?.sweet_spot" @change="step.target = withSweetSpot(($event.target as HTMLInputElement).checked)" />Sweet Spot</label>
          </div>
        </div>
        <div class="nx-command-row tight">
          <button type="button" class="nx-button square" :disabled="at.i === 0" :aria-label="repeat ? 'Sposta prima la ripetuta' : 'Sposta prima il blocco'" @click="act((s, k) => moveBlock(s, k, -1))"><ArrowLeft :size="20" aria-hidden="true" /></button>
          <button type="button" class="nx-button square" :disabled="at.i === structure.steps.length - 1" :aria-label="repeat ? 'Sposta dopo la ripetuta' : 'Sposta dopo il blocco'" @click="act((s, k) => moveBlock(s, k, 1))"><ArrowRight :size="20" aria-hidden="true" /></button>
          <button type="button" class="nx-button square" :aria-label="repeat ? 'Duplica la ripetuta' : 'Duplica il blocco'" @click="act(duplicateBlock)"><Duplicate :size="18" aria-hidden="true" /></button>
          <button type="button" class="nx-button" @click="act(removeBlock)">{{ repeat ? "Togli la ripetuta" : "Togli il blocco" }}</button>
          <PopMenu v-if="repeat && at.j !== null" trigger-class="nx-button">
            <template #trigger>Parti<ChevronDown :size="16" aria-hidden="true" /></template>
            <button type="button" @click="act(addPart)">Aggiungi una parte</button>
            <button v-if="at.j > 0" type="button" @click="act((s, k) => movePart(s, k, -1))">Sposta «{{ ROLE_LABELS[step.role] }}» prima</button>
            <button v-if="at.j < repeat.steps.length - 1" type="button" @click="act((s, k) => movePart(s, k, 1))">Sposta «{{ ROLE_LABELS[step.role] }}» dopo</button>
            <button v-if="repeat.steps.length > 1" type="button" @click="act(removePart)">Togli «{{ ROLE_LABELS[step.role] }}»</button>
          </PopMenu>
        </div>
        <details class="nx-fold">
          <summary>Indicazione e tipo<small>{{ step.cue || ROLE_LABELS[step.role] }}</small></summary>
          <label class="nx-field"><span>Indicazione per l'atleta</span><input :value="step.cue ?? ''" @input="setCue(($event.target as HTMLInputElement).value)" /></label>
          <label class="nx-field"><span>Tipo</span><select :value="step.role" @change="step.role = ($event.target as HTMLSelectElement).value as StepRole"><option v-for="r in repeat ? (['work', 'recovery', 'steady'] as const) : STEP_ROLES" :key="r" :value="r">{{ ROLE_LABELS[r] }}</option></select></label>
          <label v-if="repeat" class="nx-field"><span>Nome della ripetuta</span><input :value="repeat.label ?? ''" @input="repeat.label = ($event.target as HTMLInputElement).value" /></label>
        </details>
      </section>
      <div class="nx-block">
        <label class="nx-field"><span>{{ strength ? "Esercizi e istruzioni per l'atleta" : "Nota per l'atleta" }}</span><textarea v-model="draft.notes_for_athlete" :rows="strength ? 6 : 2"></textarea></label>
        <div>
          <details class="nx-fold">
            <summary>Data, sport e obiettivo<small>{{ disciplineLabel(draft.discipline) }}<template v-if="!strength">, {{ TARGET_LABELS[draft.primary_target]?.toLowerCase() }}</template></small></summary>
            <div class="nx-block">
              <div class="nx-fields">
                <label class="nx-field"><span>Giorno</span><input v-model="draft.planned_date" type="date" :aria-invalid="!!errors.planned_date || undefined" /></label>
                <label class="nx-field"><span>Sport</span><select :value="draft.discipline" @change="onSport(($event.target as HTMLSelectElement).value as Discipline)"><option v-for="d in DISCIPLINES" :key="d" :value="d">{{ disciplineLabel(d) }}</option></select></label>
                <div v-if="!strength" class="nx-field"><span class="nx-zone-label"><label for="zones-in">Zone in</label><PopMenu kind="info" trigger-class="nx-info" label="Zone in"><template #trigger><Info :size="16" aria-hidden="true" /></template><p>{{ METRIC_HELP.text }}</p><p v-for="p in METRIC_HELP.points" :key="p">{{ p }}</p></PopMenu></span><select id="zones-in" v-model="draft.primary_target"><option v-for="m in (['power', 'hr', 'pace'] as const)" :key="m" :value="m">{{ TARGET_LABELS[m] }}</option></select></div>
              </div>
              <p v-if="errors.planned_date" class="nx-wrong"><TriangleAlert :size="18" aria-hidden="true" />{{ errors.planned_date }}</p>
              <label class="nx-field"><span>Obiettivo</span><textarea v-model="draft.objective" rows="2"></textarea></label>
            </div>
          </details>
          <details v-if="structure.steps.length && !strength" class="nx-fold">
            <summary>Minuti in zona</summary>
            <SessionZones :athlete-id="w.athlete_id" :workout="draft" :pace="pace" :limits="limits" />
          </details>
          <details class="nx-fold">
            <summary>Testo per Intervals.icu</summary>
            <pre>{{ icuText || "Nessun testo." }}</pre>
          </details>
          <SessionHistory :workout-id="workoutId" />
        </div>
        <p v-if="shortHr" class="nx-note" role="status">{{ SHORT_HR_NOTE }}</p>
        <label class="nx-check"><input v-model="draft.locked" type="checkbox" role="switch" />Tieni com'è se ripianifico</label>
        <div v-if="canReset"><button type="button" class="nx-button" @click="toSent">Torna a quella che ha l'atleta</button></div>
      </div>
    </div>
  </section>
</template>
