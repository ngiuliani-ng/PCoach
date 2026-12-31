<script setup lang="ts">
// Generazione del piano (ADR 0017, 0018) in tre modi: primo piano, prosecuzione dopo il piano
// attivo, ripianificazione di un periodo che ne sostituisce le sedute (quelle dopo restano, ADR 0073) oppure ne
// cambia solo i minuti, senza Claude, o solo la qualita' (ADR 0081). Tre passi:
// 1. parametri: periodo, minuti di ogni settimana (ADR 0077), indicazioni, sedute da mantenere;
// 2. proposta di Claude, salvata subito in plan_generations (si ritrova dopo un ricaricamento);
// 3. anteprima delle differenze e applicazione in un'unica transazione (apply_plan_generation);
// 4. con «Applica e invia», approvazione e invio di tutto il periodo a Intervals.icu (ADR 0082).
// Nulla cambia finche' il coach non applica la proposta.
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
import { useWorkoutsStore, type GenerationKind, type GenerationRecord } from "../../stores/workouts";
import { useAthletesStore } from "../../stores/athletes";
import { useSettingsStore } from "../../stores/settings";
import { useReviewsStore } from "../../stores/reviews";
import { useModalFocus } from "../../composables/useModalFocus";
import { useIntervalsSync } from "../../composables/useIntervalsSync";
import { showToast } from "../../composables/useToast";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { addDaysISO, DEFAULT_PLAN_PREFERENCES, formatDate, todayISO } from "../../constants";
import { buildPlanPrompt, buildQualityPrompt, promptAsText, REVIEW_WEEKS, reviewFacts, workoutsBeforePeriod } from "../../services/planPrompt";
import { callClaudeProxy, copyToClipboardFallback, extractJsonBlock } from "../../services/claude";
import { hasFtp, zoneLimits } from "../../domain/athlete";
import { continueFromDate, cycleAnchor, MAX_PLAN_WEEKS, parseLoadPattern, periodEnd, planWeeks, raceEvents, replanPeriod, restartChanges } from "../../domain/planWeeks";
import { raceChanges } from "../../domain/raceChanges";
import type { DiffDay, Proposal } from "../../domain/regeneration";
import { alignProposal, capNotes, earlierInWeek, emptyTargets, hasLong, hasMinutes, impossibleMinutes, leftInWeek, minutesForPrompt, proposeLevel, runsBefore, storedMinutes, type LevelProposal, type MinutesTargets } from "../../domain/minutesPlan";
import { buildMinutes, followsRaceA, lightWeeksIssue } from "../../domain/weekMinutes";
import { rulesByDay } from "../../domain/availability";
import { intensityText, weekIntensity, workoutBands } from "../../domain/weekSummary";
import { DAY_KEYS, dayKey, daysBetween, weekStartISO } from "@shared/workouts/calendar.ts";
import type { Discipline } from "@shared/workouts/structure.ts";
import { PLAN_MAX_TOKENS } from "@shared/claude/request.ts";
import { buildApplyPayload, changedAfterRequest, defaultKeep, diffCounts, isActiveStatus, isForcedKeep, parseProposal, regenerationCandidates, regenerationDiff, workoutsAfterPeriod } from "../../domain/regeneration";
import { workoutTotals } from "@shared/workouts/structure.ts";
import { loadProgressionOf } from "@shared/feedback/params.ts";
import { activitiesFromIntervals, activitiesFromReviews, historyStart, HISTORY_WEEKS, trainingHistory, type TrainingHistory } from "../../domain/trainingHistory";
import { oldThresholds } from "../../domain/profileWarnings";
import { fetchActivities } from "../../services/intervals";
import { formatMinutes } from "../../domain/workoutState";
import WeeksOutlook from "./WeeksOutlook.vue";
import MinutesTable from "./MinutesTable.vue";
import MinutesWhy from "./MinutesWhy.vue";
import UpdatePreview from "./UpdatePreview.vue";
import HardWeeks from "./HardWeeks.vue";
import SendReport from "./SendReport.vue";
import { useSendPlan } from "../../composables/useSendPlan";
import InfoToggle from "../ui/InfoToggle.vue";
import { cautiousWeeks, goalRace, hardMinutes, lastQuality, methodIssue, methodWeeks, seasonForPrompt } from "../../domain/qualityGuide";
import { buildUpdatePayload, minutesOnly, onRaceDay, qualityToRewrite, readQuality, updatedWeeks, type ReplanScope, type RequestedWorkout, type SavedTargets, type UpdatePreview as Updates } from "../../domain/replanScope";
import { currentThresholds } from "@shared/workouts/thresholds.ts";
import type { NewWorkout } from "../../domain/workoutDraft";
import { ChevronLeft, ChevronRight, CloudUpload, LoaderCircle, RotateCcw, Sparkles, X } from "lucide-vue-next";

const props = defineProps<{ kind: GenerationKind; /** Primo giorno di «Ripianifica» indicato da un link (ADR 0088). */ from?: string | null }>();
const emit = defineEmits<{ (e: "close"): void; (e: "applied", fromDate: string): void }>();

const store = useWorkoutsStore();
const athletes = useAthletesStore();
const settings = useSettingsStore();
const root = ref<HTMLElement | null>(null);
useModalFocus(root, () => { if (!busy()) close(); });
const { state: sendState, running: sending, canRetry, run: sendPlan, retry } = useSendPlan();
// Durante la chiamata a Claude, l'applicazione o l'invio il dialogo non si chiude, nemmeno con «indietro».
const busy = () => starting.value || step.value === "generating" || applying.value || sending.value;
/** Dopo «Applica e invia» il piano e' gia' applicato: chiudendo si va alla sua prima settimana. */
const close = () => (step.value === "sending" ? emit("applied", fromDate.value) : emit("close"));
// Minuti, nota e sedute scelte sono lavoro del coach: comunque si chiuda (clic fuori, Esc, X, «Annulla»,
// «indietro»), si perdono solo con una conferma (ADR 0088). Tutte le chiusure passano dalla rotta.
// Si confrontano con quelle dell'apertura: una spunta messa e tolta, o una proposta ripresa e scartata, non contano.
const choices = computed(() => JSON.stringify([
  levelEdited.value ? [targets.level, targets.sessions, targets.longDay] : null, targets.own, targets.comeback, reason.value.trim(),
  candidates.value.filter((w) => !isForcedKeep(w) && isKept(w) !== defaultKeep(w)).map((w) => w.id)
]));
const initialChoices = ref<string | null>(null);
/** Dopo «Applica» il lavoro e' nel piano: chiudendo non si perde nulla. */
let applied = false;
const edited = computed(() => {
  if (step.value === "paste") return pastedText.value.trim() !== "";
  // Solo i minuti: l'anteprima non e' una proposta salvata, i minuti sono ancora solo qui.
  if (step.value !== "params" && !(step.value === "preview" && scoped.value === "minutes")) return false;
  return initialChoices.value !== null && choices.value !== initialChoices.value;
});
async function canLeave(): Promise<boolean> {
  if (busy()) return false;
  return applied || !edited.value || confirmDialog("Chiudendo perdi ciò che hai scritto e scelto qui.", { confirmLabel: "Chiudi e perdi le scelte", cancelLabel: "Continua" });
}
onBeforeRouteUpdate((to) => to.query.dialogo !== undefined || canLeave());
onBeforeRouteLeave(canLeave);
// Ricaricando prima della risposta la proposta e' persa: la salva questa pagina, non il server.
function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!starting.value && step.value !== "generating" && !edited.value) return;
  event.preventDefault();
  event.returnValue = "";
}
window.addEventListener("beforeunload", onBeforeUnload);
onBeforeUnmount(() => window.removeEventListener("beforeunload", onBeforeUnload));

