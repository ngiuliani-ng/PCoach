// La parola accanto a una seduta della settimana (ADR 0092): una sola, la piu' importante. In ordine: com'e' andata,
// tolta, da decidere, da verificare, non partita, bozza, da inviare, da controllare. Vuota: e' sul calendario e va tutto bene.
import { localSyncState, type SyncableWorkout, type SyncRow } from "@shared/workouts/sync.ts";
import type { SessionGroup } from "./weekResult";
import { isPartlyDone } from "./workoutState";

export interface RowWord { text: string; tone: "plain" | "strong" | "broken" }

/** `group`: dove conta la seduta (`groupOf`), se la settimana ha un feedback che ne sa di piu'. */
export function rowWord(w: SyncableWorkout & { completion_outcome?: string | null }, row: SyncRow | undefined, today: string, neverSent: boolean, group?: SessionGroup): RowWord | null {
  const word = (text: string, tone: RowWord["tone"] = "strong"): RowWord => ({ text, tone });
  if (w.status === "superseded") return null;
  if (w.status === "cancelled") {
    if (!row?.pending_delete) return word("tolta", "plain");
    return row.last_error ? word("non partita", "broken") : word("tolta, da inviare");
  }
  if (w.completed_at) return isPartlyDone(w) ? word("in parte") : word("svolta", "plain");
  // Una bozza passata non e' mai arrivata all'atleta: non e' «senza attivita'».
  if (w.planned_date < today) {
    if (group === "done") return word("svolta", "plain");
    if (group === "away") return word("assente", "plain");
    if (group === "partial") return word("in parte");
    // L'atleta la vede ancora, in un giorno che deve venire: si decide nel riepilogo (ADR 0090).
    if (w.status === "approved" && localSyncState(w, row, today) === "pending_delete") return word("da decidere");
    if (group === "nodata") return word("senza dati");
    return word((group ? group === "unsent" : w.status === "draft" || neverSent) ? "mai inviata" : "senza attività");
  }
  const state = localSyncState(w, row, today);
  // Prima di riprovare un invio la seduta va verificata: cosi' com'e' non partirebbe.
  if (w.needs_review) return word("da verificare");
  if (state === "error" && w.status === "approved") return word("non partita", "broken");
  if (w.status === "draft") return word("bozza");
  if (state === "none" || state === "outdated") return word("da inviare");
  return row?.last_warning ? word("da controllare") : null;
}
