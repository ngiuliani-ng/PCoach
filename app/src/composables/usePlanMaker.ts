// La logica di «Genera», «Prosegui» e «Ripianifica» (ADR 0017, 0018, 0094), senza schermo: scelte, richiesta a Claude,
// proposta, ritocchi, applicazione e invio. Nulla cambia nel piano finche' il coach non applica. Le scelte restano nella
// scheda del browser anche uscendo, la richiesta continua a pagina chiusa, la proposta si puo' ritoccare seduta per seduta
// e resta li' finche' non ne arriva un'altra.
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch, type UnwrapNestedRefs } from "vue";
import { timeOn } from "@shared/workouts/absences.ts";
import { DAY_KEYS, dayKey, daysBetween, weekStartISO } from "@shared/workouts/calendar.ts";
import type { Discipline } from "@shared/workouts/structure.ts";
import { PLAN_MAX_TOKENS } from "@shared/claude/request.ts";
import { loadProgressionOf } from "@shared/feedback/params.ts";
import { withMethodology } from "@shared/workouts/methodology.ts";
import { currentThresholds } from "@shared/workouts/thresholds.ts";
import { addDaysISO, DEFAULT_PLAN_PREFERENCES, disciplineLabel, formatDate, todayISO, fromTo } from "../constants";
import { measuresOf } from "@shared/workouts/measures.ts";
import { zoneLimits } from "../domain/athlete";
import { poolOf } from "@shared/workouts/pool.ts";
import { absencePlan, NO_ABSENCES } from "../domain/absencePlan";
import { rulesFor } from "../domain/availability";
import { claudeErrorText } from "../domain/claudeErrors";
import { alignProposal, earlierInWeek, emptyTargets, hasLong, hasMinutes, impossibleMinutes, leftInWeek, minutesForPrompt, proposeLevel, runsBefore, storedMinutes, type LevelProposal, type MinutesTargets } from "../domain/minutesPlan";
import { currentRequest, discardText, lastDiscard, noteAfterDiscard, NO_ANSWER, type DiscardReason } from "../domain/planRequest";
import { keptWith } from "../domain/planView";
import { continueFromDate, cycleAnchor, MAX_PLAN_WEEKS, parseLoadPattern, periodEnd, planWeeks, raceEvents, replanPeriod, restartChanges, type PlanWeek } from "../domain/planWeeks";
import { oldThresholds } from "../domain/profileWarnings";
import { hasEdits, noEdits, type ProposalEdits } from "../domain/proposalEdit";
import { cautiousWeeks, goalRace, hardMinutes, lastQuality, methodIssue, methodWeeks, seasonForPrompt } from "../domain/qualityGuide";
import { raceChanges } from "../domain/raceChanges";
import { buildApplyPayload, changedAfterRequest, defaultKeep, isActiveStatus, isForcedKeep, parseProposal, regenerationCandidates, regenerationDiff, workoutsAfterPeriod, type DiffDay, type PlanNote, type Proposal, type WorkoutChange } from "../domain/regeneration";
import { buildUpdatePayload, minutesOnly, onRaceDay, qualityToRewrite, readQuality, updatedWeeks, type ReplanScope, type RequestedWorkout, type SavedTargets, type UpdatePreview as Updates } from "../domain/replanScope";
import { activitiesFromIntervals, activitiesFromReviews, historyStart, HISTORY_WEEKS, trainingHistory, type TrainingHistory } from "../domain/trainingHistory";
import { knownWeeks, weekMetaOf } from "@shared/workouts/planWeek.ts";
import { proposeUsual, sportDays, usualFinder, usualNames, usualWeeks, type UsualWeek } from "../domain/usualWeeks";
import { buildMinutes, explainWeek, followsRaceA, isEasyWeek, lightWeeksIssue, weekName } from "../domain/weekMinutes";
import { intensityText, weekIntensity, workoutBands } from "../domain/weekSummary";
import type { NewWorkout } from "../domain/workoutDraft";
import { copyToClipboardFallback, extractJsonBlock } from "../services/claude";
import { fetchActivities } from "../services/intervals";
import { buildPlanPrompt, buildQualityPrompt, promptAsText, REVIEW_WEEKS, reviewFacts, workoutsBeforePeriod } from "../services/planPrompt";
import { useAbsencesStore } from "../stores/absences";
import { useAthletesStore } from "../stores/athletes";
import { usePlanRequestsStore } from "../stores/planRequests";
import { useReviewsStore } from "../stores/reviews";
import { useSettingsStore } from "../stores/settings";
import { useWorkoutsStore, type GenerationKind, type GenerationRecord, type GenerationSummary } from "../stores/workouts";
import { forgetChoices, readChoices, saveChoices } from "./planChoices";
import { useIntervalsSync } from "./useIntervalsSync";
import { useSendPlan } from "./useSendPlan";
import { showToast } from "./useToast";

export type PlanStep = "params" | "generating" | "paste" | "preview" | "sending";
export const WEEK_CHOICES = Array.from({ length: MAX_PLAN_WEEKS }, (_, i) => i + 1);
const ORDER: Discipline[] = ["running", "cycling", "swimming", "strength"];
const WHERE: Partial<Record<Discipline, string>> = { running: "nella corsa", cycling: "in bici", swimming: "nel nuoto" };
const SAVE_MS = 600;
const copyOf = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export interface PlanMakerInput {
  kind: GenerationKind;
  /** Primo giorno di «Ripianifica» indicato da un link (ADR 0088). */
  from?: string | null;
  /** Il piano e' cambiato: si va alla sua prima settimana. */
  onApplied: (fromDate: string) => void;
}

export const dayLabel = (date: string) => new Intl.DateTimeFormat("it-IT", { weekday: "long" }).format(new Date(date + "T12:00:00"));

