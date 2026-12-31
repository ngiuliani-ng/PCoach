<script setup lang="ts">
// Una settimana del feedback settimanale (ADR 0019, ADR 0038), in tre blocchi: le sedute, la settimana che
// inizia, il messaggio (ADR 0083). La bozza da approvare e quella in
// preparazione sono aperte; le settimane chiuse (approvate, non riuscite) sono una riga che si apre con
// un clic, con l'errore e la sua azione sempre visibili (audit FB-04, FB-07). Il testo della bozza vive
// nello store e si salva in automatico mentre il coach scrive.
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useReviewsStore, type ReviewRecord } from "../../stores/reviews";
import { showResultToast, showToast } from "../../composables/useToast";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { disciplineLabel, formatDate, todayISO } from "../../constants";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import type { ActivityClass, ActivityResult, SessionOutcome, SessionResult } from "@shared/feedback/types.ts";
import { coachKpis, minutesByDiscipline, reviewStatusLabel, verdictOf, volumeSummary, weekHeadline, weekOutcome, wellnessSummary } from "../../domain/feedbackText";
import { reducedNote, withNote, withoutNote } from "../../domain/reduceWeek";
import { weekMetaOf } from "@shared/workouts/planWeek.ts";
import { useWorkoutsStore } from "../../stores/workouts";
import { copyToClipboardFallback } from "../../services/claude";
import { claudeErrorText, keptReason } from "../../domain/claudeErrors";
import FeedbackWeekData from "./FeedbackWeekData.vue";
import NextWeek from "./NextWeek.vue";
import AddRpe from "./AddRpe.vue";
import LoadError from "../ui/LoadError.vue";
import { lacksRpe } from "../../domain/workoutState";
import { useAthletesStore } from "../../stores/athletes";
import { ChevronRight, CircleCheck, CircleDashed, Copy, LoaderCircle, PencilLine, RefreshCw, TriangleAlert } from "lucide-vue-next";

const props = defineProps<{
  review: ReviewRecord;
  /** Aperta da un link (?feedback=ID). */
  focused?: boolean;
  /** Cambia quando la stessa settimana viene chiesta di nuovo. */
  again?: number;
  /** La settimana piu' recente: arriva aperta, con la settimana che inizia. */
  latest?: boolean;
}>();
const reviews = useReviewsStore();
const r = computed(() => props.review);

type Tone = "warn" | "err" | "neutral" | "plain";
const badge = computed((): { text: string; tone: Tone; icon: unknown } => {
  const x = r.value;
  const text = reviewStatusLabel(x);
  if (x.status === "draft") return { text, tone: "warn", icon: PencilLine };
  if (x.status === "approved") return { text, tone: "neutral", icon: CircleCheck };
  if (x.status === "pending" || x.status === "analyzed") return { text, tone: "plain", icon: LoaderCircle };
  if (x.status === "skipped") return { text, tone: "plain", icon: CircleDashed };
  return { text, tone: "err", icon: TriangleAlert };
});

const weekLabel = (start: string) => `${formatDate(start, false)} – ${formatDate(addDaysISO(start, 6))}`;
const isDraft = computed(() => r.value.status === "draft");
const isPreparing = computed(() => r.value.status === "pending" || r.value.status === "analyzed");
const isFailed = computed(() => r.value.status === "analysis_failed" || r.value.status === "generation_failed");
/** Settimana chiusa: una riga che si apre con un clic. Una settimana senza sedute non ha altro da mostrare. */
const collapsible = computed(() => r.value.status === "approved" || isFailed.value);
const open = ref(!!props.latest);
watch(() => [props.focused, props.again], ([f]) => { if (f) open.value = true; }, { immediate: true });
const showBody = computed(() => !collapsible.value || open.value);
// Intestazione a colonne fisse (ADR 0059, 0062): settimana, aderenza, svolte, poi stato e versione. Ogni
// settimana ha le stesse colonne, vuote se manca il dato, cosi' le cifre restano incolonnate fra le righe.
// «Approvato» e' lo stato normale e non ha badge.
const isApproved = computed(() => r.value.status === "approved");
const outcome = computed(() => (r.value.status === "skipped" || isPreparing.value ? null : weekOutcome(r.value.input)));

