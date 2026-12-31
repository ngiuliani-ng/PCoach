// Classificazione delle operazioni di "Sincronizza settimana" e stato di sincronizzazione di
// una seduta. Modulo puro condiviso: l'app lo usa per l'anteprima e i badge, l'Edge Function
// intervals-sync per ricontrollare ogni operazione prima di eseguirla.
import type { WorkoutContent } from "./structure.ts";
import { usesSweetSpot, validateWorkout } from "./structure.ts";
import { buildIntervalsEvent, intervalsPayloadHash } from "./intervals.ts";

export type WorkoutStatus = "draft" | "approved" | "cancelled" | "superseded";

export interface SyncRow {
  workout_id: string;
  remote_event_id: number | null;
  synced_revision: number;
  synced_date: string | null;
  remote_updated: string | null;
  state: "synced" | "error" | "removed" | "unlinked";
  pending_delete: boolean;
  create_uncertain: boolean;
  last_error: string | null;
  last_warning: string | null;
  /** Impronta del contenuto inviato (ADR 0032); null per gli invii precedenti all'impronta. */
  synced_hash?: string | null;
  /** Impronta dell'evento su Intervals.icu dopo l'invio (ADR 0082); null per gli invii precedenti. */
  remote_hash?: string | null;
}

export interface SyncableWorkout extends WorkoutContent {
  id: string;
  status: WorkoutStatus;
  revision: number;
  completed_at: string | null;
  needs_review: string | null;
}

export interface RemoteEventState {
  id: number;
  updated: string | null;
  /** Impronta di nome, testo, giorno e sport com'e' ora su Intervals.icu. */
  hash?: string | null;
  /** Giorno in cui l'evento e' ora sul calendario dell'atleta. */
  date?: string | null;
  /** Per un evento rimasto in un giorno che deve venire: e' abbinato a un'attivita'. null: non si e' potuto leggere. */
  paired?: boolean | null;
}

export interface RemoteSnapshot {
  events: RemoteEventState[];
  /** Id di eventi memorizzati in PCoach che Intervals.icu non ha piu' (404). */
  missingIds: number[];
}

export type SyncOpKind =
  | "create" // approvata, non ancora su Intervals.icu
  | "update" // approvata, modificata o spostata dopo l'ultimo invio, oppure invio precedente fallito
  | "conflict" // modificata su Intervals.icu dopo l'ultimo invio
  | "remote_missing" // l'evento non esiste piu' su Intervals.icu
  | "delete" // annullata o sostituita, ancora su Intervals.icu; oppure gia' svolta o passata, con l'evento in un giorno che deve venire
  | "same" // nulla da fare
  | "skip_draft" // da revisionare: non si invia
  | "skip_past" // approvata, ma il suo giorno e' passato: non si invia piu'
  | "blocked"; // struttura non valida o da verificare

export interface SyncOp {
  workoutId: string;
  kind: SyncOpKind;
  /** Dettaglio leggibile (motivo del blocco, revisioni, errore precedente). */
  detail: string;
  /** Per le operazioni con scelta: selezionata di default nell'anteprima. */
  selected: boolean;
}

export type LocalSyncState =
  | "none" // mai inviata
  | "synced"
  | "outdated" // revisione o data cambiate dopo l'invio, o contenuto da inviare diverso
  | "error"
  | "pending_delete"
  | "removed"
  | "unlinked";

/**
 * true se cio' che PCoach invierebbe oggi e' diverso da cio' che ha inviato: per esempio dopo una
 * correzione della conversione verso Intervals.icu. Le sedute svolte non si confrontano: il loro
 * evento e' abbinato all'attivita' e non si tocca (ADR 0032).
 */
export function contentChanged(w: SyncableWorkout, row: SyncRow | null | undefined): boolean {
  if (!row || row.remote_event_id == null || w.completed_at || w.status !== "approved") return false;
  return row.synced_hash !== intervalsPayloadHash(buildIntervalsEvent(w.id, w));
}

/**
 * L'evento e' stato cambiato a mano su Intervals.icu dopo l'ultimo invio. `updated` cambia anche quando
 * Intervals.icu ricalcola gli eventi (ad esempio per una soglia nuova): se nome, testo, giorno e sport sono quelli
 * inviati, non e' una modifica. Senza le due impronte vale il solo `updated`.
 */