const athleteId = computed(() => athletes.currentId!);
// La scheda salvata, non quella in modifica (decisione D-UX-4): Claude riceve cio' che resta tracciato.
// Con modifiche non salvate, PlanTab chiede prima se salvarle.
const profile = computed(() => athletes.athletes[athleteId.value]);
// Uno schema di carico non riconosciuto toglie le fasi del ciclo: va detto prima di generare.
const patternMissing = computed(() => !pattern.value);
// Una proposta in sospeso riapre il dialogo nel modo in cui era stata chiesta.
const kind = ref<GenerationKind>(props.kind);
const replan = computed(() => kind.value === "regenerate");
const TITLES: Record<GenerationKind, string> = { initial: "Genera il piano", continue: "Prosegui il piano", regenerate: "Ripianifica da una data" };

// Che cosa rifare in «Ripianifica»: tutto, solo i minuti (senza Claude) o solo la qualita' (ADR 0081).
const scope = ref<ReplanScope>("all");
const scoped = computed<ReplanScope>(() => (replan.value ? scope.value : "all"));
const SCOPES: [ReplanScope, string][] = [["all", "Tutto"], ["minutes", "Solo i minuti"], ["quality", "Solo la qualità"]];
/** Sedute chieste a Claude per la sola qualita', nell'ordine della richiesta. */
const requested = ref<RequestedWorkout[]>([]);
/** Sedute riscritte che il coach non vuole applicare: restano com'erano. */
const skipped = ref<string[]>([]);

type Step = "params" | "generating" | "paste" | "preview" | "sending";
const step = ref<Step>("params");
// Valorizzata all'inizializzazione, quando sedute e piani dell'atleta sono caricati (audit A-01).
const fromDate = ref("");
const weeks = ref(MAX_PLAN_WEEKS);
const reason = ref("");
// Il ciclo di carico e scarico riparte da «carico 1» invece di proseguire quello del piano attivo (ADR 0067).
const restart = ref(false);
// Solo le scelte del coach: per le altre sedute vale `defaultKeep`, anche se entrano nel periodo dopo.
const keep = ref<Record<string, boolean>>({});
const generationId = ref<string | null>(null);
/** Risposta di Claude com'e' arrivata: le sedute si ricalcolano sempre da qui, anche cambiando i minuti nell'anteprima. */
const rawProposal = shallowRef<unknown>(null);
const proposal = computed<Proposal | null>(() => {
  if (!rawProposal.value || scoped.value !== "all") return null;
  const parsed = parseProposal(rawProposal.value, parseOptions(fromDate.value, weeks.value));
  if ("error" in parsed) return null;
  if (!minutesOn.value) return parsed;
  const earlier = earlierInWeek(fromDate.value, todayISO(), history.value, store.workouts, pace.value);
  return { ...parsed, weeksMeta: parsed.weeksMeta.map((m) => {
    const row = minutesTable.value.find((w) => w.weekStart === m.week_start);
    return row && Object.keys(row.cells).length ? { ...m, minutes: storedMinutes(row, earlier) } : m;
  }) };
});
const pastedText = ref("");
const promptText = ref("");
const applying = ref(false);
// Dal clic su «Genera la proposta» alla chiamata a Claude (sincronizzazione del carico, registrazione):
// il pulsante resta disattivato, un secondo clic non crea un'altra generazione.
const starting = ref(false);
const resumed = ref<GenerationRecord | null>(null);
// Sedute bloccate, aggiunte o spostate dopo la richiesta della proposta ripresa: si mantengono e si segnalano.
const changedSince = ref<string[]>([]);

const endDate = computed(() => periodEnd(fromDate.value, weeks.value));
const candidates = computed(() => (fromDate.value ? regenerationCandidates(store.workouts, fromDate.value, weeks.value) : []));
const after = computed(() => (fromDate.value ? workoutsAfterPeriod(store.workouts, fromDate.value, weeks.value) : []));
const isKept = (w: (typeof candidates.value)[number]) => isForcedKeep(w) || (keep.value[w.id] ?? defaultKeep(w));
// Dopo domenica il piano non ha altre settimane: rifarle non si puo', si propone di proseguire.
const planOver = ref(false);
// Primo giorno, settimane e ciclo stanno dietro una riga: di solito vanno bene quelli proposti.
const periodOpen = ref(false);
// Data di partenza, sedute da mantenere e proposta in sospeso si calcolano dalle sedute e dal piano
// attivo: solo quando sono caricati senza errori (audit A-01). Aperto da un ricaricamento o da un link,
// il dialogo arriva prima dei dati: calcolarli subito darebbe «domani» come partenza di «Prosegui» e
// nessuna seduta bloccata da mantenere.
const dataReady = computed(() => store.isLoadedFor(athleteId.value));
const initialized = ref(false);
let initializing = false;
watch(dataReady, async (ok) => {
  if (!ok || initialized.value || initializing) return;
  initializing = true;
  const complete = await initialize();
  initializing = false;
  // Cronologia non letta: l'errore e' in `store.loadError`, con «Riprova», che riporta qui.
  if (!complete) return;
  await Promise.all([loadRecentWeeks(), loadHistory()]);
  if (!levelEdited.value) applyLevel();
  initialized.value = true;
  initialChoices.value = choices.value;
}, { immediate: true });

/** Periodo proposto per il modo scelto. */
function setDefaultPeriod() {
  const dates = store.workouts.filter((w) => isActiveStatus(w.status)).map((w) => w.planned_date);
  const planEnd = store.activePlan?.end_date;
  const period = kind.value === "regenerate"
    ? replanPeriod(planEnd, dates, todayISO(), props.from)
    : { fromDate: kind.value === "continue" ? continueFromDate(planEnd, dates, todayISO()) : addDaysISO(todayISO(), 1), weeks: MAX_PLAN_WEEKS, planOver: false };
  fromDate.value = period.fromDate;
  weeks.value = period.weeks;
  planOver.value = period.planOver;
  keep.value = {};
}
function switchToContinue() {
  kind.value = "continue";
  setDefaultPeriod();
}

/** false se la proposta in sospeso non si puo' riprendere in sicurezza (cronologia non letta). */
async function initialize(): Promise<boolean> {
  setDefaultPeriod();
  const pending = await store.pendingGeneration(athleteId.value);
  // Una proposta che parte da una data ormai passata non si riprende: applicarla sostituirebbe
  // sedute dei giorni trascorsi senza attivita' registrata.
  if (pending && pending.from_date < todayISO()) {
    await store.discardGeneration(pending.id);
    showToast(`La proposta del ${formatDate(pending.created_at.slice(0, 10))} partiva dal ${formatDate(pending.from_date, false)}, una data già passata: è stata scartata.`);
    return true;
  }
  if (pending && pending.proposal) {
    const changes = await store.changesSince(athleteId.value, pending.created_at);
    if (!changes) return false;
    resumed.value = pending;
    kind.value = pending.kind;
    fromDate.value = pending.from_date;
    weeks.value = pending.weeks;
    reason.value = pending.reason;
    restart.value = pending.cycle_restart;
    // I minuti con cui era stata chiesta, senza riproporre un livello.
    const { scope: savedScope, items, skipped: savedSkipped, ...minutes } = pending.targets ?? ({} as Partial<SavedTargets>);
    Object.assign(targets, emptyTargets(), minutes);
    scope.value = savedScope ?? "all";
    requested.value = items ?? [];
    skipped.value = savedSkipped ?? [];
    levelEdited.value = true;
    planOver.value = false;
    const kept = new Set(pending.kept_workout_ids);
    const changed = changedAfterRequest(candidates.value, changes).filter((w) => !kept.has(w.id) && !isForcedKeep(w));
    changed.forEach((w) => kept.add(w.id));
    changedSince.value = changed.map((w) => `${w.title}, ${dayLabel(w.planned_date)} ${formatDate(w.planned_date, false)}`);
    const k: Record<string, boolean> = {};
    candidates.value.forEach((w) => { k[w.id] = kept.has(w.id); });
    keep.value = k;
    generationId.value = pending.id;
    if (scoped.value === "quality") {
      // Le sedute cambiate dopo la richiesta le riconosce `readQuality` dalla revisione.
      changedSince.value = [];
      rawProposal.value = pending.proposal;
      step.value = "preview";
      return true;
    }
    const parsed = parseProposal(pending.proposal, parseOptions(pending.from_date, pending.weeks));
    if (!("error" in parsed)) {
      rawProposal.value = pending.proposal;
      step.value = "preview";
    }
  }
  return true;
}

