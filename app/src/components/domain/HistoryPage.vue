<script setup lang="ts">
// Storico (ADR 0093): una riga per settimana, a parole solo cio' che non e' andato; a destra le sedute di quella scelta e il
// messaggio mandato. I filtri stanno nell'indirizzo: «indietro» da una seduta riporta qui, dove si era.
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ChevronLeft, ChevronRight, Copy, Info } from "lucide-vue-next";
import { isISODate, weekStartISO } from "@shared/workouts/calendar.ts";
import { localSyncState } from "@shared/workouts/sync.ts";
import { weekMetaOf } from "@shared/workouts/planWeek.ts";
import { byWeek, filterHistory, outcomeOptions, type HistoryChoice, type HistoryItem } from "../../domain/historyWeeks";
import { phaseName } from "../../domain/pathWeeks";
import { isActiveStatus } from "../../domain/regeneration";
import { messageText, notSent } from "../../domain/reviewMessage";
import { hoursText } from "../../domain/sessionText";
import { weekSpan } from "../../domain/squad";
import { doneText, restText, weekMinutes, weekWords, type SessionNow, type WeekResult } from "../../domain/weekResult";
import { disciplineLabel, formatDate, fromTo } from "../../constants";
import { copyToClipboardFallback } from "../../services/claude";
import { useReviewsStore } from "../../stores/reviews";
import { useWorkoutsStore } from "../../stores/workouts";
import { useQueryLayer } from "../../composables/useQueryLayer";
import { showToast } from "../../composables/useToast";
import { useWeekResults } from "../../composables/useWeekResults";
import LoadError from "../ui/LoadError.vue";
import PopMenu from "../ui/PopMenu.vue";
import SessionRows from "./SessionRows.vue";

const props = defineProps<{ athleteId: string }>();
const store = useWorkoutsStore();
const reviews = useReviewsStore();
const route = useRoute();
const router = useRouter();
const { today, pace, reviewOf, sessionsOf, results, resultOf } = useWeekResults();
const ready = computed(() => store.isLoadedFor(props.athleteId));

// ---------- Filtri, nell'indirizzo ----------
const param = (key: string) => (typeof route.query[key] === "string" && route.query[key] ? String(route.query[key]) : null);
const choice = computed<HistoryChoice>(() => ({ sport: param("sport"), outcome: param("esito"), plan: param("piano") }));
const filtered = computed(() => !!(choice.value.sport || choice.value.outcome || choice.value.plan));
function choose(key: "sport" | "esito" | "piano", value: string) {
  const { settimana: _closed, [key]: _old, ...query } = route.query;
  void router.replace({ query: value ? { ...query, [key]: value } : query });
}
const showAll = () => void router.replace({ query: { vista: "storico" } });

const nowOf = (id: string, week: string): SessionNow | null => resultOf(week)?.sessions.find((s) => s.id === id) ?? null;
const items = computed<HistoryItem[]>(() => store.workouts.map((w) => {
  const week = weekStartISO(w.planned_date);
  return {
    id: w.id, date: w.planned_date, week, discipline: w.discipline, plan: w.plan_id, status: w.status, needsReview: !!w.needs_review,
    sync: localSyncState(w, store.syncRows[w.id], today.value) ?? "", now: isActiveStatus(w.status) ? nowOf(w.id, week) : null
  };
}));
const sports = computed(() => [...new Set(items.value.map((i) => i.discipline))].map((d) => [d, disciplineLabel(d)] as const).sort((a, b) => a[1].localeCompare(b[1], "it")));
const outcomes = computed(() => outcomeOptions(items.value, choice.value));
const plans = computed(() => store.plans.filter((p) => items.value.some((i) => i.plan === p.id)).map((p) => [p.id, p.status === "active" ? `${p.name}, attivo` : p.end_date ? `${p.name}, fino ${fromTo(p.end_date, "al")}` : p.name] as const));
const found = computed(() => filterHistory(items.value, choice.value));
const filterText = computed(() => [
  outcomes.value.find((o) => o.key === choice.value.outcome)?.label.toLowerCase(), choice.value.sport && disciplineLabel(choice.value.sport).toLowerCase(), plans.value.find(([id]) => id === choice.value.plan)?.[1]
].filter(Boolean).join(", "));

