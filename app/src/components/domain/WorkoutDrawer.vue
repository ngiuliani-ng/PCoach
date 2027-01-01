<script setup lang="ts">
// Pannello di una seduta (ADR 0047, 0049): si apre in visualizzazione (WorkoutView), con approvazione,
// annullamento, esecuzione («Segna come svolta» con l'RPE) e le frecce per le altre sedute della
// settimana; «Modifica» passa all'editor di dati e struttura, con l'anteprima del testo per
// Intervals.icu. La cronologia e' in fondo, chiusa. Si lavora su una bozza locale; il salvataggio e'
// condizionato alla revisione (vedi stores/workouts.ts).
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate, type RouteLocationNormalized } from "vue-router";
import type { Discipline, WorkoutContent, ZoneTarget } from "@shared/workouts/structure.ts";
import { measuresOf, targetMetricOf } from "@shared/workouts/measures.ts";
import { DISCIPLINES, allowsSweetSpot, contentOf, validateWorkout, workoutTotals } from "@shared/workouts/structure.ts";
import { manualLoad, manualMinutes } from "@shared/workouts/manualActivity.ts";
import { intervalsDescription } from "@shared/workouts/intervals.ts";
import { localSyncState } from "@shared/workouts/sync.ts";
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import { useWorkoutsStore, type WorkoutEventRecord } from "../../stores/workouts";
import { useAthletesStore } from "../../stores/athletes";
import { useSettingsStore } from "../../stores/settings";
import { useModalFocus } from "../../composables/useModalFocus";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { showToast } from "../../composables/useToast";
import { useUnsaved } from "../../composables/useUnsaved";
import { disciplineIcon, disciplineLabel, formatDate, formatLongDate, todayISO } from "../../constants";
import { TARGET_LABELS, activitySummary, formatMinutes, formatMeters, execState, isPartlyDone, lacksRpe, versionLabel } from "../../domain/workoutState";
import { zoneIssue, zoneLimits, type ZoneDiscipline } from "../../domain/athlete";
import { isActiveStatus } from "../../domain/regeneration";
import { availabilityIssues } from "../../domain/availability";
import { useAbsencesStore } from "../../stores/absences";
import { targetRange } from "../../domain/zoneTargets";
import { eventDetail, eventLabel, eventNote } from "../../domain/workoutEvents";
import { workoutBands } from "../../domain/weekSummary";
import StepEditor from "./StepEditor.vue";
import StructureBar from "./StructureBar.vue";
import WorkoutBadges from "./WorkoutBadges.vue";
import WorkoutView from "./WorkoutView.vue";
import AddRpe from "./AddRpe.vue";
import MarkDoneDialog from "./MarkDoneDialog.vue";
import ActivityChoiceDialog from "./ActivityChoiceDialog.vue";
import IconButton from "../ui/IconButton.vue";
import InfoToggle from "../ui/InfoToggle.vue";
import { Ban, Check, ChevronLeft, ChevronRight, CircleCheck, Pencil, RotateCcw, Trash2, X } from "lucide-vue-next";

const props = defineProps<{ workoutId: string }>();
const emit = defineEmits<{ (e: "close"): void; (e: "open", id: string): void }>();

// Copia profonda di dati reattivi (structuredClone non accetta i proxy di Vue).
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

const store = useWorkoutsStore();
const athletes = useAthletesStore();
const settings = useSettingsStore();
const root = ref<HTMLElement | null>(null);
const titleInput = ref<HTMLInputElement | null>(null);
const titleHeading = ref<HTMLElement | null>(null);
// In visualizzazione il focus va al titolo (ADR 0058): sulla freccia «seduta precedente» sembrava una
// selezione, e un campo aprirebbe la tastiera del telefono. Il campo del nome lo riceve passando a «Modifica».
useModalFocus(root, () => requestClose(), titleHeading);

// Contenuto su cui si lavora: una seduta non di palestra senza struttura (una proposta di Claude
// senza step) ha una struttura vuota, cosi' l'editor offre «Aggiungi step». Aprirla non e' una modifica.
function editableContent(w: WorkoutContent): WorkoutContent {
  const c = clone(contentOf(w));
  if (c.discipline !== "strength" && !c.structure) c.structure = { version: 2, steps: [] };
  return c;
}

