<script setup lang="ts">
// Il messaggio per l'atleta (ADR 0093): un campo sempre modificabile, che si salva da solo. Il pulsante della testata
// approva e copia insieme; un messaggio approvato si corregge, e torna «da ricopiare» finche' non si approva di nuovo. Chi
// entra in PCoach lo legge li' (ADR 0102): approvare basta, e copiare resta a parte.
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { Check, Copy, Info, LoaderCircle, TriangleAlert } from "../ui/icons";
import { AWAY } from "@shared/feedback/types.ts";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import { fromTo } from "../../constants";
import { claudeErrorText, keptReason } from "../../domain/claudeErrors";
import { reducedNote, saysReduced, withNote, withoutNote, type weekAhead } from "../../domain/reduceWeek";
import { approvedBefore, messageState, messageText, notSent, previousText } from "../../domain/reviewMessage";
import type { SessionNow } from "../../domain/weekResult";
import { copyToClipboardFallback } from "../../services/claude";
import { useAccessStore } from "../../stores/access";
import { useAthletesStore } from "../../stores/athletes";
import { useReviewsStore, type ReviewRecord } from "../../stores/reviews";
import { useTodoStore } from "../../stores/todo";
import { useWorkoutsStore } from "../../stores/workouts";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { useConnectionStatus } from "../../composables/useConnectionStatus";
import { useQueryLayer } from "../../composables/useQueryLayer";
import { useSavedProfile } from "../../composables/useSavedProfile";
import { useShellAction } from "../../composables/useShellAction";
import { showResultToast, showToast } from "../../composables/useToast";
import { useToday } from "../../composables/useToday";
import LoadError from "../ui/LoadError.vue";
import PopMenu from "../ui/PopMenu.vue";
import PartGuide from "./PartGuide.vue";
import ReduceWeek from "./ReduceWeek.vue";
import RewriteDialog from "./RewriteDialog.vue";

const props = defineProps<{
  review: ReviewRecord;
  /** La settimana piu' recente con un feedback. */
  latest: boolean;
  /** Sedute con un esito diverso da quando il messaggio e' stato scritto. */
  changed: SessionNow[];
  /** La settimana che inizia, finche' non e' finita. */
  next: ReturnType<typeof weekAhead> | null;
  /** Meno di meta' delle sedute svolte: ridurre non basta, forse va rifatto il piano. */
  mostlyMissed: boolean;
}>();
const reviews = useReviewsStore();
const athletes = useAthletesStore();
const workouts = useWorkoutsStore();
const todo = useTodoStore();
const router = useRouter();
const today = useToday();
const { status: network } = useConnectionStatus();
const r = computed(() => props.review);
const athlete = computed(() => athletes.athletes[r.value.athlete_id]);
const name = computed(() => athlete.value?.identity?.nome?.trim() || "L'atleta");

/** L'atleta entra in PCoach e ha accettato: il messaggio approvato lo trova li'. */
const readsHere = computed(() => useAccessStore().stateOf(r.value.athlete_id) === "open");

const isDraft = computed(() => r.value.status === "draft");
const isPreparing = computed(() => r.value.status === "pending" || r.value.status === "analyzed");
const isFailed = computed(() => r.value.status === "analysis_failed" || r.value.status === "generation_failed");
const hasText = computed(() => isDraft.value || r.value.status === "approved");

// ---------- Testo ----------
const text = computed({ get: () => reviews.texts[r.value.id] ?? messageText(r.value), set: (v: string) => reviews.editText(r.value.id, v) });
const state = computed(() => messageState(r.value, text.value));
const old = computed(() => notSent(reviews.reviews, r.value));
const sent = computed(() => approvedBefore(reviews.reviews, r.value));
const field = ref<HTMLTextAreaElement | null>(null);
/** Il campo cresce con il testo: dove il browser non lo fa da solo, si misura. */
function autosize() {
  const el = field.value;
  if (!el || CSS.supports("field-sizing", "content")) return;
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
}
let width = 0;
const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(([e]) => {
  if (e.contentRect.width !== width) { width = e.contentRect.width; requestAnimationFrame(autosize); }
});
watch(field, (el, was) => { if (was) observer?.unobserve(was); if (el) { observer?.observe(el); autosize(); } }, { flush: "post" });
watch(text, () => void nextTick(autosize));
onBeforeUnmount(() => observer?.disconnect());

