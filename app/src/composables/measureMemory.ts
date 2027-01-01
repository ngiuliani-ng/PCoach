// Cio' che la scelta della misura ricorda da una visita all'altra della Scheda (ADR 0105), per atleta e sport: la misura
// salvata vista l'ultima volta, quella di prima del cambio e l'ultimo passaggio di sedute. «Esci» la svuota.
import { reactive } from "vue";
import type { MeasureSwitch } from "../domain/measureSwitch";

export interface MeasureMemory { seen?: string; was?: string; undo?: { what: MeasureSwitch; after: Map<string, number>; was?: string } }
export const measureMemories = reactive<Record<string, MeasureMemory>>({});
export function forgetMeasures(): void {
  for (const k of Object.keys(measureMemories)) delete measureMemories[k];
}