const original = computed(() => store.byId(props.workoutId)!);
const draft = reactive<WorkoutContent & { locked: boolean }>({ ...editableContent(original.value), locked: original.value.locked });
const saving = ref(false);

const editable = computed(() => original.value.status === "draft" || original.value.status === "approved");
// Il pannello si apre in visualizzazione; l'editor solo da «Modifica» e per le sedute modificabili.
const mode = ref<"view" | "edit">("view");
const editing = computed(() => mode.value === "edit" && editable.value);
async function startEdit() {
  mode.value = "edit";
  await nextTick();
  titleInput.value?.focus();
}
async function discardChanges() {
  if (changed.value && !(await confirmDialog("Scartare le modifiche alla seduta?", { confirmLabel: "Scarta modifiche", cancelLabel: "Continua a modificare" }))) return;
  Object.assign(draft, editableContent(original.value), { locked: original.value.locked });
  mode.value = "view";
}
const errors = computed(() => (editable.value ? validateWorkout(draft) : {}));
const hasErrors = computed(() => Object.keys(errors.value).length > 0);
const changed = computed(
  () => JSON.stringify({ ...contentOf(draft), locked: draft.locked }) !== JSON.stringify({ ...editableContent(original.value), locked: original.value.locked })
);
const pace = computed(() => athletes.paceContexts[original.value.athlete_id] ?? null);
// Soglie valide nel giorno della seduta (anche quello scelto in modifica): lo storico resta com'era.
const scales = computed(() => athletes.zoneScalesAt(original.value.athlete_id, draft.planned_date));
// Watt o passo accanto alla zona nell'editor, con la metrica scelta nella bozza.
const targetText = (t: ZoneTarget | null) => targetRange(t, draft.discipline, draft.primary_target, scales.value);
const totals = computed(() => workoutTotals(draft, pace.value));
const syncRow = computed(() => store.syncRows[props.workoutId] ?? null);
// Una bozza mai inviata si elimina; le altre sedute si annullano.
const deletesDraft = computed(() => original.value.status === "draft" && !syncRow.value);
const syncState = computed(() => localSyncState(original.value, syncRow.value, todayISO()));
const intervalsText = computed(() => intervalsDescription(draft));
const replacement = computed(() => (original.value.superseded_by ? store.byId(original.value.superseded_by) : null));
const dateClash = computed(
  () => draft.planned_date !== original.value.planned_date && store.workouts.some((w) => w.id !== props.workoutId && w.planned_date === draft.planned_date && (w.status === "draft" || w.status === "approved"))
);
const canMarkDone = computed(() => original.value.status === "approved" && original.value.planned_date <= todayISO() && original.value.completion_source !== "intervals");
// Domini d'intensita' dal modello di zone della seduta, come nel feedback (ADR 0050): «Intensita' alta».
const bands = computed(() => workoutBands(draft, settings.settings.zone_models, limits.value));
const subtitle = computed(() => `${formatLongDate(draft.planned_date)}, ${disciplineLabel(draft.discipline).toLowerCase()}`);

