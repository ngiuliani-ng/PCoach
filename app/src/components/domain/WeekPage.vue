<script setup lang="ts">
// La Settimana (ADR 0092): a sinistra le sedute giorno per giorno, a destra quella scelta; sul
// telefono una alla volta. Un pulsante solo per bozze, modifiche e sedute tolte, con il numero di righe del riepilogo.
import { computed, onBeforeUnmount, onMounted, ref, toRef, watch } from "vue";
import { ChevronLeft, ChevronRight, Info } from "../ui/icons";
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import { pendingReview, sendLabel, toDecide } from "../../domain/sendReview";
import { missingHrSports, missingThresholdSports } from "@shared/workouts/icuDiff.ts";
import { dayText, hoursText, minutesOf, offPlan, rowWork } from "../../domain/sessionText";
import { weekScale } from "../../domain/sessionShape";
import { weekSpan } from "../../domain/squad";
import { rowWord } from "../../domain/weekRow";
import { intensityText, weekIntensity, workoutBands } from "../../domain/weekSummary";
import { executionTally, tallyDetail } from "../../domain/workoutState";
import { isActiveStatus, type WeekMeta } from "../../domain/regeneration";
import { zoneLimits } from "../../domain/athlete";
import { disciplineIcon, disciplineLabel } from "../../constants";
import { absenceOn } from "@shared/workouts/absences.ts";
import { absenceToSend } from "@shared/workouts/absenceEvent.ts";
import { returnQuestion, returnToConfirm } from "../../domain/absenceChanges";
import { dueIn } from "@shared/workouts/raceEvent.ts";
import { useAbsencesStore } from "../../stores/absences";
import { useRacesStore } from "../../stores/races";
import { useReportsStore } from "../../stores/reports";
import { ARRIVING_DAYS, type CoachReport, isFree, openReports, reportDetail, reportFor, reportTitle, reportWord } from "../../domain/athleteReports";
import { showToast } from "../../composables/useToast";
import { useAthletesStore } from "../../stores/athletes";
import { useReviewsStore } from "../../stores/reviews";
import { useSettingsStore } from "../../stores/settings";
import { useWorkoutsStore, type WorkoutRecord } from "../../stores/workouts";
import { useShellAction } from "../../composables/useShellAction";
import { useToday } from "../../composables/useToday";
import { useWeekResults } from "../../composables/useWeekResults";
import InfoTip from "../ui/InfoTip.vue";
import PopMenu from "../ui/PopMenu.vue";
import SessionPanel from "./SessionPanel.vue";
import SessionShape from "./SessionShape.vue";

const props = defineProps<{ weekStart: string; meta: WeekMeta | null; plan: string | null; selected: string | null }>();
const emit = defineEmits<{
  (e: "show-week", week: string): void; (e: "open", id: string): void; (e: "back"): void; (e: "edit", id: string): void; (e: "send", only?: string): void; (e: "approve", ids: string[]): void;
  /** Un'assenza da cambiare, o nuova da quel giorno. */
  (e: "absence", id: string | null, date?: string, report?: string): void;
  (e: "return", id: string): void;
}>();
const store = useWorkoutsStore();
const athletes = useAthletesStore();
const settings = useSettingsStore();

const today = useToday();
/** La seduta mostrata senza che il coach l'abbia scelta: resta quella, anche se la sposta, la toglie o la segna svolta. */
const held = ref<string | null>(null);
const from = toRef(props, "weekStart");
const to = computed(() => addDaysISO(from.value, 6));
const pace = computed(() => (athletes.currentId ? athletes.paceContexts[athletes.currentId] : null) ?? null);
const profile = computed(() => athletes.athletes[athletes.currentId ?? ""]);
const inWeek = computed(() => store.workouts.filter((w) => w.planned_date >= from.value && w.planned_date <= to.value));
const active = computed(() => inWeek.value.filter((w) => isActiveStatus(w.status)));
/** Anche le tolte che l'atleta vede ancora sul calendario: spariscono dalla settimana quando sono inviate. */
const listed = computed(() => inWeek.value
  .filter((w) => isActiveStatus(w.status) || (w.status === "cancelled" && store.syncRows[w.id]?.pending_delete) || w.id === props.selected || (w.id === held.value && w.status !== "superseded"))
  .sort((a, b) => a.planned_date.localeCompare(b.planned_date) || a.slot - b.slot));
