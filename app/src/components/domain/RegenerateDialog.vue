<script setup lang="ts">
// Generazione del piano (ADR 0017, 0018) in tre modi: primo piano, prosecuzione dopo il piano
// attivo, ripianificazione di un periodo che ne sostituisce le sedute (quelle dopo restano, ADR 0073). Tre passi:
// 1. parametri: data di ripartenza, settimane, motivo, sedute da mantenere;
// 2. proposta di Claude, salvata subito in plan_generations (si ritrova dopo un ricaricamento);
// 3. anteprima delle differenze e applicazione in un'unica transazione (apply_plan_generation).
// Nulla cambia finche' il coach non applica la proposta.
import { computed, ref, watch } from "vue";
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
import { buildPlanPrompt, promptAsText, REVIEW_WEEKS, reviewFacts, workoutsBeforePeriod } from "../../services/planPrompt";
import { callClaudeProxy, copyToClipboardFallback, extractJsonBlock } from "../../services/claude";
import { hasFtp, zoneLimits } from "../../domain/athlete";
import { continueFromDate, cycleAnchor, MAX_PLAN_WEEKS, parseLoadPattern, periodEnd, planMaxTokens, planWeeks, raceEvents, replanPeriod, restartChanges } from "../../domain/planWeeks";
import type { DiffDay, Proposal } from "../../domain/regeneration";
import { buildApplyPayload, changedAfterRequest, defaultKeep, diffCounts, isActiveStatus, isForcedKeep, parseProposal, regenerationCandidates, regenerationDiff, workoutsAfterPeriod } from "../../domain/regeneration";
import { workoutTotals } from "@shared/workouts/structure.ts";
import { loadProgressionOf } from "@shared/feedback/params.ts";
import { activitiesFromIntervals, activitiesFromReviews, historyStart, HISTORY_WEEKS, trainingHistory } from "../../domain/trainingHistory";
import { oldThresholds } from "../../domain/profileWarnings";
import { fetchActivities } from "../../services/intervals";
import { formatMinutes } from "../../domain/workoutState";
import WeeksOutlook from "./WeeksOutlook.vue";
import { ChevronLeft, LoaderCircle, RotateCcw, Sparkles, X } from "lucide-vue-next";

const props = defineProps<{ kind: GenerationKind }>();
const emit = defineEmits<{ (e: "close"): void; (e: "applied", fromDate: string): void }>();

const store = useWorkoutsStore();
const athletes = useAthletesStore();
const settings = useSettingsStore();
const root = ref<HTMLElement | null>(null);
useModalFocus(root, () => { if (!busy()) emit("close"); });
// Durante la chiamata a Claude o l'applicazione il dialogo non si chiude, nemmeno con «indietro».
const busy = () => starting.value || step.value === "generating" || applying.value;
onBeforeRouteUpdate((to) => to.query.dialogo !== undefined || !busy());
onBeforeRouteLeave(() => !busy());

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

type Step = "params" | "generating" | "paste" | "preview";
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
const proposal = ref<Proposal | null>(null);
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
  await loadRecentWeeks();
  initialized.value = true;
}, { immediate: true });

/** Periodo proposto per il modo scelto. */
function setDefaultPeriod() {
  const dates = store.workouts.filter((w) => isActiveStatus(w.status)).map((w) => w.planned_date);
  const planEnd = store.activePlan?.end_date;
  const period = kind.value === "regenerate"
    ? replanPeriod(planEnd, dates, todayISO())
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
    planOver.value = false;
    const kept = new Set(pending.kept_workout_ids);
    const changed = changedAfterRequest(candidates.value, changes).filter((w) => !kept.has(w.id) && !isForcedKeep(w));
    changed.forEach((w) => kept.add(w.id));
    changedSince.value = changed.map((w) => `${w.title}, ${dayLabel(w.planned_date)} ${formatDate(w.planned_date, false)}`);
    const k: Record<string, boolean> = {};
    candidates.value.forEach((w) => { k[w.id] = kept.has(w.id); });
    keep.value = k;
    generationId.value = pending.id;
    const parsed = parseProposal(pending.proposal, parseOptions(pending.from_date, pending.weeks));
    if (!("error" in parsed)) {
      proposal.value = parsed;
      step.value = "preview";
    }
  }
  return true;
}

function onFromDateChange(value: string) {
  fromDate.value = value < todayISO() ? todayISO() : value;
  keep.value = {};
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
    zoneLimits: zoneLimits(profile.value), pace: pace.value
  };
}

