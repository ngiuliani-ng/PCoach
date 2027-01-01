<script setup lang="ts">
// Cornice della nuova interfaccia (ADR 0091): in alto dove si è e, a destra, un solo pulsante principale; sul telefono il
// pulsante e le viste stanno in basso, sotto il pollice. Le pagine non ancora rifatte vi mettono dentro «Salva» e lo
// stato del salvataggio (#shell-actions, #shell-status).
import { computed, onBeforeUnmount, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { CalendarDays, ChevronDown, ChevronLeft, CircleAlert, Flag, Settings2, TriangleAlert, UserPlus, UserRound } from "lucide-vue-next";
import { nextAction, squadAction, type SquadAction, type SquadItem } from "../../domain/squad";
import { fullName } from "../../constants";
import { useAthletesStore } from "../../stores/athletes";
import { useReviewsStore } from "../../stores/reviews";
import { useSettingsStore } from "../../stores/settings";
import { useTodoStore } from "../../stores/todo";
import { useWorkoutsStore } from "../../stores/workouts";
import { useConnectionStatus } from "../../composables/useConnectionStatus";
import { anomalyCount, pageHasAction } from "../../composables/useShellAction";
import PopMenu from "../ui/PopMenu.vue";

const athletes = useAthletesStore();
const todo = useTodoStore();
const settings = useSettingsStore();
const reviews = useReviewsStore();
const workouts = useWorkoutsStore();
const route = useRoute();
const router = useRouter();
const { status, checked } = useConnectionStatus();

const isSquad = computed(() => route.name === "home");
const athleteId = computed(() => (route.name === "athlete" ? String(route.params.id) : null));
const athleteName = computed(() => (athleteId.value && athletes.loaded ? fullName(athletes.athletes[athleteId.value]?.identity) || "(senza nome)" : ""));
const title = computed(() => (route.name === "settings" ? "Impostazioni" : route.name === "new-athlete" ? fullName(athletes.currentProfile?.identity) || "Nuovo atleta" : "Atleta"));

// ---------- Viste di Squadra ----------
const onlyTodo = computed(() => route.query.filtro === "da-fare");
const views = computed(() => [
  { label: "Tutti", count: todo.squad.length, on: !onlyTodo.value, query: {} },
  { label: "Da fare", count: todo.squad.filter((r) => r.items.length).length, on: onlyTodo.value, query: { filtro: "da-fare" } }
]);
const hasViews = computed(() => isSquad.value && todo.loaded && todo.squad.length > 0);

// ---------- Pagine di un atleta (ADR 0093) ----------
// Il Feedback non ha una voce sua: e' la settimana conclusa, e si apre dal pulsante o dalla sua settimana.
const PAGES = [
  { tab: "piano", label: "Settimana", icon: CalendarDays }, { tab: "panoramica", label: "Percorso", icon: Flag },
  { tab: "profilo", label: "Scheda", icon: UserRound }, { tab: "anomalie", label: "Anomalie", icon: TriangleAlert }
];
const page = computed(() => String(route.params.tab || "panoramica"));
const pages = computed(() => (athleteName.value ? PAGES.map((p) => ({ ...p, on: page.value === p.tab || (p.tab === "piano" && page.value === "feedback"), count: p.tab === "anomalie" ? anomalyCount.value : 0 })) : []));
const toPage = (tab: string) => ({ name: "athlete", params: { id: athleteId.value, tab } });

// ---------- Pulsante principale ----------
const dirty = computed(() => athletes.isDirty || settings.isDirty);
/** La voce porta dove si è già: si propone quella dopo. */
function isOpen(item: SquadItem): boolean {
  const to = router.resolve(item.act);
  if (to.params.tab !== page.value) return false;
  // Dopo «Rigenera» l'indirizzo ha ancora la versione di prima: conta la settimana.
  const weekOf = (id: unknown) => reviews.reviews.find((r) => r.id === id)?.period_start ?? id;
  if (item.kind === "feedback") return weekOf(to.query.feedback) === weekOf(route.query.feedback ?? reviews.current[0]?.id);
  return Object.entries(to.query).every(([k, v]) => route.query[k] === v);
}
const action = computed<SquadAction | null>(() => {
  if (isSquad.value && athletes.loaded && !athletes.sortedList.length) return { text: "Nuovo atleta", to: { name: "new-athlete" } };
  // Un pulsante solo: se la pagina ha il suo, quello viene prima.
  if (!todo.loaded || dirty.value || pageHasAction.value) return null;
  if (isSquad.value) return squadAction(todo.squad);
  return athleteId.value ? nextAction(todo.squad, athleteId.value, isOpen) : null;
});
const nothingToDo = computed(() => isSquad.value && todo.loaded && !todo.error && todo.squad.length > 0 && !action.value);
const hasBar = computed(() => dirty.value || pageHasAction.value || !!action.value || nothingToDo.value);

// ---------- Dati sempre aggiornati ----------
// «Da fare» si legge all'accesso e a ogni cambio di pagina (App.vue). Accendendo l'interruttore manca la settimana conclusa.
onMounted(() => { if (todo.loaded && !todo.lastWeek) void todo.refresh(); });
// Ciò che il coach sistema in una pagina sparisce dal pulsante senza cambiare pagina: un'approvazione di dieci sedute
// si rilegge una volta sola, alla fine.
const SETTLE_MS = 800;
let timer: ReturnType<typeof setTimeout> | undefined;
const soon = () => { clearTimeout(timer); timer = setTimeout(() => void todo.refresh(), SETTLE_MS); };
onBeforeUnmount(() => clearTimeout(timer));
const sessions = computed(() => [
  ...workouts.workouts.map((w) => [w.id, w.revision, w.status, w.needs_review, w.completed_at].join()),
  ...Object.values(workouts.syncRows).map((r) => [r?.workout_id, r?.state, r?.synced_revision, r?.pending_delete].join())
].join(";"));
const feedback = computed(() => reviews.reviews.map((r) => r.id + r.status).join());
// Aprendo un atleta sedute e feedback si leggono: non è una modifica.
watch([() => workouts.loadedFor, sessions], ([id, now], [before, old]) => { if (id && id === before && now !== old) soon(); });
watch([() => reviews.athleteId, () => reviews.loading, feedback], ([id, , now], [before, wasLoading, old]) => {
  if (id && id === before && !wasLoading && now !== old) soon();
});

// Rete assente o server che non risponde: si vedono gli ultimi dati letti, ma adesso non si salva (ADR 0088).
const network = computed(() => {
  if (status.value === "offline") return "Senza rete: vedi gli ultimi dati letti. Adesso non si salva e non si invia.";
  if (checked.value && status.value === "error") return "Il server non risponde: vedi gli ultimi dati letti.";
  return "";
});

const sameTab = (id: string) => ({ name: "athlete", params: { id, tab: route.params.tab || undefined } });
</script>

<template>
  <div class="nx-shell" :class="{ squad: isSquad, 'has-nav': hasViews || pages.length, 'has-bar': hasBar }">
    <header class="nx-top">
      <div class="nx-where">
        <RouterLink class="nx-home" :class="{ back: !isSquad }" :to="{ name: 'home' }" :aria-current="isSquad ? 'page' : undefined">
          <ChevronLeft v-if="!isSquad" :size="20" aria-hidden="true" />
          <svg v-else class="nx-mark" viewBox="16 9 224 224" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M44 233V107A84 84 0 1 1 128 191H100V233ZM128 79A28 28 0 1 0 128 135A28 28 0 1 0 128 79Z" /></svg>
          Squadra
        </RouterLink>
        <h1 v-if="isSquad || athleteName" class="visually-hidden">{{ athleteName || "Squadra" }}</h1>
        <h1 v-else class="nx-title">{{ title }}</h1>
        <div v-if="athleteName" class="nx-person">
          <PopMenu trigger-class="nx-person-button" :label="`${athleteName}, cambia atleta`">
            <template #trigger><span>{{ athleteName }}</span><ChevronDown :size="16" aria-hidden="true" /></template>
            <RouterLink v-for="a in athletes.sortedList" :key="a.id" :to="sameTab(a.id)" :aria-current="a.id === athleteId ? 'true' : undefined">{{ a.name }}</RouterLink>
            <hr />
            <RouterLink :to="{ name: 'new-athlete' }"><UserPlus :size="20" aria-hidden="true" />Nuovo atleta</RouterLink>
            <RouterLink :to="{ name: 'settings' }"><Settings2 :size="20" aria-hidden="true" />Impostazioni</RouterLink>
          </PopMenu>
        </div>
        <div v-if="hasViews" class="nx-views" role="group" aria-label="Atleti mostrati">
          <button v-for="v in views" :key="v.label" type="button" :aria-pressed="v.on" @click="router.replace({ query: v.query })">{{ v.label }} <span>{{ v.count }}</span></button>
        </div>
        <nav v-if="pages.length" class="nx-views nx-pages" aria-label="Pagine dell'atleta">
          <RouterLink v-for="p in pages" :key="p.tab" :to="toPage(p.tab)" :aria-current="p.on ? 'page' : undefined">{{ p.label }}<template v-if="p.count"> <span class="nx-count">{{ p.count }}</span><span class="visually-hidden"> da sistemare</span></template></RouterLink>
        </nav>
        <div v-if="isSquad" class="nx-tools">
          <RouterLink :to="{ name: 'new-athlete' }"><UserPlus :size="20" aria-hidden="true" /><span>Nuovo atleta</span></RouterLink>
          <RouterLink :to="{ name: 'settings' }"><Settings2 :size="20" aria-hidden="true" /><span>Impostazioni</span></RouterLink>
        </div>
        <div id="shell-status" class="nx-status"></div>
      </div>
      <div class="nx-bar">
        <div id="shell-actions"></div>
        <!-- Sulle pagine di un atleta il pulsante pieno è quello della pagina: qui si passa alla cosa dopo. -->
        <RouterLink v-if="action" class="nx-button" :class="{ solid: isSquad }" :to="action.to">{{ action.text }}</RouterLink>
        <p v-else-if="nothingToDo" class="nx-done">Niente da fare</p>
      </div>
    </header>
    <main :class="isSquad ? 'nx-main' : 'main'">
      <p v-if="network" class="nx-network" role="status"><CircleAlert :size="20" aria-hidden="true" /><span>{{ network }}</span></p>
      <slot />
    </main>
    <div v-if="hasViews" class="nx-nav" role="group" aria-label="Atleti mostrati">
      <button v-for="v in views" :key="v.label" type="button" :aria-pressed="v.on" @click="router.replace({ query: v.query })">{{ v.label }} <span>{{ v.count }}</span></button>
    </div>
    <nav v-if="pages.length" class="nx-nav nx-pages" aria-label="Pagine dell'atleta">
      <RouterLink v-for="p in pages" :key="p.tab" :to="toPage(p.tab)" :aria-current="p.on ? 'page' : undefined"><component :is="p.icon" :size="20" aria-hidden="true" /><span>{{ p.label }}<template v-if="p.count"> <span class="nx-count">{{ p.count }}</span><span class="visually-hidden"> da sistemare</span></template></span></RouterLink>
    </nav>
  </div>
</template>