function onFromDateChange(value: string) {
  // Le sedute scelte restano scelte: chi esce dal periodo non conta, chi ci rientra e' ancora spuntata (ADR 0088).
  fromDate.value = value < todayISO() ? todayISO() : value;
}
const keptIds = computed(() => candidates.value.filter(isKept).map((w) => w.id));
const keptWorkouts = computed(() => candidates.value.filter((w) => keptIds.value.includes(w.id)));

// Scale di passo dell'atleta: durata degli step a distanza come Intervals.icu (ADR 0030).
const pace = computed(() => athletes.paceContexts[athleteId.value] ?? null);

// Vincoli dell'atleta e sedute mantenute: la proposta viene ricontrollata contro entrambi.
function parseOptions(from: string, w: number) {
  return {
    fromDate: from, weeks: w, hasFtp: hasFtp(profile.value), constraints: profile.value.constraints, fixed: keptWorkouts.value,
    planWeeks: weeksOfPlan(from, w), progression: loadProgressionOf(profile.value.methodology_preferences),
    zoneLimits: zoneLimits(profile.value), pace: pace.value,
    ...(minutesOn.value ? { adjust: (workouts: Parameters<typeof alignProposal<NewWorkout>>[0]["workouts"]) => alignProposal({
      workouts, fixed: keptWorkouts.value, targets, weeks: planned.value, table: minutesTable.value, rules: settings.savedLoadRules,
      dayMax: (date) => dayRules.value[dayKey(date)]?.maxMinutes ?? null, runs: runs.value, pace: pace.value, minWarmup: true
    }) } : {})
  };
}

// Numero e fase del ciclo di carico e scarico di ogni settimana, calcolati qui e non da Claude:
// il ciclo prosegue da quello dei piani salvati (ripianificazione o finestra successiva), oppure riparte
// da «carico 1» se lo sceglie il coach.
const pattern = computed(() => parseLoadPattern(profile.value.methodology_preferences?.load_deload_pattern));
function weeksOfPlan(from: string, w: number, fromStart = restart.value) {
  return planWeeks(from, w, pattern.value, fromStart ? null : cycleAnchor(store.plans, from), races.value);
}
const races = computed(() => raceEvents(profile.value.goals?.target_events));
/** Perche' «Da fare» chiede di ripianificare: il dialogo lo ripete (ADR 0088). */
const raceNote = computed(() => (replan.value ? raceChanges(store.activePlan?.weeks_meta ?? [], races.value, todayISO()) : null));
const planned = computed(() => (fromDate.value ? weeksOfPlan(fromDate.value, weeks.value) : []));
const phases = computed(() => planned.value.filter((w) => w.phase));
const canRestart = computed(() => restartChanges(weeksOfPlan(fromDate.value, weeks.value, false), weeksOfPlan(fromDate.value, weeks.value, true)));

// Cosa ha fatto davvero l'atleta nelle ultime settimane, per scegliere se proseguire o ripartire.
const recentWeeks = ref<NonNullable<ReturnType<typeof reviewFacts>>[]>([]);
async function loadRecentWeeks() {
  const date = fromDate.value;
  const rows = await useReviewsStore().analysesBefore(athleteId.value, date, REVIEW_WEEKS);
  if (date === fromDate.value) recentWeeks.value = rows.map(reviewFacts).filter((x) => x !== null);
}
// Alla prima apertura si leggono con il resto, cosi' il riquadro compare intero; poi a ogni cambio di data.
watch(fromDate, () => { if (initialized.value) void loadRecentWeeks(); });

function candidateReason(w: (typeof candidates.value)[number]): string {
  if (w.completed_at) return "Svolta: resta com'è";
  if (w.locked) return "Bloccata dal coach";
  const s = store.syncRows[w.id];
  if (s?.remote_event_id != null) return "Su Intervals.icu";
  return w.status === "draft" ? "Bozza" : "Approvata";
}
// La nota sulle sedute gia' su Intervals.icu una volta sopra l'elenco, non su ogni riga (ADR 0058).
const anyRemote = computed(() => candidates.value.some((w) => !w.completed_at && !w.locked && store.syncRows[w.id]?.remote_event_id != null));
// Settimane da generare: un selettore da 1 a MAX_PLAN_WEEKS, un valore fuori dai limiti non si puo' scegliere (ADR 0058).
const WEEK_CHOICES = Array.from({ length: MAX_PLAN_WEEKS }, (_, i) => i + 1);

// Zone, passi e watt partono dalla soglia: una vecchia, con ripetute in programma, merita un test (ADR 0076).
const oldThreshold = computed(() => oldThresholds(profile.value, store.workouts, todayISO()));

/** Storico (ADR 0074): attivita' di Intervals.icu o, se non risponde, quelle dei feedback settimanali. */
const history = shallowRef<TrainingHistory | null>(null);
async function loadHistory() {
  const today = todayISO();
  const apiKey = profile.value.integrations?.intervals_icu_api_key?.trim();
  // Le sedute mai arrivate all'atleta non sono sedute saltate (ADR 0090).
  const had = store.workouts.filter((w) => !store.neverSent(w));
  const res = apiKey ? await fetchActivities(apiKey, historyStart(today), today) : null;
  if (res?.ok) { history.value = trainingHistory("intervals", activitiesFromIntervals(res.activities, today), had, today); return; }
  const reviews = await useReviewsStore().analysesBefore(athleteId.value, today, HISTORY_WEEKS);
  history.value = trainingHistory("feedback", activitiesFromReviews(reviews, today), had, today);
}

// ---------- Minuti a settimana (ADR 0077) ----------
// Il coach decide una settimana di carico, PCoach calcola le altre dalle fasi e ci porta le sedute di Claude.
const targets = reactive<MinutesTargets>(emptyTargets());
/** Il coach ha cambiato livello, sedute o giorno del lungo: cambiando periodo non si ripropongono. */
const levelEdited = ref(false);
const ORDER: Discipline[] = ["running", "cycling", "swimming", "strength"];
const disciplines = computed(() => ORDER.filter((d) => profile.value.disciplines?.some((x) => x.sport === d)));
const dayRules = computed(() => rulesByDay(profile.value.constraints));
const activeDays = computed(() => DAY_KEYS.map((_, i) => i).filter((i) => dayRules.value[DAY_KEYS[i]]?.available !== false));
const runs = computed(() => (fromDate.value ? runsBefore(fromDate.value, todayISO(), history.value, store.workouts, pace.value) : []));
const level = computed<LevelProposal>(() => proposeLevel({
  replan: replan.value, weeks: planned.value, disciplines: disciplines.value, plans: store.plans, workouts: store.workouts, history: history.value,
  progression: loadProgressionOf(profile.value.methodology_preferences), afterRaceA: followsRaceA(planned.value, races.value), today: todayISO(), pace: pace.value
}));
function applyLevel() {
  Object.assign(targets, { ...emptyTargets(), comeback: targets.comeback }, JSON.parse(JSON.stringify(level.value.targets)));
}
watch([fromDate, weeks, restart, kind], () => { if (initialized.value && !levelEdited.value && step.value === "params") applyLevel(); });
const tableOf = (list: typeof planned.value) => buildMinutes({
  weeks: list, level: targets.level, lastLoad: level.value.lastLoad,
  progression: loadProgressionOf(profile.value.methodology_preferences), rules: settings.savedLoadRules, races: races.value, runs: runs.value, activeDays: activeDays.value,
  longestDay: Object.fromEntries(disciplines.value.filter(hasLong).map((d) => [d, targets.longDay[d] === undefined ? null : dayRules.value[DAY_KEYS[targets.longDay[d]!]]?.maxMinutes ?? null])),
  comeback: targets.comeback, left: list[0]?.from > list[0]?.weekStart ? leftInWeek(fromDate.value, store.workouts, pace.value) : null, own: targets.own
});
const minutesTable = computed(() => tableOf(planned.value));
// Senza uno schema di carico le settimane non hanno una fase: la tabella non si puo' calcolare.
const minutesOn = computed(() => hasMinutes(targets) && minutesTable.value.some((w) => Object.keys(w.cells).length));
const plannedMinutes = computed(() => (minutesOn.value ? new Map(minutesTable.value.map((w) => [w.weekStart, Object.values(w.cells).reduce((t, c) => t + c.total, 0)])) : null));
const minutesNotes = computed(() => [
  ...(levelEdited.value ? [] : level.value.notes),
  ...capNotes(minutesTable.value, runs.value.some((r) => daysBetween(r.date, weekStartISO(fromDate.value)) <= 30), !!targets.level.running)
]);
const minutesIssues = computed(() => (minutesOn.value
  ? impossibleMinutes(targets, planned.value, minutesTable.value, (d) => activeDays.value.filter((i) => i !== targets.longDay[d]).map((i) => dayRules.value[DAY_KEYS[i]]?.maxMinutes ?? 24 * 60))
  : []));