const OUTCOME_LABELS: Record<SessionOutcome, string> = {
  completed: "Svolta",
  over: "Svolta, più lunga del previsto",
  partial: "Svolta in parte",
  short: "Molto più breve del previsto",
  moved: "Probabilmente spostata",
  substituted: "Al suo posto un'altra disciplina",
  not_recorded: "Nessuna attività registrata",
  data_unavailable: "Dato non disponibile",
  pending: "In programma",
  ambiguous: "Non attribuibile con certezza"
};
const CAUTION = new Set<SessionOutcome>(["not_recorded", "data_unavailable", "ambiguous", "substituted", "short"]);
/** «Com'è andata»: il giudizio rispetto allo scopo; se l'esito non è «svolta», quello viene prima e basta. */
function resultOf(s: SessionResult): { text: string; caution: boolean } {
  const v = verdictOf(s, r.value.input!);
  if (!v) return { text: OUTCOME_LABELS[s.outcome], caution: CAUTION.has(s.outcome) };
  return { text: s.outcome === "over" && v.kind !== "harder" ? `${v.text}; più lunga del previsto` : v.text, caution: v.kind === "harder" || v.kind === "low" || v.kind === "too_much" };
}
/** Tabella delle sedute: minuti in forma compatta, «62 / 60 min» (svolti / previsti). */
function doneText(done: number | null | undefined, planned: number | null | undefined): string {
  if (done == null) return planned ? `— / ${planned} min` : "";
  return `${done} / ${planned ?? "—"} min`;
}
/** «lun 6 ott»: giorno abbreviato, per tenere la tabella su una riga. */
function dayText(weekday: string | undefined, date: string): string {
  return `${weekday ? `${weekday.slice(0, 3)} ` : ""}${formatDate(date, false)}`;
}
// Tabella delle sedute: le sedute del piano e, in chiaro, le attivita' svolte fuori dal piano (ADR 0062),
// in ordine di giorno. Le attivita' abbinate a una seduta stanno gia' nella sua riga.
const EXTRA_LABELS: Partial<Record<ActivityClass, string>> = { extra: "Extra", out_of_plan: "Fuori dal piano", other: "Extra" };
type TableRow =
  | { kind: "session"; key: string; date: string; s: SessionResult }
  | { kind: "extra"; key: string; date: string; a: ActivityResult };
const tableRows = computed<TableRow[]>(() => {
  const i = r.value.input;
  const rows: TableRow[] = (i?.sessions ?? []).map((s) => ({ kind: "session" as const, key: s.workout_id, date: s.date, s }));
  for (const a of (i?.activities ?? []) as ActivityResult[]) {
    if (EXTRA_LABELS[a.classification]) rows.push({ kind: "extra", key: a.activity_id, date: a.date, a });
  }
  return rows.sort((x, y) => x.date.localeCompare(y.date));
});
const headline = computed(() => weekHeadline(r.value.input));
const minutes = computed(() => minutesByDiscipline(r.value.input, disciplineLabel));
const kpis = computed(() => coachKpis(r.value.input));
const volSum = computed(() => volumeSummary(r.value.input, disciplineLabel));
const wellSum = computed(() => wellnessSummary(r.value.input));
/** Voci dei «Dettagli» con qualcosa da mostrare, nell'ordine in cui compaiono. */
const details = computed(() => {
  const i = r.value.input;
  const out: ("volume" | "wellness" | "limits")[] = [];
  if (i && (Object.keys(i.metrics?.by_discipline ?? {}).length || Object.keys(i.metrics?.intensity ?? {}).length)) out.push("volume");
  if (i && (i.response?.wellness || i.metrics?.load_status || i.metrics?.trend?.endurance_minutes)) out.push("wellness");
  if (limitations.value.length) out.push("limits");
  return out;
});
const limitations = computed(() => (r.value.output?.limitations?.length ? r.value.output.limitations : r.value.input?.limitations ?? []));

