// La parola accanto a una seduta della settimana (ADR 0092): una sola, la piu' importante. In ordine: com'e' andata,
// tolta, da verificare, non partita, bozza, da inviare, da controllare. Vuota: e' sul calendario e va tutto bene.
import { localSyncState, type SyncableWorkout, type SyncRow } from "@shared/workouts/sync.ts";
import { isPartlyDone } from "./workoutState";

export interface RowWord { text: string; tone: "plain" | "strong" | "broken" }

export function rowWord(w: SyncableWorkout & { completion_outcome?: string | null }, row: SyncRow | undefined, today: string, neverSent: boolean): RowWord | null {
  const word = (text: string, tone: RowWord["tone"] = "strong"): RowWord => ({ text, tone });
  if (w.status === "superseded") return null;
  if (w.status === "cancelled") {
    if (!row?.pending_delete) return word("tolta", "plain");
    return row.last_error ? word("non partita", "broken") : word("tolta, da inviare");
  }
  if (w.completed_at) return isPartlyDone(w) ? word("in parte") : word("svolta", "plain");
  // Una bozza passata non e' mai arrivata all'atleta: non e' «senza attivita'».
  if (w.planned_date < today) return word(w.status === "draft" || neverSent ? "mai inviata" : "senza attività");
  const state = localSyncState(w, row, today);
  // Prima di riprovare un invio la seduta va verificata: cosi' com'e' non partirebbe.
  if (w.needs_review) return word("da verificare");
  if (state === "error" && w.status === "approved") return word("non partita", "broken");
  if (w.status === "draft") return word("bozza");
  if (state === "none" || state === "outdated") return word("da inviare");
  return row?.last_warning ? word("da controllare") : null;
}
