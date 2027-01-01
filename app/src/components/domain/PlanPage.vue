<script setup lang="ts">
// «Genera», «Prosegui» e «Ripianifica» (ADR 0094): le scelte, l'attesa, la proposta da leggere e
// ritoccare, l'invio. La logica e' in composables/usePlanMaker.ts; la voce aperta sta nell'indirizzo (?voce=).
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute } from "vue-router";
import { CircleAlert, Info, LoaderCircle, TriangleAlert } from "../ui/icons";
import type { Discipline } from "@shared/workouts/structure.ts";
import { usePlanMaker } from "../../composables/usePlanMaker";
import { usePhone } from "../../composables/usePhone";
import { useQueryLayer } from "../../composables/useQueryLayer";
import { useShellAction } from "../../composables/useShellAction";
import { addDaysISO, formatDate, fromTo, todayISO } from "../../constants";
import { findItem, planCounts, planView, readingOrder, toCheck, updatesView, type PlanWeekView } from "../../domain/planView";
import type { DiscardReason } from "../../domain/planRequest";
import { hoursText } from "../../domain/sessionText";
import { useSettingsStore } from "../../stores/settings";
import { useWorkoutsStore, type GenerationKind } from "../../stores/workouts";
import LoadError from "../ui/LoadError.vue";
import PopMenu from "../ui/PopMenu.vue";
import PlanApplyDialog from "./PlanApplyDialog.vue";
import PlanChoices from "./PlanChoices.vue";
import PlanDiscardDialog from "./PlanDiscardDialog.vue";
import PlanKeepWeeks from "./PlanKeepWeeks.vue";
import PlanManualDialog from "./PlanManualDialog.vue";
import PlanMinutesDialog from "./PlanMinutesDialog.vue";
import PlanMinutesRows from "./PlanMinutesRows.vue";
import PlanProposal from "./PlanProposal.vue";
import PlanProposalSession from "./PlanProposalSession.vue";
import PlanProposalWeek from "./PlanProposalWeek.vue";
import SendReport from "./SendReport.vue";

const props = defineProps<{ kind: GenerationKind; /** Primo giorno di «Ripianifica» indicato da un link. */ from?: string | null }>();
const emit = defineEmits<{ (e: "close"): void; (e: "applied", fromDate: string): void; (e: "go-profile", section: string, sport?: string): void }>();
const store = useWorkoutsStore();
const phone = usePhone();
const route = useRoute();
const m = reactive(usePlanMaker({ kind: props.kind, from: props.from, onApplied: (from) => emit("applied", from) }));

const TITLES: Record<GenerationKind, string> = { initial: "Genera il piano", continue: "Prosegui il piano", regenerate: "Ripianifica" };
const period = computed(() => (m.fromDate ? `${m.weeks} ${m.weeks === 1 ? "settimana" : "settimane"}, ${formatDate(m.fromDate, false)} – ${formatDate(m.endDate, false)}` : ""));
const settings = useSettingsStore();
const ready = computed(() => m.initialized && m.dataReady);
/** «Claude a mano» si apre sopra le scelte. */
const choosing = computed(() => m.step === "params" || m.step === "paste");
const generating = computed(() => m.step === "generating");

// Mentre applica o invia non si esce; per il resto le scelte e la proposta si ritrovano.
onBeforeRouteUpdate((to) => !m.busy || (to.query.dialogo === route.query.dialogo && to.params.id === route.params.id));
onBeforeRouteLeave(() => !m.busy);
const onUnload = (e: BeforeUnloadEvent) => { if (m.busy) e.preventDefault(); };
onMounted(() => window.addEventListener("beforeunload", onUnload));
onBeforeUnmount(() => window.removeEventListener("beforeunload", onUnload));

// ---------- Scelte ----------
const view = ref<"minutes" | "sessions">("minutes");
const canKeep = computed(() => m.candidates.some((w) => !w.completed_at));
const sessionsView = computed(() => canKeep.value && (view.value === "sessions" || m.scoped === "quality"));
const keptCount = computed(() => m.candidates.filter((w) => !w.completed_at && m.isStill(w)).length);
const writing = ref<{ sport: Discipline; week: string | null } | null>(null);
/** Senza un livello non c'e' nulla da fissare: prima si scrive quello. */
const openCell = (sport: Discipline, week: string) => { writing.value = { sport, week: m.targets.level[sport] ? week : null }; };

