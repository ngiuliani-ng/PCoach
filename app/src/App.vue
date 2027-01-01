<script setup lang="ts">
// Shell principale: sidebar + area di lavoro, scelta dalla rotta (vedi router.ts).
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useAthletesStore } from "./stores/athletes";
import { useSettingsStore } from "./stores/settings";
import { useReviewsStore } from "./stores/reviews";
import { useAuthStore } from "./stores/auth";
import { useTodoStore } from "./stores/todo";
import { useAccessStore } from "./stores/access";
import { setReadGuard } from "./services/intervals";
import { useMobileSidebar } from "./composables/useMobileSidebar";
import { forceNextStyle, nextUi } from "./composables/useNextUi";
import { claimPush } from "./composables/usePush";
import AppShell from "./components/shell/AppShell.vue";
import AthleteApp from "./components/athlete/AthleteApp.vue";
import AthleteSidebar from "./components/domain/AthleteSidebar.vue";
import LoginView from "./components/domain/LoginView.vue";
import ToastHost from "./components/ui/ToastHost.vue";
import ConfirmDialog from "./components/ui/ConfirmDialog.vue";
import { Menu } from "lucide-vue-next";
import { fullName } from "./constants";
import { hasUnsaved } from "./composables/useUnsaved";

const athletes = useAthletesStore();
const settings = useSettingsStore();
const auth = useAuthStore();
const todo = useTodoStore();
const route = useRoute();
const router = useRouter();
const sidebarToggleEl = ref<HTMLElement | null>(null);
const {
  open: mobileSidebarOpen,
  isMobile,
  openSidebar: openMobileSidebar,
  closeSidebar: closeMobileSidebar,
} = useMobileSidebar({ sidebarId: "athlete-sidebar", toggleEl: sidebarToggleEl });

// Chiudere o ricaricare la pagina con modifiche non salvate: avviso del browser (decisione D-UX-1).
const reviews = useReviewsStore();
function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!athletes.isDirty && !settings.isDirty && !reviews.hasUnsavedText && !hasUnsaved()) return;
  event.preventDefault();
  event.returnValue = "";
}
onMounted(() => {
  auth.init();
  window.addEventListener("beforeunload", onBeforeUnload);
});
onBeforeUnmount(() => window.removeEventListener("beforeunload", onBeforeUnload));

// Chi e' entrato (ADR 0101): gli store del coach si caricano solo per il coach.
setReadGuard((id) => useAccessStore().mayRead(id));
const inviting = computed(() => route.name === "invite");
const waiting = computed(() => auth.loading || (auth.isAuthenticated && !auth.role && !auth.roleError));
const notCoach = computed(() => auth.isAuthenticated && !waiting.value && !auth.isCoach);
watchEffect(() => forceNextStyle(inviting.value || notCoach.value));
// Ognuno le sue pagine (ADR 0102): un indirizzo dell'altro porta all'inizio.
watchEffect(() => {
  if (!auth.role || inviting.value || !route.name || route.name === "home") return;
  if (auth.isCoach ? route.meta.own : notCoach.value && !route.meta.own) void router.replace({ name: "home" });
});
watch(
  () => auth.isCoach,
  (ok) => {
    if (ok) {
      athletes.init();
      settings.load();
      void todo.refresh();
      void claimPush(true);
    } else athletes.stopPolling();
  },
  { immediate: true }
);

