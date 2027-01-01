<script setup lang="ts">
// Generazione del piano nell'interfaccia di prima (ADR 0017, 0018) in tre modi: primo piano, prosecuzione dopo il piano
// attivo, ripianificazione di un periodo che ne sostituisce le sedute (quelle dopo restano, ADR 0073) oppure ne
// cambia solo i minuti, senza Claude, o solo la qualita' (ADR 0081). La logica e' in composables/usePlanMaker.ts, la
// stessa della nuova interfaccia (ADR 0094): qui ci sono il dialogo, le sue conferme e i suoi testi.
import { computed, onBeforeUnmount, ref } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
import { ChevronLeft, ChevronRight, CloudUpload, LoaderCircle, RotateCcw, Sparkles, X } from "lucide-vue-next";
import { workoutTotals } from "@shared/workouts/structure.ts";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { useModalFocus } from "../../composables/useModalFocus";
import { dayLabel, fromTo as article, usePlanMaker, WEEK_CHOICES } from "../../composables/usePlanMaker";
import { showToast } from "../../composables/useToast";
import { addDaysISO, formatDate, todayISO } from "../../constants";
import { diffCounts, isForcedKeep } from "../../domain/regeneration";
import type { ReplanScope } from "../../domain/replanScope";
import { formatMinutes } from "../../domain/workoutState";
import { useSettingsStore } from "../../stores/settings";
import { useWorkoutsStore, type GenerationKind } from "../../stores/workouts";
import InfoToggle from "../ui/InfoToggle.vue";
import HardWeeks from "./HardWeeks.vue";
import MinutesTable from "./MinutesTable.vue";
import MinutesWhy from "./MinutesWhy.vue";
import SendReport from "./SendReport.vue";
import UpdatePreview from "./UpdatePreview.vue";
import WeeksOutlook from "./WeeksOutlook.vue";

const props = defineProps<{ kind: GenerationKind; /** Primo giorno di «Ripianifica» indicato da un link (ADR 0088). */ from?: string | null }>();
const emit = defineEmits<{ (e: "close"): void; (e: "applied", fromDate: string): void }>();
const store = useWorkoutsStore();
const settings = useSettingsStore();
const {
  kind, replan, scope, scoped, requested, skipped, step, fromDate, weeks, reason, restart, keep, rawProposal, proposal, pastedText, promptText, applying, starting,
  resumed, changedSince, endDate, candidates, after, isKept, planOver, switchToContinue, dataReady, initialized, setFromDate: onFromDateChange, pace, progression, pattern, patternMissing, raceNote,
  planned, phases, canRestart, recentWeeks, oldThreshold, targets, levelEdited, disciplines, level, minutesTable, minutesOn, plannedMinutes, minutesNotes, minutesIssues, lightWeeks,
  rewritable, raceDay, updates, chosen, toggleSkip, warnings, hardWeeks, intensity, periodText, canGenerate, generate, copyPrompt, handleResponse, diff,
  hasKey, applyAny, canApply, sendState, sending, canRetry, retry, drop, edited, busy, isApplied
} = usePlanMaker({ kind: props.kind, from: props.from, onApplied: (from) => emit("applied", from), onClose: () => emit("close") });

const root = ref<HTMLElement | null>(null);
useModalFocus(root, () => { if (!busy.value) close(); });
/** Dopo «Applica e invia» il piano e' gia' applicato: chiudendo si va alla sua prima settimana. */
const close = () => (step.value === "sending" ? emit("applied", fromDate.value) : emit("close"));
// Durante la chiamata a Claude, l'applicazione o l'invio il dialogo non si chiude, nemmeno con «indietro». Le scelte
// si perdono solo con una conferma (ADR 0088): tutte le chiusure passano dalla rotta.
async function canLeave(): Promise<boolean> {
  if (busy.value) return false;
  return isApplied() || !edited.value || confirmDialog("Chiudendo perdi ciò che hai scritto e scelto qui.", { confirmLabel: "Chiudi e perdi le scelte", cancelLabel: "Continua" });
}
onBeforeRouteUpdate((to) => to.query.dialogo !== undefined || canLeave());
onBeforeRouteLeave(canLeave);
function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!starting.value && step.value !== "generating" && !edited.value) return;
  event.preventDefault();
  event.returnValue = "";
}
window.addEventListener("beforeunload", onBeforeUnload);
onBeforeUnmount(() => window.removeEventListener("beforeunload", onBeforeUnload));

const TITLES: Record<GenerationKind, string> = { initial: "Genera il piano", continue: "Prosegui il piano", regenerate: "Ripianifica da una data" };
const SCOPES: [ReplanScope, string][] = [["all", "Tutto"], ["minutes", "Solo i minuti"], ["quality", "Solo la qualità"]];
// Primo giorno, settimane e ciclo stanno dietro una riga: di solito vanno bene quelli proposti.
const periodOpen = ref(false);