// ---------- Proposta ----------
const weeks = computed<PlanWeekView[]>(() => {
  if (m.step !== "preview") return [];
  const common = { weeks: m.planned, candidates: m.candidates, notes: m.notes, races: m.races, pace: m.pace };
  if (m.proposal) return planView({ ...common, diff: m.diff, proposal: m.proposal, edits: m.edits });
  return m.updates ? updatesView({ ...common, changes: m.updates.changes, skipped: m.scoped === "quality" ? m.skipped : [] }) : [];
});
const counts = computed(() => planCounts(weeks.value));
const checks = computed(() => toCheck(weeks.value));
const order = computed(() => readingOrder(weeks.value));
const reading = computed(() => [...order.value.quality, ...order.value.rest]);

const layer = useQueryLayer("voce");
const asked = computed(() => (m.step === "preview" ? layer.value.value : null));
const askedWeek = computed(() => (asked.value?.startsWith("w") ? weeks.value.find((w) => `w${w.start}` === asked.value) ?? null : null));
/** Sul computer una seduta si vede sempre; sul telefono solo quella toccata. */
const item = computed(() => (askedWeek.value ? null : findItem(weeks.value, asked.value) ?? (phone.value ? null : reading.value[0] ?? null)));
const near = (step: number) => (item.value ? reading.value[reading.value.indexOf(item.value) + step]?.key ?? null : null);
const place = computed(() => {
  const { quality, rest } = order.value;
  const first = !!item.value && quality.includes(item.value);
  const list = first ? quality : rest;
  return item.value ? `${first ? "Qualità" : quality.length ? "Altre" : "Seduta"} ${list.indexOf(item.value) + 1} di ${list.length}` : "";
});
const weekOf = (key: string | null) => (key?.startsWith("w") ? key.slice(1) : weeks.value.find((w) => w.items.some((i) => i.key === key))?.start ?? null);

const openWeek = ref<string | null>(null);
const shownWeek = computed(() => openWeek.value ?? (phone.value ? "" : weekOf(item.value?.key ?? null) ?? weeks.value[0]?.start ?? ""));
// La settimana aperta segue la seduta che si legge, e la riga resta in vista.
watch(() => asked.value && (askedWeek.value ? asked.value : item.value?.key ?? null), async (key, before) => {
  if (key) {
    openWeek.value = weekOf(key);
    if (phone.value) return;
  } else if (!before || !phone.value) return;
  await nextTick();
  const row = document.querySelector<HTMLElement>(`.nx-plan [data-voce="${key || before}"]`);
  row?.scrollIntoView({ block: "nearest" });
  // Tornando all'elenco, sul telefono, si ritrova quella appena letta.
  if (!key) row?.focus({ preventScroll: true });
});
function toggleWeek(start: string) {
  const opening = shownWeek.value !== start;
  openWeek.value = opening ? start : "";
  if (!opening || phone.value) return;
  const first = reading.value.find((i) => weekOf(i.key) === start);
  if (first) layer.open(first.key);
}
function nextCheck() {
  const list = checks.value;
  const next = list[(list.indexOf(asked.value ?? "") + 1) % list.length];
  if (next) layer.open(next);
}
function onKey(e: KeyboardEvent) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!step || !item.value || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if ((e.target as HTMLElement).closest?.("input, select, textarea, [popover]") || document.querySelector('[aria-modal="true"]')) return;
  const key = near(step);
  if (key) layer.open(key);
}
onMounted(() => window.addEventListener("keydown", onKey));
onBeforeUnmount(() => window.removeEventListener("keydown", onKey));

const adapted = computed(() => m.proposal?.before.size ?? 0);
const hard = computed(() => m.hardWeeks.filter((w) => w.after || w.before).map((w) => `${w.date} ${hoursText(w.after)}${w.before !== null && w.before !== w.after ? ` (era ${hoursText(w.before)})` : ""}`).join(", "));
/** Sedute da sostituire o togliere che l'atleta ha gia' sul calendario. */
const onCalendar = computed(() => (m.scoped === "all" ? weeks.value.flatMap((w) => w.items).filter((i) => (i.kind === "replace" || i.kind === "remove") && store.syncRows[i.old!.id]?.remote_event_id != null).length : 0));
const oldPlan = computed(() => (m.replan && m.scoped === "all" ? store.activePlan : null));

