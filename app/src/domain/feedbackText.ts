// Testi del feedback per il coach (ADR 0045, 0083): stato, confronti e giudizi della settimana, calcolati
// da PCoach e non dal testo di Claude.
import type { FeedbackInput } from "@shared/feedback/contract.ts";
import { judgeSession, sessionRpe, type Verdict } from "@shared/feedback/verdict.ts";
import { resolveFeedbackParams } from "@shared/feedback/params.ts";
import { AWAY, NOTHING_BEFORE, type SessionResult } from "@shared/feedback/types.ts";

/** Stato di una settimana come lo legge il coach: badge della scheda e tooltip dell'andamento. */
export function reviewStatusLabel(r: { status: string; skip_reason?: string | null }): string {
  if (r.status === "draft") return "Da approvare";
  if (r.status === "approved") return "Approvato";
  if (r.status === "pending" || r.status === "analyzed") return "In preparazione";
  if (r.status === "skipped") return r.skip_reason === AWAY ? "Assente, niente da valutare" : "Nessuna seduta da valutare";
  return "Non riuscito";
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");

/** Confronto con la settimana prima, o perche' non si puo' fare. I feedback salvati prima della 1.9.1 dicevano il motivo sbagliato. */
export function trendText(t: FeedbackInput["metrics"]["trend"] | null | undefined): { change: string | null; expected: string; reason: string } | null {
  const e = t?.endurance_minutes;
  if (!t || !e) return null;
  const x = t.expected_change_pct;
  if (t.comparable && e.change_pct !== null) return { change: `${signed(e.change_pct)}%`, expected: x ? `atteso da ${signed(x.min_pct)}% a ${signed(x.max_pct)}%` : "", reason: t.comparison_reason };
  // Un altro motivo (gara, settimana in corso, fuori dal piano) viene prima.
  const stands = /non significativo/.test(t.comparison_reason);
  return { change: null, expected: "", reason: !stands && e.previous === 0 ? NOTHING_BEFORE : t.comparison_reason.replace(/: confronto.*$/, "") };
}

// ---------- Giudizi e valori che si sono mossi (ADR 0083, 0093) ----------

type Judged = Pick<FeedbackInput, "metrics" | "response"> & { sessions?: SessionResult[]; activities?: FeedbackInput["activities"]; params?: unknown };

/** Giudizio salvato con la seduta; per i feedback preparati prima della 1.7.0 si ricava dagli stessi dati. */
export function verdictOf(s: SessionResult, input: Judged): Verdict | null {
  if (s.verdict !== undefined) return s.verdict;
  return judgeSession(s, sessionRpe(s.activity_ids ?? [], (input.activities ?? []) as never), resolveFeedbackParams(input.params));
}

/** Oltre questa variazione sulla media di 28 giorni il valore si vede accanto alla forma; sotto e' rumore di tutti i giorni. */
const BODY: [name: string, key: "sleep_hours" | "hrv" | "resting_hr", from: number][] = [["sonno", "sleep_hours", 10], ["HRV", "hrv", 10], ["frequenza a riposo", "resting_hr", 5]];
/** «HRV −12%»: solo i valori della settimana che si sono mossi davvero. Fatti, nessuna diagnosi. */
export function bodyChanges(input: Judged | null | undefined): { name: string; change: string }[] {
  const w = input?.response?.wellness as Record<string, { change_pct: number | null } | null> | null | undefined;
  return BODY.flatMap(([name, key, from]) => {
    const pct = w?.[key]?.change_pct;
    return pct != null && Math.abs(pct) >= from ? [{ name, change: `${signed(pct)}%` }] : [];
  });
}