// ---------- Altre sedute della settimana (ADR 0049) ----------
// Sedute attive dell'atleta nella settimana della seduta, in ordine di giorno e slot; frecce e tasti
// ← → passano alla precedente o alla successiva senza chiudere il pannello.
const siblings = computed(() => {
  if (!isActiveStatus(original.value.status)) return [];
  const start = weekStartISO(original.value.planned_date);
  const end = addDaysISO(start, 6);
  return store.workouts
    .filter((w) => w.athlete_id === original.value.athlete_id && isActiveStatus(w.status) && w.planned_date >= start && w.planned_date <= end)
    .sort((a, b) => a.planned_date.localeCompare(b.planned_date) || a.slot - b.slot);
});
const position = computed(() => siblings.value.findIndex((w) => w.id === props.workoutId));
const previous = computed(() => (position.value > 0 ? siblings.value[position.value - 1] : null));
const next = computed(() => (position.value >= 0 && position.value < siblings.value.length - 1 ? siblings.value[position.value + 1] : null));
function go(w: { id: string } | null) {
  if (w) emit("open", w.id);
}
function onArrow(event: KeyboardEvent) {
  if (editing.value || doneDialog.value || choosing.value || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  if (document.querySelector(".confirm-overlay")) return;
  const target = event.target as HTMLElement | null;
  // Il pannello e' modale: i tasti valgono anche mentre il focus passa da una seduta all'altra.
  if (target?.closest("input, select, textarea, [contenteditable]")) return;
  event.preventDefault();
  go(event.key === "ArrowLeft" ? previous.value : next.value);
}
onMounted(() => document.addEventListener("keydown", onArrow));
onBeforeUnmount(() => document.removeEventListener("keydown", onArrow));

// ---------- Esecuzione ----------
const showExecution = computed(() => original.value.status === "approved" && (original.value.planned_date <= todayISO() || !!original.value.completed_at));
const fromIntervals = computed(() => original.value.completion_source === "intervals" && !!original.value.completed_at);
// Barra «svolto su previsto» come nel feedback: il previsto e' il contorno, lo svolto in accento.
const doneBar = computed(() => {
  const planned = totals.value.seconds / 60;
  const done = original.value.activity_minutes;
  if (!fromIntervals.value || done == null || planned <= 0) return null;
  const max = Math.max(planned, done);
  return { plannedW: (planned / max) * 100, doneW: (done / max) * 100 };
});
// Seduta segnata a mano e registrata su Intervals.icu (ADR 0054): il carico stimato e' quello inviato.
const hasIcuKey = computed(() => !!athletes.athletes[original.value.athlete_id]?.integrations?.intervals_icu_api_key?.trim());
const manualDone = computed(() => original.value.completion_source === "manual" && !!original.value.completed_at);
const manualLoadValue = computed(() => (original.value.activity_rpe != null ? manualLoad(manualMinutes(original.value, pace.value), original.value.activity_rpe) : null));
const doneDialog = ref<"mark" | "register" | null>(null);
const registering = ref(false);
// Attivita' della seduta scelte dal coach (ADR 0066): non per le sedute segnate a mano, che hanno
// l'attivita' creata da PCoach.
const choosing = ref(false);
const canChoose = computed(() => hasIcuKey.value && !manualDone.value);
const chosenCount = computed(() => (fromIntervals.value ? original.value.activity_choice?.included.length ?? 0 : 0));
function onChosen() {
  choosing.value = false;
  showToast(original.value.completed_at ? "Attività della seduta aggiornate." : "La seduta non risulta svolta.");
}
async function confirmDone(rpe: number) {
  const wasDone = manualDone.value;
  doneDialog.value = null;
  registering.value = true;
  const r = await store.markDone(props.workoutId, rpe);
  registering.value = false;
  if (!r.ok) return showToast(r.message, "error");
  const done = wasDone ? "" : "Seduta segnata come svolta";
  if (r.value.icu === "created") showToast(wasDone ? "Seduta registrata su Intervals.icu." : `${done} e registrata su Intervals.icu.`);
  else if (r.value.icu === "no_key") showToast(wasDone ? "Questo atleta non ha una chiave Intervals.icu." : `${done}.`);
  else showToast(`${done ? done + ", ma non" : "Non"} registrata su Intervals.icu: ${r.value.icuMessage}`, "error");
}

function onDisciplineChange(value: string) {
  const d = value as Discipline;
  const wasStrength = draft.discipline === "strength";
  draft.discipline = d;
  if (d === "strength") {
    draft.duration_min = draft.duration_min ?? (Math.round(totals.value.seconds / 60) || 45);
    draft.structure = null;
    draft.primary_target = "none";
  } else {
    if (wasStrength || !draft.structure?.steps.length) {
      draft.structure = { version: 2, steps: [{ kind: "step", role: "steady", duration: { type: "time", seconds: (draft.duration_min ?? 45) * 60 }, target: { zone: 2 } }] };
      draft.duration_min = null;
    }
    draft.primary_target = targetMetricOf({ discipline: d, structure: draft.structure }, measuresOf(athletes.athletes[original.value.athlete_id]?.physiological_thresholds));
  }
}

// Zone del sistema dell'atleta (D-UX-3): l'editor propone solo quelle, il salvataggio le ricontrolla.
const limits = computed(() => zoneLimits(athletes.athletes[original.value.athlete_id]));
const maxZone = computed(() => limits.value[draft.discipline as ZoneDiscipline]);
const currentZoneIssue = computed(() => zoneIssue(draft, limits.value));

// Vincoli dell'atleta ricontrollati sulla seduta modificata: disponibilita' (con le altre sedute
// attive del giorno) e sistema di zone.
function availabilityIssue(): string | null {
  const sameDay = store.workouts.filter((w) => w.id !== props.workoutId && w.planned_date === draft.planned_date && (w.status === "draft" || w.status === "approved"));
  return availabilityIssues([...sameDay, draft], athletes.athletes[original.value.athlete_id]?.constraints, pace.value, useAbsencesStore().offOf(original.value.athlete_id)).get(sameDay.length) ?? currentZoneIssue.value;
}

async function save(approve: boolean) {
  if (hasErrors.value || saving.value) return;
  const issue = availabilityIssue();
  // Approvare (o, se gia' approvata, segnare verificata) con un vincolo non rispettato e' una scelta
  // del coach, chiesta esplicitamente.
  const wasApproved = original.value.status === "approved";
  if (approve && issue && !(await confirmDialog(
    wasApproved ? `${issue} Segnarla verificata comunque?` : `${issue} Approvarla comunque?`,
    { confirmLabel: wasApproved ? "Segna verificata" : "Approva comunque", cancelLabel: "Continua a modificare", tone: "primary" }
  ))) return;
  saving.value = true;
  const patch: Record<string, unknown> = { ...clone(contentOf(draft)), locked: draft.locked };
  if (draft.planned_date !== original.value.planned_date) patch.slot = store.freeSlot(draft.planned_date, props.workoutId);
  if (approve) patch.status = "approved";
  // Struttura valida: resta da verificare solo un vincolo di disponibilita' non rispettato, salvo approvazione.
  patch.needs_review = approve ? null : issue;
  const result = await store.update(props.workoutId, patch);
  saving.value = false;
  if (!result.ok) {
    showToast(result.message, "error");
    // Su un conflitto la seduta e' stata ricaricata: si riapre e si riapplicano le modifiche. Su un
    // errore di rete il pannello resta aperto con le modifiche, per riprovare.
    if (result.conflict) {
      leaveWithoutAsking = true;
      emit("close");
    }
    return;
  }
  const outdated = localSyncState(result.value, store.syncRows[props.workoutId], todayISO()) === "outdated";
  showToast(approve ? (wasApproved ? "Seduta verificata." : "Seduta approvata.") : outdated ? "Modifiche salvate: da aggiornare su Intervals.icu." : "Modifiche salvate.");
  // Approvare chiude il pannello; un salvataggio torna alla visualizzazione della seduta salvata.
  if (approve) {
    emit("close");
    return;
  }
  Object.assign(draft, editableContent(result.value), { locked: result.value.locked });
  mode.value = "view";
}

useUnsaved(computed(() => changed.value && editing.value));

// La chiusura passa dalla rotta (?seduta=…): la conferma per le modifiche non salvate la chiedono
// le guardie qui sotto, sia per «Chiudi» ed Esc sia per «indietro».
function requestClose() {
  emit("close");
}
let leaveWithoutAsking = false;
async function confirmLeave(to: RouteLocationNormalized): Promise<boolean> {
  if (to.query.seduta === props.workoutId || leaveWithoutAsking) return true;
  if (!(changed.value && editing.value)) return true;
  return confirmDialog("Chiudere la seduta senza salvare le modifiche?", { confirmLabel: "Chiudi senza salvare", cancelLabel: "Continua a modificare" });
}
onBeforeRouteUpdate(confirmLeave);
onBeforeRouteLeave(confirmLeave);

async function onCancelWorkout() {
  const remote = syncRow.value?.remote_event_id != null && !original.value.completed_at;
  const ok = await confirmDialog(
    `Annullare «${original.value.title}» del ${formatDate(original.value.planned_date, false)}? Resta nello storico.${remote ? " È già su Intervals.icu: la rimozione ti verrà proposta prima del prossimo invio, dal Piano." : ""}`,
    { confirmLabel: "Annulla seduta", cancelLabel: "Mantieni" }
  );
  if (!ok) return;
  const r = await store.cancel(props.workoutId, "");
  showToast(r.ok ? "Seduta annullata." : r.message, r.ok ? "info" : "error");
  emit("close");
}

async function onDeleteDraft() {
  const ok = await confirmDialog("Eliminare questa bozza? L'atleta non l'ha mai avuta, e non resta nello storico.", { confirmLabel: "Elimina bozza", cancelLabel: "Mantieni" });
  if (!ok) return;
  const r = await store.deleteDraft(props.workoutId);
  showToast(r.ok ? "Bozza eliminata." : r.message, r.ok ? "info" : "error");
  emit("close");
}

async function onRestore() {
  const r = await store.restore(props.workoutId);
  showToast(r.ok ? "Seduta ripristinata come bozza." : r.message, r.ok ? "info" : "error");
  if (r.ok) Object.assign(draft, editableContent(r.value), { locked: r.value.locked });
}

async function onUndone() {
  const r = await store.markUndone(props.workoutId);
  if (!r.ok) showToast(r.message, "error");
  else if (r.value.left) showToast("Seduta non svolta. Senza chiave l'attività resta su Intervals.icu: toglila da lì.", "error");
}

// ---------- Cronologia ----------
const events = ref<WorkoutEventRecord[]>([]);
const unread = ref(false);
// Lo store sostituisce la seduta a ogni salvataggio: la cronologia si rilegge, anche a pannello aperto.
watch(() => store.byId(props.workoutId), async (w) => {
  if (!w) return;
  const read = await store.events(props.workoutId);
  unread.value = !read;
  if (read) events.value = read;
}, { immediate: true });
function when(at: string): string {
  return new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(at));
}
const historySummary = computed(() => {
  const last = events.value[0];
  if (unread.value) return "Non letta: controlla la connessione";
  if (!last) return "Nessun evento";
  const count = events.value.length === 1 ? "1 evento" : `${events.value.length} eventi`;
  return `${count}, ultimo: ${eventLabel(last)} il ${formatDate(last.at, false)}`;
});
const exec = computed(() => execState(original.value, todayISO(), store.neverSent(original.value), useAbsencesStore().isOut(original.value)));
</script>