const days = computed(() => Array.from({ length: 7 }, (_, i) => {
  const date = addDaysISO(from.value, i);
  return { date, items: listed.value.filter((w) => w.planned_date === date), away: absenceOn(off.value, date) };
}));
/** Assenze dell'atleta (ADR 0097): il giorno dice «Assente», e una seduta tenuta si vede lo stesso. */
const absences = useAbsencesStore();
const races = useRacesStore();
const off = computed(() => absences.offOf(athletes.currentId));
/** Il rientro da confermare si chiede nella Settimana in cui si torna, o in quella aperta adesso. */
const returns = computed(() => off.value.absences.flatMap((a) => { const back = returnToConfirm(a, today.value, off.value.absences); return back && ((back >= from.value && back <= to.value) || isNow.value) ? [{ id: a.id, back }] : []; }));
const awayCount = computed(() => days.value.filter((d) => d.away && d.away.max_minutes === null).length);
const scale = computed(() => weekScale(listed.value.flatMap((w) => [minutesOf(w, pace.value), doneOf(w) ?? 0])));

/** Le sedute come contano nel Feedback e nel Percorso (ADR 0093). */
const { resultOf } = useWeekResults();
const result = computed(() => resultOf(from.value));
const nowOf = computed(() => new Map(result.value?.sessions.map((s) => [s.id, s])));
/** Segnalazioni aperte (ADR 0103): sulla seduta che riguardano, o sopra la settimana se non ne riguardano nessuna. */
const reports = useReportsStore();
const asking = computed(() => openReports(reports.rows, athletes.currentId, today.value));
const askedOn = computed(() => new Map(listed.value.flatMap((w) => { const r = w.completed_at ? null : reportFor(w.id, asking.value, reports.now); return r ? [[w.id, r.report] as const] : []; })));
const free = computed(() => asking.value.filter((r) => isFree(r, reports.now) && (isNow.value || (r.from_day >= from.value && r.from_day <= to.value))));
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const name = computed(() => profile.value?.identity?.nome?.trim() || "L'atleta");
const fromDay = (r: CoachReport) => (r.from_day < today.value ? today.value : r.from_day);
const asRead = async (r: CoachReport) => { const ok = await reports.read(r); showToast(ok ? `Segnata come letta. ${name.value} lo vede in PCoach.` : "Non sono riuscito a salvare: riprova.", ok ? "info" : "error"); };
function word(w: WorkoutRecord) {
  const now = rowWord(w, store.syncRows[w.id], today.value, store.neverSent(w), nowOf.value.get(w.id)?.group);
  const said = reports.said[w.id]?.said;
  if (now?.text !== "senza attività" || !said) return now;
  // L'ha detto l'atleta: non l'ha fatta, o i dati dell'orologio devono ancora arrivare.
  return said === "not_done" ? { ...now, text: "non fatta" } : w.planned_date >= addDaysISO(today.value, -ARRIVING_DAYS) ? { ...now, text: "dati in arrivo" } : now;
}
/** Minuti svolti: quelli scritti sulla seduta, o quelli che sa il feedback. */
const doneOf = (w: WorkoutRecord) => w.activity_minutes ?? nowOf.value.get(w.id)?.minutes ?? null;
/** Disegno vuoto: niente di svolto, o non si sa. */
const HOLLOW = new Set(["senza attività", "mai inviata", "senza dati", "assente", "non fatta", "dati in arrivo", "da decidere"]);
/** «Svolta» la dicono gia' la barra e i minuti: si legge solo dal lettore di schermo. */
const quiet = (w: WorkoutRecord) => word(w)?.text === "svolta";