export function changedRemotely(row: Pick<SyncRow, "remote_updated" | "remote_hash"> | null | undefined, event: RemoteEventState | undefined): boolean {
  if (!event?.updated || !row?.remote_updated || event.updated === row.remote_updated) return false;
  return !event.hash || !row.remote_hash || event.hash !== row.remote_hash;
}

/** La seduta e' arrivata sul calendario dell'atleta, anche se poi l'atleta l'ha tolta. Una creazione rimasta senza risposta non conta. */
export function wasSent(row: Pick<SyncRow, "remote_event_id" | "synced_revision"> & { state: string } | null | undefined): boolean {
  return !!row && row.state !== "removed" && (row.remote_event_id != null || row.synced_revision > 0);
}

/**
 * L'atleta aveva la seduta sul calendario per quel giorno (ADR 0090). No se non e' mai stata inviata, o se e' stata
 * anticipata in PCoach senza inviarla e sul calendario sta ancora in un giorno che deve venire.
 */
export function onCalendar(row: Parameters<typeof wasSent>[0] & { synced_date?: string | null } | null | undefined, plannedDate: string, today: string): boolean {
  return wasSent(row) && !(row!.synced_date && row!.synced_date > plannedDate && row!.synced_date >= today);
}

/** Seduta di un giorno passato che l'atleta non ha mai avuto: senza attivita' non e' una seduta mancata (ADR 0090). */
export function neverHad(w: Pick<SyncableWorkout, "status" | "planned_date" | "completed_at">, row: Parameters<typeof onCalendar>[0], today: string): boolean {
  return w.status === "approved" && !w.completed_at && w.planned_date < today && !onCalendar(row, w.planned_date, today);
}

/**
 * Evento rimasto in un giorno che deve venire per una seduta gia' svolta, o il cui giorno in PCoach e' passato: se resta,
 * l'atleta la rifa' (ADR 0090). Lo si propone da togliere, decide il coach.
 */
export function isLeftover(w: Pick<SyncableWorkout, "status" | "planned_date" | "completed_at">, eventDate: string | null | undefined, today: string): boolean {
  if (w.status !== "approved" || !eventDate || eventDate < today) return false;
  if (!w.completed_at) return w.planned_date < today;
  return eventDate > today || (w.planned_date < today && w.completed_at.slice(0, 10) < today);
}

/**
 * Stato di sincronizzazione noto senza interrogare Intervals.icu (per badge e filtri). Con `today`, una seduta passata e
 * non svolta non e' piu' da aggiornare ne' da riprovare, ma da togliere se e' rimasta in un giorno che deve venire (ADR 0090).
 */
export function localSyncState(w: SyncableWorkout, row: SyncRow | null | undefined, today: string | null = null): LocalSyncState | null {
  const active = w.status === "draft" || w.status === "approved";
  if (!row) return active ? "none" : null;
  if (row.pending_delete) return "pending_delete";
  if (today && w.status === "approved" && !w.completed_at && w.planned_date < today && row.state !== "unlinked") {
    if (row.remote_event_id == null || row.state === "removed") return "none";
    return isLeftover(w, row.synced_date, today) ? "pending_delete" : "synced";
  }
  // Tolta dal calendario e poi ripristinata: non c'e' piu' nessun evento, quindi e' da inviare come una mai inviata (ADR 0089).
  if (row.state === "removed") return active ? "none" : "removed";
  if (row.state === "unlinked") return active ? "unlinked" : null;
  // Una seduta svolta gia' su Intervals.icu non si tocca piu' (classifySyncOp): spostata o modificata
  // dopo l'invio non e' "da aggiornare" ne' da riprovare, perche' nessuna operazione partirebbe.
  if (w.completed_at && w.status === "approved" && row.remote_event_id != null) return "synced";
  if (row.state === "error") return "error";
  if (!active) return null;
  if (row.remote_event_id == null) return "none";
  if (w.revision > row.synced_revision || (row.synced_date && row.synced_date !== w.planned_date)) return "outdated";
  if (contentChanged(w, row)) return "outdated";
  return "synced";
}