// Troppe settimane leggere attorno a una gara A: le fasi si guardano fino alla gara, anche oltre il periodo.
const lightWeeks = computed(() => {
  const race = races.value.find((x) => x.priority === "A" && x.date >= fromDate.value);
  if (!race || !fromDate.value) return null;
  const n = daysBetween(weekStartISO(fromDate.value), weekStartISO(race.date)) / 7 + 1;
  const all = weeksOfPlan(fromDate.value, n);
  const start = lightWeeksIssue(all, endDate.value);
  if (!start) return null;
  // Dallo scarico alla settimana ridotta dopo la gara.
  const span = all.filter((w) => w.weekStart >= start);
  return { light: span.filter((w) => w.isDeload).length + 1, total: span.length + 1, start };
});
// I minuti cambiati nell'anteprima si salvano con la proposta, che si puo' riprendere piu' tardi.
let saveTimer: ReturnType<typeof setTimeout> | undefined;
const targetsToSave = (): SavedTargets | null => {
  const mine = JSON.parse(JSON.stringify(targets)) as MinutesTargets;
  if (scoped.value === "quality") return { ...mine, scope: "quality", items: requested.value, skipped: skipped.value };
  return hasMinutes(targets) ? mine : null;
};
watch([targets, skipped], () => {
  if (step.value !== "preview" || !generationId.value || applying.value) return;
  const id = generationId.value;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void store.saveGenerationResult(id, { targets: targetsToSave() }), 600);
});
onBeforeUnmount(() => clearTimeout(saveTimer));

// ---------- Solo i minuti, solo la qualita' (ADR 0081) ----------
const rewritable = computed(() => qualityToRewrite(candidates.value));
/** Sedute da svolgere nel giorno di una gara: i soli minuti non le tolgono. */
const raceDay = computed(() => (scoped.value === "minutes" ? onRaceDay(candidates.value, races.value) : []));
const dayMax = (date: string) => dayRules.value[dayKey(date)]?.maxMinutes ?? null;
/** Sedute cambiate sul posto; null con il piano intero. Si ricalcola a ogni modifica della tabella. */
const updates = computed<Updates | null>(() => {
  if (step.value !== "preview") return null;
  if (scoped.value === "minutes") {
    return minutesOnly({
      workouts: candidates.value, targets, weeks: planned.value, table: minutesTable.value, rules: settings.savedLoadRules, dayMax,
      runs: runs.value, pace: pace.value, races: races.value, constraints: profile.value.constraints
    });
  }
  if (scoped.value !== "quality" || !rawProposal.value) return null;
  const read = readQuality(rawProposal.value, requested.value, candidates.value, { hasFtp: hasFtp(profile.value), rules: settings.savedLoadRules, zoneLimits: zoneLimits(profile.value), pace: pace.value });
  return "error" in read ? { changes: [], warnings: [read.error] } : read;
});
/** Le sedute che il coach applica davvero. */
const chosen = computed(() => (updates.value?.changes ?? []).filter((c) => !skipped.value.includes(c.old.id)));
function toggleSkip(id: string) {
  skipped.value = skipped.value.includes(id) ? skipped.value.filter((x) => x !== id) : [...skipped.value, id];
}
watch(scope, (s) => { if (s === "quality") restart.value = false; });

// ---------- Gara e metodologia (ADR 0080) ----------
/** Settimane dall'inizio del periodo alla gara verso cui va il blocco, anche oltre il periodo. */
const season = computed(() => {
  const race = fromDate.value ? goalRace(races.value, fromDate.value) : null;
  if (!race) return null;
  const all = weeksOfPlan(fromDate.value, Math.max(weeks.value, daysBetween(weekStartISO(fromDate.value), weekStartISO(race.date)) / 7 + 1));
  const longs = minutesOn.value ? tableOf(all).map((w) => w.cells[race.discipline as Discipline]?.long ?? 0) : [];
  return seasonForPrompt({
    fromDate: fromDate.value, toDate: endDate.value, races: races.value, events: profile.value.goals?.target_events, weeks: all,
    paceBounds: pace.value?.running?.bounds, thresholdPace: currentThresholds(profile.value.physiological_thresholds).runningPace, longestLong: Math.max(0, ...longs) || null
  });
});
/** Le sedute del periodo come saranno applicando la proposta. */
const planAfter = computed(() => {
  if (proposal.value) return [...proposal.value.workouts, ...keptWorkouts.value];
  if (!updates.value) return [];
  const changed = new Map(chosen.value.map((c) => [c.old.id, c.neu]));
  return candidates.value.map((w) => changed.get(w.id) ?? w);
});
const sharesOf = (list: typeof planAfter.value) => weekIntensity(list, (w) => workoutBands(w, settings.savedZoneModels, zoneLimits(profile.value)), () => pace.value);
const WHERE: Partial<Record<Discipline, string>> = { running: "nella corsa", cycling: "in bici", swimming: "nel nuoto" };
/** La proposta non segue la metodologia dell'atleta: un avviso, decide il coach. Con i soli minuti la qualita' e' quella di prima. */
const methodNote = computed(() => {
  if (!planAfter.value.length || scoped.value === "minutes") return null;
  const loads = methodWeeks(planned.value, (start) => minutesOn.value && !!minutesTable.value.find((w) => w.weekStart === start)?.noQuality);
  const inLoads = planAfter.value.filter((w) => loads.some((x) => x.weekStart === weekStartISO(w.planned_date)));
  const model = profile.value.methodology_preferences?.intensity_distribution_model;
  // Anche la sola disciplina della gara: l'alta messa in bici non prepara una gara di corsa.
  const race = goalRace(races.value, fromDate.value)?.discipline as Discipline | undefined;
  const others = race && inLoads.some((w) => w.discipline !== race && w.discipline !== "strength");
  return methodIssue(model, sharesOf(inLoads), loads, races.value)
    ?? (others ? methodIssue(model, sharesOf(inLoads.filter((w) => w.discipline === race)), loads, races.value, WHERE[race]) : null);
});
const warnings = computed(() => [...(proposal.value?.warnings ?? updates.value?.warnings ?? []), ...(methodNote.value ? [methodNote.value] : [])]);

/** Minuti da Z4 in su, settimana per settimana, prima e dopo: il lavoro duro di tutte le discipline insieme. */
const hardWeeks = computed(() => {
  if (!planAfter.value.length || scoped.value === "minutes") return [];
  const before = hardMinutes(planned.value, candidates.value, pace.value);
  return hardMinutes(planned.value, planAfter.value, pace.value).map((after, i) => ({ date: formatDate(planned.value[i].from, false), before: candidates.value.length ? before[i] : null, after }));
});

/** Intensita' del periodo e prossima gara: un'informazione, non un avviso. */
const intensity = computed(() => {
  const shares = sharesOf(planAfter.value);
  if (!shares) return null;
  const race = races.value.find((x) => x.date >= fromDate.value);
  const n = race ? Math.floor(daysBetween(todayISO(), race.date) / 7) : 0;
  return `Intensità del periodo: ${intensityText(shares)}.${race ? ` «${race.name}» ${n < 1 ? "è fra meno di una settimana" : `fra ${n} ${n === 1 ? "settimana" : "settimane"}`}.` : ""}`;
});