// Titolo del documento (scheda del browser, cronologia, annuncio del cambio pagina): dice dove si è
// (audit A-11). Formato «Pagina – Atleta – PCoach».
const TAB_TITLES: Record<string, string> = { panoramica: "Panoramica", piano: "Piano", feedback: "Feedback", profilo: "Profilo", anomalie: "Anomalie" };
const NEXT_TITLES: Record<string, string> = { ...TAB_TITLES, panoramica: "Percorso", piano: "Settimana", profilo: "Scheda" };
const OWN_TITLES: Record<string, string> = { home: "Oggi", "own-week": "Settimana", "own-race": "Gara", "own-messages": "Messaggi", "own-data": "I tuoi dati" };
const PLAN_PAGES = new Set(["genera", "prosegui", "ripianifica"]);
const pageTitle = (tab: string) => (!nextUi.value ? TAB_TITLES[tab] : tab === "piano" && PLAN_PAGES.has(String(route.query.dialogo)) ? "Piano" : tab === "panoramica" && route.query.vista === "storico" ? "Storico" : NEXT_TITLES[tab]);
watchEffect(() => {
  const parts: string[] = [];
  if (inviting.value) parts.push("Invito");
  else if (!auth.loading && !auth.isAuthenticated) parts.push("Accesso");
  else if (notCoach.value) parts.push(auth.role === "athlete" ? OWN_TITLES[String(route.name)] ?? "Oggi" : "Accesso");
  else if (route.name === "home") parts.push(nextUi.value ? "Squadra" : "Da fare");
  else if (route.name === "settings") parts.push("Impostazioni");
  else if (route.name === "new-athlete") parts.push("Nuovo atleta");
  else if (route.name === "athlete") {
    parts.push(pageTitle(String(route.params.tab || "panoramica")) ?? "Scheda");
    const name = fullName(athletes.athletes[String(route.params.id)]?.identity);
    if (name) parts.push(name);
  }
  document.title = [...parts, "PCoach"].join(" – ");
});

// Su mobile ogni cambio di pagina chiude l'elenco degli atleti. Il «Da fare» si rilegge: quello che il
// coach ha sistemato sparisce dalla home e dal numero accanto all'atleta (D-01).
watch(() => route.path, () => {
  closeMobileSidebar();
  if (auth.isCoach) void todo.refresh();
});
// «Da fare» lasciata aperta (la PWA dalla domenica al lunedi') si rilegge tornando sulla finestra, al massimo una
// volta ogni 30 secondi (ADR 0088).
let lastTodo = 0;
let readingTodo = false;
async function refreshTodo() {
  if (readingTodo || document.visibilityState !== "visible" || !auth.isCoach || Date.now() - lastTodo < 30_000) return;
  readingTodo = true;
  try {
    await todo.refresh();
    // Al risveglio la rete puo' non essere pronta: una lettura fallita si ritenta al prossimo ritorno.
    if (!todo.error) lastTodo = Date.now();
  } finally {
    readingTodo = false;
  }
}
onMounted(() => {
  window.addEventListener("focus", refreshTodo);
  document.addEventListener("visibilitychange", refreshTodo);
});
onBeforeUnmount(() => {
  window.removeEventListener("focus", refreshTodo);
  document.removeEventListener("visibilitychange", refreshTodo);
});
</script>

<template>
  <div v-if="waiting" class="app-loading">
    <p>Caricamento…</p>
  </div>
  <RouterView v-else-if="inviting" />
  <LoginView v-else-if="!auth.isAuthenticated" />
  <template v-else-if="notCoach">
    <AthleteApp />
    <ToastHost />
    <ConfirmDialog />
  </template>
  <template v-else-if="nextUi">
    <AppShell><RouterView /></AppShell>
    <ToastHost />
    <ConfirmDialog />
  </template>
  <div v-else class="app">
    <button
      v-show="!mobileSidebarOpen"
      ref="sidebarToggleEl"
      type="button"
      class="sidebar-toggle"
      :aria-expanded="mobileSidebarOpen"
      aria-controls="athlete-sidebar"
      aria-label="Apri la barra laterale"
      @click="openMobileSidebar"
    ><Menu :size="20" aria-hidden="true" /></button>
    <Transition name="backdrop-fade">
      <div v-if="mobileSidebarOpen" class="sidebar-backdrop" aria-hidden="true" @click="closeMobileSidebar"></div>
    </Transition>
    <!-- Su telefono la barra chiusa e' inerte (niente Tab, niente lettore di schermo) e, aperta, rende inerte
         il contenuto sotto lo sfondo: il focus resta nel drawer (audit A-02, A-12). -->
    <AthleteSidebar :class="{ open: mobileSidebarOpen }" :inert="(isMobile && !mobileSidebarOpen) || undefined" @close="closeMobileSidebar" />
    <main class="main" :inert="(isMobile && mobileSidebarOpen) || undefined">
      <RouterView />
    </main>
    <ToastHost />
    <ConfirmDialog />
  </div>
</template>

<style scoped>
.app-loading {
  min-height: calc(100vh - var(--titlebar-h));
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>
