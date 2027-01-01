// Una richiesta dell'atleta si chiude da se' quando la scheda salvata la contiene (ADR 0104), da qualunque pagina si salvi.
import { watch } from "vue";
import { useAthletesStore } from "../stores/athletes";
import { useProposalsStore } from "../stores/proposals";
import { sameVersion } from "./useDirtyState";
import { showToast } from "./useToast";

export function useSettleProposals() {
  const athletes = useAthletesStore();
  const proposals = useProposalsStore();
  watch(() => [athletes.currentId, athletes.baselineSnapshot, athletes.isDirty, proposals.readAt] as const, ([id, , dirty]) => {
    if (!id) return;
    const name = athletes.athletes[id]?.identity.nome?.trim() || "L'atleta";
    void proposals.settle(id, athletes.athletes[id], dirty, sameVersion(athletes.savedHere, athletes.rowVersions[id])).then((late) => {
      if (late.includes("replaced")) showToast(`${name} intanto ha cambiato la richiesta. La scheda è salvata con quella di prima: guarda quella nuova.`, "error");
      else if (late.length) showToast(`${name} intanto ha ritirato la richiesta. La scheda è salvata con la modifica: se non serve più, rimettila com'era.`, "error");
    });
  }, { immediate: true });
}