/**
 * `blockReason`: zone o soglie non allineate con Intervals.icu (ADR 0033). Le sedute da creare o
 * aggiornare restano bloccate con il motivo; le rimozioni restano possibili. `sweetSpotReason`: SS
 * diversa da Intervals.icu, ferma solo le sedute che la usano (ADR 0063). `today`: serve per i giorni passati e per gli
 * eventi rimasti in un giorno che deve venire (ADR 0090); senza, non si guardano.
 */
export function classifySyncOp(
  w: SyncableWorkout,
  row: SyncRow | null | undefined,
  remote: RemoteSnapshot | null,
  blockReason: string | null = null,
  sweetSpotReason: string | null = null,
  today: string | null = null
): SyncOp | null {
  const op = (kind: SyncOpKind, detail = "", selected = true): SyncOp => ({ workoutId: w.id, kind, detail, selected });
  const remoteId = row?.remote_event_id ?? null;
  const missing = remoteId != null && !!remote?.missingIds.includes(remoteId);
  const remoteEvent = remoteId != null ? remote?.events.find((e) => e.id === remoteId) : undefined;

  if (w.status === "cancelled" || w.status === "superseded") {
    if (row?.pending_delete && remoteId != null) return op("delete", w.status === "superseded" ? "superseded" : "cancelled");
    return null;
  }
  if (w.status === "draft") return op("skip_draft", w.needs_review || "draft", false);

  // Gia' svolta o passata, ma sul calendario e' ancora in un giorno che deve venire. Un evento abbinato a un'attivita' non si tocca.
  if (today && row?.state !== "unlinked" && !missing && isLeftover(w, remoteEvent?.date, today) && remoteEvent?.paired === false) {
    return op("delete", w.completed_at ? "done" : "past");
  }
  // Un giorno passato non si invia piu': l'atleta non puo' farci nulla, e la seduta risulterebbe saltata.
  if (today && row?.state !== "unlinked" && !w.completed_at && w.planned_date < today) {
    return remoteId != null && classifyApproved().kind === "same" ? op("same", "", false) : op("skip_past", "", false);
  }

  // Approvata.
  // Una seduta gia' svolta non si tocca su Intervals.icu, nemmeno se e' da verificare: l'evento e' abbinato all'attivita'.
  if (w.completed_at) return op("same", "completed", false);
  const errors = validateWorkout(w);
  if (w.needs_review) return op("blocked", w.needs_review, false);
  if (Object.keys(errors).length) return op("blocked", Object.values(errors)[0], false);
  if (row?.state === "unlinked") return op("same", "unlinked", false);
  // Zone o soglie non allineate (ADR 0033): nulla da creare o aggiornare parte verso Intervals.icu.
  const result = classifyApproved();
  const reason = blockReason ?? (usesSweetSpot(w.structure) ? sweetSpotReason : null);
  if (reason && result.kind !== "same") return op("blocked", reason, false);
  return result;

  function classifyApproved(): SyncOp {
    if (remoteId == null) return op("create", row?.create_uncertain ? "uncertain" : row?.state === "error" ? "retry" : "");
    if (missing) return op("remote_missing", "", true);
    // Con l'impronta, un'altra modifica dell'atleta fra anteprima e conferma si nota.
    if (changedRemotely(row, remoteEvent)) return op("conflict", remoteEvent?.hash ?? "", true);
    if (row?.state === "error") return op("update", "retry");
    if (w.revision > (row?.synced_revision ?? 0)) return op("update", `${row?.synced_revision ?? 0}:${w.revision}`);
    if (row?.synced_date && row.synced_date !== w.planned_date) return op("update", "moved");
    if (contentChanged(w, row)) return op("update", "format");
    return op("same", "", false);
  }
}

export function classifyWeek(
  workouts: SyncableWorkout[],
  rows: Record<string, SyncRow | undefined>,
  remote: RemoteSnapshot | null,
  blockReason: string | null = null,
  sweetSpotReason: string | null = null,
  today: string | null = null
): SyncOp[] {
  return workouts
    .map((w) => classifySyncOp(w, rows[w.id], remote, blockReason, sweetSpotReason, today))
    .filter((o): o is SyncOp => o !== null);
}

/** Operazioni che "Sincronizza" eseguira' davvero, date le scelte del coach. */
export function isRunnable(op: SyncOp): boolean {
  if (op.kind === "create" || op.kind === "update") return true;
  if (op.kind === "conflict" || op.kind === "remote_missing" || op.kind === "delete") return op.selected;
  return false;
}