const busy = computed(() => reviews.busy === r.value.id);
const blocked = computed(() => reviews.busy !== null || !!reviews.loadError);
const doing = ref<"approve" | "rewrite" | "retry" | null>(null);
async function during<T>(what: NonNullable<typeof doing.value>, job: () => Promise<T>): Promise<T> {
  doing.value = what;
  try { return await job(); } finally { doing.value = null; }
}

// ---------- Approva e copia ----------
const notCopied = ref(false);
async function told(ok: boolean, message: string) {
  notCopied.value = !ok;
  if (ok) return showToast(message);
  await nextTick();
  field.value?.focus({ preventScroll: true });
  field.value?.select();
}
async function approve() {
  const again = state.value === "again";
  if (readsHere.value) {
    const res = await during("approve", () => reviews.approve(r.value.id, text.value));
    return showResultToast(res.ok ? { ok: true, message: again ? "Corretto." : "Approvato." } : res);
  }
  // La copia parte nel tocco, prima di aspettare il server: dopo, il browser del telefono la rifiuta.
  const value = text.value;
  const copying = copyToClipboardFallback(value);
  const res = await during("approve", () => reviews.approve(r.value.id, value));
  if (!res.ok) return showResultToast(res);
  await told(await copying, again ? "Salvato e copiato." : "Approvato e copiato.");
}
const copy = async () => told(await copyToClipboardFallback(text.value), "Copiato.");

// ---------- Rigenera, riprova, riprendi ----------
const asking = ref(false);
/** Che cosa correggere: resta scritto finche' «Rigenera» non riesce. */
const note = ref("");
const sameWeek = () => reviews.current.find((x) => x.athlete_id === r.value.athlete_id && x.period_start === r.value.period_start);
async function rewrite() {
  asking.value = false;
  notCopied.value = false;
  const kept = reduced.value?.kept_quality;
  const res = await during("rewrite", () => reviews.regenerate(r.value.id, note.value));
  if (res.ok) note.value = "";
  const now = sameWeek();
  if (res.ok && kept !== undefined && now) addNote(kept, now);
  showResultToast(res.ok && now?.status === "draft" ? { ok: true, message: "Messaggio riscritto." } : res);
}
/** «Nessuna seduta da valutare» e un feedback non riuscito si rifanno da qui. */
const checkAgain = async () => showResultToast(await during("retry", () => reviews.regenerate(r.value.id)));
const retry = async () => showResultToast(await during("retry", () => reviews.retry(r.value.id)));

/** Il testo di prima di «Rigenera», o di nuovo quello appena scritto. */
const before = computed(() => (isDraft.value ? previousText(reviews.reviews, r.value) : null));
const usesBefore = computed(() => before.value !== null && text.value.trim() === before.value);
async function swap() {
  const mine = !usesBefore.value && text.value.trim() !== (r.value.output_text ?? "").trim();
  if (mine && !(await confirmDialog("Le correzioni fatte a questo testo si perdono.", { confirmLabel: "Riprendi quello di prima", cancelLabel: "Annulla" }))) return;
  text.value = usesBefore.value ? r.value.output_text ?? "" : before.value!;
  void reviews.flushText(r.value.id);
}

async function refreshNow() {
  if (network.value === "offline") return showToast("Senza rete: non si aggiorna.", "error");
  if (!(await reviews.refresh())) return showToast("Non si aggiorna: controlla la connessione.", "error");
  if (isPreparing.value) showToast("Non è ancora pronto.");
}