function candidateReason(w: (typeof candidates.value)[number]): string {
  if (w.completed_at) return "Svolta: resta com'è";
  if (w.locked) return "Bloccata dal coach";
  const s = store.syncRows[w.id];
  if (s?.remote_event_id != null) return "Su Intervals.icu";
  return w.status === "draft" ? "Bozza" : "Approvata";
}
// La nota sulle sedute gia' su Intervals.icu una volta sopra l'elenco, non su ogni riga (ADR 0058).
const anyRemote = computed(() => candidates.value.some((w) => !w.completed_at && !w.locked && store.syncRows[w.id]?.remote_event_id != null));
const counts = computed(() => diffCounts(diff.value));
const remoteRemovals = computed(() =>
  diff.value.flatMap((d) => d.items).filter((i) => (i.kind === "replace" || i.kind === "remove") && store.syncRows[i.old.id]?.remote_event_id != null).length
);
const oldPlan = computed(() => store.activePlan);
/** Che cosa fanno i due pulsanti con questa proposta. */
const sendText = computed(() => {
  if (!hasKey.value) return "Per inviare le sedute serve la chiave Intervals.icu dell'atleta, nel Profilo.";
  if (!proposal.value) return "«Applica e invia» approva le sedute cambiate e manda tutto il periodo a Intervals.icu. «Applica senza inviare» si ferma prima: invii tu dal Piano.";
  const rest = "Con «Applica senza inviare» le sedute nuove restano in bozza: le approvi tu, poi invii dal Piano.";
  const all = proposal.value.workouts.length;
  const review = proposal.value.workouts.filter((w) => w.needs_review).length;
  const n = all - review;
  return `«Applica e invia» approva ${n === 1 ? "una seduta nuova" : `${n} sedute nuove`} e manda tutto il periodo a Intervals.icu.${review ? ` ${review === 1 ? "Una da verificare resta" : `${review} da verificare restano`} in bozza.` : ""} ${rest}`;
});

// Tornare ai parametri richiede una nuova proposta: quella attuale viene scartata. Una proposta di Claude
// (o una risposta incollata) e' lavoro che costa tempo: si scarta solo con una conferma (decisione D-01, audit A-07).
async function backToParams() {
  const losing = rawProposal.value ? "la proposta di Claude" : pastedText.value.trim() ? "la risposta incollata" : "";
  if (losing && !(await confirmDialog(
    `Tornando ai parametri perdi ${losing}: per averne una nuova serve un'altra generazione.`,
    { confirmLabel: rawProposal.value ? "Scarta la proposta e modifica i parametri" : "Scarta la risposta e modifica i parametri", cancelLabel: rawProposal.value ? "Tieni la proposta" : "Tieni la risposta" }
  ))) return;
  if (await drop()) step.value = "params";
}
async function discard() {
  if (!(await drop())) return;
  showToast("Proposta scartata: nessuna seduta modificata.");
  emit("close");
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
        <button v-if="!busy" type="button" class="icon-btn" aria-label="Chiudi" @click="close"><X :size="18" aria-hidden="true" /></button>
      </header>

      <div class="dialog-body">
        <SendReport v-if="step === 'sending'" :send="sendState" />
        <template v-else-if="!initialized || !dataReady">
          <template v-if="store.loadError">
            <div class="drawer-note error" role="alert">{{ store.loadError }} Finché le sedute non sono lette, la proposta non si prepara né si applica.</div>
            <button type="button" class="secondary" :disabled="store.loading" @click="store.reload()"><RotateCcw :size="16" aria-hidden="true" />Riprova</button>
          </template>
          <template v-else-if="!settings.ready && settings.loadError">
            <div class="drawer-note error" role="alert">{{ settings.loadError }}</div>
            <button type="button" class="secondary" :disabled="settings.loading" @click="settings.load()"><RotateCcw :size="16" aria-hidden="true" />Riprova</button>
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
            <MinutesWhy v-if="minutesOn" :sums="levelEdited ? [] : level.sums" :weeks="planned" :table="minutesTable" :progression="progression" :rules="settings.savedLoadRules" />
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
            Con «Applica e invia» {{ remoteRemovals === 1 ? "si toglie quando è arrivata la sua sostituta" : "si tolgono quando sono arrivate le sostitute" }}; con «Applica senza inviare» {{ remoteRemovals === 1 ? "la togli" : "le togli" }} dal Piano.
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
          <button type="button" class="primary" :disabled="starting || !initialized || !dataReady || !canGenerate" @click="generate()">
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