/** Si cambia momento: si riparte dall'alto, e una voce aperta prima non vale piu'. */
const top = ref<HTMLElement | null>(null);
watch(() => m.step, async (step, before) => {
  if (step === "paste" || before === "paste" && step === "params") return;
  openWeek.value = null;
  if (step !== "preview" && layer.value.value) layer.close();
  await nextTick();
  window.scrollTo(0, 0);
  top.value?.focus({ preventScroll: true });
});

// ---------- Scarto, applicazione, invio ----------
const dialog = ref<"discard" | "apply" | null>(null);
function discard() {
  if (m.scoped === "minutes") void m.discardFor(null); else dialog.value = "discard";
}
function onDiscard(why: DiscardReason | null) {
  dialog.value = null;
  void m.discardFor(why);
}
function onSend(remove: string[]) {
  dialog.value = null;
  void m.applyAny(true, remove);
}
function onApply() {
  dialog.value = null;
  void m.applyAny(false);
}
const done = computed(() => m.step === "sending" && !m.sending);
const goToPlan = () => emit("applied", m.fromDate);

const hasAction = computed(() => (ready.value && (choosing.value || m.step === "preview")) || done.value);
useShellAction(hasAction);
</script>

<template>
  <section class="nx-week nx-plan" :class="{ both: (choosing || generating) && ready, 'nx-waiting': generating && ready, chosen: m.step === 'preview' && (askedWeek || (phone && item)), alone: !(ready && (choosing || generating || m.step === 'preview')) }">
    <Teleport v-if="hasAction" defer to="#shell-actions">
      <button v-if="choosing" type="button" class="nx-button solid" :disabled="m.starting || !m.canGenerate" @click="m.generate()">{{ m.starting ? "Preparo la richiesta" : m.scoped === "minutes" ? "Mostra le modifiche" : "Genera la proposta" }}</button>
      <template v-else-if="m.step === 'preview'">
        <button v-if="m.hasKey" type="button" class="nx-button solid" :disabled="!m.canApply" @click="dialog = 'apply'">{{ m.applying ? "Applico" : "Applica e invia" }}</button>
        <button type="button" class="nx-button" :class="m.hasKey ? 'second' : 'solid'" :disabled="!m.canApply" @click="onApply">Applica senza inviare</button>
      </template>
      <template v-else>
        <button v-if="m.canRetry" type="button" class="nx-button solid" @click="m.retry()">Riprova l'invio</button>
        <button type="button" class="nx-button" :class="m.canRetry ? 'second' : 'solid'" @click="goToPlan">Vai alla settimana</button>
      </template>
    </Teleport>

    <!-- Caricamento e invio: una colonna sola. -->
    <LoadError v-if="store.loadError && m.step !== 'sending'" :text="store.loadError" :busy="store.loading" @retry="store.reload()" />
    <LoadError v-else-if="!settings.ready && settings.loadError && m.step !== 'sending'" :text="settings.loadError" :busy="settings.loading" @retry="settings.load()" />
    <p v-else-if="!ready && m.step !== 'sending'" class="nx-wait" role="status"><LoaderCircle class="spin" :size="20" aria-hidden="true" />Leggo il piano</p>
    <template v-else-if="generating">
      <div class="nx-week-side nx-plan-wait">
        <h2 ref="top" tabindex="-1">In preparazione</h2>
        <p class="nx-wait" role="status"><LoaderCircle class="spin" :size="22" aria-hidden="true" /><b>{{ m.scoped === "quality" ? "Claude riscrive la qualità" : `Claude prepara ${m.weeks === 1 ? "una settimana" : `${m.weeks} settimane`}` }}</b></p>
        <p>Fino a due minuti. Puoi andare altrove: la trovi in Squadra.</p>
        <p v-if="m.reason.trim()" class="nx-gray">«{{ m.reason.trim() }}»</p>
        <p class="nx-command-row"><RouterLink class="nx-button" :to="{ name: 'home' }">Torna alla squadra</RouterLink><button type="button" class="nx-link" @click="m.cancelRequest()">Annulla</button></p>
      </div>
      <!-- Le settimane chieste restano sotto gli occhi: si leggono e basta. -->
      <div class="nx-week-list" inert>
        <div class="nx-plan-head"><h2>{{ TITLES[m.kind] }}</h2><span>{{ period }}</span></div>
        <PlanMinutesRows :m="m" />
      </div>
    </template>
    <div v-else-if="m.step === 'sending'" class="nx-plan-wait nx-sent">
      <h2 ref="top" tabindex="-1">{{ m.sending ? "Invio il piano" : "Piano applicato" }}</h2>
      <SendReport :send="m.sendState" />
    </div>

    <template v-else>
      <div class="nx-week-list" :inert="m.starting || m.applying">
        <div class="nx-plan-head">
          <h2 ref="top" tabindex="-1">{{ choosing ? TITLES[m.kind] : m.scoped === "all" ? "Proposta" : "Modifiche" }}</h2>
          <PopMenu v-if="!choosing" kind="info" trigger-class="nx-info" label="Che cosa succede applicando">
            <template #trigger><Info :size="16" aria-hidden="true" /></template>
            <p>Applica e invia: approva le sedute e le manda a Intervals.icu; le vecchie si tolgono quando arrivano le nuove. Quelle con un avviso restano da verificare.</p>
            <p>Applica senza inviare: ti porta alla prima settimana, da leggere e approvare.<template v-if="onCalendar"> {{ onCalendar === 1 ? "Una seduta vecchia resta" : `${onCalendar} sedute vecchie restano` }} sul calendario dell'atleta finché non invii.</template></p>
            <p v-if="oldPlan">Le sostituite restano nello Storico, nel piano «{{ oldPlan.name }}»<template v-if="oldPlan.start_date < m.fromDate">, che si chiude {{ fromTo(addDaysISO(m.fromDate, -1), "il") }}</template>.</p>
            <p v-if="m.after.length">Dopo {{ fromTo(m.endDate, "il") }} non cambia nulla.</p>
          </PopMenu>
          <span>{{ period }}</span>
        </div>

        <div v-if="m.failure && !(m.step === 'paste')" class="nx-alert" role="alert">
          <b><TriangleAlert :size="20" aria-hidden="true" />{{ m.failure }}</b>
          <p v-if="choosing">Le tue scelte ci sono ancora e il piano non è cambiato.<template v-if="m.scoped !== 'minutes'">{{ " " }}<button type="button" class="nx-link" @click="m.generate(true)">Usa Claude a mano</button></template></p>
        </div>

        <template v-if="choosing">
          <div v-if="canKeep" class="nx-plan-tools">
            <div v-if="m.scoped !== 'quality'" class="nx-toggles" role="group" aria-label="Che cosa vedere">
              <button type="button" :aria-pressed="view === 'minutes'" @click="view = 'minutes'">Minuti</button>
              <button type="button" :aria-pressed="view === 'sessions'" @click="view = 'sessions'">Sedute</button>
            </div>
            <b v-else>{{ m.rewritable.length === 1 ? "1 seduta di qualità" : `${m.rewritable.length} sedute di qualità` }} da riscrivere</b>
            <span v-if="sessionsView || keptCount">{{ keptCount ? `${keptCount} da tenere` : "Tocca quelle da tenere" }}
              <PopMenu kind="info" trigger-class="nx-info" label="Le sedute da tenere"><template #trigger><Info :size="16" aria-hidden="true" /></template><p>Le sedute che tieni restano come sono e il resto si costruisce intorno. Quelle bloccate sono già scelte. Quelle prima e dopo il periodo non si toccano.</p></PopMenu>
            </span>
          </div>
          <PlanKeepWeeks v-if="sessionsView" :m="m" />
          <PlanMinutesRows v-else :m="m" @cell="openCell" />
        </template>

        <template v-else>
          <div class="nx-plan-sum">
            <span><b>{{ m.scoped === "all" ? (counts.total === 1 ? "1 seduta" : `${counts.total} sedute`) : counts.changed === 1 ? "1 seduta cambia" : `${counts.changed} sedute cambiano` }}</b><template v-if="counts.removed">, {{ counts.removed === 1 ? "1 tolta" : `${counts.removed} tolte` }}</template><template v-if="counts.kept">, {{ counts.kept }} come ora</template>
              <PopMenu kind="info" trigger-class="nx-info" label="Le sedute e l'intensità">
                <template #trigger><Info :size="16" aria-hidden="true" /></template>
                <p>Settimane: grigio come diventano, chiaro dietro il piano di ora. Sedute: più alto è più intenso, più largo è più lungo; chiaro dietro com'era.</p>
                <p v-if="m.intensity">{{ m.intensity }}</p>
                <p v-if="hard">Da Z4 in su: {{ hard }}.</p>
                <p v-if="adapted">PCoach ha adattato {{ adapted === 1 ? "una seduta" : `${adapted} sedute` }} ai tuoi minuti. La qualità è quella scritta da Claude.</p>
              </PopMenu>
            </span>
            <button v-if="checks.length" type="button" class="nx-link strong" @click="nextCheck">{{ checks.length }} da guardare</button>
            <button type="button" class="nx-link" :disabled="m.applying" @click="m.changeChoices()">Cambia le scelte</button>
            <button type="button" class="nx-link" :disabled="m.applying" @click="discard">{{ m.scoped === "minutes" ? "Annulla" : "Scarta" }}</button>
            <span v-if="m.resumed && m.resumed.created_at.slice(0, 10) !== todayISO()" class="nx-gray">chiesta {{ fromTo(m.resumed.created_at.slice(0, 10), "il") }}</span>
          </div>
          <p v-if="!m.hasKey" class="nx-reason"><CircleAlert :size="20" aria-hidden="true" /><span>Per inviare serve la chiave Intervals.icu. <button type="button" class="nx-link" @click="emit('go-profile', 'sec-intervals')">Aggiungi la chiave</button></span></p>
          <p v-if="m.changedSince.length" class="nx-reason"><CircleAlert :size="20" aria-hidden="true" /><span>{{ m.changedSince.length === 1 ? "Una seduta bloccata, aggiunta o spostata" : `${m.changedSince.length} sedute bloccate, aggiunte o spostate` }} dopo la richiesta: {{ m.changedSince.length === 1 ? "resta" : "restano" }}
            <PopMenu kind="info" trigger-class="nx-info" label="Quali sedute"><template #trigger><Info :size="16" aria-hidden="true" /></template><p>Claude non ne ha tenuto conto: controlla quei giorni.</p><p v-for="t in m.changedSince" :key="t">{{ t }}</p></PopMenu></span></p>
          <p v-for="n in m.notes.filter((x) => !x.week)" :key="n.text" class="nx-reason"><CircleAlert :size="20" aria-hidden="true" />{{ n.text }}</p>
          <PlanProposal :m="m" :weeks="weeks" :open="shownWeek" :selected="askedWeek ? asked : item?.key ?? null" @toggle="toggleWeek" @open="layer.open($event)" />
        </template>
      </div>

      <div v-if="choosing" class="nx-week-side" :inert="m.starting"><PlanChoices :m="m" @sport="writing = { sport: $event, week: null }" @go-profile="(section, sport) => emit('go-profile', section, sport)" /></div>
      <div v-else-if="askedWeek" class="nx-week-side" :inert="m.applying"><PlanProposalWeek :key="askedWeek.start" :m="m" :week="askedWeek" @back="layer.close()" @sport="openCell($event, askedWeek.start)" /></div>
      <div v-else-if="item" class="nx-week-side" :inert="m.applying"><PlanProposalSession :key="item.index ?? item.key" :m="m" :item="item" :place="place" :previous="near(-1)" :next="near(1)" @open="layer.open($event)" @back="layer.close()" /></div>
    </template>

    <Teleport to="body">
      <PlanMinutesDialog v-if="writing" :key="writing.week ?? 'livello'" :m="m" :sport="writing.sport" :week="writing.week" @close="writing = null" @level="writing = { sport: writing.sport, week: null }" />
      <PlanManualDialog v-if="m.step === 'paste' && ready" :m="m" />
      <PlanDiscardDialog v-if="dialog === 'discard'" @close="dialog = null" @confirm="onDiscard" />
      <PlanApplyDialog v-if="dialog === 'apply'" :m="m" :weeks="weeks" @close="dialog = null" @send="onSend" @apply="onApply" />
    </Teleport>
  </section>
</template>