// ---------- Riassunto ----------
const tally = computed(() => ({ ...executionTally(active.value, today.value, store.neverSent, absences.isOut), ...result.value?.counts, ...(result.value ? { due: result.value.due } : {}) }));
const total = computed(() => active.value.reduce((t, w) => t + minutesOf(w, pace.value), 0));
const shares = computed(() => weekIntensity(active.value, (w) => workoutBands(w, settings.settings.zone_models, zoneLimits(profile.value)), () => pace.value));
const isNow = computed(() => from.value === weekStartISO(today.value));
const phase = computed(() => [props.meta?.label, props.meta?.is_deload && !/scarico/i.test(props.meta.label ?? "") ? "scarico" : "", props.meta?.reduced ? "ridotta" : ""].filter(Boolean).join(", "));
const phaseInfo = computed(() => [props.plan && `Piano: ${props.plan}.`, "Carico: il tempo sale di settimana in settimana.", "Scarico: settimana più leggera, per recuperare.", props.meta?.reduced && "Ridotta: accorciata da te, le settimane dopo non cambiano."].filter(Boolean).join("\n"));
/** Oggi, solo nella settimana in corso: quante ne restano, o che è fatto. */
const ofToday = computed(() => {
  const list = isNow.value ? active.value.filter((w) => w.planned_date === today.value) : [];
  const left = list.filter((w) => !w.completed_at && nowOf.value.get(w.id)?.group !== "done").length;
  return !isNow.value || !active.value.length || (!list.length && absenceOn(off.value, today.value)) ? "" : left ? `${left} in programma` : list.length ? "fatto" : "nessuna";
});

/** Il feedback di questa settimana, se c'e' (ADR 0093). */
const reviews = useReviewsStore();
const review = computed(() => (reviews.athleteId === athletes.currentId ? reviews.current.find((r) => r.period_start === from.value && r.status !== "skipped") : undefined) ?? null);

// ---------- Seduta aperta: quella dell'indirizzo, o la prossima da fare ----------
const chosen = computed(() => listed.value.find((w) => w.id === props.selected) ?? null);
const shown = computed(() => chosen.value ?? listed.value.find((w) => w.id === held.value) ?? listed.value.find((w) => askedOn.value.has(w.id)) ?? listed.value.find((w) => w.planned_date >= today.value && !w.completed_at && isActiveStatus(w.status)) ?? listed.value.at(-1) ?? null);
watch(from, () => { held.value = null; }, { flush: "sync" });
watch(() => shown.value?.id ?? null, (id) => { held.value = id; }, { immediate: true });
const near = (step: number) => (shown.value ? listed.value[listed.value.indexOf(shown.value) + step]?.id ?? null : null);

/** Frecce della tastiera: seduta prima e dopo, fuori dai campi e senza finestre aperte. */
function onKey(e: KeyboardEvent) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!step || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if ((e.target as HTMLElement).closest?.("input, select, textarea, [popover]") || document.querySelector('[aria-modal="true"]')) return;
  const id = near(step);
  if (id) emit("open", id);
}
onMounted(() => window.addEventListener("keydown", onKey));
onBeforeUnmount(() => window.removeEventListener("keydown", onKey));

// ---------- Pulsante ----------
const hasKey = computed(() => !!profile.value?.integrations?.intervals_icu_api_key?.trim());
/** Una soglia che manca si sa gia' da qui: le sue sedute non partono, e il pulsante non le promette. Senza chiave si approva e basta. */
const planned = computed(() => pendingReview(store.workouts, store.syncRows, from.value, to.value, today.value, undefined,
  hasKey.value ? { missing: missingThresholdSports(profile.value), missingHr: missingHrSports(profile.value) } : undefined));