<template>
  <div class="sheet-backdrop" @click="requestClose"></div>
  <aside ref="root" class="workout-drawer" role="dialog" aria-modal="true" aria-labelledby="wd-title-label">
    <header class="drawer-head">
      <div v-if="siblings.length > 1 && !editing" class="drawer-nav">
        <button type="button" class="icon-btn" :disabled="!previous" :aria-label="previous ? `Seduta precedente: ${previous.title}` : 'Nessuna seduta precedente in questa settimana'" @click="go(previous)">
          <ChevronLeft :size="18" aria-hidden="true" />
        </button>
        <button type="button" class="icon-btn" :disabled="!next" :aria-label="next ? `Seduta successiva: ${next.title}` : 'Nessuna seduta successiva in questa settimana'" @click="go(next)">
          <ChevronRight :size="18" aria-hidden="true" />
        </button>
      </div>
      <component :is="disciplineIcon(draft.discipline)" :size="18" class="drawer-icon" role="img" :aria-label="disciplineLabel(draft.discipline)" />
      <div class="drawer-heading">
        <template v-if="editing">
          <label id="wd-title-label" class="visually-hidden" for="wd-title">Nome della seduta</label>
          <input id="wd-title" ref="titleInput" v-model="draft.title" class="drawer-title" />
        </template>
        <h2 v-else id="wd-title-label" ref="titleHeading" class="drawer-title drawer-title-text" tabindex="-1">{{ original.title }}</h2>
        <p class="drawer-subtitle">{{ subtitle }}</p>
      </div>
      <button type="button" class="icon-btn" aria-label="Chiudi" @click="requestClose"><X :size="18" aria-hidden="true" /></button>
    </header>

    <div class="drawer-body">
      <p class="drawer-status">
        <WorkoutBadges :workout="original" :sync="syncRow" />
        <span v-if="original.revision > 1" class="w-badge plain">{{ versionLabel(original.revision) }}</span>
      </p>
      <p v-if="editing && errors.title" class="helper-text error-text">{{ errors.title }}</p>

      <div v-if="original.status === 'superseded'" class="drawer-note">
        Sostituita da una rigenerazione: resta nello storico e non si modifica.
        <button v-if="replacement" type="button" class="link-btn" @click="emit('open', replacement.id)">Apri «{{ replacement.title }}»</button>
      </div>
      <div v-else-if="original.status === 'cancelled'" class="drawer-note">
        Annullata: resta nello storico.
        <button type="button" class="secondary" @click="onRestore"><RotateCcw :size="16" aria-hidden="true" />Ripristina come bozza</button>
      </div>
      <div v-if="original.needs_review" class="drawer-note warn">{{ original.needs_review }}</div>
      <div v-if="syncRow?.last_error && syncState === 'error'" class="drawer-note error">{{ syncRow.last_error }}</div>
      <div v-if="syncRow?.last_warning" class="drawer-note warn">{{ syncRow.last_warning }}</div>

      <template v-if="editing">
        <div class="field-row">
          <label class="field"><span class="field-label">Data</span><input type="date" v-model="draft.planned_date" /></label>
          <label class="field">
            <span class="field-label">Disciplina</span>
            <select :value="draft.discipline" @change="onDisciplineChange(($event.target as HTMLSelectElement).value)">
              <option v-for="d in DISCIPLINES" :key="d" :value="d">{{ disciplineLabel(d) }}</option>
            </select>
          </label>
        </div>
        <p v-if="dateClash" class="helper-text">Quel giorno c'è già un'altra seduta: questa diventa la seconda del giorno.</p>
        <label class="field"><span class="field-label">Obiettivo della seduta</span><input v-model="draft.objective" /></label>

        <section class="drawer-section">
          <template v-if="draft.discipline === 'strength'">
            <label class="field">
              <span class="field-label">Durata (minuti)</span>
              <input type="number" min="1" :value="draft.duration_min ?? ''"
                @input="draft.duration_min = Number(($event.target as HTMLInputElement).value) || null" />
            </label>
            <p v-if="errors.duration_min" class="helper-text error-text">{{ errors.duration_min }}</p>
          </template>
          <template v-else>
            <div class="drawer-section-head">
              <h2>Struttura</h2>
              <span class="muted">{{ formatMinutes(totals.seconds) }}{{ totals.estimated ? " stimati" : "" }}<template v-if="totals.meters">, {{ formatMeters(totals.meters) }} a distanza</template></span>
            </div>
            <div class="field">
              <div class="label-with-info"><span class="field-label" id="wd-metric">Target espressi in</span><InfoToggle field="workout.primary_target" label="Target espressi in" /></div>
              <div class="segmented" role="group" aria-labelledby="wd-metric">
                <button v-for="m in (['power', 'hr', 'pace'] as const)" :key="m" type="button" :aria-pressed="draft.primary_target === m" @click="draft.primary_target = m">{{ TARGET_LABELS[m] }}</button>
              </div>
            </div>
            <StructureBar :discipline="draft.discipline" :structure="draft.structure" :pace="pace" />
            <StepEditor v-if="draft.structure" :structure="draft.structure" :errors="errors" :max-zone="maxZone"
              :sweet-spot="allowsSweetSpot(draft.discipline, draft.primary_target)" :target-text="targetText" />
            <p v-if="currentZoneIssue" class="helper-text error-text">{{ currentZoneIssue }} Le zone devono essere quelle impostate per l'atleta nel Profilo e su Intervals.icu.</p>
            <p v-if="errors.structure" class="helper-text error-text">{{ errors.structure }}</p>
          </template>
        </section>

        <label class="field">
          <span class="field-label">{{ draft.discipline === "strength" ? "Esercizi e istruzioni per l'atleta" : "Note per l'atleta" }}</span>
          <textarea v-model="draft.notes_for_athlete" rows="3"></textarea>
        </label>
        <label class="checkbox-line">
          <input type="checkbox" v-model="draft.locked" />
          Mantienila se ripianifico il programma
        </label>
      </template>
      <template v-else>
        <div v-if="editable && hasErrors" class="drawer-note warn">La seduta ha campi da correggere prima di approvarla: apri «Modifica».</div>
        <div v-else-if="editable && currentZoneIssue" class="drawer-note warn">{{ currentZoneIssue }}</div>
        <WorkoutView :content="draft" :pace="pace" :scales="scales" :bands="bands">
          <template #execution>
            <section v-if="showExecution" class="drawer-section">
              <div class="drawer-section-head">
                <h2>Esecuzione</h2>
                <IconButton v-if="canChoose" :label="fromIntervals ? 'Cambia attività' : 'Scegli attività'" @click="choosing = true">
                  <Pencil :size="16" aria-hidden="true" />
                </IconButton>
              </div>
              <template v-if="fromIntervals">
                <p class="drawer-exec-state">{{ isPartlyDone(original) ? "Svolta in parte" : "Svolta" }} su Intervals.icu</p>
                <span v-if="doneBar" class="vol-track drawer-exec-bar" aria-hidden="true">
                  <span class="vol-planned" :style="{ width: doneBar.plannedW + '%' }"></span>
                  <span class="vol-done" :style="{ width: doneBar.doneW + '%' }"></span>
                </span>
                <p v-if="activitySummary(original, totals.seconds)" class="drawer-done">{{ activitySummary(original, totals.seconds) }}.</p>
                <p v-if="lacksRpe(original) && hasIcuKey" class="drawer-done">RPE mancante. <AddRpe :workout-id="workoutId" :title="original.title" :after="() => titleHeading?.focus()" /></p>
                <p v-if="chosenCount" class="drawer-done">{{ chosenCount === 1 ? "Attività scelta da te." : `${chosenCount} attività scelte da te.` }}</p>
              </template>
              <template v-else-if="exec === 'done'">
                <p class="drawer-done">
                  {{ original.completed_by_athlete ? "L'ha segnata svolta l'atleta" : "Segnata come svolta a mano" }}<template v-if="original.activity_rpe != null">, RPE {{ original.activity_rpe }}</template>.
                  <button type="button" class="link-btn" :disabled="registering" @click="onUndone">Segna come non svolta</button>
                </p>
                <p v-if="manualDone && original.completed_activity_id" class="drawer-done">
                  Registrata su Intervals.icu<template v-if="manualLoadValue != null">, carico {{ manualLoadValue }}</template>: il grafico del carico la conta.
                </p>
                <p v-else-if="manualDone && hasIcuKey" class="drawer-done">
                  Non registrata su Intervals.icu: il grafico del carico non la conta.
                  <button type="button" class="link-btn" :disabled="registering" @click="doneDialog = 'register'">Registra su Intervals.icu</button>
                </p>
              </template>
              <p v-else-if="exec === 'unsent'" class="drawer-done">Quel giorno l'atleta non l'aveva sul calendario: non conta. Se l'ha svolta lo stesso, scegli l'attività o segnala come svolta.</p>
              <p v-else-if="exec === 'away'" class="drawer-done">Quel giorno l'atleta era assente: non conta. Se l'ha svolta lo stesso, scegli l'attività o segnala come svolta.</p>
              <p v-else class="drawer-done">Non risulta svolta su Intervals.icu.</p>
            </section>
          </template>
        </WorkoutView>
      </template>

      <details v-if="editing" class="drawer-section icu-preview">
        <summary>Testo inviato a Intervals.icu</summary>
        <p class="helper-text">Data {{ formatDate(draft.planned_date) }}, nome «{{ draft.title }}». Le zone si riferiscono a quelle impostate sull'account Intervals.icu dell'atleta.</p>
        <pre class="mono-input icu-text">{{ intervalsText || "Nessun testo: la seduta non ha struttura né note." }}</pre>
      </details>

      <div class="detail-group drawer-history">
        <details class="detail">
          <summary>
            <ChevronRight :size="16" class="detail-caret" aria-hidden="true" />
            <span class="detail-title">Cronologia</span>
            <span class="detail-sum">{{ historySummary }}</span>
          </summary>
          <div class="detail-body">
            <p v-if="!events.length" class="helper-text">{{ unread ? "Non riesco a leggere la cronologia." : "Nessun evento registrato." }}</p>
            <ul v-else class="timeline">
              <li v-for="e in events" :key="e.id">
                <time :datetime="e.at">{{ when(e.at) }}</time>
                <span>
                  <strong>{{ eventLabel(e) }}</strong>{{ eventDetail(e) }}<template v-if="eventNote(e)">. {{ eventNote(e) }}</template>
                </span>
              </li>
            </ul>
          </div>
        </details>
      </div>

      <!-- Solo sul telefono: il piede tiene Modifica e l'azione principale, con i nomi interi (ADR 0062). -->
      <div v-if="editable && !editing" class="drawer-danger">
        <button v-if="deletesDraft" type="button" class="secondary danger-text" @click="onDeleteDraft"><Trash2 :size="16" aria-hidden="true" />Elimina bozza</button>
        <button v-else type="button" class="secondary danger-text" @click="onCancelWorkout"><Ban :size="16" aria-hidden="true" />Annulla seduta</button>
      </div>
    </div>

    <footer class="drawer-foot">
      <template v-if="editing">
        <!-- Sul telefono etichette corte: il piede sta su una riga (ADR 0058). -->
        <button type="button" class="ghost" :disabled="saving" aria-label="Scarta modifiche" @click="discardChanges"><span class="label-long">Scarta modifiche</span><span class="label-short" aria-hidden="true">Scarta</span></button>
        <span class="drawer-spacer"></span>
        <button type="button" class="secondary" :disabled="!changed || hasErrors || saving" aria-label="Salva modifiche" @click="save(false)"><span class="label-long">Salva modifiche</span><span class="label-short" aria-hidden="true">Salva</span></button>
        <button v-if="original.status === 'draft'" type="button" class="primary" :disabled="hasErrors || saving" @click="save(true)">
          <Check :size="16" aria-hidden="true" />{{ changed ? "Salva e approva" : "Approva" }}
        </button>
        <button v-else-if="original.needs_review" type="button" class="primary" :disabled="hasErrors || saving" @click="save(true)">
          <Check :size="16" aria-hidden="true" />{{ changed ? "Salva e segna verificata" : "Segna verificata" }}
        </button>
      </template>
      <template v-else-if="editable">
        <!-- Sul telefono l'azione distruttiva sta in fondo al contenuto, con il nome intero (ADR 0062). -->
        <button v-if="deletesDraft" type="button" class="ghost danger-text foot-danger" @click="onDeleteDraft"><Trash2 :size="16" aria-hidden="true" />Elimina bozza</button>
        <button v-else type="button" class="ghost danger-text foot-danger" @click="onCancelWorkout"><Ban :size="16" aria-hidden="true" />Annulla seduta</button>
        <span class="drawer-spacer"></span>
        <button type="button" class="secondary" @click="startEdit"><Pencil :size="16" aria-hidden="true" />Modifica</button>
        <button v-if="canMarkDone && !original.completed_at" type="button" :class="original.needs_review ? 'secondary' : 'primary'" :disabled="registering" @click="doneDialog = 'mark'">
          <CircleCheck :size="16" aria-hidden="true" />Segna come svolta
        </button>
        <button v-if="original.status === 'draft'" type="button" class="primary" :disabled="hasErrors || saving" @click="save(true)">
          <Check :size="16" aria-hidden="true" />Approva
        </button>
        <button v-else-if="original.needs_review" type="button" class="primary" :disabled="hasErrors || saving" @click="save(true)">
          <Check :size="16" aria-hidden="true" />Segna verificata
        </button>
      </template>
      <template v-else>
        <span class="drawer-spacer"></span>
        <button type="button" class="secondary" @click="emit('close')">Chiudi</button>
      </template>
    </footer>
    <MarkDoneDialog
      v-if="doneDialog"
      :title="original.title"
      :initial="doneDialog === 'register' ? original.activity_rpe : null"
      :heading="doneDialog === 'register' ? `Registrare «${original.title}» su Intervals.icu?` : ''"
      :confirm-label="doneDialog === 'register' ? 'Registra su Intervals.icu' : 'Segna come svolta'"
      @confirm="confirmDone"
      @cancel="doneDialog = null"
    />
    <ActivityChoiceDialog v-if="choosing" :workout-id="workoutId" :planned-seconds="totals.seconds" @saved="onChosen" @cancel="choosing = false" />
  </aside>
</template>