const article = (date: string, prep: "dal" | "al") => (["8", "11"].includes(String(Number(date.slice(8)))) ? `${prep === "dal" ? "dall'" : "all'"}` : `${prep} `) + formatDate(date, false);
const periodText = computed(() => (fromDate.value ? `${weeks.value} ${weeks.value === 1 ? "settimana" : "settimane"}, ${article(fromDate.value, "dal")} ${article(endDate.value, "al")}` : ""));

const canGenerate = computed(() => (scoped.value === "minutes" ? minutesOn.value && !raceDay.value.length && candidates.value.some((w) => !isForcedKeep(w) && !w.locked) : scoped.value === "quality" ? rewritable.value.length > 0 : true));

async function generate() {
  if (starting.value || !dataReady.value || !canGenerate.value) return;
  // Solo i minuti: PCoach li calcola dalle sedute in piano, senza una richiesta a Claude.
  if (scoped.value === "minutes") { step.value = "preview"; return; }
  starting.value = true;
  try {
    await startGeneration();
  } finally {
    starting.value = false;
  }
}

async function startGeneration() {
  const w = weeks.value;
  // Carico aggiornato prima di chiedere il piano (trigger di sincronizzazione "generazione").
  await useIntervalsSync().syncNow(athleteId.value, profile.value.integrations?.intervals_icu_api_key);
  const preferences = settings.settings.plan_generation_prompt_template;
  const reviews = await useReviewsStore().analysesBefore(athleteId.value, fromDate.value, REVIEW_WEEKS);
  const had = store.workouts.filter((x) => !store.neverSent(x));
  const common = {
    weeks: w, fromDate: fromDate.value, reason: reason.value, ...workoutsBeforePeriod(had, fromDate.value), reviews, history: history.value,
    planWeeks: weeksOfPlan(fromDate.value, w), pace: pace.value, zoneModels: settings.settings.zone_models, rules: settings.savedLoadRules, season: season.value, cautious: cautiousWeeks(planned.value, store.plans, history.value), quality: lastQuality(had, fromDate.value, todayISO())
  };
  const rewrite = scoped.value === "quality" ? rewritable.value : [];
  requested.value = rewrite.map(({ id, revision }) => ({ id, revision }));
  skipped.value = [];
  const kept = rewrite.length ? candidates.value.filter((x) => !rewrite.includes(x)) : keptWorkouts.value;
  const prompt = rewrite.length
    ? buildQualityPrompt(profile.value, { ...common, rewrite, others: kept }, preferences)
    : buildPlanPrompt(profile.value, { ...common, fixed: kept, minutes: minutesOn.value ? minutesForPrompt(targets, planned.value, minutesTable.value) : null }, preferences);
  const maxTokens = PLAN_MAX_TOKENS;
  const created = await store.createGeneration({
    athleteId: athleteId.value, kind: kind.value, fromDate: fromDate.value,
    weeks: w, reason: reason.value.trim(), keptIds: kept.map((x) => x.id), cycleRestart: restart.value && canRestart.value, targets: targetsToSave(), model: settings.settings.claude_model,
    prompt, preferencesDefault: preferences.trim() === DEFAULT_PLAN_PREFERENCES.trim(), maxTokens
  });
  if (!created.ok) { showToast(created.message, "error"); return; }
  generationId.value = created.value;

  if (!settings.hasClaudeKey) {
    promptText.value = promptAsText(prompt);
    const copied = await copyToClipboardFallback(promptText.value);
    showToast(copied ? "Claude non è configurato: prompt copiato negli appunti. Incolla qui la risposta." : "Claude non è configurato: copia il prompt qui sotto e incolla la risposta.");
    step.value = "paste";
    return;
  }
  step.value = "generating";
  const result = await callClaudeProxy(prompt, maxTokens, settings.settings.claude_model);
  if (!result.ok) {
    await store.saveGenerationResult(created.value, { status: "failed", error: result.error });
    showToast(result.error, "error");
    step.value = "params";
    return;
  }
  await store.saveGenerationResult(created.value, { response_model: result.model, response_id: result.id, stop_reason: result.stopReason, usage: result.usage });
  handleResponse(result.text, result.truncated);
}

async function copyPrompt() {
  if (await copyToClipboardFallback(promptText.value)) showToast("Prompt copiato negli appunti.");
  else showToast("Copia non riuscita: seleziona il testo e copialo a mano.", "error");
}

async function handleResponse(text: string, truncated = false) {
  const id = generationId.value!;
  const raw = extractJsonBlock(text);
  if (!raw) {
    await store.saveGenerationResult(id, { raw_response: text, status: "failed", error: "JSON non valido" });
    showToast(truncated
      ? "Risposta di Claude troncata per limite di token: riduci le settimane o riprova."
      : "La risposta di Claude non si legge: genera di nuovo la proposta.", "error");
    step.value = "params";
    return;
  }
  const parsed = scoped.value === "quality"
    ? readQuality(raw, requested.value, candidates.value, { hasFtp: hasFtp(profile.value), rules: settings.savedLoadRules, zoneLimits: zoneLimits(profile.value), pace: pace.value })
    : parseProposal(raw, parseOptions(fromDate.value, weeks.value));
  if ("error" in parsed) {
    await store.saveGenerationResult(id, { raw_response: text, status: "failed", error: parsed.error });
    showToast(parsed.error, "error");
    step.value = "params";
    return;
  }
  await store.saveGenerationResult(id, { raw_response: text, proposal: raw });
  rawProposal.value = raw;
  step.value = "preview";
}

const diff = computed<DiffDay[]>(() => (proposal.value ? regenerationDiff(candidates.value, new Set(keptIds.value), proposal.value.workouts) : []));
const counts = computed(() => diffCounts(diff.value));
const remoteRemovals = computed(() =>
  diff.value.flatMap((d) => d.items).filter((i) => (i.kind === "replace" || i.kind === "remove") && store.syncRows[i.old.id]?.remote_event_id != null).length
);
const oldPlan = computed(() => store.activePlan);

// ---------- «Applica e invia» (ADR 0082) ----------
const hasKey = computed(() => !!profile.value.integrations?.intervals_icu_api_key?.trim());
/** Che cosa fanno i due pulsanti con questa proposta. */
const sendText = computed(() => {
  if (!hasKey.value) return "Per inviare le sedute serve la chiave Intervals.icu dell'atleta, nel Profilo.";
  if (!proposal.value) return "«Applica e invia» approva le sedute cambiate e manda tutto il periodo a Intervals.icu. «Applica senza inviare» si ferma prima: invii tu con «Sincronizza settimana».";
  const rest = "Con «Applica senza inviare» le sedute nuove restano in bozza: le approvi tu, poi invii con «Sincronizza settimana».";
  const all = proposal.value.workouts.length;
  const review = proposal.value.workouts.filter((w) => w.needs_review).length;
  const n = all - review;
  return `«Applica e invia» approva ${n === 1 ? "una seduta nuova" : `${n} sedute nuove`} e manda tutto il periodo a Intervals.icu.${review ? ` ${review === 1 ? "Una da verificare resta" : `${review} da verificare restano`} in bozza.` : ""} ${rest}`;
});
function send(approve: string[]) {
  step.value = "sending";
  return sendPlan({ athleteId: athleteId.value, from: fromDate.value, to: endDate.value, approve });
}

async function apply(andSend: boolean) {
  // Mai applicare una proposta confrontata con sedute non caricate o lette con errore (audit A-01).
  if (!proposal.value || !generationId.value || applying.value || !dataReady.value) return;
  applying.value = true;
  clearTimeout(saveTimer);
  await store.saveGenerationResult(generationId.value, { targets: targetsToSave() });
  const payload = buildApplyPayload({
    generationId: generationId.value, athleteId: athleteId.value, fromDate: fromDate.value,
    weeks: weeks.value, proposal: proposal.value, diff: diff.value, after: after.value, plans: store.plans
  });
  const result = await store.applyGeneration(payload);
  applying.value = false;
  if (!result.ok) {
    showToast(result.message, "error");
    if (result.message.includes("ricalcola")) step.value = "params";
    return;
  }
  applied = true;
  if (andSend) return send(store.workouts.filter((w) => w.generation_id === generationId.value).map((w) => w.id));
  const added = payload.insert.length;
  showToast(`Nuova programmazione applicata: ${added} ${added === 1 ? "seduta" : "sedute"} in bozza.`);
  emit("applied", fromDate.value);
}