// ---------- Bozza: testo salvato in automatico (ADR 0038) ----------
const text = computed({
  get: () => reviews.texts[r.value.id] ?? r.value.coach_text ?? r.value.output_text ?? "",
  set: (value: string) => reviews.editText(r.value.id, value)
});
// Il campo cresce con il testo: niente scorrimento dentro il riquadro (audit FB-05).
const textarea = ref<HTMLTextAreaElement | null>(null);
function autosize() {
  const el = textarea.value;
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
}
// Una larghezza diversa (finestra, telefono ruotato) cambia gli a capo: si ricalcola l'altezza.
let lastWidth = 0;
const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(([entry]) => {
  // Al fotogramma dopo: cambiare l'altezza puo' cambiare la larghezza (barra di scorrimento, colonne
  // della tab Feedback) e rianimare l'osservatore nello stesso fotogramma («ResizeObserver loop»).
  if (entry.contentRect.width !== lastWidth) { lastWidth = entry.contentRect.width; requestAnimationFrame(autosize); }
});
// Il campo compare anche dopo il montaggio (una bozza appena preparata).
watch(textarea, (el, old) => {
  if (old) observer?.unobserve(old);
  if (el) { observer?.observe(el); autosize(); }
}, { flush: "post" });
onBeforeUnmount(() => observer?.disconnect());
watch(text, () => void nextTick(autosize));

const busy = computed(() => reviews.busy === r.value.id);
/** Con un'azione in corso, o se l'ultima rilettura e' fallita, la bozza a schermo puo' essere gia' sostituita. */
const blocked = computed(() => reviews.busy !== null || !!reviews.loadError);
/** Azione in corso: la rotella sta sul pulsante premuto (ADR 0088). */
const action = ref<"approve" | "regenerate" | null>(null);
async function during<T>(name: "approve" | "regenerate", run: () => Promise<T>): Promise<T> {
  action.value = name;
  try { return await run(); } finally { action.value = null; }
}

// ---------- Settimana ridotta (ADR 0083) ----------
const workouts = useWorkoutsStore();
const nextStart = computed(() => addDaysISO(r.value.period_start, 7));
/** La settimana dopo, finché non è finita: solo nel feedback più recente. */
const showNext = computed(() => props.latest && todayISO() <= addDaysISO(nextStart.value, 6));
const reduced = computed(() => (showNext.value ? weekMetaOf(workouts.plans, nextStart.value)?.reduced ?? null : null));
/** Frase per l'atleta da consegnare a parte, se il messaggio era già approvato senza. */
const noteAlone = computed(() => {
  if (!reduced.value || isDraft.value) return null;
  const note = reducedNote(reduced.value.kept_quality);
  return r.value.output_text?.includes(note) ? null : note;
});
function addNote(id: string, keptQuality: boolean) {
  const row = reviews.reviews.find((x) => x.id === id);
  if (row?.status !== "draft") return;
  reviews.editText(id, withNote(reviews.texts[id] ?? row.coach_text ?? row.output_text ?? "", keptQuality));
  void reviews.flushText(id);
}
async function copyNote() {
  if (await copyToClipboardFallback(noteAlone.value ?? "")) showToast("Frase copiata negli appunti.");
  else showToast("Copia non riuscita: seleziona il testo e copialo a mano.", "error");
}

