// Testi del feedback per il coach (ADR 0045, 0083): cifre, titolo, giudizi e segnali della settimana, calcolati
// da PCoach e non dal testo di Claude.
import type { FeedbackInput } from "@shared/feedback/contract.ts";
import { adherenceOf } from "@shared/feedback/adherence.ts";
import { judgeSession, sessionRpe, type Verdict, type VerdictKind } from "@shared/feedback/verdict.ts";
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

// ---------- Widget e riepiloghi della settimana (ADR 0046) ----------

export interface Kpi { label: string; value: string; detail: string }
type Input = Pick<FeedbackInput, "metrics" | "response" | "limitations"> & { sessions?: FeedbackInput["sessions"]; excluded?: Partial<FeedbackInput["excluded"]> };
interface Volume { planned_min: number; matched_min: number; volume_ratio: number | null }

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");
const it = (n: number, digits = 0) => n.toLocaleString("it-IT", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/**
 * Tre numeri sempre visibili nella sintesi per il coach: aderenza, sedute svolte, volume sulla settimana
 * prima. Didascalie brevi, senza punti mediani (ADR 0059).
 */
export function coachKpis(input: Input | null | undefined): Kpi[] {
  const m = input?.metrics;
  if (!m) return [];
  const a = adherenceOf(m);
  const s = m.sessions;
  const done = s.completed + s.moved;
  const unsent = input?.excluded?.never_sent ?? 0;
  const missing = [s.partial && `${s.partial} in parte`, s.not_recorded && `${s.not_recorded} senza attività`, s.substituted && `${s.substituted} con un altro sport`, unsent && `${unsent} mai ${unsent === 1 ? "inviata" : "inviate"}, non ${unsent === 1 ? "contata" : "contate"}`, s.unknown && `${s.unknown} non valutabili`, s.pending && `${s.pending} in programma`].filter(Boolean);
  const kpis: Kpi[] = [
    { label: "Aderenza", value: a.pct !== null ? `${a.pct}%` : "n.c.", detail: a.pct !== null ? `su ${m.completion_rate.denominator} valutabili` : a.reason === "no_past" ? "nessuna seduta passata" : "troppe non valutabili" },
    { label: "Sedute svolte", value: `${done} su ${s.assigned}`, detail: [...missing, s.extra ? `${s.extra} extra` : ""].filter(Boolean).join(", ") || "tutte svolte" }
  ];
  const t = m.trend;
  if (t?.endurance_minutes) {
    const e = t.endurance_minutes;
    kpis.push(t.comparable && e.change_pct !== null
      ? { label: "Volume", value: `${signed(e.change_pct)}%`, detail: `${it(e.current)} contro ${it(e.previous)} min` }
      : { label: "Volume", value: "—", detail: "non confrontabile" });
  }
  return kpis;
}

/**
 * Esito della settimana nell'intestazione (ADR 0059, 0062), in due colonne fisse: «Aderenza 75%» e
 * «3 su 4 svolte». Null senza dati (settimana saltata o in preparazione).
 */
export function weekOutcome(input: Input | null | undefined): { adherence: string; done: string } | null {
  const m = input?.metrics;
  if (!m) return null;
  const a = adherenceOf(m);
  const s = m.sessions;
  return { adherence: `Aderenza ${a.pct !== null ? `${a.pct}%` : "n.c."}`, done: `${s.completed + s.moved} su ${s.assigned} svolte` };
}

/** Riepilogo di «Volume e intensità» da chiuso: «Corsa 104%, Bici 44%». */
export function volumeSummary(input: Input | null | undefined, label: (d: string) => string): string {
  const rows = Object.entries((input?.metrics?.by_discipline ?? {}) as Record<string, Volume>).filter(([, v]) => v.planned_min > 0);
  return rows.map(([d, v]) => `${label(d)} ${v.volume_ratio === null ? "—" : `${Math.round(v.volume_ratio * 100)}%`}`).join(", ");
}

/** Riepilogo di «Benessere e carico» da chiuso: le variazioni sulla media di 28 giorni e il CTL. */
export function wellnessSummary(input: Input | null | undefined): string {
  const w = input?.response?.wellness;
  const parts: string[] = [];
  const add = (name: string, c: { change_pct: number | null } | null | undefined) => { if (c?.change_pct != null) parts.push(`${name} ${signed(c.change_pct)}%`); };
  add("HRV", w?.hrv as { change_pct: number | null } | null);
  add("riposo", w?.resting_hr as { change_pct: number | null } | null);
  add("sonno", w?.sleep_hours as { change_pct: number | null } | null);
  const ctl = input?.metrics?.load_status?.ctl_end;
  if (ctl != null) parts.push(`CTL ${it(ctl, 1)}`);
  return parts.join(", ");
}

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

// ---------- Giudizi, titolo e segnali (ADR 0083) ----------

type Judged = Pick<FeedbackInput, "metrics" | "response"> & { sessions?: SessionResult[]; activities?: FeedbackInput["activities"]; params?: unknown };

/** Giudizio salvato con la seduta; per i feedback preparati prima della 1.7.0 si ricava dagli stessi dati. */
export function verdictOf(s: SessionResult, input: Judged): Verdict | null {
  if (s.verdict !== undefined) return s.verdict;
  return judgeSession(s, sessionRpe(s.activity_ids ?? [], (input.activities ?? []) as never), resolveFeedbackParams(input.params));
}

const HEADLINE: [VerdictKind, string, string][] = [
  ["harder", "una facile troppo dura", "facili troppo dure"],
  ["low", "una di qualità sotto il previsto", "di qualità sotto il previsto"],
  ["too_much", "una di qualità oltre il previsto", "di qualità oltre il previsto"]
];
/** Titolo della settimana: «5 sedute su 6, una facile troppo dura». Vuoto senza sedute. */
export function weekHeadline(input: Judged | null | undefined): string {
  const s = input?.metrics?.sessions;
  if (!input || !s?.assigned) return "";
  if (!s.past) return "Nessuna seduta ancora da valutare";
  const kinds = (input.sessions ?? []).map((x) => verdictOf(x, input)?.kind);
  const notes = HEADLINE.flatMap(([kind, one, many]) => {
    const n = kinds.filter((k) => k === kind).length;
    return n ? [n === 1 ? one : `${n} ${many}`] : [];
  });
  return [`${s.completed + s.moved} ${s.completed + s.moved === 1 ? "seduta" : "sedute"} su ${s.past}`, ...notes].join(", ");
}

/** Minuti svolti nelle sedute e previsti, per disciplina: «Corsa 141 su 135 min». */
export function minutesByDiscipline(input: Input | null | undefined, label: (d: string) => string): { label: string; text: string }[] {
  return Object.entries((input?.metrics?.by_discipline ?? {}) as Record<string, Volume>).filter(([, v]) => v.planned_min > 0)
    .map(([d, v]) => ({ label: label(d), text: `${it(v.matched_min)} su ${it(v.planned_min)} min` }));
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

/** Che cosa guardare prima di decidere la settimana dopo: fatti, nessun suggerimento. */
export function weekSignals(input: Judged | null | undefined): string[] {
  if (!input?.metrics) return [];
  const s = input.metrics.sessions;
  const harder = (input.sessions ?? []).filter((x) => verdictOf(x, input)?.kind === "harder").length;
  const w = input.response?.wellness;
  const change = (name: string, c: { change_pct: number | null } | null | undefined) => (c?.change_pct != null ? [`${name} ${signed(c.change_pct)}% sulla media di 28 giorni`] : []);
  return [
    ...(s.not_recorded ? [`${s.not_recorded} ${s.not_recorded === 1 ? "seduta" : "sedute"} senza attività`] : []),
    ...(harder ? [harder === 1 ? "Una facile più dura del previsto" : `${harder} facili più dure del previsto`] : []),
    ...change("Sonno", w?.sleep_hours as { change_pct: number | null } | null),
    ...change("HRV", w?.hrv as { change_pct: number | null } | null)
  ];
}
