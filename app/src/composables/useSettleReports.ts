// Il coach risponde a una segnalazione cambiando le sedute e inviandole, o segnando un'assenza (ADR 0103): appena e' tutto
// arrivato all'atleta la segnalazione si chiude da se', da qualunque pagina della scheda sia partito l'invio. Solo con
// sedute lette dopo la segnalazione: quelle di prima, rimaste in memoria, direbbero una risposta che nessuno ha dato.
import { watch } from "vue";
import { useAthletesStore } from "../stores/athletes";
import { useReportsStore } from "../stores/reports";
import { useWorkoutsStore } from "../stores/workouts";
import { nextUi } from "./useNextUi";

export function useSettleReports() {
  const reports = useReportsStore();
  const workouts = useWorkoutsStore();
  const current = () => useAthletesStore().currentId;
  // `readAt` cambia a ogni lettura delle segnalazioni: cio' che non e' riuscito si riprova allora.
  watch(() => [nextUi.value && !workouts.loading && reports.isStale(current()), reports.readAt] as const, ([stale]) => { if (stale) void workouts.refreshQuietly(); }, { immediate: true });
  watch(() => [nextUi.value ? reports.ready(current()).map((x) => x.report.id).join() : "", reports.readAt] as const, ([ids]) => { if (ids) void reports.settle(current()); }, { immediate: true });
}
