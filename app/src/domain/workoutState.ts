// Stati derivati di una seduta. I tre assi restano separati (ADR 0017):
// approvazione (salvata), esecuzione (derivata), sincronizzazione (workout_sync).
import { isActiveStatus } from "./regeneration";

/** "unrecorded": data passata e nessuna attivita' registrata. Non vuol dire "non svolta": il
 * sistema sa solo che non c'e' un'attivita' abbinata (dato mancante, non prestazione negativa). */
export type ExecState = "done" | "unrecorded" | "unsent" | "away" | "today" | "planned";

/** "unsent": giorno passato, ma la seduta non e' mai arrivata all'atleta (`neverSent` dello store, ADR 0090). "away": l'atleta era assente
 * e il coach non l'ha tenuta (`isOut` dello store delle assenze, ADR 0097). */
export function execState(w: { status: string; planned_date: string; completed_at: string | null }, today: string, neverSent = false, away = false): ExecState | null {
  if (!isActiveStatus(w.status)) return null;
  if (w.completed_at) return "done";
  if (w.planned_date < today) return neverSent ? "unsent" : away ? "away" : "unrecorded";
  if (w.planned_date === today) return "today";
  return "planned";
}

/** Svolta, ma molto meno del prescritto (esiti "partial" e "short" dell'abbinamento): decisione D-10. */
export function isPartlyDone(w: { completed_at: string | null; completion_outcome?: string | null }): boolean {
  return !!w.completed_at && (w.completion_outcome === "partial" || w.completion_outcome === "short");
}

/** Seduta che a oggi conta nel totale di «Svolte»: svolta, oppure approvata con la data passata. Quella di oggi non ancora
 * svolta si dice a parte; una bozza passata o una seduta mai inviata l'atleta non l'ha mai avuta, e non conta, come nel
 * feedback (ADR 0088, 0090). */
export function isDue(w: { status: string; planned_date: string; completed_at: string | null }, today: string, neverSent = false, away = false): boolean {
  const e = execState(w, today, neverSent, away);
  return e === "done" || (e === "unrecorded" && w.status !== "draft");
}

/** Conteggio di «Svolte» (ADR 0088): `due` = svolte + in parte + senza attivita'; `today`: quelle di oggi ancora da
 * svolgere; `unsent`: passate ma mai arrivate all'atleta, fuori da `due`. */
export interface ExecutionTally { done: number; partial: number; missing: number; due: number; today: number; unsent: number }
type Tallied = { status: string; planned_date: string; completed_at: string | null; completion_outcome?: string | null };

/**
 * Sedute svolte per intero fra quelle previste fino a ieri, piu' quelle di oggi gia' svolte: la stessa regola del
 * feedback, in ogni schermata (ADR 0088). «In parte» e «senza attivita'» sono contate a parte; le future no.
 */
export function executionTally<W extends Tallied>(workouts: W[], today: string, neverSent: (w: W) => boolean = () => false, away: (w: W) => boolean = () => false): ExecutionTally {
  const t: ExecutionTally = { done: 0, partial: 0, missing: 0, due: 0, today: 0, unsent: 0 };
  for (const w of workouts) {
    const e = execState(w, today, neverSent(w), away(w));
    if (e === "today") t.today++;
    if (e === "unsent") t.unsent++;
    if (!isDue(w, today, neverSent(w), away(w))) continue;
    t.due++;
    if (e === "unrecorded") t.missing++;
    else if (isPartlyDone(w)) t.partial++;
    else t.done++;
  }
  return t;
}

/** Cio' che «7 di 10» non dice: «2 in parte, 1 senza attività, oggi: 1 in programma»; "" se non c'e' altro. */
export function tallyDetail(t: ExecutionTally & { nodata?: number }): string {
  return [
    t.partial ? `${t.partial} in parte` : "", t.missing ? `${t.missing} senza attività` : "", t.nodata ? `${t.nodata} senza dati` : "", t.unsent ? `${t.unsent} mai ${t.unsent === 1 ? "inviata" : "inviate"}` : "", t.today ? `oggi: ${t.today} in programma` : ""
  ].filter(Boolean).join(", ");
}

/** Seduta riconosciuta da Intervals.icu a cui manca la fatica percepita: il coach puo' aggiungerla (ADR 0086). */
export function lacksRpe(w: { completed_at?: string | null; completion_source?: string | null; completed_activity_id?: string | null; activity_rpe?: number | null } | null | undefined): boolean {
  return !!w?.completed_at && w.completion_source === "intervals" && !!w.completed_activity_id && w.activity_rpe == null;
}

/** Riepilogo dell'attivita' abbinata: "42 min su 60 previsti, RPE 7". */
export function activitySummary(
  w: { activity_minutes?: number | null; activity_rpe?: number | null; completion_ratio?: number | null },
  plannedSeconds: number
): string {
  const parts: string[] = [];
  if (w.activity_minutes != null) parts.push(plannedSeconds > 0 ? `${formatMinutes(w.activity_minutes * 60)} su ${formatMinutes(plannedSeconds)} previsti` : formatMinutes(w.activity_minutes * 60));
  if (w.completion_ratio != null) parts.push(`${Math.round(w.completion_ratio * 100)}% del prescritto`);
  if (w.activity_rpe != null) parts.push(`RPE ${w.activity_rpe}`);
  return parts.join(", ");
}

export const ROLE_LABELS: Record<string, string> = {
  warmup: "Riscaldamento",
  work: "Lavoro",
  recovery: "Recupero",
  steady: "Continuo",
  cooldown: "Defaticamento"
};

export const TARGET_LABELS: Record<string, string> = {
  power: "Potenza",
  hr: "Frequenza cardiaca",
  pace: "Passo"
};

/** "1 h 05 min" / "45 min". */
export function formatMinutes(seconds: number): string {
  const m = Math.round(seconds / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`;
}

export function formatMeters(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1 })} km` : `${Math.round(meters)} m`;
}