// ---------- La settimana che inizia ----------
const layer = useQueryLayer("dialogo");
const reduced = computed(() => props.next?.meta?.reduced ?? null);
/** Ridotta, ma il messaggio non lo dice: anche se e' gia' approvato. */
const unsaid = computed(() => hasText.value && !!reduced.value && !text.value.includes(reducedNote(reduced.value.kept_quality)));
/** Il messaggio dice che e' ridotta, ma e' tornata com'era: approvato, l'atleta l'ha gia' letto e va detto a parte. */
const outdated = computed(() => hasText.value && !!props.next && !reduced.value && saysReduced(text.value));
function dropNote() {
  reviews.editText(r.value.id, withoutNote(text.value));
  void reviews.flushText(r.value.id);
}
function addNote(keptQuality: boolean, row = r.value) {
  if (row.status !== "draft" && row.status !== "approved") return;
  reviews.editText(row.id, withNote(reviews.texts[row.id] ?? messageText(row), keptQuality));
  void reviews.flushText(row.id);
}
/** «Riduci» resta aperta finche' non la chiude il coach, anche se intanto un feedback nuovo toglie la settimana che inizia. */
const reducing = defineModel<boolean>("reducing", { required: true });
watch([() => layer.value.value === "riduci", () => !!props.next], ([open, has]) => { reducing.value = open && (has || reducing.value); }, { immediate: true });
const LIGHT: Record<string, string> = { scarico: "di scarico", tapering: "di tapering", gara: "di gara", pausa: "di pausa" };
const lightText = computed(() => {
  const meta = props.next?.meta;
  if (props.next?.state === "reduced") return `La settimana che inizia è già ridotta: l'hai fatto ${fromTo(meta!.reduced!.on, "il")}${meta!.reduced!.kept_quality ? ", tenendo la qualità" : ""}.`;
  return props.next?.state === "light" ? `La settimana che inizia è già ${LIGHT[meta?.phase ?? ""] ?? (meta?.is_deload ? "di scarico" : "di recupero")}.` : "";
});
const askToSave = useSavedProfile();
async function replan() {
  if (!(await askToSave())) return;
  // Da oggi, o da domani se oggi una seduta e' gia' fatta: quella non si tocca.
  const doneToday = workouts.workouts.some((w) => w.planned_date === today.value && !!w.completed_at);
  const start = props.next!.from > today.value ? props.next!.from : doneToday ? addDaysISO(today.value, 1) : today.value;
  void router.push({ name: "athlete", params: { id: r.value.athlete_id, tab: "piano" }, query: { dialogo: "ripianifica", da: start } });
}

// ---------- Pulsante della testata ----------
/** Senza una chiave valida riprovare non serve. */
const keyFix = computed(() => {
  if (!isFailed.value) return "";
  if (!athlete.value?.integrations?.intervals_icu_api_key?.trim()) return "Aggiungi la chiave";
  return todo.checks.find((c) => c.athlete_id === r.value.athlete_id)?.key_status === "invalid" ? "Cambia la chiave" : "";
});
const main = computed(() => {
  if (keyFix.value) return { text: keyFix.value, run: () => void router.push({ name: "athlete", params: { id: r.value.athlete_id, tab: "profilo" }, query: { sezione: "sec-intervals" } }), off: false };
  if (isFailed.value) return { text: "Riprova", run: retry, off: blocked.value };
  if (!hasText.value || state.value === "approved") return null;
  const verb = state.value === "again" ? (readsHere.value ? "Approva la correzione" : "Salva e copia") : readsHere.value ? "Approva" : "Approva e copia";
  return { text: verb, run: approve, off: blocked.value || !text.value.trim() };
});
useShellAction(computed(() => !!main.value));
</script>