// ---------- Settimane ----------
interface Week { start: string; phase: string; words: string; planned: number; done: number; ids: Set<string> | null; result: WeekResult | null }
const current = computed(() => weekStartISO(today.value));
const weeks = computed<Week[]>(() => {
  const base = (start: string) => ({ start, phase: phaseName(weekMetaOf(store.plans, start)), result: resultOf(start) });
  if (!filtered.value) {
    // Le settimane da fare stanno nel Percorso; qui si vedono cercandole con un filtro.
    return [...results.value.keys()].filter((s) => s <= current.value).sort().reverse().map((start) => {
      const b = base(start);
      const m = b.result ? weekMinutes(b.result) : { planned: 0, done: 0 };
      return { ...b, ...m, words: b.result ? weekWords(b.result) : "", ids: null };
    });
  }
  return byWeek(found.value).map(({ week, items: list }) => {
    const mine = list.map((i) => nowOf(i.id, week)).filter((s) => s !== null);
    return {
      ...base(week), words: list.length === 1 ? "1 seduta" : `${list.length} sedute`, ids: new Set(list.map((i) => i.id)),
      planned: mine.reduce((t, s) => t + s.planned, 0), done: mine.reduce((t, s) => t + (s.group === "done" || s.group === "partial" ? s.minutes ?? s.planned : 0), 0)
    };
  });
});
const max = computed(() => Math.max(60, ...weeks.value.flatMap((w) => [w.planned, w.done])));
const pct = (m: number) => `${(m / max.value) * 100}%`;
/** Un anno e mezzo di settimane e' un elenco lungo: le piu' vecchie a richiesta. */
const PAGE = 20;
const pages = ref(1);
const listed = computed(() => weeks.value.slice(0, Math.max(pages.value * PAGE, weeks.value.findIndex((w) => w.start === layer.value.value) + 1)));

// ---------- Settimana scelta: quella dell'indirizzo, o la prima ----------
const layer = useQueryLayer("settimana");
const chosen = computed(() => (isISODate(layer.value.value ?? "") ? weeks.value.find((w) => w.start === layer.value.value) : null) ?? null);
/** Senza una scelta, l'ultima settimana con qualcosa da guardare: il lunedi' quella in corso e' tutta da fare. */
const shown = computed(() => chosen.value ?? (filtered.value ? null : weeks.value.find((w) => w.result?.due)) ?? weeks.value[0] ?? null);
const at = computed(() => (shown.value ? weeks.value.indexOf(shown.value) : -1));
const sessions = computed(() => (shown.value?.result?.sessions ?? []).filter((s) => !shown.value!.ids || shown.value!.ids.has(s.id)));
const others = computed(() => (shown.value?.ids ? (shown.value.result?.sessions ?? []).filter((s) => !shown.value!.ids!.has(s.id)) : []));
const closed = computed(() => (sessionsOf.value.get(shown.value?.start ?? "") ?? []).filter((w) => !isActiveStatus(w.status)));
/** Cercate con un filtro stanno fra le sedute; altrimenti in fondo, chiuse. */
const closedFound = computed(() => closed.value.filter((w) => shown.value?.ids?.has(w.id)));
const closedRest = computed(() => closed.value.filter((w) => !shown.value?.ids?.has(w.id)));
const review = computed(() => reviewOf.value.get(shown.value?.start ?? "") ?? null);
const message = computed(() => {
  const r = review.value;
  if (!r || (r.status !== "approved" && r.status !== "draft")) return null;
  return { text: (r.status === "approved" ? r.output_text : messageText(r)) ?? "", state: r.status === "approved" ? "approvato" : notSent(reviews.reviews, r) ? "non mandato" : "da approvare" };
});
async function copy() {
  if (await copyToClipboardFallback(message.value?.text ?? "")) showToast("Copiato.");
  else showToast("Il browser non permette la copia: seleziona il testo e copialo a mano.", "error");
}
watch(choice, () => { pages.value = 1; });
</script>