export function usePlanMaker(input: PlanMakerInput) {
  const store = useWorkoutsStore();
  const athletes = useAthletesStore();
  const settings = useSettingsStore();
  const requests = usePlanRequestsStore();
  const { state: sendState, running: sending, canRetry, run: sendPlan, retry } = useSendPlan();
  /** La pagina c'e' ancora: la risposta di Claude puo' arrivare dopo che il coach se n'e' andato. */
  let alive = true;
  onBeforeUnmount(() => { alive = false; });

  // L'atleta con cui si e' aperto: cambiandolo si riapre.
  const id = athletes.currentId!;
  const athleteId = computed(() => id);
  // La scheda salvata, non quella in modifica (decisione D-UX-4): Claude riceve cio' che resta tracciato.
  // Con la metodologia che vale per lui: la sua, o quella di tutti (ADR 0095).
  const profile = computed(() => (athletes.athletes[id] ? withMethodology(athletes.athletes[id], settings.savedMethodology) : athletes.athletes[id]));
  // Una proposta in sospeso riapre nel modo in cui era stata chiesta.
  const kind = ref<GenerationKind>(input.kind);
  const replan = computed(() => kind.value === "regenerate");

  // Che cosa rifare in «Ripianifica»: tutto, solo i minuti (senza Claude) o solo la qualita' (ADR 0081).
  const scope = ref<ReplanScope>("all");
  const scoped = computed<ReplanScope>(() => (replan.value ? scope.value : "all"));
  /** Sedute chieste a Claude per la sola qualita', nell'ordine della richiesta. */
  const requested = ref<RequestedWorkout[]>([]);
  /** Sedute riscritte che il coach non vuole applicare: restano com'erano. */
  const skipped = ref<string[]>([]);
  /** Ritocchi alla proposta, seduta per seduta (ADR 0094). */
  const edits = ref<ProposalEdits>(noEdits());

  const step = ref<PlanStep>("params");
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
  const pastedText = ref("");
  const promptText = ref("");
  const applying = ref(false);
  // Dal clic su «Genera la proposta» alla chiamata a Claude (sincronizzazione del carico, registrazione):
  // il pulsante resta disattivato, un secondo clic non crea un'altra generazione.
  const starting = ref(false);
  const resumed = ref<GenerationRecord | null>(null);
  // Sedute bloccate, aggiunte o spostate dopo la richiesta della proposta ripresa: si mantengono e si segnalano.
  const changedSince = ref<string[]>([]);
  /** Che cosa non e' riuscito, da leggere nella pagina. */
  const failure = ref("");
  /** C'e' una proposta da leggere mentre il coach cambia le scelte. */
  const waiting = ref(false);
  function fail(message: string) { failure.value = message; }

  const endDate = computed(() => periodEnd(fromDate.value, weeks.value));
  const candidates = computed(() => (fromDate.value ? regenerationCandidates(store.workouts, fromDate.value, weeks.value) : []));
  const after = computed(() => (fromDate.value ? workoutsAfterPeriod(store.workouts, fromDate.value, weeks.value) : []));
  const isKept = (w: (typeof candidates.value)[number]) => isForcedKeep(w) || (keep.value[w.id] ?? defaultKeep(w));
  /** Con «Solo i minuti» e «Solo la qualità» resta ferma una seduta svolta, bloccata o che il coach ha scelto di tenere. */
  const isStill = (w: (typeof candidates.value)[number]) => (scoped.value === "all" ? isKept(w) : isForcedKeep(w) || w.locked || !!keep.value[w.id]);
  const keptIds = computed(() => candidates.value.filter(isKept).map((w) => w.id));
  const keptWorkouts = computed(() => candidates.value.filter((w) => keptIds.value.includes(w.id)));
  /** Sedute di adesso che restano applicando: quelle da tenere e quelle rimesse leggendo la proposta. */
  const stayingIds = computed(() => keptWith(keptIds.value, edits.value));
  const staying = computed(() => candidates.value.filter((w) => stayingIds.value.has(w.id)));
  // Dopo domenica il piano non ha altre settimane: rifarle non si puo', si propone di proseguire.
  const planOver = ref(false);

  // ---------- Scelte: periodo proposto, quelle ritrovate, da capo ----------
  /** Periodo proposto per il modo scelto. */
  function setDefaultPeriod() {
    const dates = store.workouts.filter((w) => isActiveStatus(w.status)).map((w) => w.planned_date);
    const planEnd = store.activePlan?.end_date;
    const period = kind.value === "regenerate"
      ? replanPeriod(planEnd, dates, todayISO(), input.from)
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
  const draft = computed(() => JSON.stringify({
    kind: kind.value, link: input.from ?? null, fromDate: fromDate.value, weeks: weeks.value, restart: restart.value, scope: scope.value, reason: reason.value, keep: keep.value,
    levelEdited: levelEdited.value, targets: levelEdited.value ? targets : { own: targets.own, comeback: targets.comeback, comebackOwn: targets.comebackOwn, goOn: targets.goOn, usual: targets.usual }
  }));
  /** Le scelte proposte all'apertura: solo cio' che il coach ha cambiato si ricorda. */
  const startDraft = ref("");
  const touched = computed(() => initialized.value && draft.value !== startDraft.value);
  function restoreChoices() {
    const saved = readChoices(id, input.kind);
    if (!saved || saved.link !== (input.from ?? null) || saved.fromDate < todayISO()) return;
    kind.value = saved.kind;
    fromDate.value = saved.fromDate;
    weeks.value = saved.weeks;
    restart.value = saved.restart;
    scope.value = saved.scope;
    reason.value = saved.reason;
    keep.value = saved.keep;
    levelEdited.value = saved.levelEdited;
    Object.assign(targets, saved.levelEdited ? { ...emptyTargets(), ...saved.targets } : { own: saved.targets.own ?? {}, comeback: !!saved.targets.comeback, comebackOwn: saved.targets.comebackOwn, goOn: saved.targets.goOn, usual: saved.targets.usual });
  }
  /** «Ricomincia da capo»: le scelte tornano quelle proposte. */
  function reset() {
    kind.value = input.kind;
    setDefaultPeriod();
    restart.value = false;
    scope.value = "all";
    reason.value = "";
    levelEdited.value = false;
    Object.assign(targets, emptyTargets(), { comebackOwn: undefined, goOn: undefined, usual: undefined });
    applyLevel();
    startDraft.value = draft.value;
    forgetChoices(id, input.kind);
  }

  // Data di partenza, sedute da mantenere e proposta in sospeso si calcolano dalle sedute e dal piano
  // attivo: solo quando sono caricati senza errori (audit A-01). Aperto da un ricaricamento o da un link,
  // si arriva prima dei dati: calcolarli subito darebbe «domani» come partenza di «Prosegui» e
  // nessuna seduta bloccata da mantenere.
  // Anche le Impostazioni: senza, minuti, zone e metodologia sarebbero quelli di partenza e non quelli scelti.
  const offStore = useAbsencesStore();
  const dataReady = computed(() => store.isLoadedFor(id) && settings.ready && (offStore.loaded || !!offStore.error));
  const initialized = ref(false);
  let initializing = false;
  const onReady = async (ok: boolean) => {
    if (!ok || initialized.value || initializing) return;
    initializing = true;
    const complete = await initialize();
    initializing = false;
    // Cronologia o proposta non lette: l'errore e' in `store.loadError`, con «Riprova», che riporta qui.
    if (!complete) return;
    await Promise.all([loadRecentWeeks(), loadHistory()]);
    if (!levelEdited.value) applyLevel();
    if (step.value === "params") {
      // Dopo una richiesta non riuscita le scelte sono le sue: «Ricomincia da capo» torna a quelle proposte.
      startDraft.value = levelEdited.value ? "" : draft.value;
      restoreChoices();
      if (!levelEdited.value) applyLevel();
    }
    initialized.value = true;
    if (step.value === "generating" && resumed.value) void waitAnswer(resumed.value);
  };

  /** Le scelte con cui era stata chiesta una proposta. */
  function restoreRequest(r: GenerationSummary) {
    kind.value = r.kind;
    fromDate.value = r.from_date;
    weeks.value = r.weeks;
    reason.value = r.reason;
    restart.value = r.cycle_restart;
    // I minuti con cui era stata chiesta, senza riproporre un livello.
    const { scope: savedScope, items, skipped: savedSkipped, edits: savedEdits, ...minutes } = r.targets ?? ({} as Partial<SavedTargets>);
    Object.assign(targets, emptyTargets(), { comebackOwn: undefined, goOn: undefined, usual: undefined }, minutes);
    scope.value = savedScope ?? "all";
    requested.value = items ?? [];
    skipped.value = savedSkipped ?? [];
    edits.value = savedEdits ?? noEdits();
    levelEdited.value = true;
    planOver.value = false;
    generationId.value = r.id;
  }
  /** Le sedute tenute da una richiesta. Con la sola qualita' le facili non erano una scelta: si ricordano solo quelle di qualita' lasciate com'erano. */
  function keepOnly(kept: Set<string>) {
    const asked = new Set(requested.value.map((x) => x.id));
    keep.value = scoped.value === "quality"
      ? Object.fromEntries(qualityToRewrite(candidates.value).filter((w) => !asked.has(w.id)).map((w) => [w.id, true]))
      : Object.fromEntries(candidates.value.map((w) => [w.id, kept.has(w.id)]));
  }
  /** Le sedute bloccate, aggiunte o spostate dopo la richiesta restano, e si segnalano: Claude non le conosceva. */
  function keepWithChanges(r: GenerationRecord, changes: WorkoutChange[]) {
    const kept = new Set(r.kept_workout_ids);
    const changed = changedAfterRequest(candidates.value, changes).filter((w) => !kept.has(w.id) && !isForcedKeep(w));
    changed.forEach((w) => kept.add(w.id));
    // Con la sola qualita' le sedute cambiate dopo la richiesta le riconosce `readQuality` dalla revisione.
    changedSince.value = scoped.value === "quality" ? [] : changed.map((w) => `${w.title}, ${dayLabel(w.planned_date)} ${formatDate(w.planned_date, false)}`);
    keepOnly(kept);
  }

  /** false se la proposta in sospeso non si puo' riprendere in sicurezza (cronologia non letta). */
  async function initialize(): Promise<boolean> {
    setDefaultPeriod();
    const found = await store.generations(id);
    if (!found) return false;
    const answered = (r: GenerationRecord) => !!r.proposal || !!r.raw_response;
    const today = todayISO();
    // Una proposta che parte da una data ormai passata non si riprende: applicarla sostituirebbe
    // sedute dei giorni trascorsi senza attivita' registrata.
    for (const old of found.open.filter((r) => answered(r) && r.from_date < today)) {
      const gone = await store.discardGeneration(old.id);
      showToast(`La proposta ${fromTo(old.created_at.slice(0, 10), "del", true)} partiva ${fromTo(old.from_date, "dal")}, una data già passata: ${gone ? "è stata scartata" : "non si può più applicare, ma non sono riuscito a scartarla. Ci riprovo la prossima volta"}.`, gone ? "info" : "error");
    }
    const full = new Map(found.open.map((r) => [r.id, r]));
    const now = currentRequest(found.recent.map((r) => ({ ...r, answered: full.has(r.id) && answered(full.get(r.id)!) })), today, Date.now());
    if (now?.failed) failure.value = now.failed.error ? claudeErrorText(now.failed.error) : NO_ANSWER;
    const row = now && full.get(now.row.id);
    if (row && now.state === "ready") return openProposal(row);
    if (row && (now.state === "waiting" || now.state === "manual")) {
      restoreRequest(row);
      keepOnly(new Set(row.kept_workout_ids));
      resumed.value = row;
      promptText.value = promptAsText({ system: row.system_prompt ?? "", user: row.user_prompt ?? "" });
      pastedText.value = requests.pasted[row.id] ?? "";
      step.value = now.state === "waiting" ? "generating" : "paste";
      return true;
    }
    if (now?.state === "failed") {
      // Le scelte di quella richiesta sono ancora buone: si riprova da li'.
      restoreRequest(now.row);
      keepOnly(new Set(now.row.kept_workout_ids));
      generationId.value = null;
      requested.value = [];
      return true;
    }
    reason.value = noteAfterDiscard("", lastDiscard(found.recent, Date.now()));
    return true;
  }

  async function openProposal(pending: GenerationRecord): Promise<boolean> {
    const changes = await store.changesSince(id, pending.created_at);
    if (!changes) return false;
    waiting.value = false;
    resumed.value = pending;
    restoreRequest(pending);
    keepWithChanges(pending, changes);
    if (pending.proposal) {
      if (scoped.value !== "quality" && "error" in parseProposal(pending.proposal, parseOptions(pending.from_date, pending.weeks))) return true;
      rawProposal.value = pending.proposal;
      step.value = "preview";
      return true;
    }
    // La risposta c'e', ma nessuna pagina era aperta per leggerla.
    await handleResponse(pending.raw_response!, pending.stop_reason === "max_tokens", true);
    return true;
  }

  /** Le sedute scelte restano scelte: chi esce dal periodo non conta, chi ci rientra e' ancora spuntata (ADR 0088). */
  function setFromDate(value: string) {
    fromDate.value = value < todayISO() ? todayISO() : value;
    planOver.value = false;
  }

  // Scale di passo dell'atleta: durata degli step a distanza come Intervals.icu (ADR 0030).
  const pace = computed(() => athletes.paceContexts[id] ?? null);
  const limits = computed(() => zoneLimits(profile.value));
  const measures = computed(() => measuresOf(profile.value.physiological_thresholds));
  const pool = computed(() => poolOf(profile.value.physiological_thresholds));
  /** Assenze e limiti (ADR 0097): nel calendario per Claude, nei controlli e nei minuti. */
  const off = computed(() => useAbsencesStore().offOf(id));
  const progression = computed(() => loadProgressionOf(profile.value.methodology_preferences));

  // Vincoli dell'atleta e sedute mantenute: la proposta viene ricontrollata contro entrambi.
  function parseOptions(from: string, w: number) {
    return {
      fromDate: from, weeks: w, measures: measures.value, constraints: profile.value.constraints, off: off.value, fixed: staying.value,
      planWeeks: weeksOfPlan(from, w), progression: progression.value, zoneLimits: limits.value, pool: pool.value, pace: pace.value,
      ...(hasEdits(edits.value) ? { edits: { list: edits.value, rules: settings.savedLoadRules } } : {}),
      ...(minutesOn.value ? { adjust: (workouts: Parameters<typeof alignProposal<NewWorkout>>[0]["workouts"]) => alignProposal({
        workouts, fixed: keptWorkouts.value, targets, weeks: planned.value, table: minutesTable.value, usual: usual.value, rules: settings.savedLoadRules,
        dayMax, runs: runs.value, pace: pace.value, minWarmup: true
      }) } : {})
    };
  }
  const qualityOptions = () => ({ measures: measures.value, rules: settings.savedLoadRules, zoneLimits: limits.value, pool: pool.value, pace: pace.value });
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

  // Numero e fase del ciclo di carico e scarico di ogni settimana, calcolati qui e non da Claude:
  // il ciclo prosegue da quello dei piani salvati (ripianificazione o finestra successiva), oppure riparte
  // da «carico 1» se lo sceglie il coach.
  const pattern = computed(() => parseLoadPattern(profile.value.methodology_preferences?.load_deload_pattern));
  function weeksOfPlan(from: string, w: number, fromStart = restart.value, goOn = !!targets.goOn) {
    const list = planWeeks(from, w, pattern.value, fromStart ? null : cycleAnchor(store.plans, from), races.value, goOn ? [] : absent.value.pauses);
    const { pauses, losses } = absent.value;
    // «Prosegue» si segna sulla settimana dopo ogni pausa: una pausa che arriva piu' tardi si chiede di nuovo.
    const after = new Set(goOn ? pauses.map((p) => list.find((x) => x.weekStart > p && !pauses.includes(x.weekStart))?.weekStart) : []);
    return list.map((x) => { const l = losses.get(x.weekStart), which = usualOn(x.weekStart); return { ...x, ...(which ? { usual: which } : {}), ...(l ? { away: l.days } : {}), ...(after.has(x.weekStart) || weekMetaOf(store.plans, x.weekStart)?.went_on ? { wentOn: true } : {}) }; });
  }
  // ---------- Due settimane tipo (ADR 0110) ----------
  const usual = computed(() => usualWeeks(profile.value.constraints));
  /** Quella che ha gia' una settimana in piano. */
  const usualNow = computed(() => usualFinder(profile.value.constraints, store.plans, store.workouts));
  /** Proposte da qui alla gara piu' lontana: le fasi si guardano senza le pause, che a loro volta dipendono dai giorni. */
  const usualProposed = computed(() => (usual.value && fromDate.value
    ? proposeUsual(planWeeks(fromDate.value, 53, pattern.value, restart.value ? null : cycleAnchor(store.plans, fromDate.value), races.value), knownWeeks(store.plans), usualNow.value)
    : new Map<string, UsualWeek>()));
  /** Con «Solo i minuti» e «Solo la qualità» le sedute ci sono gia': vale la loro. */
  const usualOn = (weekStart: string): UsualWeek | null => (!usual.value ? null : (scoped.value === "all" && (targets.usual?.[weekStart] ?? usualProposed.value.get(weekStart))) || usualNow.value(weekStart));
  const usualText = computed(() => usualNames(profile.value.constraints));
  /** «Carico 2, Bici»: che settimana e', e quale settimana tipo vale se sono due. */
  const weekTitle = (w: PlanWeek) => [weekName(w, minutesTable.value), usual.value && w.usual ? usualText.value[w.usual] : ""].filter(Boolean).join(", ");
  function setUsual(weekStart: string, which: UsualWeek) { targets.usual = { ...targets.usual, [weekStart]: which }; }

  /** Assenze nel periodo e poco prima: minuti persi, settimane di pausa, sport che ripartono piu' piano (ADR 0097). */
  /** Assenze e limiti non letti: il piano li ignorerebbe senza dirlo. */
  const absencesUnread = computed(() => !offStore.loaded && !!offStore.error);
  const absent = computed(() => (fromDate.value ? absencePlan({
    off: off.value, plans: store.plans, workouts: store.workouts, disciplines: disciplines.value, fromDate: fromDate.value, endDate: endDate.value, activeDays: activeDays.value,
    longDay: targets.longDay, races: races.value, rules: settings.savedLoadRules, pace: pace.value, usual: usual.value && { weeks: usual.value, of: usualOn }
  }) : NO_ABSENCES));
  /** Una pausa cambia le fasi: il coach puo' far proseguire il ciclo lo stesso. */
  const canGoOn = computed(() => !!fromDate.value && !restart.value && restartChanges(weeksOfPlan(fromDate.value, weeks.value, false, true), weeksOfPlan(fromDate.value, weeks.value, false, false)));
  function setComeback(on: boolean) { targets.comeback = on; targets.comebackOwn = true; }
  const races = computed(() => raceEvents(profile.value.goals?.target_events));
  /** Perche' «Da fare» chiede di ripianificare: qui si ripete (ADR 0088). */
  const raceNote = computed(() => (replan.value ? raceChanges(store.activePlan?.weeks_meta ?? [], races.value, todayISO()) : null));
  const planned = computed(() => (fromDate.value ? weeksOfPlan(fromDate.value, weeks.value) : []));
  const phases = computed(() => planned.value.filter((w) => w.phase));
  const canRestart = computed(() => !!fromDate.value && restartChanges(weeksOfPlan(fromDate.value, weeks.value, false), weeksOfPlan(fromDate.value, weeks.value, true)));
  // Uno schema di carico non riconosciuto toglie le fasi del ciclo: va detto prima di generare.
  const patternMissing = computed(() => !pattern.value);

  // Cosa ha fatto davvero l'atleta nelle ultime settimane, per scegliere se proseguire o ripartire.
  const recentWeeks = ref<NonNullable<ReturnType<typeof reviewFacts>>[]>([]);
  async function loadRecentWeeks() {
    const date = fromDate.value;
    const rows = await useReviewsStore().analysesBefore(id, date, REVIEW_WEEKS);
    if (date === fromDate.value) recentWeeks.value = rows.map(reviewFacts).filter((x) => x !== null);
  }
  // Alla prima apertura si leggono con il resto, cosi' compaiono insieme; poi a ogni cambio di data.
  watch(fromDate, () => { if (initialized.value) void loadRecentWeeks(); });

  // Zone, passi e watt partono dalla soglia: una vecchia, con ripetute in programma, merita un test (ADR 0076).
  const oldThreshold = computed(() => oldThresholds(profile.value, store.workouts, todayISO()));

  /** Storico (ADR 0074): attivita' di Intervals.icu o, se non risponde, quelle dei feedback settimanali. */
  const history = shallowRef<TrainingHistory | null>(null);
  async function loadHistory() {
    const today = todayISO();
    const apiKey = profile.value.integrations?.intervals_icu_api_key?.trim();
    // Le sedute mai arrivate all'atleta non sono sedute saltate (ADR 0090).
    const had = store.workouts.filter((w) => !store.neverSent(w));
    const res = apiKey ? await fetchActivities(id, apiKey, historyStart(today), today) : null;
    if (res?.ok) { history.value = trainingHistory("intervals", activitiesFromIntervals(res.activities, today), had, today); return; }
    const reviews = await useReviewsStore().analysesBefore(id, today, HISTORY_WEEKS);
    history.value = trainingHistory("feedback", activitiesFromReviews(reviews, today), had, today);
  }

  // ---------- Minuti a settimana (ADR 0077) ----------
  // Il coach decide una settimana di carico, PCoach calcola le altre dalle fasi e ci porta le sedute di Claude.
  const targets = reactive<MinutesTargets>(emptyTargets());
  /** Il coach ha cambiato livello, sedute o giorno del lungo: cambiando periodo non si ripropongono. */
  const levelEdited = ref(false);
  const disciplines = computed(() => ORDER.filter((d) => profile.value.disciplines?.some((x) => x.sport === d)));
  const rulesIn = computed(() => rulesFor(profile.value.constraints));
  const dayRules = computed(() => rulesIn.value());
  const dayMax = (date: string) => timeOn(off.value, date, rulesIn.value(usualOn(weekStartISO(date)))[dayKey(date)]).maxMinutes;
  const activeDays = computed(() => DAY_KEYS.map((_, i) => i).filter((i) => dayRules.value[DAY_KEYS[i]]?.available !== false));
  const runs = computed(() => (fromDate.value ? runsBefore(fromDate.value, todayISO(), history.value, store.workouts, pace.value) : []));
  const level = computed<LevelProposal>(() => proposeLevel({
    replan: replan.value, weeks: planned.value, disciplines: disciplines.value, plans: store.plans, workouts: store.workouts, history: history.value,
    progression: progression.value, afterRaceA: followsRaceA(planned.value, races.value), today: todayISO(), pace: pace.value,
    absent: targets.goOn ? { ...absent.value, pauses: [] } : absent.value, usual: usual.value, usualOf: usualNow.value
  }));
  /** Le celle fissate dal coach restano: sono sue, qualunque periodo guardi. */
  function applyLevel() {
    const { own, comebackOwn, goOn } = targets;
    // Dopo una pausa il rientro si accende da solo, finche' il coach non decide lui.
    const comeback = !comebackOwn ? absent.value.prudent : targets.comeback;
    Object.assign(targets, { ...emptyTargets(), comeback, comebackOwn, goOn }, copyOf(level.value.targets), { own });
  }
  // Cambiando periodo puo' non esserci piu' un rientro: il segno che ha messo PCoach segue, quello del coach resta.
  watch(() => absent.value.prudent, (on) => { if (initialized.value && !targets.comebackOwn && step.value === "params") targets.comeback = on; });
  watch([fromDate, weeks, restart, kind, () => targets.goOn, () => JSON.stringify(targets.usual), () => offStore.loaded], () => { if (initialized.value && !levelEdited.value && step.value === "params") applyLevel(); });
  const tableOf = (list: typeof planned.value, own = targets.own) => buildMinutes({
    weeks: list, level: targets.level, lastLoad: level.value.lastLoad, usual: usual.value, sessions: targets.sessions, longDay: targets.longDay,
    progression: progression.value, rules: settings.savedLoadRules, races: races.value, runs: runs.value, activeDays: activeDays.value,
    longestDay: Object.fromEntries(disciplines.value.filter(hasLong).map((d) => [d, targets.longDay[d] === undefined ? null : dayRules.value[DAY_KEYS[targets.longDay[d]!]]?.maxMinutes ?? null])),
    comeback: targets.comeback, returns: Object.fromEntries(Object.entries(absent.value.returns).map(([d, list]) => [d, list.map((r) => r.back)])), losses: absent.value.losses, left: list[0]?.from > list[0]?.weekStart && usualOn(list[0].weekStart) === usualNow.value(list[0].weekStart) ? leftInWeek(fromDate.value, store.workouts, pace.value) : null, own
  });
  const minutesTable = computed(() => tableOf(planned.value));
  /** Una cella come la calcola PCoach, senza cio' che ci ha fissato il coach, e perche'. */
  function calculated(d: Discipline, weekStart: string) {
    const { [weekStart]: _mine, ...others } = targets.own[d] ?? {};
    const table = tableOf(planned.value, { ...targets.own, [d]: others });
    const index = planned.value.findIndex((w) => w.weekStart === weekStart);
    const cell = table[index]?.cells[d] ?? null;
    const why = explainWeek({ table, weeks: planned.value, index, progression: progression.value, rules: settings.savedLoadRules }).find((x) => x.disciplines.includes(d))?.why ?? "";
    return { cell, why };
  }
  // Senza uno schema di carico le settimane non hanno una fase: la tabella non si puo' calcolare.
  const minutesOn = computed(() => hasMinutes(targets) && minutesTable.value.some((w) => Object.keys(w.cells).length));
  const plannedMinutes = computed(() => (minutesOn.value ? new Map(minutesTable.value.map((w) => [w.weekStart, Object.values(w.cells).reduce((t, c) => t + c.total, 0)])) : null));
  const runsKnown = computed(() => runs.value.some((r) => daysBetween(r.date, weekStartISO(fromDate.value)) <= 30));
  const minutesIssues = computed(() => (minutesOn.value
    ? impossibleMinutes(targets, planned.value, minutesTable.value, (d, w) => {
      const rules = rulesIn.value(w.usual);
      return DAY_KEYS.flatMap((key, i) => (rules[key]?.available === false || i === targets.longDay[d] ? [] : [rules[key]?.maxMinutes ?? 24 * 60]));
    })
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

  // I ritocchi fatti nell'anteprima si salvano con la proposta, che si puo' riprendere piu' tardi.
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const targetsToSave = (): SavedTargets | null => {
    const mine: MinutesTargets = { ...copyOf(targets), ...(usual.value && scoped.value === "all" ? { usual: Object.fromEntries(planned.value.map((w) => [w.weekStart, w.usual!])) } : {}) };
    if (scoped.value === "quality") return { ...mine, scope: "quality", items: requested.value, skipped: skipped.value };
    if (hasEdits(edits.value)) return { ...mine, edits: copyOf(edits.value) };
    return hasMinutes(targets) || targets.goOn || mine.usual ? mine : null;
  };
  /** Consegna la nota ancora in scrittura, se c'e'. */
  let deliver: (() => boolean) | null = null;
  const onFlush = (f: (() => boolean) | null) => { deliver = f; };
  /** Subito, prima di chiudere o di applicare: l'ultimo tocco non si perde. */
  async function flush(): Promise<boolean> {
    if (!deliver?.() && saveTimer === undefined) return true;
    clearTimeout(saveTimer);
    saveTimer = undefined;
    // Con i soli minuti non c'e' una richiesta: quella in sospeso, se c'e', e' un'altra.
    const ok = !generationId.value || scoped.value === "minutes" || (await store.saveGenerationResult(generationId.value, { targets: targetsToSave() }));
    if (!ok) showToast("I ritocchi alla proposta non si sono salvati: controlla la connessione.", "error");
    return ok;
  }
  watch([targets, skipped, edits], () => {
    if (step.value !== "preview" || !generationId.value || applying.value || scoped.value === "minutes") return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void flush(), SAVE_MS);
  }, { deep: true });
  onBeforeUnmount(() => void flush());

  // ---------- Solo i minuti, solo la qualita' (ADR 0081) ----------
  /** Con «Solo la qualità» si puo' tenerne qualcuna com'e'. */
  const rewritable = computed(() => qualityToRewrite(candidates.value).filter((w) => !keep.value[w.id]));
  /** Sedute da svolgere nel giorno di una gara: i soli minuti non le tolgono. */
  const raceDay = computed(() => (scoped.value === "minutes" ? onRaceDay(candidates.value.filter((w) => !isStill(w)), races.value) : []));
  /** Sedute cambiate sul posto; null con il piano intero. Si ricalcola a ogni modifica dei minuti. */
  const updates = computed<Updates | null>(() => {
    if (step.value !== "preview") return null;
    if (scoped.value === "minutes") {
      return minutesOnly({
        // Quelle che il coach tiene valgono come bloccate: i minuti si trovano con le altre.
        workouts: candidates.value.map((w) => (isStill(w) && !w.locked ? { ...w, locked: true } : w)), targets, weeks: planned.value, table: minutesTable.value, usual: usual.value, rules: settings.savedLoadRules, dayMax,
        runs: runs.value, pace: pace.value, races: races.value, constraints: profile.value.constraints, off: off.value
      });
    }
    if (scoped.value !== "quality" || !rawProposal.value) return null;
    const read = readQuality(rawProposal.value, requested.value, candidates.value, qualityOptions());
    return "error" in read ? { changes: [], warnings: [read.error], notes: [{ week: null, text: read.error }] } : read;
  });
  /** Le sedute che il coach applica davvero. Le esclusioni valgono solo per la qualita': coi minuti le ha gia' scelte prima. */
  const chosen = computed(() => (updates.value?.changes ?? []).filter((c) => scoped.value !== "quality" || !skipped.value.includes(c.old.id)));
  function toggleSkip(workoutId: string) {
    skipped.value = skipped.value.includes(workoutId) ? skipped.value.filter((x) => x !== workoutId) : [...skipped.value, workoutId];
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
    if (proposal.value) return [...proposal.value.workouts, ...staying.value];
    if (!updates.value) return [];
    const changed = new Map(chosen.value.map((c) => [c.old.id, c.neu]));
    return candidates.value.map((w) => changed.get(w.id) ?? w);
  });
  const sharesOf = (list: typeof planAfter.value) => weekIntensity(list, (w) => workoutBands(w, settings.savedZoneModels, limits.value), () => pace.value);
  /** La proposta non segue la metodologia dell'atleta: un avviso, decide il coach. Con i soli minuti la qualita' e' quella di prima. */
  const methodNote = computed<PlanNote | null>(() => {
    if (!planAfter.value.length || scoped.value === "minutes") return null;
    const loads = methodWeeks(planned.value, (start) => minutesOn.value && isEasyWeek(minutesTable.value.find((w) => w.weekStart === start)));
    const inLoads = planAfter.value.filter((w) => loads.some((x) => x.weekStart === weekStartISO(w.planned_date)));
    const model = profile.value.methodology_preferences?.intensity_distribution_model;
    // Anche la sola disciplina della gara: l'alta messa in bici non prepara una gara di corsa.
    const race = goalRace(races.value, fromDate.value)?.discipline as Discipline | undefined;
    const others = race && inLoads.some((w) => w.discipline !== race && w.discipline !== "strength");
    const text = methodIssue(model, sharesOf(inLoads), loads, races.value)
      ?? (others ? methodIssue(model, sharesOf(inLoads.filter((w) => w.discipline === race)), loads, races.value, WHERE[race]) : null);
    return text ? { week: loads[0]?.weekStart ?? null, text } : null;
  });
  /** Sport che la settimana tipo scelta non prevede. Dove i minuti sono decisi lo dice gia' il numero di sedute. */
  const strayNotes = computed<PlanNote[]>(() => (!usual.value || scoped.value !== "all" ? [] : planned.value.flatMap((w) => disciplines.value.flatMap((d) => {
    if (sportDays(usual.value, w.usual, d)?.length !== 0 || (minutesOn.value && minutesTable.value.find((x) => x.weekStart === w.weekStart)?.cells[d])) return [];
    const n = planAfter.value.filter((x) => x.discipline === d && x.planned_date >= w.from && x.planned_date <= w.to).length;
    return n ? [{ week: w.weekStart, text: `«${usualText.value[w.usual!]}», settimana ${fromTo(w.weekStart, "del")}: c'è anche ${disciplineLabel(d).toLowerCase()}, ${n === 1 ? "una seduta" : `${n} sedute`}.` }] : [];
  }))));
  /** Gli avvisi con la settimana di cui parlano; quelli di una seduta stanno sulla seduta. */
  const notes = computed<PlanNote[]>(() => [...strayNotes.value, ...(proposal.value?.notes ?? updates.value?.notes ?? []), ...(methodNote.value ? [methodNote.value] : [])]);

  /** Minuti da Z4 in su, settimana per settimana, prima e dopo: il lavoro duro di tutte le discipline insieme. */
  const hardWeeks = computed(() => {
    if (!planAfter.value.length || scoped.value === "minutes") return [];
    const before = hardMinutes(planned.value, candidates.value, pace.value);
    return hardMinutes(planned.value, planAfter.value, pace.value).map((now, i) => ({ start: planned.value[i].weekStart, date: formatDate(planned.value[i].from, false), before: candidates.value.length ? before[i] : null, after: now }));
  });
  /** Intensita' del periodo e prossima gara: un'informazione, non un avviso. */
  const intensity = computed(() => {
    const shares = sharesOf(planAfter.value);
    if (!shares) return null;
    const race = races.value.find((x) => x.date >= fromDate.value);
    const n = race ? Math.floor(daysBetween(todayISO(), race.date) / 7) : 0;
    return `Intensità del periodo: ${intensityText(shares)}.${race ? ` «${race.name}» ${n < 1 ? "è fra meno di una settimana" : `fra ${n} ${n === 1 ? "settimana" : "settimane"}`}.` : ""}`;
  });

  // ---------- Richiesta a Claude ----------
  const canGenerate = computed(() => (scoped.value === "minutes" ? minutesOn.value && !raceDay.value.length && candidates.value.some((w) => !isStill(w)) : scoped.value === "quality" ? rewritable.value.length > 0 : true));
  /** `manual`: la richiesta la porta a Claude il coach, copiandola. Senza la chiave e' l'unico modo. */
  async function generate(manual = false) {
    if (starting.value || !dataReady.value || !canGenerate.value) return;
    failure.value = "";
    // Solo i minuti: PCoach li calcola dalle sedute in piano, senza una richiesta a Claude.
    if (scoped.value === "minutes") { step.value = "preview"; return; }
    starting.value = true;
    try {
      await startGeneration(manual || !settings.hasClaudeKey);
    } finally {
      starting.value = false;
    }
  }

  async function startGeneration(manual: boolean) {
    const w = weeks.value;
    // Scelte e sedute si leggono adesso: il coach puo' uscire mentre la richiesta si prepara, e lo store passare a un altro atleta.
    const had = store.workouts.filter((x) => !store.neverSent(x));
    const choicesNow = {
      weeks: w, fromDate: fromDate.value, reason: reason.value, ...workoutsBeforePeriod(had, fromDate.value), history: history.value,
      planWeeks: weeksOfPlan(fromDate.value, w), off: off.value, pool: pool.value, pace: pace.value, zoneModels: settings.settings.zone_models, rules: settings.savedLoadRules, season: season.value, cautious: cautiousWeeks(planned.value, store.plans, history.value), quality: lastQuality(had, fromDate.value, todayISO())
    };
    const rewrite = scoped.value === "quality" ? rewritable.value : [];
    requested.value = rewrite.map(({ id: workoutId, revision }) => ({ id: workoutId, revision }));
    skipped.value = [];
    edits.value = noEdits();
    const kept = rewrite.length ? candidates.value.filter((x) => !rewrite.includes(x)) : keptWorkouts.value;
    const minutes = minutesOn.value ? minutesForPrompt(targets, planned.value, minutesTable.value, usual.value) : null;
    const model = settings.settings.claude_model;
    const row = {
      athleteId: id, kind: kind.value, fromDate: fromDate.value,
      weeks: w, reason: reason.value.trim(), keptIds: kept.map((x) => x.id), cycleRestart: restart.value && canRestart.value, targets: targetsToSave(), model: manual ? null : model
    };
    // Carico aggiornato prima di chiedere il piano (trigger di sincronizzazione "generazione").
    await useIntervalsSync().syncNow(id, profile.value.integrations?.intervals_icu_api_key);
    const preferences = settings.settings.plan_generation_prompt_template;
    const common = { ...choicesNow, reviews: await useReviewsStore().analysesBefore(id, row.fromDate, REVIEW_WEEKS) };
    // Uscendo la richiesta parte lo stesso; a mano no, perche' va copiata da qui.
    if (!alive && manual) return;
    const prompt = rewrite.length
      ? buildQualityPrompt(profile.value, { ...common, rewrite, others: kept }, preferences)
      : buildPlanPrompt(profile.value, { ...common, fixed: kept, minutes }, preferences);
    const created = await store.createGeneration({ ...row, prompt, preferencesDefault: preferences.trim() === DEFAULT_PLAN_PREFERENCES.trim(), maxTokens: PLAN_MAX_TOKENS });
    if (!created.ok) {
      if (!alive) showToast(`La richiesta del piano per ${profile.value.identity?.nome?.trim() || "l'atleta"} non è partita: riprova.`, "error");
      return fail(created.message);
    }
    generationId.value = created.value;
    resumed.value = null;
    changedSince.value = [];
    rawProposal.value = null;
    pastedText.value = "";

    if (manual) {
      promptText.value = promptAsText(prompt);
      step.value = "paste";
      return;
    }
    step.value = "generating";
    await receive(created.value, await requests.ask({ generationId: created.value, prompt, maxTokens: PLAN_MAX_TOKENS, model }));
  }
  /** Se la pagina non c'e' piu', o il coach ha annullato, la risposta resta nella sua riga e si legge dopo. */
  async function receive(generation: string, answer: Awaited<ReturnType<typeof requests.ask>>) {
    if (!alive || generationId.value !== generation) return;
    if (answer.ok) return void (await handleResponse(answer.text, answer.truncated));
    fail(answer.error);
    await toChoices();
  }
  const waitAnswer = async (row: GenerationRecord) => receive(row.id, await requests.wait(row.id, Date.parse(row.created_at)));

  const copyPrompt = () => copyToClipboardFallback(promptText.value);

  /** `checked`: le sedute cambiate dopo la richiesta sono gia' state riconosciute. */
  async function handleResponse(text: string, truncated = false, checked = false) {
    const generation = generationId.value!;
    // Mentre Claude scriveva il coach puo' aver bloccato, aggiunto o spostato sedute da un'altra pagina.
    if (resumed.value && !checked) {
      const changes = await store.changesSince(id, resumed.value.created_at);
      if (generationId.value !== generation) return;
      // Cronologia non letta: «Riprova» rilegge la richiesta, e la risposta e' nella sua riga o ancora nel riquadro.
      if (!changes) { initialized.value = false; return; }
      keepWithChanges(resumed.value, changes);
    }
    const raw = extractJsonBlock(text);
    const parsed = raw === null ? null : scoped.value === "quality"
      ? readQuality(raw, requested.value, candidates.value, qualityOptions())
      : parseProposal(raw, parseOptions(fromDate.value, weeks.value));
    if (!parsed || "error" in parsed) {
      // Una risposta incollata male si incolla di nuovo: la richiesta resta aperta.
      if (step.value === "paste") { failure.value = "La risposta non si legge: copiala tutta, comprese le parentesi."; return; }
      await store.saveGenerationResult(generation, { raw_response: text, status: "failed", error: parsed ? parsed.error : "JSON non valido" });
      await toChoices();
      return fail(parsed ? parsed.error : truncated
        ? "Risposta di Claude troncata per limite di token: riduci le settimane o riprova."
        : "La risposta di Claude non si legge: genera di nuovo la proposta.");
    }
    if (!(await store.saveGenerationResult(generation, { raw_response: text, proposal: raw }))) showToast("La proposta non si è salvata: applicala adesso, o controlla la connessione.", "error");
    // Quella nuova prende il posto delle altre: non devono ricomparire dopo.
    if (!(await store.closeOlderGenerations(id, generation))) showToast("Non sono riuscito a chiudere la proposta di prima: può ricomparire quando chiudi questa. Lì la puoi scartare.", "error");
    if (generationId.value !== generation) return;
    forgetChoices(id, input.kind);
    delete requests.pasted[generation];
    failure.value = "";
    waiting.value = false;
    rawProposal.value = raw;
    step.value = "preview";
  }

  const diff = computed<DiffDay[]>(() => (proposal.value ? regenerationDiff(candidates.value, stayingIds.value, proposal.value.workouts) : []));

  // ---------- Applicazione e invio (ADR 0082) ----------
  const hasKey = computed(() => !!profile.value.integrations?.intervals_icu_api_key?.trim());
  let applied = false;
  /** Il piano e' cambiato. Se le sedute nuove non si rileggono non si sa che cosa approvare: non parte nulla, e lo si dice. */
  async function send(approve: () => string[], remove: string[] = []) {
    if (store.loadError) await store.reload();
    if (store.loadError) {
      showToast("Il piano è applicato, ma non riesco a rileggere le sedute: non è partito nulla. Invia dalla Settimana.", "error");
      return input.onApplied(fromDate.value);
    }
    step.value = "sending";
    return sendPlan({ athleteId: id, from: fromDate.value, to: endDate.value, approve: approve(), remove });
  }

  async function apply(andSend: boolean, remove: string[] = []) {
    // Mai applicare una proposta confrontata con sedute non caricate o lette con errore (audit A-01).
    if (!proposal.value || !generationId.value || applying.value || !dataReady.value) return;
    deliver?.();
    applying.value = true;
    clearTimeout(saveTimer);
    saveTimer = undefined;
    const generation = generationId.value;
    // Il motivo dello scarto di prima serviva a Claude: nello Storico direbbe che il piano vecchio e' finito per quello.
    await store.saveGenerationResult(generation, { targets: targetsToSave(), reason: noteAfterDiscard(reason.value.trim(), null) });
    const payload = buildApplyPayload({
      generationId: generation, athleteId: id, fromDate: fromDate.value,
      weeks: weeks.value, proposal: proposal.value, diff: diff.value, after: after.value, plans: store.plans
    });
    const result = await store.applyGeneration(payload);
    applying.value = false;
    if (!result.ok) {
      const stale = result.message.includes("ricalcola");
      // Le sedute sono cambiate da un'altra parte: la proposta si rilegge contro quelle di adesso.
      if (stale) await backToProposal();
      fail(stale ? "Nel frattempo le sedute sono cambiate: ricontrolla. Il piano è ancora com'era." : result.message);
      return;
    }
    done();
    if (andSend) return send(() => store.workouts.filter((w) => w.generation_id === generation).map((w) => w.id), remove);
    const added = payload.insert.length;
    showToast(`Nuova programmazione applicata: ${added} ${added === 1 ? "seduta" : "sedute"} in bozza.`);
    input.onApplied(fromDate.value);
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
    clearTimeout(saveTimer);
    saveTimer = undefined;
    const result = await store.applyUpdates(buildUpdatePayload(id, scoped.value, minutes ? null : generationId.value, chosen.value, metas));
    applying.value = false;
    if (!result.ok) return fail(result.message);
    done();
    if (andSend) return send(() => changedIds);
    const n = result.value;
    showToast(!n ? "Minuti delle settimane aggiornati: nessuna seduta è cambiata." : `${n === 1 ? "Una seduta aggiornata" : `${n} sedute aggiornate`}. Quelle già su Intervals.icu si inviano di nuovo dalla Settimana.`);
    input.onApplied(fromDate.value);
  }
  function done() {
    applied = true;
    failure.value = "";
    forgetChoices(id, input.kind);
  }
  const canApply = computed(() => !applying.value && dataReady.value && (scoped.value !== "quality" || chosen.value.length > 0));
  const applyAny = (andSend: boolean, remove: string[] = []) => (scoped.value === "all" ? apply(andSend, remove) : applyUpdates(andSend));

  // ---------- Tornare alle scelte, scartare, annullare ----------
  /** Le scelte tornano davanti; la proposta resta salvata finche' non ne arriva un'altra. */
  async function changeChoices() {
    await flush();
    waiting.value = !!generationId.value;
    failure.value = "";
    step.value = "params";
    // Cio' che il coach aveva gia' cambiato dopo aver letto questa proposta.
    restoreChoices();
  }
  /** Si torna alle scelte; se c'era una proposta di prima, e' ancora da leggere. */
  async function toChoices() {
    generationId.value = null;
    waiting.value = false;
    step.value = "params";
    const older = (await store.generations(id))?.open.find((r) => (r.proposal || r.raw_response) && r.from_date >= todayISO());
    if (older && !generationId.value) { generationId.value = older.id; waiting.value = true; }
  }
  async function backToProposal() {
    const found = await store.generations(id);
    // Non letta: l'errore e' in `store.loadError`, con «Riprova», e la proposta si puo' ancora riaprire.
    if (!found) return;
    const row = found.open.find((r) => r.id === generationId.value);
    if (!row) { fail("Quella proposta non c'è più: chiedine una nuova."); waiting.value = false; return; }
    failure.value = "";
    await openProposal(row);
  }
  /** Via la proposta. false: non si e' riusciti a scriverlo, e resta. */
  async function drop(why: string | null = null): Promise<boolean> {
    if (generationId.value && scoped.value !== "minutes" && !(await store.discardGeneration(generationId.value, why))) {
      showToast("Non riesco a scartare la proposta: controlla la connessione e riprova.", "error");
      return false;
    }
    clearTimeout(saveTimer);
    saveTimer = undefined;
    if (generationId.value) delete requests.pasted[generationId.value];
    generationId.value = null;
    rawProposal.value = null;
    pastedText.value = "";
    resumed.value = null;
    changedSince.value = [];
    edits.value = noEdits();
    skipped.value = [];
    waiting.value = false;
    return true;
  }
  /** Si torna alle scelte, con il motivo gia' scritto nella nota della richiesta dopo. */
  async function discardFor(why: DiscardReason | null) {
    if (scoped.value === "minutes") return toChoices();
    if (!(await drop(discardText(why)))) return;
    // Le scelte gia' cambiate dopo averla letta valgono piu' di quelle con cui era stata chiesta.
    restoreChoices();
    reason.value = noteAfterDiscard(reason.value, discardText(why));
    showToast("Proposta scartata.");
    step.value = "params";
  }
  /** Mentre Claude scrive, o prima di incollare: la richiesta si chiude, e se c'era una proposta di prima e' ancora li'. */
  async function cancelRequest() {
    if (!(await drop())) return;
    failure.value = "";
    await toChoices();
  }

  const busy = computed(() => applying.value || sending.value);

  // In fondo: leggono tutto cio' che c'e' sopra.
  watch(draft, (now) => {
    if (!initialized.value || applied || (step.value !== "params" && !(step.value === "preview" && scoped.value === "minutes"))) return;
    if (now === startDraft.value) forgetChoices(id, input.kind); else saveChoices(id, input.kind, now);
  });
  // La risposta incollata si ritrova tornando su questa pagina.
  watch(pastedText, (text) => { if (generationId.value && step.value === "paste") requests.pasted[generationId.value] = text; });
  watch(dataReady, onReady, { immediate: true });

  return {
    athleteId, profile, kind, replan, scope, scoped, skipped, edits, step, fromDate, weeks, reason, restart, keep, proposal,
    pastedText, promptText, applying, starting, resumed, changedSince, failure, waiting, endDate, candidates, after, isStill, planOver,
    switchToContinue, touched, reset, dataReady, initialized, absencesUnread, setFromDate, pace, patternMissing, races, raceNote, planned, phases, canRestart, canGoOn, absent, setComeback,
    oldThreshold, history, targets, levelEdited, disciplines, level, minutesTable, calculated, minutesOn, plannedMinutes, runsKnown, minutesIssues, lightWeeks,
    usual, usualText, setUsual, weekTitle, rewritable, raceDay, updates, toggleSkip, notes, hardWeeks, intensity, canGenerate, generate, copyPrompt, handleResponse, diff,
    hasKey, applyAny, canApply, sendState, sending, canRetry, retry, changeChoices, backToProposal, discardFor, cancelRequest, onFlush, busy
  };
}
export type PlanMaker = UnwrapNestedRefs<ReturnType<typeof usePlanMaker>>;
