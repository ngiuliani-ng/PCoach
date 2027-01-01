// Testi della cronologia di una seduta: un nome per evento e, se serve, cosa e' cambiato.
import type { WorkoutEventRecord } from "../stores/workouts";
import { formatDate } from "../constants";
import { formatMinutes } from "./workoutState";

type EventText = Pick<WorkoutEventRecord, "type" | "before" | "after" | "note">;

const EVENT_LABELS: Record<string, string> = {
  created: "Creata", edited: "Modificata", moved: "Spostata", approved: "Approvata", cancelled: "Annullata",
  superseded: "Sostituita", restored: "Ripristinata come bozza", plan_changed: "Passata a un altro piano",
  locked: "Bloccata per le rigenerazioni", unlocked: "Sbloccata", completed: "Segnata come svolta",
  uncompleted: "Segnata come non svolta", synced: "Intervals.icu", sync_failed: "Intervals.icu", remote_deleted: "Intervals.icu",
  manual_activity: "Intervals.icu", activity_rpe: "Intervals.icu", activities_chosen: "Attività scelte dal coach",
  activities_removed: "Nessuna attività, scelta dal coach", activities_automatic: "Tornata all'abbinamento automatico",
  activities_corrected: "Attività corretta da PCoach"
};
const FIELD_LABELS: Record<string, string> = {
  planned_date: "data", discipline: "disciplina", title: "nome", objective: "obiettivo", notes_for_athlete: "note",
  duration_min: "durata", structure: "struttura", primary_target: "metrica dei target"
};

export function eventLabel(e: EventText): string {
  // La nota di «completed» e' l'origine: intervals, manual o athlete.
  if (e.type === "completed" && e.note === "intervals") return "Svolta su Intervals.icu";
  if (e.type === "completed" && e.note === "manual") return "Segnata come svolta a mano";
  if (e.type === "completed" && e.note === "athlete") return "L'ha segnata svolta l'atleta";
  if (e.type === "activities_chosen" && e.after?.activity_ids?.length === 1) return "Attività scelta dal coach";
  return EVENT_LABELS[e.type] || e.type;
}

/** Nota da mostrare: quella del coach o di Intervals.icu, non l'origine dell'esecuzione. */
export function eventNote(e: EventText): string {
  return e.type === "completed" ? "" : e.note ?? "";
}

/** "2 attività, 45 min"; vuoto se la seduta non risultava svolta. */
function execution(s: EventText["before"]): string {
  const parts: string[] = [];
  const count = s?.activity_ids?.length ?? 0;
  if (count > 1) parts.push(`${count} attività`);
  if (s?.minutes != null) parts.push(formatMinutes(s.minutes * 60));
  return parts.join(", ");
}

/** Cosa segue il nome dell'evento, con la sua punteggiatura; vuoto se non c'e' altro da dire. */
export function eventDetail(e: EventText): string {
  if (e.type.startsWith("activities_")) {
    const [before, after] = [execution(e.before), execution(e.after)];
    return `${after ? `: ${after}` : ""}${before ? ` (prima ${before})` : ""}`;
  }
  if (!e.before || !e.after) return "";
  const [before, after] = [e.before as Record<string, unknown>, e.after as Record<string, unknown>];
  const changed = Object.keys(FIELD_LABELS)
    .filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
    .map((k) => (k === "planned_date" ? `data dal ${formatDate(String(before[k]), false)} al ${formatDate(String(after[k]), false)}` : FIELD_LABELS[k]));
  return changed.length ? `: ${changed.join(", ")}` : "";
}
