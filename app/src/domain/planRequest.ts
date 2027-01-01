// A che punto e' una richiesta di piano (ADR 0094): in preparazione, da leggere, non riuscita, da incollare a mano. La
// riga di `plan_generations` la scrive il server, cosi' vale anche se la pagina e' stata chiusa. Funzioni pure.
import { PLAN_ANSWER_MS } from "@shared/claude/planAnswer.ts";

export interface RequestRow {
  id: string;
  athlete_id: string;
  kind: "initial" | "continue" | "regenerate";
  from_date: string;
  weeks: number;
  status: "proposed" | "applied" | "discarded" | "failed";
  /** null: la richiesta la porta a Claude il coach, a mano. */
  model: string | null;
  error: string | null;
  created_at: string;
  /** Claude ha risposto. */
  answered: boolean;
}
export type RequestState = "waiting" | "ready" | "manual" | "failed" | "closed";

/** Una richiesta non riuscita, o da incollare a mano, si ricorda per un giorno. */
export const REMEMBER_MS = 24 * 3_600_000;
export const NO_ANSWER = "Claude non ha risposto in tempo.";

export function requestState(r: RequestRow, today: string, now: number): RequestState {
  const age = now - Date.parse(r.created_at);
  const recent = age < REMEMBER_MS;
  if (r.from_date < today) return "closed";
  if (r.status === "failed") return recent ? "failed" : "closed";
  if (r.status !== "proposed") return "closed";
  if (r.answered) return "ready";
  if (!r.model) return recent ? "manual" : "closed";
  return age < PLAN_ANSWER_MS ? "waiting" : recent ? "failed" : "closed";
}

export interface CurrentRequest<T extends RequestRow> {
  row: T;
  state: Exclude<RequestState, "closed">;
  /** Quella nuova non e' riuscita: si rilegge la proposta di prima. */
  failed: T | null;
}

/** La richiesta che conta adesso: la piu' recente aperta; se non e' riuscita, la proposta di prima e' ancora li'. */
export function currentRequest<T extends RequestRow>(rows: T[], today: string, now: number): CurrentRequest<T> | null {
  const list = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((row) => ({ row, state: requestState(row, today, now) }));
  const open = list.find((x) => x.state === "waiting" || x.state === "ready" || x.state === "manual");
  // Un errore conta solo se dopo non e' successo altro.
  const failed = list[0]?.state === "failed" ? list[0].row : null;
  if (open) return { row: open.row, state: open.state as CurrentRequest<T>["state"], failed };
  return failed && { row: failed, state: "failed", failed };
}

// ---------- Perche' il coach l'ha scartata ----------
export const DISCARD_REASONS = [["carico", "Troppo carico"], ["giorni", "Giorni sbagliati"], ["sedute", "Sedute sbagliate"], ["prova", "Era una prova"]] as const;
export type DiscardReason = (typeof DISCARD_REASONS)[number][0];
const PREFIX = /^Proposta di prima scartata: [^.]*\.\s*/;
/** Dopo tanto tempo il motivo non dice piu' nulla. */
export const DISCARD_DAYS = 30;

/** Cio' che si scrive nella richiesta: come sta nella nota, cosi' il coach lo legge e lo corregge. */
export const discardText = (reason: DiscardReason | null): string | null => DISCARD_REASONS.find(([k]) => k === reason)?.[1].toLowerCase() ?? null;

/** La nota della richiesta dopo, con il motivo in testa. «Era una prova» e nessun motivo non aggiungono nulla. */
export function noteAfterDiscard(note: string, reason: string | null): string {
  const rest = note.replace(PREFIX, "");
  return reason && reason !== discardText("prova") ? `Proposta di prima scartata: ${reason}. ${rest}` : rest;
}

/** Il motivo dell'ultima proposta chiusa, se e' stata scartata da poco. */
export function lastDiscard(rows: Pick<RequestRow, "status" | "error" | "created_at">[], now: number): string | null {
  const last = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at)).find((r) => r.status === "applied" || r.status === "discarded");
  const known = DISCARD_REASONS.some(([k]) => discardText(k) === last?.error);
  return last?.status === "discarded" && known && now - Date.parse(last.created_at) < DISCARD_DAYS * 24 * 3_600_000 ? last.error : null;
}
