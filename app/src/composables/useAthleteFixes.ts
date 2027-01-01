// Che cosa non va per l'atleta aperto, nella riga in cima alle sue pagine (ADR 0109): le stesse cose di Squadra, nello
// stesso ordine, e i controlli che non si sono potuti fare. Ogni voce porta dove si sistema.
import { computed, watch, type Ref } from "vue";
import { useRoute, useRouter, type RouteLocationRaw } from "vue-router";
import { PLAN_PAGES } from "../constants";
import { withPart } from "../domain/profileView";
import { isFix, type SquadLink } from "../domain/squad";
import { useAthletesStore } from "../stores/athletes";
import { useReviewsStore } from "../stores/reviews";
import { useSettingsStore } from "../stores/settings";
import { useTodoStore } from "../stores/todo";
import { useWorkoutsStore } from "../stores/workouts";
import type { IcuAlignment } from "./useIcuAlignment";

export interface Fix {
  key: string;
  text: string;
  detail?: string;
  broken: boolean;
  /** Dove si sistema; manca se ci si è già. */
  to?: RouteLocationRaw;
  /** Più sedute, o più sport, uno per uno. */
  links?: SquadLink[];
  /** Una lettura da rifare, invece di un posto dove andare. */
  retry?: () => unknown;
}

export function useAthleteFixes(alignment: IcuAlignment, keyInvalid: Ref<boolean>) {
  const athletes = useAthletesStore();
  const reviews = useReviewsStore();
  const settings = useSettingsStore();
  const todo = useTodoStore();
  const workouts = useWorkoutsStore();
  const route = useRoute();
  const router = useRouter();

  const isHere = (to: RouteLocationRaw) => {
    const r = router.resolve(to);
    const now = withPart(route.query);
    return r.path === route.path && Object.entries(r.query).every(([k, v]) => now[k] === v);
  };
  const tab = computed(() => String(route.params.tab || "panoramica"));
  const planning = computed(() => tab.value === "piano" && PLAN_PAGES.has(String(route.query.dialogo)));
  /** La pagina aperta dice gia' che i suoi dati non si sono letti, con il suo «Riprova»: qui non si ripete. */
  const saidHere = computed(() => (tab.value === "piano" && !!workouts.loadError) || (tab.value === "feedback" && (!!reviews.loadError || reviews.stale)));
  watch(saidHere, (now) => { if (!now && todo.error) void todo.refresh(); });
  const settingsDown = computed(() => !settings.ready && !!settings.loadError);
  const zonesDown = computed(() => !!alignment.apiKey.value && alignment.unread.value && !keyInvalid.value);
  /** Un «Riprova» solo rilegge tutto cio' che non si e' letto: di solito mancava la rete. */
  function again() {
    const id = athletes.currentId;
    if (todo.error) void todo.refresh();
    if (zonesDown.value) void alignment.load();
    if (settingsDown.value) void settings.load();
    if (workouts.loadError) void workouts.reload();
    if (reviews.loadError && id) void reviews.load(id);
  }
  /** Ciò che non si è potuto leggere: l'elenco può essere incompleto. */
  const unread = computed<Fix[]>(() => {
    if (!athletes.currentId || saidHere.value) return [];
    const out: Fix[] = [];
    const add = (key: string, text: string) => out.push({ key, text, broken: true, retry: again });
    if (todo.error) add("unread-todo", "Cose da fare non lette");
    if (zonesDown.value) add("unread-zones", "Zone e soglie non controllate");
    if (settingsDown.value && !planning.value) add("unread-settings", "Impostazioni non lette");
    if (workouts.loadError) add("unread-workouts", "Sedute non lette");
    if (reviews.loadError) add("unread-reviews", "Feedback non letti");
    return out;
  });
  const fixes = computed<Fix[]>(() => {
    const row = todo.squad.find((r) => r.id === athletes.currentId);
    const items = (row?.items ?? []).filter((i) => isFix(i, tab.value) && (i.broken || i.links || !isHere(i.to)));
    return [
      ...items.map((i) => ({ key: i.key, text: i.text, detail: i.detail, broken: i.broken, links: i.links, ...(isHere(i.to) ? {} : { to: i.to }) })),
      ...unread.value
    ];
  });
  return { fixes };
}