async function applyUpdates(andSend: boolean) {
  if (!updates.value || applying.value || !dataReady.value) return;
  applying.value = true;
  const minutes = scoped.value === "minutes";
  const changedIds = chosen.value.map((c) => c.old.id);
  const earlier = earlierInWeek(fromDate.value, todayISO(), history.value, store.workouts, pace.value);
  const metas = minutes ? updatedWeeks(store.plans, planned.value, (start) => {
    const row = minutesTable.value.find((w) => w.weekStart === start);
    return row && Object.keys(row.cells).length ? storedMinutes(row, earlier) : null;
  }) : [];
  const result = await store.applyUpdates(buildUpdatePayload(athleteId.value, scoped.value, minutes ? null : generationId.value, chosen.value, metas));
  applying.value = false;
  if (!result.ok) { showToast(result.message, "error"); return; }
  applied = true;
  if (andSend) return send(changedIds);
  const n = result.value;
  showToast(!n ? "Minuti delle settimane aggiornati: nessuna seduta è cambiata." : `${n === 1 ? "Una seduta aggiornata" : `${n} sedute aggiornate`}. Quelle già su Intervals.icu si inviano di nuovo con «Sincronizza settimana».`);
  emit("applied", fromDate.value);
}

const canApply = computed(() => !applying.value && dataReady.value && (scoped.value !== "quality" || chosen.value.length > 0));
const applyAny = (andSend: boolean) => (scoped.value === "all" ? apply(andSend) : applyUpdates(andSend));

// Tornare ai parametri richiede una nuova proposta: quella attuale viene scartata. Una proposta di Claude
// (o una risposta incollata) e' lavoro che costa tempo: si scarta solo con una conferma (decisione D-01, audit A-07).
async function backToParams() {
  const losing = rawProposal.value ? "la proposta di Claude" : pastedText.value.trim() ? "la risposta incollata" : "";
  if (losing && !(await confirmDialog(
    `Tornando ai parametri perdi ${losing}: per averne una nuova serve un'altra generazione.`,
    { confirmLabel: rawProposal.value ? "Scarta la proposta e modifica i parametri" : "Scarta la risposta e modifica i parametri", cancelLabel: rawProposal.value ? "Tieni la proposta" : "Tieni la risposta" }
  ))) return;
  if (generationId.value) await store.discardGeneration(generationId.value);
  generationId.value = null;
  rawProposal.value = null;
  pastedText.value = "";
  resumed.value = null;
  changedSince.value = [];
  step.value = "params";
}

async function discard() {
  if (generationId.value) await store.discardGeneration(generationId.value);
  showToast("Proposta scartata: nessuna seduta modificata.");
  emit("close");
}

function dayLabel(date: string) {
  return new Intl.DateTimeFormat("it-IT", { weekday: "long" }).format(new Date(date + "T12:00:00"));
}
</script>