// ---------- RPE che manca (ADR 0086) ----------
// Il giudizio e' quello del momento della valutazione: con l'RPE arrivato dopo, si aggiorna rigenerando.
const athletes = useAthletesStore();
const hasIcuKey = computed(() => !!athletes.athletes[r.value.athlete_id]?.integrations?.intervals_icu_api_key?.trim());
const regenerateEl = ref<HTMLButtonElement | null>(null);
const noRpe = (s: SessionResult) => verdictOf(s, r.value.input!)?.kind === "no_rpe";
const canAddRpe = (s: SessionResult) => hasIcuKey.value && noRpe(s) && lacksRpe(workouts.byId(s.workout_id));
const rpeSince = (s: SessionResult) => (noRpe(s) ? workouts.byId(s.workout_id)?.activity_rpe ?? null : null);
const lateRpe = computed(() => (r.value.input?.sessions ?? []).filter((s) => rpeSince(s) !== null).length);
// Sedute senza attivita' al momento della valutazione che ora ne hanno una: arrivata dopo, o registrata dal coach.
// Una seduta segnata a mano senza attivita' su Intervals.icu non conta: rigenerare non la cambierebbe (ADR 0088).
const doneSince = (s: SessionResult) => {
  if (s.outcome !== "not_recorded" || !(isDraft.value || props.latest)) return false;
  const w = workouts.byId(s.workout_id);
  if (!w?.completed_at || !w.completed_activity_id) return false;
  // Il server legge solo le attivita' della settimana: un lungo di domenica fatto lunedi' resterebbe senza attivita'.
  // `completed_at` di un'attivita' riconosciuta e' il suo inizio, in UTC: conta il giorno locale.
  const at = new Date(w.completed_at);
  const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
  return w.completion_source !== "intervals" || (day >= r.value.period_start && day <= r.value.period_end);
};
const lateDone = computed(() => (r.value.input?.sessions ?? []).filter(doneSince).length);
/** Al prossimo RPE che manca, oppure a «Rigenera» quando sono tutti a posto. */
function afterRpe() {
  const next = document.querySelector<HTMLElement>(`#feedback-${r.value.id} .sessions-table .link-btn`);
  (next ?? regenerateEl.value)?.focus({ preventScroll: true });
}

async function onApprove() {
  showResultToast(await during("approve", () => reviews.approve(r.value.id, text.value)));
}
async function onRegenerate() {
  const x = r.value;
  // La frase della settimana ridotta la rimette PCoach: da sola non è una correzione da perdere.
  const edited = reviews.isEdited(x.id) && withoutNote(text.value) !== withoutNote(x.output_text ?? "");
  if (x.status === "draft" && edited) {
    const ok = await confirmDialog("Rigenerando, Claude riscrive il testo e perdi le tue correzioni.", { confirmLabel: "Rigenera e perdi le correzioni", cancelLabel: "Annulla" });
    if (!ok) return;
  }
  // Il messaggio approvato e' quello definitivo per l'atleta: rigenerarlo lo sostituisce (ADR 0019, 0088).
  if (x.status === "approved" && !(await confirmDialog(
    "Claude scrive un messaggio nuovo al posto di quello approvato, che qui non si vede più. Se ti serve, copialo prima.",
    { confirmLabel: "Sostituisci il messaggio", cancelLabel: "Tieni il messaggio" }
  ))) return;
  const kept = reduced.value?.kept_quality;
  const res = await during("regenerate", () => reviews.regenerate(x.id));
  const next = reviews.current.find((y) => y.athlete_id === x.athlete_id && y.period_start === x.period_start); // nel frattempo puo' essere aperto un altro atleta
  if (res.ok && kept !== undefined && next) addNote(next.id, kept);
  showResultToast(res);
}
async function onRetry() {
  showResultToast(await reviews.retry(r.value.id));
}
</script>

