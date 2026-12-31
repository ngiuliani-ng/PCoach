// «Segna come svolta» con l'RPE, da qualunque pagina: la seduta si segna qui e, con la chiave, si registra su Intervals.icu.
import { useWorkoutsStore } from "../stores/workouts";
import { showToast } from "./useToast";

export function useMarkDone() {
  const store = useWorkoutsStore();
  return async function markDone(id: string, rpe: number): Promise<boolean> {
    const r = await store.markDone(id, rpe);
    if (!r.ok) showToast(r.message, "error");
    else if (r.value.icu === "failed") showToast(`Seduta segnata come svolta, ma non registrata su Intervals.icu: ${r.value.icuMessage}`, "error");
    else showToast(r.value.icu === "created" ? "Seduta segnata come svolta e registrata su Intervals.icu." : "Seduta segnata come svolta.");
    return r.ok;
  };
}
