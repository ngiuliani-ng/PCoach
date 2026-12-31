// Claude riceve la scheda salvata (decisione D-UX-4): con modifiche non salvate, prima di «Genera», «Prosegui» e
// «Ripianifica» si sceglie se salvarle. Una domanda sola, da qualunque pagina si parta (ADR 0093).
import { useAthletesStore } from "../stores/athletes";
import { choiceDialog } from "./useConfirmDialog";
import { showResultToast } from "./useToast";
import { useZoneChange } from "./useZoneChange";

export function useSavedProfile() {
  const athletes = useAthletesStore();
  const { saveProfile } = useZoneChange();
  /** true: si puo' proseguire. */
  return async function askToSave(): Promise<boolean> {
    if (!athletes.isDirty) return true;
    const choice = await choiceDialog(
      "La scheda dell'atleta ha modifiche non salvate. Claude riceve la scheda salvata: vuoi salvarle prima di generare?",
      [
        { value: "saved", label: "Genera con i dati salvati", tone: "secondary" },
        { value: "save", label: "Salva e genera", tone: "primary" }
      ]
    );
    if (choice !== "save") return !!choice;
    const result = await saveProfile();
    if (result.cancelled) return false;
    showResultToast(result);
    return result.ok;
  };
}