// Numero e fase del ciclo di carico e scarico di ogni settimana, calcolati qui e non da Claude:
// il ciclo prosegue da quello dei piani salvati (ripianificazione o finestra successiva), oppure riparte
// da «carico 1» se lo sceglie il coach.
const pattern = computed(() => parseLoadPattern(profile.value.methodology_preferences?.load_deload_pattern));
function weeksOfPlan(from: string, w: number, fromStart = restart.value) {
  return planWeeks(from, w, pattern.value, fromStart ? null : cycleAnchor(store.plans, from), raceEvents(profile.value.goals?.target_events));
}
const phases = computed(() => weeksOfPlan(fromDate.value, weeks.value).filter((w) => w.phase));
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

/** Storico per Claude (ADR 0074): attivita' di Intervals.icu o, se non risponde, quelle dei feedback settimanali. */
async function loadHistory(reviews: { input: unknown }[]) {
  const today = todayISO();
  const apiKey = profile.value.integrations?.intervals_icu_api_key?.trim();
  const res = apiKey ? await fetchActivities(apiKey, historyStart(today), today) : null;
  return res?.ok
    ? trainingHistory("intervals", activitiesFromIntervals(res.activities, today), store.workouts, today)
    : trainingHistory("feedback", activitiesFromReviews(reviews, today), store.workouts, today);
}

async function generate() {
  if (starting.value || !dataReady.value) return;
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
  const allReviews = await useReviewsStore().analysesBefore(athleteId.value, fromDate.value, HISTORY_WEEKS);
  const history = await loadHistory(allReviews);
  const reviews = allReviews.slice(0, REVIEW_WEEKS);
  const prompt = buildPlanPrompt(
    profile.value,
    { weeks: w, fromDate: fromDate.value, reason: reason.value, fixed: keptWorkouts.value, ...workoutsBeforePeriod(store.workouts, fromDate.value), reviews, history, planWeeks: weeksOfPlan(fromDate.value, w), pace: pace.value, zoneModels: settings.settings.zone_models },
    preferences
  );
  const maxTokens = planMaxTokens(w);
  const created = await store.createGeneration({
    athleteId: athleteId.value, kind: kind.value, fromDate: fromDate.value,
    weeks: w, reason: reason.value.trim(), keptIds: keptIds.value, cycleRestart: restart.value && canRestart.value, model: settings.settings.claude_model,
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
      : "La risposta di Claude non è un JSON valido: riprova.", "error");
    step.value = "params";
    return;
  }
  const parsed = parseProposal(raw, parseOptions(fromDate.value, weeks.value));
  if ("error" in parsed) {
    await store.saveGenerationResult(id, { raw_response: text, status: "failed", error: parsed.error });
    showToast(parsed.error, "error");
    step.value = "params";
    return;
  }
  await store.saveGenerationResult(id, { raw_response: text, proposal: raw });
  proposal.value = parsed;
  step.value = "preview";
}

const diff = computed<DiffDay[]>(() => (proposal.value ? regenerationDiff(candidates.value, new Set(keptIds.value), proposal.value.workouts) : []));
const counts = computed(() => diffCounts(diff.value));
const remoteRemovals = computed(() =>
  diff.value.flatMap((d) => d.items).filter((i) => (i.kind === "replace" || i.kind === "remove") && store.syncRows[i.old.id]?.remote_event_id != null).length
);
const oldPlan = computed(() => store.activePlan);

async function apply() {
  // Mai applicare una proposta confrontata con sedute non caricate o lette con errore (audit A-01).
  if (!proposal.value || !generationId.value || applying.value || !dataReady.value) return;
  applying.value = true;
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
  const added = payload.insert.length;
  showToast(`Nuova programmazione applicata: ${added} ${added === 1 ? "seduta" : "sedute"} in bozza.`);
  emit("applied", fromDate.value);
}