const pending = computed(() => planned.value.rows);
/** Assenze e gare non ancora sul calendario, o ancora da togliere. */
const waiting = computed(() => absences.absences.filter((a) => a.athlete_id === athletes.currentId && absenceToSend(a, today.value) && (a.pending_delete || (a.start_date <= to.value && a.end_date >= from.value))).length
  + races.tasksOf(athletes.currentId, today.value).filter((t) => dueIn(t, from.value, to.value)).length);
/** Senza chiave non si invia nulla: le bozze si approvano e basta. */
const toApprove = computed(() => pending.value.filter((r) => r.approve).map((r) => r.workoutId));
const label = computed(() => {
  if (hasKey.value) {
    const open = toDecide(store.workouts, store.syncRows, from.value, to.value, today.value).length;
    const stopped = planned.value.holds.filter((h) => h.reason === "blocked").length;
    return sendLabel(pending.value, waiting.value) ?? (open ? `${open} da decidere` : stopped ? (stopped === 1 ? "1 seduta ferma" : `${stopped} sedute ferme`) : null);
  }
  const drafts = toApprove.value.length;
  return drafts ? (drafts === 1 ? "Approva la seduta" : `Approva ${drafts} sedute`) : null;
});
useShellAction(computed(() => !!label.value));
</script>