<template>
  <li :id="`feedback-${review.id}`" class="feedback-item" :class="{ closed: collapsible && !open }">
    <div class="feedback-head">
      <button v-if="collapsible" type="button" class="feedback-toggle" :aria-expanded="open" :aria-controls="`feedback-${review.id}-body`" @click="open = !open">
        <ChevronRight :size="16" class="section-caret" aria-hidden="true" />
        <time :datetime="review.period_start">{{ weekLabel(review.period_start) }}</time>
      </button>
      <time v-else :datetime="review.period_start">{{ weekLabel(review.period_start) }}</time>
      <span class="fh-adherence">{{ outcome?.adherence }}</span>
      <span class="fh-done">{{ outcome?.done }}</span>
      <span class="fh-tail">
        <span v-if="!isApproved" class="w-badge" :class="badge.tone">
          <component :is="badge.icon" :size="14" aria-hidden="true" />{{ badge.text }}
        </span>
        <span v-if="review.revision > 1" class="review-muted">versione {{ review.revision }}</span>
      </span>
    </div>

    <!-- Errori e loro azione: visibili anche con la riga chiusa (audit FB-07). -->
    <div v-if="isFailed" class="feedback-alert">
      <p class="error-text">{{ review.error ? claudeErrorText(review.error) : "Valutazione non riuscita." }}</p>
      <button type="button" class="secondary" :disabled="reviews.busy !== null" @click="onRetry">
        <LoaderCircle v-if="busy" :size="16" class="spin" aria-hidden="true" />Riprova
      </button>
    </div>

    <p v-if="isPreparing" class="helper-text">
      PCoach sta preparando il feedback: questa sezione si aggiorna da sola.
      <button type="button" class="link-btn" @click="reviews.refresh()">Aggiorna ora</button>
    </p>

    <div v-if="review.status !== 'skipped' && !isPreparing" v-show="showBody" :id="`feedback-${review.id}-body`" class="feedback-body">
      <!-- Tre blocchi in una colonna (ADR 0083): le sedute, la settimana che inizia, il messaggio. Sotto, i dettagli chiusi. -->
      <div class="feedback-cols">
        <section v-if="kpis.length" class="fw-sintesi review-card review-card-coach" :aria-labelledby="`feedback-${review.id}-coach`">
          <h3 :id="`feedback-${review.id}-coach`" class="fw-headline">{{ headline || "Le sedute" }}</h3>
          <dl class="figures fw-figures">
            <div v-for="k in kpis" :key="k.label">
              <dt>{{ k.label }}</dt>
              <dd>{{ k.value }}</dd>
              <dd class="figure-detail">{{ k.detail }}</dd>
            </div>
          </dl>
          <dl v-if="minutes.length" class="fw-minutes">
            <div v-for="m in minutes" :key="m.label"><dt>{{ m.label }}</dt><dd>{{ m.text }}</dd></div>
          </dl>
          <table v-if="tableRows.length" class="sessions-table">
            <caption class="visually-hidden">Sedute della settimana</caption>
            <thead>
              <tr><th scope="col">Giorno</th><th scope="col">Seduta</th><th scope="col">Svolto</th><th scope="col">Com'è andata</th></tr>
            </thead>
            <tbody>
              <template v-for="row in tableRows" :key="row.key">
                <tr v-if="row.kind === 'session'">
                  <td data-label="Giorno" class="review-session-date">{{ dayText(row.s.weekday, row.s.date) }}</td>
                  <td data-label="Seduta">{{ row.s.title || disciplineLabel(row.s.discipline) }}</td>
                  <td data-label="Svolto" class="num" :class="{ 'review-muted': row.s.done_minutes == null }">{{ doneText(row.s.done_minutes, row.s.planned_minutes) }}</td>
                  <td data-label="Com'è andata" :class="{ 'review-caution': resultOf(row.s).caution && !doneSince(row.s) }">
                    <template v-if="doneSince(row.s)">Svolta, da valutare</template>
                    <template v-else-if="rpeSince(row.s) !== null">RPE {{ rpeSince(row.s) }}, da valutare</template>
                    <template v-else>{{ resultOf(row.s).text }}</template>
                    <template v-if="canAddRpe(row.s)">. <AddRpe :workout-id="row.s.workout_id" :title="row.s.title || disciplineLabel(row.s.discipline)" :after="afterRpe" /></template>
                  </td>
                </tr>
                <tr v-else class="extra-row">
                  <td data-label="Giorno" class="review-session-date">{{ dayText(row.a.weekday, row.a.date) }}</td>
                  <td data-label="Seduta">{{ row.a.discipline === "other" ? "Altra attività" : disciplineLabel(row.a.discipline) }}</td>
                  <td data-label="Svolto" class="num">{{ row.a.minutes }} min</td>
                  <td data-label="Com'è andata">{{ EXTRA_LABELS[row.a.classification] }}</td>
                </tr>
              </template>
            </tbody>
          </table>
        </section>

        <NextWeek v-if="showNext && review.input" :review="review" @reduced="addNote(review.id, $event)" />

        <div v-if="isDraft || review.status === 'approved'" class="fw-message">
          <!-- Accanto ai pulsanti che blocca, non in cima alla pagina. -->
          <LoadError v-if="latest && reviews.loadError" :text="reviews.loadError" @retry="reviews.refresh()" />
          <!-- Il messaggio di prima e' tornato (ADR 0089): si dice perche' non e' quello nuovo, finche' la settimana e' la piu' recente. -->
          <p v-if="latest && review.error && !busy" class="attention fw-rpe" role="note">L'ultimo «Rigenera» non è riuscito, questo è il messaggio di prima. {{ keptReason(review.error) }}</p>
          <p v-if="lateRpe" class="attention fw-rpe" role="note">{{ lateRpe === 1 ? "Ora c'è l'RPE di una seduta che non lo aveva" : `Ora c'è l'RPE di ${lateRpe} sedute che non lo avevano` }}: premi «Rigenera» per avere il giudizio.</p>
          <p v-if="lateDone" class="attention fw-rpe" role="note">{{ lateDone === 1 ? "Ora risulta svolta una seduta che mancava" : `Ora risultano svolte ${lateDone} sedute che mancavano` }}: premi «Rigenera» per aggiornare il feedback.</p>
          <template v-if="isDraft">
            <section class="review-card review-card-athlete">
              <label class="field review-text">
                <span class="review-card-title">Messaggio per l'atleta</span>
                <textarea ref="textarea" v-model="text" rows="4" :readonly="busy || !!reviews.loadError" @blur="reviews.flushText(review.id)"></textarea>
              </label>
            </section>
            <div class="review-actions">
              <button type="button" class="primary" :disabled="blocked || !text.trim()" @click="onApprove">
                <LoaderCircle v-if="busy && action === 'approve'" :size="16" class="spin" aria-hidden="true" />Approva
              </button>
              <button ref="regenerateEl" type="button" class="secondary" :disabled="blocked" @click="onRegenerate">
                <RefreshCw :size="16" :class="{ spin: busy && action === 'regenerate' }" aria-hidden="true" />Rigenera
              </button>
            </div>
            <p v-if="busy && action === 'regenerate'" class="helper-text" role="status">Claude riscrive il messaggio: fino alla fine non si può modificare.</p>
          </template>

          <template v-else>
            <section class="review-card review-card-athlete" :aria-labelledby="`feedback-${review.id}-athlete`">
              <p :id="`feedback-${review.id}-athlete`" class="review-card-title">Messaggio per l'atleta</p>
              <p class="feedback-note">{{ review.output_text }}</p>
            </section>
            <div class="review-actions">
              <button ref="regenerateEl" type="button" class="secondary" :disabled="blocked" @click="onRegenerate"><RefreshCw :size="16" :class="{ spin: busy && action === 'regenerate' }" aria-hidden="true" />Rigenera</button>
            </div>
            <div v-if="noteAlone" class="attention fw-note" role="note">
              <span>Il messaggio era già approvato: manda anche questa frase. «{{ noteAlone }}»</span>
              <button type="button" class="secondary" @click="copyNote"><Copy :size="16" aria-hidden="true" />Copia</button>
            </div>
          </template>
        </div>

        <div v-if="details.length" class="fw-details">
          <div class="detail-group">
            <details v-if="details.includes('volume')" class="detail">
              <summary><ChevronRight :size="16" class="detail-caret" aria-hidden="true" /><span class="detail-title">Volume e intensità</span><span class="detail-sum">{{ volSum }}</span></summary>
              <div class="detail-body"><FeedbackWeekData :input="review.input!" part="volume" /></div>
            </details>
            <details v-if="details.includes('wellness')" class="detail">
              <summary><ChevronRight :size="16" class="detail-caret" aria-hidden="true" /><span class="detail-title">Benessere e carico</span><span class="detail-sum">{{ wellSum }}</span></summary>
              <div class="detail-body"><FeedbackWeekData :input="review.input!" part="wellness" /></div>
            </details>
            <details v-if="details.includes('limits')" class="detail review-limits">
              <summary><ChevronRight :size="16" class="detail-caret" aria-hidden="true" /><span class="detail-title">Limiti dei dati</span><span class="detail-sum">{{ limitations.length === 1 ? "1 limite" : `${limitations.length} limiti` }}</span></summary>
              <div class="detail-body"><ul><li v-for="l in limitations" :key="l">{{ l }}</li></ul></div>
            </details>
          </div>
        </div>
      </div>
    </div>
  </li>
</template>