// Tornare ai parametri richiede una nuova proposta: quella attuale viene scartata. Una proposta di Claude
// (o una risposta incollata) e' lavoro che costa tempo: si scarta solo con una conferma (decisione D-01, audit A-07).
async function backToParams() {
  const losing = proposal.value ? "la proposta di Claude" : pastedText.value.trim() ? "la risposta incollata" : "";
  if (losing && !(await confirmDialog(
    `Tornando ai parametri perdi ${losing}: per averne una nuova serve un'altra generazione.`,
    { confirmLabel: proposal.value ? "Scarta la proposta e modifica i parametri" : "Scarta la risposta e modifica i parametri", cancelLabel: proposal.value ? "Tieni la proposta" : "Tieni la risposta" }
  ))) return;
  if (generationId.value) await store.discardGeneration(generationId.value);
  generationId.value = null;
  proposal.value = null;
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
          <p>{{ step === "preview" ? "Controlla cosa cambia prima di applicare." : replan ? "Scegli da quando ripartire e cosa tenere." : kind === "continue" ? "Le nuove settimane si aggiungono dopo il piano attivo, senza cambiarlo." : "Scegli da quando partire e per quante settimane." }}</p>
        </div>
        <button v-if="!busy()" type="button" class="icon-btn" aria-label="Chiudi" @click="emit('close')"><X :size="18" aria-hidden="true" /></button>
      </header>

      <div class="dialog-body">
        <template v-if="!initialized || !dataReady">
          <template v-if="store.loadError">
            <div class="drawer-note error" role="alert">{{ store.loadError }} Finché le sedute non sono lette, la proposta non si prepara né si applica.</div>
            <button type="button" class="secondary" :disabled="store.loading" @click="store.reload()"><RotateCcw :size="16" aria-hidden="true" />Riprova</button>
          </template>
          <p v-else class="progress-line" role="status"><LoaderCircle :size="18" class="spin" aria-hidden="true" />Carico le sedute dell'atleta…</p>
        </template>

        <template v-else-if="step === 'params'">
          <div class="regen-params">
            <label class="field"><span class="field-label">{{ replan ? "Ripianifica da" : "Primo giorno" }}</span>
              <input type="date" :min="todayISO()" :value="fromDate" @change="onFromDateChange(($event.target as HTMLInputElement).value)" /></label>
            <div class="field">
              <span id="regen-weeks-label" class="field-label">Settimane da generare</span>
              <div class="segmented regen-weeks" role="group" aria-labelledby="regen-weeks-label">
                <button v-for="n in WEEK_CHOICES" :key="n" type="button" :aria-pressed="weeks === n" @click="weeks = n">{{ n }}</button>
              </div>
            </div>
            <div v-if="canRestart" class="field">
              <span id="regen-cycle-label" class="field-label">Ciclo di carico e scarico</span>
              <div class="segmented regen-weeks" role="group" aria-labelledby="regen-cycle-label">
                <button type="button" :aria-pressed="!restart" @click="restart = false">Prosegui il ciclo</button>
                <button type="button" :aria-pressed="restart" @click="restart = true">Riparti da carico 1</button>
              </div>
            </div>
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
          <WeeksOutlook v-if="phases.length" :phases="phases" :pattern="pattern" :recent="recentWeeks" />
          <label class="field"><span class="field-label">{{ replan ? "Cosa è cambiato" : "Indicazioni per Claude (facoltative)" }}</span>
            <textarea v-model="reason" rows="2" :placeholder="!replan ? '' : 'Ad esempio: affaticamento dopo la gara, ridurre l\'intensità per due settimane'"></textarea></label>
          <p v-if="after.length && !candidates.length" class="helper-text">Le sedute dopo il {{ formatDate(endDate, false) }} restano come sono.</p>
          <div v-if="candidates.length" class="op-group">
            <h3>Sedute dal {{ formatDate(fromDate, false) }} al {{ formatDate(endDate, false) }} <span class="count">{{ candidates.length }}</span></h3>
            <!-- Ogni frase su una riga propria, a tutta larghezza (ADR 0062). -->
            <p class="helper-text keep-help">Le sedute che mantieni vengono passate a Claude come vincoli fissi. Quelle prima del {{ formatDate(fromDate, false) }}<template v-if="after.length"> e dopo il {{ formatDate(endDate, false) }}</template> non vengono toccate.</p>
            <p v-if="anyRemote" class="helper-text keep-help">Se sostituisci una seduta già su Intervals.icu, la rimozione ti verrà proposta in «Sincronizza settimana».</p>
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
          <p class="progress-line"><LoaderCircle :size="18" class="spin" aria-hidden="true" />Claude sta preparando {{ weeks }} {{ weeks === 1 ? "settimana" : "settimane" }}, dal {{ formatDate(fromDate, false) }} al {{ formatDate(endDate, false) }}…</p>
          <p class="helper-text">Può richiedere fino a due minuti. La proposta viene salvata appena arriva: se chiudi la pagina la ritrovi riaprendo questo dialogo. Nulla cambia finché non la applichi.</p>
        </template>

        <template v-else-if="step === 'paste'">
          <label class="field"><span class="field-label">Prompt da incollare in Claude</span><textarea class="mono-input" rows="6" readonly :value="promptText"></textarea></label>
          <button type="button" class="secondary" @click="copyPrompt">Copia il prompt</button>
          <label class="field"><span class="field-label">Risposta di Claude</span><textarea class="mono-input" rows="8" v-model="pastedText"></textarea></label>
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
          <div v-if="proposal.warnings.length" class="drawer-note warn proposal-warnings" role="note">
            <strong>{{ proposal.warnings.length === 1 ? "Un punto da controllare" : `${proposal.warnings.length} punti da controllare` }}</strong>
            <ul>
              <li v-for="w in proposal.warnings" :key="w">{{ w }}</li>
            </ul>
          </div>
          <div v-if="remoteRemovals" class="drawer-note warn">
            {{ remoteRemovals === 1 ? "Una seduta sostituita o tolta è" : `${remoteRemovals} sedute sostituite o tolte sono` }} già su Intervals.icu.
            Applicando la proposta {{ remoteRemovals === 1 ? "verrà segnata" : "verranno segnate" }} «Da rimuovere»: la rimozione avviene solo quando confermi «Sincronizza settimana».
          </div>
          <div class="op-list">
            <div v-for="d in diff" :key="d.date" class="diff-day">
              <div class="diff-date">{{ dayLabel(d.date) }}<span>{{ formatDate(d.date, false) }}</span></div>
              <div class="diff-items">
                <div v-for="(i, n) in d.items" :key="n" class="diff-item">
                  <template v-if="i.kind === 'keep'"><span class="kind keep">Mantenuta</span><span>{{ i.old.title }}</span></template>
                  <template v-else-if="i.kind === 'add'"><span class="kind add">Aggiunta</span><span>{{ i.neu.title }}, {{ formatMinutes(workoutTotals(i.neu, pace).seconds) }}</span><span v-if="i.neu.needs_review" class="diff-warn">{{ i.neu.needs_review }}</span></template>
                  <template v-else-if="i.kind === 'replace'"><span class="kind add">Sostituita</span><span class="old">{{ i.old.title }}</span><span>{{ i.neu.title }}, {{ formatMinutes(workoutTotals(i.neu, pace).seconds) }}</span><span v-if="i.neu.needs_review" class="diff-warn">{{ i.neu.needs_review }}</span></template>
                  <template v-else><span class="kind rem">Tolta</span><span class="old">{{ i.old.title }}</span></template>
                </div>
              </div>
            </div>
          </div>
          <p class="helper-text">
            Le sedute nuove arrivano come bozze da approvare. Quelle sostituite restano nello storico<template v-if="oldPlan">, nel piano «{{ oldPlan.name }}»<template v-if="oldPlan.start_date < fromDate">, che verrà chiuso al {{ formatDate(addDaysISO(fromDate, -1), false) }}</template></template>.
            <template v-if="after.length">{{ after.length === 1 ? "La seduta" : `Le ${after.length} sedute` }} dopo il {{ formatDate(endDate, false) }} {{ after.length === 1 ? "resta com'è" : "restano come sono" }}.</template>
          </p>
        </template>
      </div>

      <footer class="dialog-foot">
        <template v-if="step === 'params'">
          <button type="button" class="secondary" :disabled="starting" @click="emit('close')">Annulla</button>
          <button type="button" class="primary" :disabled="starting || !initialized || !dataReady" @click="generate">
            <LoaderCircle v-if="starting" :size="16" class="spin" aria-hidden="true" /><Sparkles v-else :size="16" aria-hidden="true" />{{ starting ? "Preparo la richiesta…" : "Genera la proposta" }}
          </button>
        </template>
        <template v-else-if="step === 'paste'">
          <button type="button" class="secondary" @click="backToParams">Indietro</button>
          <button type="button" class="primary" :disabled="!pastedText.trim()" @click="handleResponse(pastedText)">Leggi la risposta</button>
        </template>
        <template v-else-if="step === 'preview'">
          <button type="button" class="ghost dialog-left" :disabled="applying" @click="backToParams"><ChevronLeft :size="16" aria-hidden="true" />Modifica i parametri</button>
          <button type="button" class="secondary" :disabled="applying" @click="discard">Scarta la proposta</button>
          <button type="button" class="primary" :disabled="applying || !dataReady" @click="apply">{{ applying ? "Applicazione in corso…" : "Applica la nuova programmazione" }}</button>
        </template>
      </footer>
    </div>
  </div>
</template>
