// Stati derivati di una seduta. I tre assi restano separati (ADR 0017):
// approvazione (salvata), esecuzione (derivata), sincronizzazione (workout_sync).
import { workoutTotals, type WorkoutContent } from "@shared/workouts/structure.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { isActiveStatus } from "./regeneration";

/** Durata minima della scala della barra mini: una lista di sedute brevi non riempie la barra. */
export const MINI_BAR_MIN_SECONDS = 3600;

/**
 * Riferimento della barra mini in una lista di sedute (ADR 0055): la seduta piu' lunga fra quelle con
 * struttura occupa tutta la barra, le altre in proporzione, con un minimo di 60 minuti.
 */
export function miniBarScaleSeconds(
  workouts: Pick<WorkoutContent, "discipline" | "duration_min" | "structure">[],
  pace?: PaceContext | null
): number {
  let max = MINI_BAR_MIN_SECONDS;
  for (const w of workouts) {
    if (!w.structure?.steps?.length) continue;
    max = Math.max(max, workoutTotals(w, pace).seconds);
  }
  return max;
}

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

/** Durata breve per i badge: "42 min", "1 h 05". */
function shortMinutes(m: number): string {
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`;
}

/**
 * Testo del badge d'esecuzione (ADR 0056). Con `plannedSeconds` (la riga della seduta) l'esito dice anche i
 * minuti svolti su quelli previsti: "Svolta 42/49 min", "Svolta in parte 20/49 min", "Svolta 1 h 32/1 h 40".
 * Senza minuti dell'attivita' (segnata a mano) solo "Svolta". Null se la seduta non ha ancora un esito.
 */
export function execBadgeText(
  w: { status: string; planned_date: string; completed_at: string | null; completion_outcome?: string | null; activity_minutes?: number | null },
  today: string,
  plannedSeconds?: number,
  neverSent = false,
  away = false
): string | null {
  const e = execState(w, today, neverSent, away);
  if (e === "unsent") return "Mai inviata";
  if (e === "away") return "Assente";
  if (e === "unrecorded") return "Non registrata";
  if (e !== "done") return null;
  const label = isPartlyDone(w) ? "Svolta in parte" : "Svolta";
  if (plannedSeconds == null || w.activity_minutes == null) return label;
  const done = Math.round(w.activity_minutes);
  const planned = Math.round(plannedSeconds / 60);
  if (!planned) return `${label} ${shortMinutes(done)}`;
  const pair = done < 60 && planned < 60 ? `${done}/${planned} min` : `${shortMinutes(done)}/${shortMinutes(planned)}`;
  return `${label} ${pair}`;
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

/**
 * Glossario degli stati (audit UI/UX di ottobre 2026, D-03): un nome per concetto, senza parole con la
 * stessa radice su assi diversi. Badge, filtri, anomalie e feedback usano queste etichette.
 */
export const STATE_LABELS = {
  /** Seduta proposta e non ancora approvata. */
  draft: "Bozza",
  approved: "Approvata",
  cancelled: "Annullata",
  superseded: "Sostituita",
  /** Seduta che viola un vincolo o va ricontrollata (needs_review): non si invia. */
  needsReview: "Da verificare",
  /** Feedback settimanale pronto, in attesa dell'approvazione del coach. */
  reviewDraft: "Da approvare"
} as const;

/** Numero progressivo delle modifiche di una seduta o di un feedback. */
export const versionLabel = (n: number) => `Versione ${n}`;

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
