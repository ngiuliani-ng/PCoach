// Navigazione (decisione del coach D-UX-5): atleta, vista della scheda, Impostazioni, pannello della
// seduta e dialoghi del piano stanno nell'URL. Ricaricare o riaprire la PWA riporta alla stessa vista,
// e «indietro» chiude pannelli e dialoghi invece di uscire dall'app.
// Cronologia con hash: GitHub Pages non riscrive i percorsi, un ricaricamento su /PCoach/atleta/...
// darebbe 404.
import { createRouter, createWebHashHistory, type RouteLocationNormalized, type Router } from "vue-router";
import InvitePage from "./components/athlete/InvitePage.vue";
import AthleteEditor from "./components/domain/AthleteEditor.vue";
import SettingsPage from "./components/domain/SettingsPage.vue";
import SquadPage from "./components/domain/SquadPage.vue";
import { useAthletesStore } from "./stores/athletes";
import { useSettingsStore } from "./stores/settings";
import { useReviewsStore } from "./stores/reviews";
import { choiceDialog } from "./composables/useConfirmDialog";
import { showResultToast } from "./composables/useToast";
import { endLeaving, startLeaving } from "./composables/useLeaving";
import { useZoneChange } from "./composables/useZoneChange";
import { saveSettings } from "./composables/useSettingsSave";
import { fullName } from "./constants";

export type AthleteTab = "panoramica" | "piano" | "feedback" | "profilo";

export const router = createRouter({
  history: createWebHashHistory(),
  // Una pagina nuova si apre dall'inizio, «indietro» torna dov'era.
  scrollBehavior(to, from, saved) {
    const samePage = to.name === from.name && to.params.id === from.params.id && (to.params.tab || "panoramica") === (from.params.tab || "panoramica");
    if (samePage && !opensOver(to, from)) return false;
    return saved ?? { top: 0 };
  },
  routes: [
    { path: "/", name: "home", component: SquadPage },
    // Le pagine dell'atleta (ADR 0102): le mostra AthleteApp, e per il coach App.vue torna alla Squadra.
    { path: "/settimana", name: "own-week", component: SquadPage, meta: { own: true } },
    { path: "/gara", name: "own-race", component: SquadPage, meta: { own: true } },
    { path: "/messaggi", name: "own-messages", component: SquadPage, meta: { own: true } },
    { path: "/tu", name: "own-data", component: SquadPage, meta: { own: true } },
    { path: "/impostazioni", name: "settings", component: SettingsPage },
    { path: "/atleta/nuovo", name: "new-athlete", component: AthleteEditor },
    // Le anomalie stanno in cima a ogni pagina (ADR 0109): un indirizzo salvato prima apre la Settimana.
    { path: "/atleta/:id/anomalie", redirect: (to) => ({ name: "athlete", params: { id: to.params.id, tab: "piano" } }) },
    { path: "/atleta/:id/:tab(panoramica|piano|feedback|profilo)?", name: "athlete", component: AthleteEditor },
    // Si apre anche senza essere entrati (App.vue): il codice vale una volta sola, e si consuma scegliendo la password (ADR 0101).
    { path: "/invito/:token", name: "invite", component: InvitePage },
    { path: "/:pathMatch(.*)*", redirect: "/" }
  ]
});

/** Nella stessa pagina: un'altra vista o un altro feedback; sul telefono anche una seduta, una settimana o una parte, che la coprono. */
function opensOver(to: RouteLocationNormalized, from: RouteLocationNormalized): boolean {
  const changed = (key: string) => to.query[key] !== from.query[key];
  if (changed("vista") || changed("feedback") || changed("modifica") || (to.name === "own-messages" && changed("settimana"))) return true;
  return window.matchMedia("(max-width: 759px)").matches && (changed("seduta") || changed("voce") || changed("parte") || (to.query.vista === "storico" && changed("settimana")));
}

/** Scheda (atleta o bozza) mostrata da una rotta, o null se la rotta non mostra una scheda. */
function profileKey(route: RouteLocationNormalized): string | null {
  if (route.name === "new-athlete") return "nuovo";
  if (route.name === "athlete") return String(route.params.id);
  return null;
}