<template>
  <section class="nx-week" :class="{ chosen }">
    <Teleport v-if="label" defer to="#shell-actions"><button type="button" class="nx-button solid" @click="hasKey ? emit('send') : emit('approve', toApprove)">{{ label }}</button></Teleport>
    <div class="nx-week-list">
      <div class="nx-week-top">
      <header class="nx-week-head">
        <button type="button" class="nx-arrow" aria-label="Settimana prima" @click="emit('show-week', addDaysISO(from, -7))"><ChevronLeft :size="20" aria-hidden="true" /></button>
        <h2 aria-live="polite">{{ weekSpan(from, true) }}</h2>
        <button type="button" class="nx-arrow" aria-label="Settimana dopo" @click="emit('show-week', addDaysISO(from, 7))"><ChevronRight :size="20" aria-hidden="true" /></button>
        <div class="nx-week-menu"><slot name="menu" /></div>
        <span v-if="phase" class="nx-phase">{{ phase }}<InfoTip label="La fase" :text="phaseInfo" /></span>
        <button v-if="!isNow" type="button" class="nx-link" @click="emit('show-week', weekStartISO(today))">Oggi</button>
        <RouterLink v-if="review" class="nx-link" :to="{ name: 'athlete', params: { id: review.athlete_id, tab: 'feedback' }, query: { feedback: review.id } }">Feedback</RouterLink>
      </header>
      <div class="nx-week-sum">
        <span v-if="active.length && tally.due"><b>{{ tally.done }} di {{ tally.due }} svolte</b><template v-if="tallyDetail(tally)">, {{ tallyDetail(tally) }}</template></span>
        <span v-if="active.length">{{ active.length === 1 ? "1 seduta" : `${active.length} sedute` }}, {{ hoursText(total) }}
          <PopMenu kind="info" trigger-class="nx-info" label="Come si legge la settimana">
            <template #trigger><Info :size="16" aria-hidden="true" /></template>
            <p v-if="plan && !phase">Piano: {{ plan }}.</p>
            <p v-if="shares">Intensità prevista: {{ intensityText(shares, true) }}.</p>
            <p>Il disegno è largo quanto dura la seduta e alto quanto la zona. La barra scura sotto dice i minuti svolti. In palestra ogni barra grigia è una serie.</p>
          </PopMenu>
        </span>
        <span v-if="ofToday">oggi: {{ ofToday }}</span>
        <span v-if="awayCount">{{ awayCount === 1 ? "1 giorno assente" : `${awayCount} giorni assente` }}</span>
        <slot name="reduce" />
      </div>
      </div>
      <p v-for="r in returns" :key="r.id" class="nx-note nx-return">{{ returnQuestion(r.back, today) }} <button type="button" class="nx-link" @click="emit('return', r.id)">Conferma o allunga</button></p>
      <div v-for="r in free" :key="r.id" class="nx-alert nx-answer">
        <p><b>{{ name }}: {{ lower(reportTitle(r, today)) }}</b></p>
        <p v-if="reportDetail(r)">{{ reportDetail(r) }}</p>
        <p class="nx-command-row"><button type="button" class="nx-button" @click="emit('absence', null, fromDay(r), r.id)">Segna assente</button><button type="button" class="nx-button" @click="asRead(r)">Segna come letta</button></p>
      </div>
      <slot name="note" />
      <p v-if="!listed.length && !days.some((d) => d.away)" v-show="store.workouts.length || store.plans.length" class="nx-empty">Nessuna seduta in questa settimana.</p>
      <div v-else-if="listed.length" class="nx-rows-head" aria-hidden="true"><p class="nx-hour"><i :style="{ width: `${Math.min(100, (60 / scale) * 100)}%` }"></i>1 h</p></div>
      <ol v-if="listed.length || days.some((d) => d.away)" class="nx-days-list">
        <li v-for="d in days" :key="d.date" :class="{ today: d.date === today, empty: !d.items.length && !d.away }">
          <p class="nx-day"><template v-if="d.date === today">oggi</template><template v-else>{{ dayText(d.date).split(" ")[0] }}</template><b>{{ dayText(d.date).split(" ")[1] }}</b></p>
          <div class="nx-day-items">
            <button v-if="d.away" type="button" class="nx-away" @click="emit('absence', d.away.id)">{{ d.away.max_minutes === null ? "Assente" : `Al massimo ${d.away.max_minutes} min` }}</button>
            <button v-for="w in d.items" :key="w.id" type="button" class="nx-row" :class="{ removed: !isActiveStatus(w.status) }" :aria-current="shown?.id === w.id ? 'true' : undefined" @click="emit('open', w.id)">
              <SessionShape :workout="w" :scale="scale" :pace="pace" :height="44" :done="doneOf(w)" :hollow="!isActiveStatus(w.status) || HOLLOW.has(word(w)?.text ?? '')" />
              <span class="nx-row-text">
                <span class="nx-row-title"><component :is="disciplineIcon(w.discipline)" :size="19" aria-hidden="true" /><span class="visually-hidden">{{ disciplineLabel(w.discipline) }}: </span>{{ w.title }}</span>
                <span class="nx-row-sub"><component :is="disciplineIcon(w.discipline)" class="nx-narrow" :size="17" aria-hidden="true" /><b v-if="askedOn.has(w.id)">{{ reportWord(askedOn.get(w.id)!) }}</b><b v-if="word(w)" :class="[word(w)!.tone, { 'visually-hidden': quiet(w) }]">{{ word(w)!.text }}</b><span v-if="rowWork(w, pace)">{{ rowWork(w, pace) }}</span><span v-if="w.completed_at && w.activity_rpe != null">RPE {{ w.activity_rpe }}</span></span>
              </span>
              <span class="nx-row-time">{{ hoursText(doneOf(w) ?? minutesOf(w, pace)) }}<small v-if="doneOf(w) !== null && offPlan(doneOf(w)!, minutesOf(w, pace))">di {{ hoursText(minutesOf(w, pace)) }}</small></span>
            </button>
          </div>
        </li>
      </ol>
      <p class="nx-week-foot"><button type="button" class="nx-link" @click="emit('absence', null, isNow ? today : from)">Aggiungi assenza</button></p>
    </div>
    <div v-if="shown" class="nx-week-side">
      <SessionPanel :key="shown.id" :workout-id="shown.id" :previous="near(-1)" :next="near(1)" :back="weekSpan(from, true)" @open="emit('open', $event)" @back="emit('back')" @edit="emit('edit', shown.id)" @send="emit('send', $event)" @absence="(r, date) => emit('absence', null, date, r.id)" />
    </div>
  </section>
</template>
