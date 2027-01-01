// La vasca dell'atleta (ADR 0099). Uno step a distanza finisce a bordo solo se e' un multiplo della vasca; PCoach lo dice e
// non arrotonda. Senza una scelta vanno bene tutte e due le vasche: multipli di 50 m. Modulo puro.
import { flattenSteps, type WorkoutContent } from "./structure.ts";

export type PoolLength = 25 | 50;
interface PoolLike { swimming?: { pool_length_m?: number | null } | null }

export const poolOf = (t: PoolLike | null | undefined): PoolLength => (t?.swimming?.pool_length_m === 25 ? 25 : 50);

export function poolIssue(w: Pick<WorkoutContent, "discipline" | "structure">, pool: PoolLength): string | null {
  if (w.discipline !== "swimming") return null;
  for (const s of flattenSteps(w.structure)) {
    if (s.duration.type === "distance" && s.duration.meters > 0 && s.duration.meters % pool !== 0) return `${s.duration.meters} m non va in una vasca da ${pool} m.`;
  }
  return null;
}
/** Un motivo scritto da `poolIssue`. */
export const isPoolIssue = (reason: string): boolean => /^[\d.]+ m non va in una vasca da (25|50) m\.$/.test(reason);