<template>
  <div class="sheet-backdrop" @click="step === 'params' && !starting && emit('close')"></div>
  <div class="dialog-wrap">
    <div ref="root" class="dialog-box" role="dialog" aria-modal="true" aria-labelledby="regen-title">
      <header class="dialog-head">
        <div>
          <h2 id="regen-title">{{ TITLES[kind] }}</h2>
          <p>{{ step === "sending" ? (sending ? "Le modifiche sono nel piano. Ora vanno a Intervals.icu." : "Le modifiche sono nel piano. Ecco com'è andato l'invio.") : step === "preview" ? "Controlla cosa cambia prima di applicare." : replan ? "Scegli da quando ripartire e cosa tenere." : kind === "continue" ? "Le nuove settimane si aggiungono dopo il piano attivo, senza cambiarlo." : "Scegli da quando partire e per quante settimane." }}</p>
        </div>
        <button v-if="!busy()" type="button" class="icon-btn" aria-label="Chiudi" @click="close"><X :size="18" aria-hidden="true" /></button>
      </header>

      <div class="dialog-body">
        <SendReport v-if="step === 'sending'" :send="sendState" />
        <template v-else-if="!initialized || !dataReady">
          <template v-if="store.loadError">
            <div class="drawer-note error" role="alert">{{ store.loadError }} Finché le sedute non sono lette, la proposta non si prepara né si applica.</div>
            <button type="button" class="secondary" :disabled="store.loading" @click="store.reload()"><RotateCcw :size="16" aria-hidden="true" />Riprova</button>
          </template>
          <p v-else class="progress-line" role="status"><LoaderCircle :size="18" class="spin" aria-hidden="true" />Carico le sedute dell'atleta…</p>
        </template>

        <template v-else-if="step === 'params'">
          <div v-if="replan" class="field">
            <div class="label-with-info"><span id="regen-scope-label" class="field-label">Che cosa rifare</span><InfoToggle field="plan.scope" label="Che cosa rifare" /></div>
            <div class="segmented regen-weeks regen-scope" role="group" aria-labelledby="regen-scope-label">
              <button v-for="[v, text] in SCOPES" :key="v" type="button" :aria-pressed="scope === v" @click="scope = v">{{ text }}</button>
            </div>
          </div>
          <details class="regen-period" :open="periodOpen" @toggle="periodOpen = ($event.target as HTMLDetailsElement).open">
            <summary><strong>{{ periodText }}</strong><span class="regen-period-change">Cambia periodo o ciclo<ChevronRight :size="16" class="detail-caret" aria-hidden="true" /></span></summary>
            <div class="regen-params">
              <label class="field"><span class="field-label">{{ replan ? "Ripianifica da" : "Primo giorno" }}</span>
                <input type="date" :min="todayISO()" :value="fromDate" @change="onFromDateChange(($event.target as HTMLInputElement).value)" /></label>
              <div class="field">
                <span id="regen-weeks-label" class="field-label">{{ scoped === "all" ? "Settimane da generare" : "Settimane da cambiare" }}</span>
                <div class="segmented regen-weeks" role="group" aria-labelledby="regen-weeks-label">
                  <button v-for="n in WEEK_CHOICES" :key="n" type="button" :aria-pressed="weeks === n" @click="weeks = n">{{ n }}</button>
                </div>
              </div>
              <div v-if="canRestart && scoped !== 'quality'" class="field">
                <span id="regen-cycle-label" class="field-label">Ciclo di carico e scarico</span>
                <div class="segmented regen-weeks" role="group" aria-labelledby="regen-cycle-label">
                  <button type="button" :aria-pressed="!restart" @click="restart = false">Prosegui il ciclo</button>
                  <button type="button" :aria-pressed="restart" @click="restart = true">Riparti da carico 1</button>
                </div>
              </div>
            </div>
          </details>
          <div v-if="raceNote" class="drawer-note proposal-warnings" role="note">
            <strong>Gare cambiate</strong>
            <p>{{ raceNote }}</p>
          </div>
          <div v-if="replan && planOver" class="attention" role="note">
            <span>Dopo domenica il piano non ha altre settimane: qui puoi rifare solo i giorni che restano. Per aggiungerne, prosegui il piano.</span>
            <button type="button" class="secondary" @click="switchToContinue">Prosegui il piano</button>
          </div>
          <div v-if="patternMissing" class="drawer-note warn" role="note">
            Lo schema di carico e scarico dell'atleta non è riconosciuto: le settimane non avranno una fase e Claude deciderà da solo carichi e scarichi. Sceglilo nel Profilo, sezione Metodologia.
          </div>
          <div v-if="restart && canRestart && after.length" class="drawer-note warn" role="note">
            Le settimane dopo il {{ formatDate(endDate, false) }} restano con le fasi di prima: il ciclo riparte solo nel periodo che generi.
          </div>
          <div v-if="oldThreshold" class="drawer-note warn proposal-warnings" role="note">
            <strong>{{ oldThreshold }}</strong>
            <p>Valuta un test: zone, passi e watt partono da lì.</p>
          </div>
          <WeeksOutlook v-if="phases.length" :phases="phases" :pattern="pattern" :recent="recentWeeks" :minutes="plannedMinutes" />
          <div v-if="lightWeeks && scoped !== 'quality'" class="drawer-note warn proposal-warnings" role="note">
            <strong>{{ lightWeeks.light }} settimane leggere su {{ lightWeeks.total }}, {{ article(lightWeeks.start, "dal") }}</strong>
            <p>Fra lo scarico e il tapering c'è al massimo una settimana di carico. Puoi alzare lo scarico nella tabella{{ canRestart && !restart ? " o ripartire da carico 1" : "" }}.</p>
          </div>
          <section v-if="disciplines.length && phases.length && scoped !== 'quality'" class="regen-minutes">
            <div class="label-with-info"><h3>Minuti a settimana</h3><InfoToggle field="plan.minutes" label="Minuti a settimana" /></div>
            <p class="helper-text">Decidi la prima riga: PCoach calcola le altre. Una cella che cambi resta com'è. Se lasci vuota una disciplina, {{ scoped === "minutes" ? "le sue sedute non cambiano" : "i suoi minuti li decide Claude" }}.</p>
            <MinutesTable :disciplines="disciplines" :weeks="planned" :table="minutesTable" :targets="targets" @edit="levelEdited = true" />
            <p v-for="n in minutesNotes" :key="n" class="helper-text minutes-note">{{ n }}</p>
            <MinutesWhy v-if="minutesOn" :sums="levelEdited ? [] : level.sums" :weeks="planned" :table="minutesTable" :progression="loadProgressionOf(profile.methodology_preferences)" :rules="settings.savedLoadRules" />
            <div v-if="minutesIssues.length" class="drawer-note warn proposal-warnings" role="note"><p v-for="i in minutesIssues" :key="i">{{ i }}</p></div>
            <label class="checkbox-line"><input type="checkbox" v-model="targets.comeback" />Rientro prudente: riparte dal {{ 100 - settings.savedLoadRules.light_pct }}% senza qualità e torna al livello poco per volta</label>
          </section>
          <div v-if="raceDay.length" class="attention" role="note">
            <span>{{ raceDay.map((w) => `«${w.title}» del ${formatDate(w.planned_date, false)}`).join(", ") }}: quel giorno c'è una gara. I soli minuti non bastano, va rifatto tutto.</span>
            <button type="button" class="secondary" @click="scope = 'all'">Rifai tutto</button>
          </div>
          <label v-if="scoped !== 'minutes'" class="field"><span class="field-label">{{ replan ? "Cosa è cambiato" : "Indicazioni per Claude (facoltative)" }}</span>
            <textarea v-model="reason" rows="2" :placeholder="!replan ? '' : 'Ad esempio: affaticamento dopo la gara, ridurre l\'intensità per due settimane'"></textarea></label>
          <p v-if="after.length && !candidates.length" class="helper-text">Le sedute dopo il {{ formatDate(endDate, false) }} restano come sono.</p>
          <p v-if="scoped === 'minutes'" class="helper-text">Restano gli stessi giorni, titoli e ripetute: cambiano riscaldamento, defaticamento e parti facili. Le sedute svolte o bloccate non si toccano, e Claude non serve.</p>
          <p v-if="scoped === 'minutes' && !canGenerate && !raceDay.length" class="drawer-note warn" role="note">Per cambiare i minuti servono la tabella compilata e almeno una seduta da svolgere nel periodo.</p>
          <div v-if="scoped === 'quality'" class="op-group">
            <h3>Sedute che Claude riscrive <span class="count">{{ rewritable.length }}</span></h3>
            <p class="helper-text keep-help">{{ rewritable.length ? "Giorno, disciplina e minuti restano quelli. Le altre sedute, le svolte e le bloccate non si toccano." : "Nel periodo non ci sono sedute di qualità da svolgere: scegli «Tutto» o cambia periodo." }}</p>
            <ul v-if="rewritable.length" class="op-list scope-list">
              <li v-for="w in rewritable" :key="w.id"><span><strong>{{ dayLabel(w.planned_date) }} {{ formatDate(w.planned_date, false) }}</strong>, {{ w.title }}, {{ formatMinutes(workoutTotals(w, pace).seconds) }}</span></li>
            </ul>
          </div>
          <div v-if="candidates.length && scoped === 'all'" class="op-group">
            <h3>Sedute dal {{ formatDate(fromDate, false) }} al {{ formatDate(endDate, false) }} <span class="count">{{ candidates.length }}</span></h3>
            <!-- Ogni frase su una riga propria, a tutta larghezza (ADR 0062). -->
            <p class="helper-text keep-help">Le sedute che mantieni vengono passate a Claude come vincoli fissi. Quelle prima del {{ formatDate(fromDate, false) }}<template v-if="after.length"> e dopo il {{ formatDate(endDate, false) }}</template> non vengono toccate.</p>
            <p v-if="anyRemote" class="helper-text keep-help">Se sostituisci una seduta già su Intervals.icu, si toglie quando parte quella nuova.</p>
            <div class="op-list keep-list">
              <label v-for="w in candidates" :key="w.id">
                <input type="checkbox" :checked="isKept(w)" :disabled="isForcedKeep(w)" @change="keep[w.id] = ($event.target as HTMLInputElement).checked" />
                <span><strong>{{ dayLabel(w.planned_date) }} {{ formatDate(w.planned_date, false) }}</strong>, {{ w.title }}
                  <span class="why">{{ candidateReason(w) }}</span></span>
              </label>
            </div>
          </div>
        </template>

        <template v-else-if="step === 'generating'">
          <p class="progress-line"><LoaderCircle :size="18" class="spin" aria-hidden="true" />{{ scoped === "quality" ? `Claude sta riscrivendo ${requested.length === 1 ? "una seduta" : `${requested.length} sedute`} di qualità` : `Claude sta preparando ${weeks} ${weeks === 1 ? "settimana" : "settimane"}` }}, dal {{ formatDate(fromDate, false) }} al {{ formatDate(endDate, false) }}…</p>
          <p class="helper-text">Può richiedere fino a due minuti. Tieni aperta questa pagina finché la proposta non arriva: poi resta salvata. Nulla cambia finché non la applichi.</p>
        </template>

        <template v-else-if="step === 'paste'">
          <label class="field"><span class="field-label">Prompt da incollare in Claude</span><textarea class="mono-input" rows="6" readonly :value="promptText"></textarea></label>
          <button type="button" class="secondary" @click="copyPrompt">Copia il prompt</button>
          <label class="field"><span class="field-label">Risposta di Claude</span><textarea class="mono-input" rows="8" v-model="pastedText"></textarea></label>
        </template>

        <template v-else-if="updates">
          <p v-if="resumed" class="helper-text">Proposta del {{ formatDate(resumed.created_at.slice(0, 10)) }}, non ancora applicata.</p>
          <p class="summary-line">{{ chosen.length === 1 ? "Una seduta cambia" : `${chosen.length} sedute cambiano` }}, {{ candidates.length - chosen.length }} {{ candidates.length - chosen.length === 1 ? "resta com'è" : "restano come sono" }}</p>
          <div v-if="warnings.length" class="drawer-note warn proposal-warnings" role="note">
            <strong>{{ warnings.length === 1 ? "Un punto da controllare" : `${warnings.length} punti da controllare` }}</strong>
            <ul>
              <li v-for="w in warnings" :key="w">{{ w }}</li>
            </ul>
          </div>
          <p v-if="intensity" class="helper-text">{{ intensity }}</p>
          <HardWeeks :weeks="hardWeeks" />
          <details v-if="scoped === 'minutes'" class="regen-period">
            <summary><strong>Minuti a settimana</strong><span class="regen-period-change">Modifica i minuti<ChevronRight :size="16" class="detail-caret" aria-hidden="true" /></span></summary>
            <p class="helper-text">Le sedute qui sotto si aggiornano subito.</p>
            <MinutesTable :disciplines="disciplines" :weeks="planned" :table="minutesTable" :targets="targets" @edit="levelEdited = true" />
          </details>
          <UpdatePreview v-if="updates.changes.length" :changes="updates.changes" :structure="scoped === 'quality'" :skipped="scoped === 'quality' ? skipped : undefined" @toggle="toggleSkip" />
          <p class="helper-text">Cambiano le stesse sedute, con la loro cronologia: quelle approvate restano approvate.</p>
          <p class="helper-text">{{ sendText }}</p>
        </template>

        <template v-else-if="proposal">
          <p v-if="resumed" class="helper-text">Proposta del {{ formatDate(resumed.created_at.slice(0, 10)) }}, non ancora applicata.</p>
          <div v-if="changedSince.length" class="drawer-note warn proposal-warnings" role="note">
            <strong>{{ changedSince.length === 1 ? "Una seduta bloccata, aggiunta o spostata" : `${changedSince.length} sedute bloccate, aggiunte o spostate` }} dopo la richiesta</strong>
            <p>{{ changedSince.length === 1 ? "Resta nel piano" : "Restano nel piano" }}, ma Claude non ne ha tenuto conto: controlla quei giorni.</p>
            <ul>
              <li v-for="w in changedSince" :key="w">{{ w }}</li>
            </ul>
          </div>
          <p class="summary-line">{{ counts.keep }} mantenute, {{ counts.replace }} sostituite, {{ counts.add }} aggiunte, {{ counts.remove }} tolte</p>
          <div v-if="warnings.length" class="drawer-note warn proposal-warnings" role="note">
            <strong>{{ warnings.length === 1 ? "Un punto da controllare" : `${warnings.length} punti da controllare` }}</strong>
            <ul>
              <li v-for="w in warnings" :key="w">{{ w }}</li>
            </ul>
          </div>
          <div v-if="proposal.before.size" class="label-with-info preview-adapted"><p class="helper-text">PCoach ha adattato {{ proposal.before.size === 1 ? "una seduta" : `${proposal.before.size} sedute` }} ai tuoi minuti. La qualità è quella scritta da Claude.</p><InfoToggle field="plan.preview" label="Sedute adattate e punti da controllare" /></div>
          <p v-if="intensity" class="helper-text">{{ intensity }}</p>
          <HardWeeks :weeks="hardWeeks" />
          <details v-if="minutesOn" class="regen-period">
            <summary><strong>Minuti a settimana</strong><span class="regen-period-change">Modifica i minuti<ChevronRight :size="16" class="detail-caret" aria-hidden="true" /></span></summary>
            <p class="helper-text">Le sedute qui sotto si aggiornano subito, senza chiedere di nuovo a Claude.</p>
            <MinutesTable :disciplines="disciplines" :weeks="planned" :table="minutesTable" :targets="targets" @edit="levelEdited = true" />
          </details>
          <div v-if="remoteRemovals" class="drawer-note warn">
            {{ remoteRemovals === 1 ? "Una seduta sostituita o tolta è" : `${remoteRemovals} sedute sostituite o tolte sono` }} già su Intervals.icu.
            Con «Applica e invia» {{ remoteRemovals === 1 ? "si toglie quando è arrivata la sua sostituta" : "si tolgono quando sono arrivate le sostitute" }}; con «Applica senza inviare» {{ remoteRemovals === 1 ? "la togli" : "le togli" }} da «Sincronizza settimana».
          </div>
          <div class="op-list">
            <div v-for="d in diff" :key="d.date" class="diff-day">
              <div class="diff-date">{{ dayLabel(d.date) }}<span>{{ formatDate(d.date, false) }}</span></div>
              <div class="diff-items">
                <div v-for="(i, n) in d.items" :key="n" class="diff-item">
                  <template v-if="i.kind === 'keep'"><span class="kind keep">Mantenuta</span><span>{{ i.old.title }}</span></template>
                  <template v-else-if="i.kind === 'add'"><span class="kind add">Aggiunta</span><span>{{ i.neu.title }}, <template v-if="proposal.before.has(i.neu)"><s aria-hidden="true">{{ formatMinutes(proposal.before.get(i.neu)! * 60) }}</s><span class="visually-hidden">prima {{ formatMinutes(proposal.before.get(i.neu)! * 60) }}, ora </span>&nbsp;</template>{{ formatMinutes(workoutTotals(i.neu, pace).seconds) }}</span><span v-if="i.neu.needs_review" class="diff-warn">{{ i.neu.needs_review }}</span></template>
                  <template v-else-if="i.kind === 'replace'"><span class="kind add">Sostituita</span><span class="old">{{ i.old.title }}</span><span>{{ i.neu.title }}, <template v-if="proposal.before.has(i.neu)"><s aria-hidden="true">{{ formatMinutes(proposal.before.get(i.neu)! * 60) }}</s><span class="visually-hidden">prima {{ formatMinutes(proposal.before.get(i.neu)! * 60) }}, ora </span>&nbsp;</template>{{ formatMinutes(workoutTotals(i.neu, pace).seconds) }}</span><span v-if="i.neu.needs_review" class="diff-warn">{{ i.neu.needs_review }}</span></template>
                  <template v-else><span class="kind rem">Tolta</span><span class="old">{{ i.old.title }}</span></template>
                </div>
              </div>
            </div>
          </div>
          <p class="helper-text">
            Le sedute sostituite restano nello storico<template v-if="oldPlan">, nel piano «{{ oldPlan.name }}»<template v-if="oldPlan.start_date < fromDate">, che verrà chiuso al {{ formatDate(addDaysISO(fromDate, -1), false) }}</template></template>.
            <template v-if="after.length">{{ after.length === 1 ? "La seduta" : `Le ${after.length} sedute` }} dopo il {{ formatDate(endDate, false) }} {{ after.length === 1 ? "resta com'è" : "restano come sono" }}.</template>
          </p>
          <p class="helper-text">{{ sendText }}</p>
        </template>
      </div>

      <footer class="dialog-foot">
        <template v-if="step === 'params'">
          <button type="button" class="secondary" :disabled="starting" @click="emit('close')">Annulla</button>
          <button type="button" class="primary" :disabled="starting || !initialized || !dataReady || !canGenerate" @click="generate">
            <LoaderCircle v-if="starting" :size="16" class="spin" aria-hidden="true" /><Sparkles v-else-if="scoped !== 'minutes'" :size="16" aria-hidden="true" />{{ starting ? "Preparo la richiesta…" : scoped === "minutes" ? "Mostra le modifiche" : "Genera la proposta" }}
          </button>
        </template>
        <template v-else-if="step === 'paste'">
          <button type="button" class="secondary" @click="backToParams">Indietro</button>
          <button type="button" class="primary" :disabled="!pastedText.trim()" @click="handleResponse(pastedText)">Leggi la risposta</button>
        </template>
        <template v-else-if="step === 'preview'">
          <button type="button" class="ghost dialog-left" :disabled="applying" @click="backToParams"><ChevronLeft :size="16" aria-hidden="true" />Modifica i parametri</button>
          <button v-if="scoped === 'minutes'" type="button" class="secondary" :disabled="applying" @click="emit('close')">Annulla</button>
          <button v-else type="button" class="secondary" :disabled="applying" @click="discard">Scarta la proposta</button>
          <button type="button" :class="hasKey ? 'secondary' : 'primary'" :disabled="!canApply" @click="applyAny(false)">Applica senza inviare</button>
          <button v-if="hasKey" type="button" class="primary" :disabled="!canApply" @click="applyAny(true)"><CloudUpload :size="16" aria-hidden="true" />{{ applying ? "Applicazione in corso…" : "Applica e invia" }}</button>
        </template>
        <button v-else-if="step === 'sending' && sending" type="button" class="secondary" disabled>Invio in corso…</button>
        <template v-else-if="step === 'sending'">
          <button v-if="canRetry" type="button" class="secondary" @click="retry"><RotateCcw :size="16" aria-hidden="true" />Riprova</button>
          <button type="button" class="primary" @click="close">Chiudi</button>
        </template>
      </footer>
    </div>
  </div>
</template>
