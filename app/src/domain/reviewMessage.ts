// Il messaggio per l'atleta (ADR 0093): quale testo vale, se va mandato di nuovo e quale si puo' riprendere.
// Un messaggio approvato si corregge: finche' il coach non lo approva di nuovo la correzione sta in `coach_text`, e
// l'atleta ha ancora quello di prima. Funzioni pure.
import type { ReviewStatus } from "@shared/feedback/pipeline.ts";

export interface MessageRow {
  id: string;
  athlete_id: string;
  period_start: string;
  revision: number;
  status: ReviewStatus;
  output_text: string | null;
  coach_text: string | null;
  coach_text_at: string | null;
  approved_at: string | null;
}

/** Scritto dopo l'approvazione. Prima della 1.39.0 `coach_text` restava anche dopo aver approvato: quello non conta. */
const fixedAfter = (r: MessageRow) => !!r.approved_at && !!r.coach_text_at && Date.parse(r.coach_text_at) > Date.parse(r.approved_at);

/** Correzione di un messaggio approvato, non ancora approvata a sua volta. */
export function pendingFix(r: MessageRow): string | null {
  if (r.status !== "approved" || r.coach_text === null || r.coach_text.trim() === (r.output_text ?? "").trim()) return null;
  return fixedAfter(r) ? r.coach_text : null;
}

/** Il testo da mostrare nel campo. */
export const messageText = (r: MessageRow): string => (r.status === "approved" ? pendingFix(r) ?? r.output_text : r.coach_text ?? r.output_text) ?? "";

/** «da ricopiare»: approvato, poi corretto; all'atleta va mandato di nuovo. */
export type MessageState = "draft" | "approved" | "again";
export function messageState(r: MessageRow, text: string): MessageState {
  if (r.status !== "approved") return "draft";
  return text.trim() === (r.output_text ?? "").trim() ? "approved" : "again";
}

const versionsBefore = (rows: MessageRow[], r: MessageRow) => rows
  .filter((x) => x.athlete_id === r.athlete_id && x.period_start === r.period_start && x.revision < r.revision && x.status === "superseded" && !!messageBefore(x))
  .sort((a, b) => b.revision - a.revision);
const messageBefore = (r: MessageRow) => ((r.approved_at && !fixedAfter(r) ? r.output_text : r.coach_text ?? r.output_text) ?? "").trim();

/** L'ultimo testo prima di «Rigenera», se e' diverso da quello di adesso. */
export function previousText(rows: MessageRow[], r: MessageRow): string | null {
  const text = versionsBefore(rows, r)[0];
  return text && messageBefore(text) !== (r.output_text ?? "").trim() ? messageBefore(text) : null;
}

/** Quello che l'atleta ha gia' ricevuto, mentre il nuovo aspetta l'approvazione. */
export function approvedBefore(rows: MessageRow[], r: MessageRow): string | null {
  return r.status === "approved" ? null : versionsBefore(rows, r).find((x) => x.approved_at)?.output_text ?? null;
}

/** Mai approvato, e nel frattempo e' arrivato quello dopo: non e' piu' una cosa da fare. */
export function notSent(rows: MessageRow[], r: MessageRow): boolean {
  return r.status === "draft" && rows.some((x) => x.athlete_id === r.athlete_id && (x.status === "draft" || x.status === "approved") && x.period_start > r.period_start);
}