<template>
  <LoadError v-if="store.loadError && !ready" :text="store.loadError" :busy="store.loading" @retry="store.reload()" />
  <p v-else-if="!ready" class="nx-empty" role="status">Carico le sedute…</p>
  <section v-else class="nx-week nx-history-page" :class="{ chosen }">
    <div class="nx-week-list">
      <RouterLink class="nx-back always" :to="{ query: {} }"><ChevronLeft :size="20" aria-hidden="true" />Percorso</RouterLink>
      <div class="nx-search">
        <h2>Storico
          <PopMenu kind="info" trigger-class="nx-info" label="Come si legge lo Storico">
            <template #trigger><Info :size="16" aria-hidden="true" /></template>
            <p>Chiaro: ore previste. Scuro: ore svolte. Accanto, solo ciò che non è andato come previsto.</p>
            <p>Le settimane che devono ancora venire si vedono scegliendo un esito, per esempio «In programma».</p>
          </PopMenu>
        </h2>
        <div class="nx-filters">
          <label class="nx-field"><span class="visually-hidden">Sport</span><select :value="choice.sport ?? ''" @change="choose('sport', ($event.target as HTMLSelectElement).value)"><option value="">Tutti gli sport</option><option v-for="[id, name] in sports" :key="id" :value="id">{{ name }}</option></select></label>
          <label class="nx-field"><span class="visually-hidden">Esito</span><select :value="choice.outcome ?? ''" @change="choose('esito', ($event.target as HTMLSelectElement).value)"><option value="">Tutti gli esiti</option><option v-for="o in outcomes" :key="o.key" :value="o.key">{{ o.label }} ({{ o.count }})</option></select></label>
          <label v-if="plans.length > 1 || choice.plan" class="nx-field"><span class="visually-hidden">Piano</span><select :value="choice.plan ?? ''" @change="choose('piano', ($event.target as HTMLSelectElement).value)"><option value="">Tutti i piani</option><option v-for="[id, name] in plans" :key="id" :value="id">{{ name }}</option></select></label>
        </div>
      </div>
      <p v-if="filtered" class="nx-session-facts"><span aria-live="polite"><b>Solo {{ filterText }}</b>: {{ found.length === 1 ? "1 seduta" : `${found.length} sedute` }}</span><button type="button" class="nx-link" @click="showAll">Mostra tutte</button></p>
      <p v-if="!weeks.length" class="nx-empty">{{ filtered ? "Nessuna seduta così." : "Nessuna settimana passata." }}</p>
      <ol v-else class="nx-week-rows">
        <li v-for="w in listed" :key="w.start">
          <button type="button" class="nx-week-row" :aria-current="shown?.start === w.start ? 'true' : undefined" @click="layer.open(w.start)">
            <span class="nx-when"><span class="visually-hidden">Settimana dal </span>{{ formatDate(w.start, false) }}<small>{{ w.start === current ? "in corso" : w.phase }}</small></span>
            <span class="nx-hours-bar" aria-hidden="true"><i class="planned" :style="{ width: pct(w.planned) }"></i><i v-if="w.done" class="done" :style="{ width: pct(w.done) }"></i></span>
            <span class="nx-words">{{ w.words }}</span>
            <span class="nx-row-time"><template v-if="w.planned || w.done">{{ hoursText(w.done || w.start < current ? w.done : w.planned) }}<small v-if="w.done || w.start < current">di {{ hoursText(w.planned) }}</small></template></span>
          </button>
        </li>
      </ol>
      <button v-if="listed.length < weeks.length" type="button" class="nx-link nx-more-weeks" @click="pages++">Altre {{ Math.min(PAGE, weeks.length - listed.length) }} settimane</button>
    </div>

    <div v-if="shown" class="nx-week-side">
      <article class="nx-session" :aria-label="`Settimana ${weekSpan(shown.start)}`">
        <button type="button" class="nx-back" @click="layer.close()"><ChevronLeft :size="20" aria-hidden="true" />Storico</button>
        <header class="nx-week-head">
          <button type="button" class="nx-arrow" aria-label="Settimana prima" :disabled="at >= weeks.length - 1" @click="layer.open(weeks[at + 1].start)"><ChevronLeft :size="20" aria-hidden="true" /></button>
          <h2 aria-live="polite">{{ weekSpan(shown.start, true) }}</h2>
          <button type="button" class="nx-arrow" aria-label="Settimana dopo" :disabled="at <= 0" @click="layer.open(weeks[at - 1].start)"><ChevronRight :size="20" aria-hidden="true" /></button>
          <span v-if="shown.phase" class="nx-phase">{{ shown.phase }}</span>
        </header>
        <p v-if="shown.result?.sessions.length" class="nx-session-facts">
          <span v-if="shown.result.due"><b>{{ doneText(shown.result) }}</b></span><span v-if="restText(shown.result.counts)">{{ restText(shown.result.counts) }}</span>
          <span v-if="shown.result.due"><b>{{ hoursText(weekMinutes(shown.result).done) }}</b> di {{ hoursText(weekMinutes(shown.result).planned) }}</span>
        </p>
        <SessionRows v-if="sessions.length || closedFound.length || (!shown.ids && shown.result?.extras.length)" :athlete-id="athleteId" :sessions="sessions" :closed="closedFound" :extras="shown.ids ? [] : shown.result?.extras" :pace="pace" />
        <div>
          <details v-if="others.length" class="nx-fold"><summary>{{ others.length === 1 ? "Un'altra seduta" : `Altre ${others.length} sedute` }}</summary><SessionRows :athlete-id="athleteId" :sessions="others" :pace="pace" /></details>
          <details v-if="closedRest.length" class="nx-fold"><summary>{{ closedRest.length === 1 ? "Una annullata o sostituita" : `${closedRest.length} annullate o sostituite` }}</summary><SessionRows :athlete-id="athleteId" :sessions="[]" :closed="closedRest" :pace="pace" /></details>
          <details v-if="message" class="nx-fold">
            <summary>Messaggio<small>{{ message.state }}</small></summary>
            <div><p class="nx-text">{{ message.text }}</p><button type="button" class="nx-button" @click="copy"><Copy :size="18" aria-hidden="true" />Copia</button></div>
          </details>
        </div>
        <div class="nx-command-row">
          <RouterLink v-if="review && review.status !== 'skipped'" class="nx-button" :to="{ name: 'athlete', params: { id: athleteId, tab: 'feedback' }, query: { feedback: review.id } }">Apri il feedback</RouterLink>
          <RouterLink class="nx-link" :to="{ name: 'athlete', params: { id: athleteId, tab: 'piano' }, query: { settimana: shown.start } }">Apri la settimana</RouterLink>
        </div>
      </article>
    </div>
  </section>
</template>
