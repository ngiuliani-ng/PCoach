<script setup lang="ts">
// La seduta scelta nella Settimana (ADR 0092): disegno, parti, nota e i comandi di tutti i giorni. Giorno e durata si
// salvano subito in PCoach; all'atleta non arriva nulla senza il riepilogo. Il resto e' in «Modifica la seduta».
import { computed, nextTick, onBeforeUnmount, ref, toRef, watch } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from "vue-router";
import { ChevronLeft, ChevronRight, CircleAlert, Minus, Plus } from "lucide-vue-next";
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import { contentOf, hasZoneRange, timeByZone, validateWorkout, workoutDistance, workoutTotals, type WorkoutContent } from "@shared/workouts/structure.ts";
import { firstHighZone } from "@shared/workouts/intensity.ts";
import { hasShortHrWork, SHORT_HR_NOTE } from "@shared/workouts/measures.ts";
import { manualLoad, manualMinutes } from "@shared/workouts/manualActivity.ts";
import { nextMinutesStep, MINUTES_STEP, sessionMinutes, withMinutes } from "../../domain/sessionMinutes";
import { dayText, hoursText, mainWork, minutesOf } from "../../domain/sessionText";
import { rowWord } from "../../domain/weekRow";
import { workoutBands } from "../../domain/weekSummary";
import { activitySummary, formatMeters, lacksRpe, TARGET_LABELS } from "../../domain/workoutState";
import { missingScaleNote, scaleFor, thresholdLabel, zoneColor } from "../../domain/zoneTargets";
import { isActiveStatus } from "../../domain/regeneration";
import { disciplineIcon, formatLongDate, fromTo } from "../../constants";
import { useAthletesStore } from "../../stores/athletes";
import { useRacesStore } from "../../stores/races";
import { useSettingsStore } from "../../stores/settings";
import { useReportsStore } from "../../stores/reports";
import { type CoachReport, openReports, reportDetail, reportFor, reportTitle, reportWord, saidText, toldBefore } from "../../domain/athleteReports";
import { useWorkoutsStore, type WorkoutRecord } from "../../stores/workouts";
import { previewWeek } from "../../services/intervalsSync";
import { showToast } from "../../composables/useToast";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { keepFocus } from "../../composables/keepFocus";
import { useMarkDone } from "../../composables/useMarkDone";
import { useSessionChecks } from "../../composables/useSessionChecks";
import { useToday } from "../../composables/useToday";
import { useWeekResults } from "../../composables/useWeekResults";
import { inLine, savedHere } from "../../composables/useSaveLine";
import { leaveAfter, useUnsaved } from "../../composables/useUnsaved";
import InfoTip from "../ui/InfoTip.vue";
import ActivityChoiceDialog from "./ActivityChoiceDialog.vue";
import SessionHistory from "./SessionHistory.vue";
import SessionParts from "./SessionParts.vue";
import SessionShape from "./SessionShape.vue";
import MarkDoneDialog from "./MarkDoneDialog.vue";
import AddRpe from "./AddRpe.vue";

const props = defineProps<{ workoutId: string; previous: string | null; next: string | null; back: string }>();
const emit = defineEmits<{ (e: "open", id: string): void; (e: "back"): void; (e: "edit"): void; (e: "send", id: string): void; /** «Segna assente», da una segnalazione. */ (e: "absence", report: CoachReport, date: string): void }>();
const store = useWorkoutsStore();
const athletes = useAthletesStore();
const settings = useSettingsStore();

