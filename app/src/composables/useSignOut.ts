// «Esci»: chiede delle modifiche non salvate, chiude la sessione e toglie i dati dalla memoria, così chi usa dopo lo
// stesso dispositivo non li trova. Una sessione scaduta da sola non passa di qui: le modifiche in corso restano.
import { nextTick } from "vue";
import { confirmLeaveProfile, confirmLeaveSettings } from "../router";
import { forgetChoices } from "./planChoices";
import { useAbsencesStore } from "../stores/absences";
import { useAthletesStore } from "../stores/athletes";
import { useAuthStore } from "../stores/auth";
import { usePlanRequestsStore } from "../stores/planRequests";
import { useReviewsStore } from "../stores/reviews";
import { useSettingsStore } from "../stores/settings";
import { useTodoStore } from "../stores/todo";
import { useWorkoutsStore } from "../stores/workouts";

export async function signOut() {
  if (!(await confirmLeaveProfile()) || !(await confirmLeaveSettings())) return;
  await useAuthStore().signOut();
  await nextTick();
  for (const store of [useAthletesStore(), useTodoStore(), useSettingsStore(), useAbsencesStore()]) store.forget();
  forgetChoices();
  for (const store of [useWorkoutsStore(), useReviewsStore(), usePlanRequestsStore()]) store.$reset();
}