/**
 * Uscita dalla scheda con modifiche non salvate (decisione D-UX-1): salvare, scartare o restare.
 * true se si puo' proseguire.
 */
export async function confirmLeaveProfile(): Promise<boolean> {
  if (!(await confirmLeaveFeedbackText())) return false;
  const athletes = useAthletesStore();
  if (!athletes.isDirty) return true;
  const name = fullName(athletes.currentProfile?.identity) || "nuovo atleta";
  const choice = await choiceDialog(
    `Hai modifiche non salvate alla scheda di ${name}.`,
    [
      { value: "save", label: "Salva e continua" },
      { value: "discard", label: "Esci senza salvare" }
    ],
    "Resta"
  );
  if (choice === "discard") {
    athletes.discardChanges();
    return true;
  }
  if (choice === "save") {
    const result = await useZoneChange().saveProfile();
    if (result.cancelled) return false;
    showResultToast(result);
    return result.ok;
  }
  return false;
}

/**
 * Testo di un feedback in bozza non ancora salvato (ADR 0038): si prova a salvarlo subito; se il
 * salvataggio non riesce, il coach sceglie se uscire perdendo le correzioni o restare.
 */
async function confirmLeaveFeedbackText(): Promise<boolean> {
  const reviews = useReviewsStore();
  if (!reviews.hasUnsavedText || (await reviews.flushAllTexts())) return true;
  const choice = await choiceDialog(
    "Le correzioni al testo del feedback non sono state salvate.",
    [{ value: "discard", label: "Esci senza salvare" }],
    "Resta"
  );
  if (choice !== "discard") return false;
  reviews.discardTexts();
  return true;
}

/** Uscita dalle Impostazioni con modifiche non salvate: stesse scelte della scheda. */
export async function confirmLeaveSettings(): Promise<boolean> {
  const settings = useSettingsStore();
  if (!settings.isDirty) return true;
  const choice = await choiceDialog(
    "Hai modifiche non salvate nelle Impostazioni.",
    [
      { value: "save", label: "Salva e continua" },
      { value: "discard", label: "Esci senza salvare" }
    ],
    "Resta"
  );
  if (choice === "discard") {
    settings.discardChanges();
    return true;
  }
  if (choice === "save") {
    const result = await saveSettings();
    if (result.cancelled) return false;
    showResultToast(result);
    return result.ok;
  }
  return false;
}

export function installNavigationGuards(r: Router) {
  r.beforeEach(async (to, from) => {
    // Il feedback aveva una sezione nella Panoramica: un link salvato prima (?feedback=ID) apre il Feedback (ADR 0046).
    if (to.name === "athlete" && (!to.params.tab || to.params.tab === "panoramica") && typeof to.query.feedback === "string") {
      return { name: "athlete", params: { ...to.params, tab: "feedback" }, query: to.query, replace: true };
    }
    // Prima navigazione (apertura o ricaricamento): niente da proteggere.
    if (!from.matched.length) return true;
    const fromKey = profileKey(from);
    if (fromKey && fromKey !== profileKey(to)) {
      startLeaving();
      if (!(await confirmLeaveProfile())) return false;
    }
    if (from.name === "settings" && to.name !== "settings") {
      startLeaving();
      if (!(await confirmLeaveSettings())) return false;
    }
    return true;
  });
  r.afterEach((to, _from, failure) => {
    endLeaving(!!failure);
    // vue-router chiama afterEach anche per le navigazioni non avvenute (annullate dalla guardia con
    // «Resta» o con un salvataggio rifiutato, superate da un'altra, duplicate): la rotta resta quella di
    // prima e la bozza non va chiusa (audit A-28).
    if (failure) return;
    // Una bozza di nuovo atleta vive solo nella sua rotta: uscendo (gia' confermato) si chiude.
    const athletes = useAthletesStore();
    if (to.name !== "new-athlete" && athletes.currentId === null && athletes.currentProfile) athletes.closeEditor();
  });
}