const today = useToday();
const { profile, pace, limits, dayIssue, poolProblem, reviewPatch } = useSessionChecks(toRef(props, "workoutId"));
const w = computed<WorkoutRecord>(() => store.byId(props.workoutId)!);
const row = computed(() => store.syncRows[props.workoutId]);
const pool = computed(() => (editable.value ? poolProblem(shown.value) : null));
/** Intervals.icu l'ha, ma non e' riuscito a passarla all'orologio (ADR 0099). */
const notOnWatch = computed(() => (w.value.planned_date >= today.value ? useRacesStore().problemOf(w.value.athlete_id, row.value?.remote_event_id) : null));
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
  await keepPlace();
}
/** Il pulsante appena toccato puo' non esserci piu': chi usa la tastiera riparte dal titolo, non dall'inizio della pagina. */
const titleEl = ref<HTMLElement | null>(null);
async function keepPlace() {
  await nextTick();
  if (document.activeElement === document.body) titleEl.value?.focus({ preventScroll: true });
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
const router = useRouter();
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
const remove = async () => {
  const recorded = manual.value && !!w.value.completed_activity_id;
  const question = recorded ? "Togliere una seduta segnata come svolta? Non conta più nel feedback né nel carico: tolgo anche l'attività da Intervals.icu."
    : `Togliere una seduta già svolta? Non conta più nel feedback.${manual.value ? "" : " L'attività resta su Intervals.icu."}`;
  if (done.value && !(await confirmDialog(question, { confirmLabel: "Togli la seduta", cancelLabel: "Mantieni" }))) return;
  await run(async () => {
    const r = await store.cancel(props.workoutId, "");
    if (r.ok && r.value.left) return showToast("Seduta tolta. Senza chiave l'attività resta su Intervals.icu: toglila da lì.", "error");
    showToast(r.ok ? "Seduta tolta." : r.message, r.ok ? "info" : "error");
  });
};
/** Se il calendario ha ancora quella approvata torna com'era; altrimenti rientra come bozza. */
const putBack = () => run(async () => {
  const still = row.value?.pending_delete && row.value.remote_event_id != null;
  const r = still ? await store.update(props.workoutId, { status: "approved", slot: store.freeSlot(w.value.planned_date, props.workoutId) }, "Rimessa") : await store.restore(props.workoutId);
  showToast(r.ok ? (still ? "Seduta rimessa." : "Seduta rimessa come bozza.") : r.message, r.ok ? "info" : "error");
});
/** Una bozza che l'atleta non ha mai avuto non lascia traccia: si elimina. */
const neverHad = computed(() => w.value.status === "draft" && !row.value);
async function deleteDraft(e: Event) {
  const focus = keepFocus(e);
  if (!(await confirmDialog("Eliminare questa bozza? L'atleta non l'ha mai avuta, e non resta nello storico.", { confirmLabel: "Elimina la bozza", cancelLabel: "Mantieni" }))) return;
  await run(async () => {
    const r = await store.deleteDraft(props.workoutId);
    showToast(r.ok ? "Bozza eliminata." : r.message, r.ok ? "info" : "error");
  });
  await focus();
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

// ---------- Che cosa dice l'atleta (ADR 0103) ----------
const reports = useReportsStore();
const asked = computed(() => (closed.value && !row.value?.pending_delete ? null : reportFor(props.workoutId, openReports(reports.rows, w.value.athlete_id, today.value), reports.now)));
const first = computed(() => profile.value?.identity?.nome?.trim() || "l'atleta");
/** I comandi del giorno e della durata salgono nel riquadro: si risponde da li'. */
const answering = computed(() => !!asked.value && !done.value);
const told = computed(() => toldBefore(w.value, reports.rows, today.value));
const said = computed(() => saidText(reports.said[props.workoutId], done.value));
const replying = ref(false);
const leave = () => run(async () => {
  const r = asked.value!.report;
  replying.value = true;
  const ok = await reports.leave(r, r.before.find((b) => b.id === props.workoutId)!);
  replying.value = false;
  showToast(ok ? `La seduta resta. ${first.value} lo legge in PCoach.` : "Non sono riuscito a salvare: riprova.", ok ? "info" : "error");
});
const absent = async (r: CoachReport) => { if (await settled()) emit("absence", r, w.value.planned_date < today.value ? w.value.planned_date : r.from_day < today.value ? today.value : r.from_day); };

// ---------- Com'e' andata ----------
const manual = computed(() => done.value && w.value.completion_source === "manual");
const chosenCount = computed(() => (done.value && !manual.value ? w.value.activity_choice?.included.length ?? 0 : 0));
/** Chi l'ha segnata: il coach, o l'atleta che si e' allenato senza orologio (ADR 0103). */
const by = computed(() => (w.value.completed_by_athlete ? "L'ha segnata l'atleta" : "Segnata a mano"));
/** Il carico registrato su Intervals.icu per una seduta segnata a mano. */
const load = computed(() => (w.value.activity_rpe != null ? manualLoad(manualMinutes(w.value, pace.value), w.value.activity_rpe) : null));
const choosing = ref(false);
const canChoose = computed(() => hasKey.value && !manual.value && w.value.status === "approved" && (done.value || w.value.planned_date <= today.value));
/** In un giorno assente: perche' non conta, e come si dice che l'ha fatta, con i comandi che ci sono. */
const awayText = computed(() => {
  const ways = [canChoose.value && "scegli l'attività", canMarkDone.value && "segnala come svolta"].filter(Boolean).join(" o ");
  return `Quel giorno era assente: non conta.${ways ? ` Se l'ha svolta lo stesso, ${ways}.` : ""}`;
});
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
/** Svolta, ma l'atleta puo' avere ancora in un giorno che deve venire quella da fare: si decide nel riepilogo (ADR 0107). */
const maybeAhead = computed(() => (done.value && w.value.status === "approved" && row.value?.remote_event_id != null && (row.value.synced_date ?? "") > today.value ? row.value.synced_date! : null));
/** Se quell'evento e' gia' abbinato all'attivita' non c'e' niente da togliere, e lo dice solo Intervals.icu. */
const stillAhead = ref<string | null>(null);
watch([() => w.value.id, maybeAhead], async ([id, date]) => {
  stillAhead.value = null;
  if (!date) return;
  const res = await previewWeek(w.value.athlete_id, weekStartISO(date));
  if (!res.ok || w.value.id !== id || maybeAhead.value !== date) return;
  const event = res.data.remote.events.find((e) => e.id === row.value?.remote_event_id);
  if (event?.paired === false && (event.date ?? "") > today.value) stillAhead.value = event.date!;
}, { immediate: true });
async function decideAhead(date: string) {
  if (await settled()) void router.push({ name: "athlete", params: { id: w.value.athlete_id, tab: "piano" }, query: { settimana: weekStartISO(date), dialogo: "sincronizza" } });
}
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
    label ? `${label}${since ? `, rilevazione ${fromTo(since, "del", true)}` : ""}.` : missingScaleNote(discipline, metric, scales.value) ?? (TARGET_LABELS[metric] ? `Zone in ${TARGET_LABELS[metric].toLowerCase()}.` : ""),
    t.distanceSeconds ? `${t.allDistance ? "Durata stimata" : `${hoursText(t.distanceSeconds / 60)} stimati dai ${formatMeters(t.meters)}`} ${t.paceFromThreshold ? "dal passo delle zone" : "con un passo medio"}.` : "",
    hasZoneRange(shown.value.structure) ? "Un blocco su più zone conta in parti uguali in ciascuna." : ""
  ].filter(Boolean);
});
const scales = computed(() => athletes.zoneScalesAt(w.value.athlete_id, w.value.planned_date));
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
    <h2 ref="titleEl" tabindex="-1"><component :is="disciplineIcon(w.discipline)" :size="25" aria-hidden="true" />{{ shown.title }}</h2>
    <p class="nx-session-facts">
      <span>{{ formatLongDate(w.planned_date) }}</span>
      <span>{{ hoursText(minutes) }}</span>
      <span v-if="mainWork(shown, pace)">{{ mainWork(shown, pace) }}</span>
      <b v-if="word" :class="word.tone">{{ word.text }}</b>
      <span v-if="w.locked && !closed && !done">bloccata</span>
    </p>
    <p v-if="done && activitySummary(w, minutes * 60)" class="nx-session-facts"><span>{{ activitySummary(w, minutes * 60) }}</span><span v-if="chosenCount">{{ chosenCount === 1 ? "attività scelta da te" : `${chosenCount} attività scelte da te` }}</span></p>
    <section v-if="answering" class="nx-alert nx-answer" aria-labelledby="answer-title">
      <h3 id="answer-title">Rispondi a {{ first }}</h3>
      <p><b>{{ reportTitle(asked!.report, today) }}</b><template v-if="asked!.report.discipline">, solo questo sport</template></p>
      <p v-if="reportDetail(asked!.report)">{{ reportDetail(asked!.report) }}</p>
      <div id="answer-commands" class="nx-answer-commands"></div>
      <p v-if="asked!.waiting" class="nx-note" role="status">La risposta vale quando la invii.</p>
      <p class="nx-command-row">
        <button type="button" class="nx-button" @click="absent(asked!.report)">Segna assente</button>
        <button v-if="!closed" type="button" class="nx-button" @click="remove">Togli la seduta</button>
        <button v-if="!asked!.waiting" type="button" class="nx-button" :disabled="replying" @click="leave">Lascia la seduta</button>
      </p>
    </section>
    <p v-if="told" class="nx-note">Aveva scritto: {{ reportWord(told) }}.<template v-if="told.words"> «{{ told.words }}»</template> <button v-if="!closed && !w.absence_id" type="button" class="nx-link" @click="absent(told)">Segna assente</button></p>
    <p v-if="said" class="nx-text">{{ said }}</p>
    <p v-for="r in reasons" :key="r" class="nx-reason"><CircleAlert :size="20" aria-hidden="true" />{{ r }}</p>
    <p v-if="broken" class="nx-reason"><CircleAlert :size="20" aria-hidden="true" />Ha dati da correggere: apri «Modifica la seduta».</p>
    <div v-if="canAccept"><button type="button" class="nx-button" @click="accept">Va bene così</button></div>
    <p v-if="pool && pool !== w.needs_review" class="nx-note">{{ pool }}</p>
    <p v-if="editable && hasShortHrWork(w, pace)" class="nx-note">{{ SHORT_HR_NOTE }}</p>
    <p v-if="notOnWatch" class="nx-note">Non arrivata a {{ notOnWatch.service }}.<InfoTip v-if="notOnWatch.message" label="Perché" :text="`Intervals.icu dice: ${notOnWatch.message}`" /></p>
    <p v-if="older" class="nx-note">{{ older }}</p>
    <p v-if="w.status === 'superseded'" class="nx-note">Sostituita<template v-if="replacement"> da <button type="button" class="nx-link" @click="emit('open', replacement.id)">{{ replacement.title }}, {{ dayText(replacement.planned_date) }}</button></template>.</p>
    <p v-if="word?.text === 'mai inviata'" class="nx-note">Quel giorno l'atleta non l'aveva sul calendario: non conta.</p>
    <p v-if="uncertain" class="nx-note">L'attività è abbinata per giorno e sport, non con certezza.<template v-if="canChoose"> Con «Scegli l'attività» la confermi.</template></p>
    <p v-if="stillAhead" class="nx-note">Sul calendario dell'atleta è ancora {{ dayText(stillAhead) }}. <button type="button" class="nx-link" @click="decideAhead(stillAhead)">Decidi se toglierla</button></p>
    <p v-if="manual && w.completed_activity_id" class="nx-note">{{ by }}, registrata su Intervals.icu<template v-if="load !== null">, carico {{ load }}</template>.</p>
    <p v-if="manual && !w.completed_activity_id && !hasKey" class="nx-note">{{ by }}.</p>
    <p v-if="manual && !w.completed_activity_id && hasKey" class="nx-note">{{ by }}: il grafico del carico non la conta. <button type="button" class="nx-link" @click="registering = true">Registrala su Intervals.icu</button></p>

    <SessionShape :workout="shown" :scale="Math.max(minutes, w.activity_minutes ?? 0, 1)" :pace="pace" :height="170" :done="w.activity_minutes ?? counted?.minutes ?? null" :hollow="closed" fit />
    <SessionParts :athlete-id="w.athlete_id" :workout="shown" :pace="pace" />
    <p v-if="w.objective" class="nx-text">{{ w.objective }}</p>
    <p v-if="w.notes_for_athlete" class="nx-text">«{{ w.notes_for_athlete }}»</p>

    <div class="nx-commands">
      <button v-if="w.status === 'cancelled'" type="button" class="nx-button" @click="putBack">Rimetti la seduta</button>
      <!-- La chiave: il posto si cerca solo alla nascita, e una segnalazione puo' arrivare con la seduta gia' aperta. -->
      <Teleport v-if="editable" :key="String(answering)" defer to="#answer-commands" :disabled="!answering">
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
      </Teleport>
      <p v-if="word?.text === 'assente'" class="nx-note">{{ awayText }}</p>
      <div class="nx-command-row">
        <button v-if="canMarkDone" type="button" class="nx-button" @click="marking = true">Segna come svolta</button>
        <button v-if="canSendAlone" type="button" class="nx-button" @click="send">{{ w.status === "draft" ? "Approva e invia solo questa" : "Invia solo questa" }}</button>
        <button v-if="canChoose" type="button" class="nx-button" @click="choose">{{ done ? "Cambia attività" : "Scegli l'attività" }}</button>
        <button v-if="!closed" type="button" class="nx-button" data-edit @click="edit">Modifica la seduta</button>
        <button v-if="canApprove" type="button" class="nx-link" @click="approve">{{ hasKey ? "Approva senza inviare" : "Approva solo questa" }}</button>
        <button v-if="canReset" type="button" class="nx-link" @click="toSent">Torna a quella che ha l'atleta</button>
        <button v-if="manual" type="button" class="nx-link" @click="markUndone">Non l'ha svolta</button>
        <button v-if="neverHad" type="button" class="nx-link" @click="deleteDraft">Elimina la bozza</button>
        <button v-else-if="!closed && !answering" type="button" class="nx-link" @click="remove">Togli la seduta</button>
        <AddRpe v-if="done && lacksRpe(w) && hasKey" :workout-id="w.id" :title="w.title" :after="keepPlace" />
      </div>
      <div>
        <details v-if="shown.structure?.steps.length" class="nx-fold">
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
      <MarkDoneDialog v-if="registering" :title="w.title" :initial="w.activity_rpe" action="Registra su Intervals.icu" confirm-label="Registra" @confirm="register" @cancel="registering = false" />
      <ActivityChoiceDialog v-if="choosing" :workout-id="w.id" :planned-minutes="minutes" @saved="onChosen" @cancel="choosing = false" />
    </Teleport>
  </article>
</template>
