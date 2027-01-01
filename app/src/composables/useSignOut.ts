// «Esci»: chiede delle modifiche non salvate, chiude la sessione e toglie i dati dalla memoria, così chi usa dopo lo
// stesso dispositivo non li trova. Una sessione scaduta da sola non passa di qui: le modifiche in corso restano.
import { nextTick } from "vue";
import { confirmLeaveProfile, confirmLeaveSettings } from "../router";
import { forgetMeasures } from "./measureMemory";
import { forgetChoices } from "./planChoices";
import { disablePush } from "./usePush";
import { forgetKeys } from "./useIntervalsSync";
import { forgetUnmarked } from "./useZoneChange";
import { useAbsencesStore } from "../stores/absences";
import { useAccessStore } from "../stores/access";
import { useRacesStore } from "../stores/races";
import { useReportsStore } from "../stores/reports";
import { useAthletesStore } from "../stores/athletes";
import { useAuthStore } from "../stores/auth";
import { usePlanRequestsStore } from "../stores/planRequests";
import { useReviewsStore } from "../stores/reviews";
import { useProposalsStore } from "../stores/proposals";
import { useSettingsStore } from "../stores/settings";
import { useTodoStore } from "../stores/todo";
import { useWorkoutsStore } from "../stores/workouts";

/** false se si e' scelto di restare. */
export async function signOut(): Promise<boolean> {
  if (!(await confirmLeaveProfile()) || !(await confirmLeaveSettings())) return false;
  // Prima della sessione: serve per dirlo al server. Chi usa dopo il dispositivo non riceve le notifiche di un altro.
  await disablePush();
  await useAuthStore().signOut();
  await nextTick();
  for (const store of [useAthletesStore(), useTodoStore(), useSettingsStore(), useAbsencesStore(), useRacesStore(), useAccessStore(), useReportsStore(), useProposalsStore()]) store.forget();
  forgetChoices();
  forgetMeasures();
  forgetUnmarked();
  forgetKeys();
  for (const store of [useWorkoutsStore(), useReviewsStore(), usePlanRequestsStore()]) store.$reset();
  return true;
}
