<script setup lang="ts">
// Una settimana del feedback settimanale (ADR 0019, ADR 0038). La bozza da approvare e quella in
// preparazione sono aperte; le settimane chiuse (approvate, non riuscite) sono una riga che si apre con
// un clic, con l'errore e la sua azione sempre visibili (audit FB-04, FB-07). Il testo della bozza vive
// nello store e si salva in automatico mentre il coach scrive.
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useReviewsStore, type ReviewRecord } from "../../stores/reviews";
import { showResultToast } from "../../composables/useToast";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { disciplineLabel, formatDate } from "../../constants";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import type { SessionOutcome } from "@shared/feedback/types.ts";
import { coachFacts, coachKpis, reviewStatusLabel, volumeSummary, weekOutcome, wellnessSummary } from "../../domain/feedbackText";
import FeedbackWeekData from "./FeedbackWeekData.vue";
import { ChevronRight, CircleCheck, CircleDashed, LoaderCircle, PencilLine, RefreshCw, TriangleAlert } from "lucide-vue-next";

const props = defineProps<{
  review: ReviewRecord;
  /** Aperta da un link (?feedback=ID). */
  focused?: boolean;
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
const open = ref(false);
watch(() => props.focused, (f) => { if (f) open.value = true; }, { immediate: true });
const showBody = computed(() => !collapsible.value || open.value);
// Riga di una settimana approvata: com'e' andata, non quando e' stata approvata; «Approvato» e' lo stato
// normale e non ha badge (ADR 0059).
const isApproved = computed(() => r.value.status === "approved");
const meta = computed(() => (isApproved.value ? weekOutcome(r.value.input) : ""));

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
/** Tabella delle sedute: minuti in forma compatta, «62 / 60 min» (svolti / previsti). */
function doneText(done: number | null | undefined, planned: number | null | undefined): string {
  if (done == null) return planned ? `— / ${planned} min` : "";
  return `${done} / ${planned ?? "—"} min`;
}
/** «lun 6 ott»: giorno abbreviato, per tenere la tabella su una riga. */
function dayText(weekday: string | undefined, date: string): string {
  return `${weekday ? `${weekday.slice(0, 3)} ` : ""}${formatDate(date, false)}`;
}
const facts = computed(() => coachFacts(r.value.input?.metrics));
const kpis = computed(() => coachKpis(r.value.input));
const volSum = computed(() => volumeSummary(r.value.input, disciplineLabel));
const wellSum = computed(() => wellnessSummary(r.value.input));
/** Voci dei «Dettagli» con qualcosa da mostrare, nell'ordine in cui compaiono. */
const details = computed(() => {
  const i = r.value.input;
  const out: ("volume" | "wellness" | "sessions" | "limits")[] = [];
  if (i && (Object.keys(i.metrics?.by_discipline ?? {}).length || Object.keys(i.metrics?.intensity ?? {}).length)) out.push("volume");
  if (i && (i.response?.wellness || i.metrics?.load_status || i.metrics?.trend?.endurance_minutes)) out.push("wellness");
  if (i?.sessions?.length) out.push("sessions");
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

async function onApprove() {
  showResultToast(await reviews.approve(r.value.id, text.value));
}
async function onRegenerate() {
  const x = r.value;
  if (x.status === "draft" && reviews.isEdited(x.id)) {
    const ok = await confirmDialog("Rigenerando, Claude riscrive il testo e perdi le tue correzioni.", { confirmLabel: "Rigenera e perdi le correzioni", cancelLabel: "Annulla" });
    if (!ok) return;
  }
  showResultToast(await reviews.regenerate(x.id));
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
      <span v-if="!isApproved" class="w-badge" :class="badge.tone">
        <component :is="badge.icon" :size="14" aria-hidden="true" />{{ badge.text }}
      </span>
      <span v-if="review.revision > 1" class="review-muted">versione {{ review.revision }}</span>
      <span v-if="meta" class="review-muted">{{ meta }}</span>
    </div>

    <!-- Errori e loro azione: visibili anche con la riga chiusa (audit FB-07). -->
    <div v-if="isFailed" class="feedback-alert">
      <p class="error-text">{{ review.error || "Valutazione non riuscita." }}</p>
      <button type="button" class="secondary" :disabled="reviews.busy !== null" @click="onRetry">
        <LoaderCircle v-if="busy" :size="16" class="spin" aria-hidden="true" />Riprova
      </button>
    </div>

    <p v-if="isPreparing" class="helper-text">
      PCoach sta preparando il feedback: questa sezione si aggiorna da sola.
      <button type="button" class="link-btn" @click="reviews.refresh()">Aggiorna ora</button>
    </p>

    <div v-if="review.status !== 'skipped' && !isPreparing" v-show="showBody" :id="`feedback-${review.id}-body`" class="feedback-body">
      <!-- Ordine (ADR 0046, 0053): una colonna; sempre visibili la sintesi con i numeri chiave e il messaggio
           per l'atleta, sotto i dettagli richiudibili, chiusi all'arrivo. -->
      <div class="feedback-cols">
        <!-- Due oggetti distinti (ADR 0045): la sintesi resta al coach, il messaggio va all'atleta. -->
        <section v-if="kpis.length || review.output?.summary" class="fw-sintesi review-card review-card-coach" :aria-labelledby="`feedback-${review.id}-coach`">
          <p :id="`feedback-${review.id}-coach`" class="review-card-title">Sintesi per te</p>
          <!-- Cifre come testo dentro la sintesi: un solo livello di card (ADR 0059). -->
          <dl v-if="kpis.length" class="figures fw-figures">
            <div v-for="k in kpis" :key="k.label">
              <dt>{{ k.label }}</dt>
              <dd>{{ k.value }}</dd>
              <dd class="figure-detail">{{ k.detail }}</dd>
            </div>
          </dl>
          <p v-if="review.output?.summary" class="review-summary">{{ review.output.summary }}</p>
        </section>

        <div v-if="isDraft || review.status === 'approved'" class="fw-message">
          <template v-if="isDraft">
            <section class="review-card review-card-athlete">
              <label class="field review-text">
                <span class="review-card-title">Messaggio per l'atleta</span>
                <textarea ref="textarea" v-model="text" rows="4" @blur="reviews.flushText(review.id)"></textarea>
              </label>
            </section>
            <div class="review-actions">
              <button type="button" class="primary" :disabled="reviews.busy !== null || !text.trim()" @click="onApprove">
                <LoaderCircle v-if="busy" :size="16" class="spin" aria-hidden="true" />Approva
              </button>
              <button type="button" class="secondary" :disabled="reviews.busy !== null" @click="onRegenerate">
                <RefreshCw :size="16" aria-hidden="true" />Rigenera
              </button>
            </div>
          </template>

          <template v-else>
            <section class="review-card review-card-athlete" :aria-labelledby="`feedback-${review.id}-athlete`">
              <p :id="`feedback-${review.id}-athlete`" class="review-card-title">Messaggio per l'atleta</p>
              <p class="feedback-note">{{ review.output_text }}</p>
            </section>
            <div class="review-actions">
              <button type="button" class="secondary" :disabled="reviews.busy !== null" @click="onRegenerate"><RefreshCw :size="16" aria-hidden="true" />Rigenera</button>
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
            <!-- Nella bozza le sedute sono aperte: servono per controllare il messaggio prima di approvarlo (ADR 0059). -->
            <details v-if="details.includes('sessions')" class="detail" :open="isDraft">
              <summary><ChevronRight :size="16" class="detail-caret" aria-hidden="true" /><span class="detail-title">Sedute della settimana</span><span class="detail-sum">{{ facts?.counts }}</span></summary>
              <div class="detail-body">
                <table class="sessions-table">
                  <thead>
                    <tr><th scope="col">Giorno</th><th scope="col">Seduta</th><th scope="col">Esito</th><th scope="col">Svolto</th><th scope="col">In zona</th></tr>
                  </thead>
                  <tbody>
                    <tr v-for="s in review.input!.sessions" :key="s.workout_id">
                      <td data-label="Giorno" class="review-session-date">{{ dayText(s.weekday, s.date) }}</td>
                      <td data-label="Seduta">{{ s.title || disciplineLabel(s.discipline) }} <span v-if="s.key_session" class="w-badge plain key-badge">chiave</span></td>
                      <td data-label="Esito" :class="{ 'review-caution': CAUTION.has(s.outcome) }">{{ OUTCOME_LABELS[s.outcome] }}</td>
                      <td data-label="Svolto" class="num" :class="{ 'review-muted': s.done_minutes == null }">{{ doneText(s.done_minutes, s.planned_minutes) }}</td>
                      <td data-label="In zona" class="num"><template v-if="s.quality && s.quality.done_min != null">{{ s.quality.done_min }} / {{ s.quality.planned_min }} min Z{{ s.quality.from_zone }}+</template><span v-else class="review-muted">—</span></td>
                    </tr>
                  </tbody>
                </table>
              </div>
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