<template>
  <section class="nx-message" aria-labelledby="message-title">
    <Teleport v-if="main && !reducing" defer to="#shell-actions">
      <button type="button" class="nx-button solid" :disabled="main.off" @click="main.run()"><LoaderCircle v-if="busy && doing !== 'rewrite'" :size="18" class="spin" aria-hidden="true" />{{ main.text }}</button>
    </Teleport>
    <div class="nx-side-head"><h2 id="message-title">Messaggio
      <small v-if="hasText && review.revision > 1">versione {{ review.revision }}</small>
      <small v-if="state === 'approved'" class="nx-state"><Check :size="18" aria-hidden="true" />approvato</small>
      <small v-else-if="state === 'again'" class="nx-state strong">{{ readsHere ? "correzione da approvare" : "da ricopiare" }}</small>
      <small v-else-if="old" class="nx-state">non mandato</small>
    </h2>
      <PartGuide :guides="['feedback']" /></div>
    <LoadError v-if="reviews.loadError" :text="reviews.loadError" @retry="reviews.refresh()" />

    <div v-if="isPreparing">
      <p>In preparazione. Quando è pronto compare qui.</p>
      <div class="nx-command-row"><button type="button" class="nx-button" @click="refreshNow">Aggiorna ora</button></div>
    </div>
    <div v-else-if="review.status === 'skipped'">
      <p v-if="review.skip_reason === AWAY">Era assente: niente da valutare.</p>
      <p v-else>Nessuna seduta da valutare: in questa settimana non ne è arrivata nessuna all'atleta.</p>
      <div class="nx-command-row"><button type="button" class="nx-button" :disabled="blocked" @click="checkAgain"><LoaderCircle v-if="busy" :size="18" class="spin" aria-hidden="true" />Controlla di nuovo</button></div>
    </div>
    <div v-else-if="isFailed">
      <p class="nx-reason broken"><TriangleAlert :size="20" aria-hidden="true" />Non è stato scritto</p>
      <p>{{ review.error ? claudeErrorText(review.error) : "Valutazione non riuscita." }}</p>
    </div>

    <template v-else>
      <div v-if="latest && review.error && !busy" class="nx-alert" role="note"><b>Non è stato riscritto</b><p>Questo è il messaggio di prima. {{ keptReason(review.error) }}</p></div>
      <div v-if="changed.length && !busy" class="nx-alert" role="note">
        <b>{{ changed.length === 1 ? "Una seduta è cambiata dopo il messaggio" : `${changed.length} sedute sono cambiate dopo il messaggio` }}</b>
        <p>{{ changed.map((s) => `${s.title}: ora ${s.word || "svolta"}`).join("; ") }}. Con «Rigenera» il messaggio ne tiene conto.</p>
      </div>
      <div v-if="unsaid" class="nx-alert" role="note">
        <b>La settimana che inizia è ridotta: il messaggio non lo dice</b>
        <button type="button" class="nx-link" :disabled="busy" @click="addNote(reduced!.kept_quality)">Aggiungi la frase</button>
      </div>
      <div v-if="outdated" class="nx-alert" role="note">
        <b>La settimana non è più ridotta{{ review.status === "approved" ? ": dillo" : ": il messaggio lo dice ancora" }}</b>
        <button type="button" class="nx-link" :disabled="busy" @click="dropNote">Togli la frase</button>
      </div>
      <div v-if="notCopied" class="nx-alert" role="alert"><b>Non copiato</b><p>Il browser non lo permette. Il testo è selezionato: copialo da lì.</p></div>
      <textarea id="testo-messaggio" ref="field" v-model="text" rows="4" aria-label="Messaggio per l'atleta" :readonly="busy || !!reviews.loadError" @blur="reviews.flushText(review.id)"></textarea>
      <p v-if="reviews.unsavedText[review.id] === 'failed' && !busy" class="nx-wrong"><TriangleAlert :size="18" aria-hidden="true" /><span>Testo non salvato. <button type="button" class="nx-link" @click="reviews.saveText(review.id)">Riprova</button></span></p>
      <p v-if="busy && doing === 'rewrite'" class="nx-wait" role="status"><LoaderCircle :size="20" class="spin" aria-hidden="true" />Claude riscrive il messaggio. Puoi andare altrove.</p>
      <p v-else-if="sent !== null || (readsHere && state === 'again')" class="nx-note">{{ name }} ha ancora quello approvato prima.</p>
      <p v-else-if="readsHere" class="nx-note">{{ state === "approved" ? `${name} lo legge in PCoach.` : `Quando lo approvi, ${name} lo legge in PCoach.` }}</p>
      <div class="nx-command-row">
        <button v-if="state === 'approved'" type="button" class="nx-button" @click="copy"><Copy :size="18" aria-hidden="true" />Copia</button>
        <button type="button" class="nx-link" data-rewrite :disabled="blocked" @click="asking = true">Rigenera</button>
        <button v-if="before !== null" type="button" class="nx-link" :disabled="blocked" @click="swap">{{ usesBefore ? "Torna al testo nuovo" : "Riprendi il testo di prima" }}</button>
        <span v-if="next?.state === 'ok'" class="nx-with-info">
          <button type="button" class="nx-link" @click="layer.open('riduci')">Riduci la settimana che inizia</button>
          <PopMenu kind="info" trigger-class="nx-info" label="Che cosa fa «Riduci»">
            <template #trigger><Info :size="16" aria-hidden="true" /></template>
            <p>Accorcia le sedute da oggi a domenica, della quota nelle Impostazioni. La qualità diventa facile, se non scegli di tenerla.</p>
            <p>Prima di applicare vedi ogni seduta. Le settimane dopo non cambiano.</p>
          </PopMenu>
        </span>
        <button v-if="next && mostlyMissed && next.active.length" type="button" class="nx-link" @click="replan">Ripianifica</button>
      </div>
      <p v-if="lightText" class="nx-note">{{ lightText }}</p>
    </template>

    <!-- Nel body: dentro il riquadro, che resta fermo scorrendo, starebbero sotto la testata. -->
    <Teleport to="body">
      <RewriteDialog v-if="asking" v-model:note="note" :name="name" :approved="review.status === 'approved' || sent !== null" @close="asking = false" @confirm="rewrite" />
    </Teleport>
    <!-- Nella pagina, al posto del feedback, che intanto resta com'è (ADR 0109). -->
    <Teleport v-if="reducing" defer to="#riduci-qui">
      <ReduceWeek :athlete-id="review.athlete_id" :start="addDaysISO(review.period_start, 7)" note @close="layer.close()" @reduced="addNote($event)" />
    </Teleport>
  </section>
</template>
