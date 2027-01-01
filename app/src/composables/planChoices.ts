// Le scelte di un piano non ancora chiesto (ADR 0094): restano nella scheda del browser, cosi' il coach puo' andare a
// guardare altro e ritrovarle. Non escono dal dispositivo e spariscono con «Esci», applicando o chiudendo la scheda.
import type { MinutesTargets } from "../domain/minutesPlan";
import type { ReplanScope } from "../domain/replanScope";
import type { GenerationKind } from "../stores/workouts";

export interface PlanChoices {
  kind: GenerationKind;
  /** Il primo giorno chiesto dal link: con un altro link si riparte. */
  link: string | null;
  fromDate: string;
  weeks: number;
  restart: boolean;
  scope: ReplanScope;
  reason: string;
  keep: Record<string, boolean>;
  levelEdited: boolean;
  targets: Partial<MinutesTargets>;
}
const PREFIX = "pcoach-scelte-piano:";
const keyOf = (athleteId: string, kind: GenerationKind) => `${PREFIX}${athleteId}:${kind}`;

export function readChoices(athleteId: string, kind: GenerationKind): PlanChoices | null {
  try { return JSON.parse(sessionStorage.getItem(keyOf(athleteId, kind)) ?? "null") as PlanChoices | null; } catch { return null; }
}
export function saveChoices(athleteId: string, kind: GenerationKind, json: string) {
  try { sessionStorage.setItem(keyOf(athleteId, kind), json); } catch { /* senza memoria del browser le scelte valgono finche' la pagina e' aperta */ }
}
export function forgetChoices(athleteId?: string, kind?: GenerationKind) {
  try {
    if (athleteId && kind) return sessionStorage.removeItem(keyOf(athleteId, kind));
    for (const key of Object.keys(sessionStorage).filter((k) => k.startsWith(PREFIX))) sessionStorage.removeItem(key);
  } catch { /* idem */ }
}
