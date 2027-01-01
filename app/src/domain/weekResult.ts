// Com'e' andata una settimana (ADR 0093): un conto solo per il Feedback, il Percorso e lo Storico. Parte dalle sedute
// come sono adesso e ci aggiunge cio' che solo il feedback sa: il giudizio delle ripetute, i dati che mancano, le
// attivita' in piu'. Se dopo il feedback un esito e' cambiato, qui il numero e' gia' quello nuovo. Funzioni pure.
import type { FeedbackInput } from "@shared/feedback/contract.ts";
import type { FeedbackParams } from "@shared/feedback/params.ts";
import type { ActivityResult, SessionResult } from "@shared/feedback/types.ts";
import { judgeSession, type Verdict } from "@shared/feedback/verdict.ts";
import { isEasy } from "@shared/workouts/easy.ts";
import type { Discipline, WorkoutContent } from "@shared/workouts/structure.ts";
import { disciplineLabel } from "../constants";
import { verdictOf } from "./feedbackText";
import { dayText, hoursText } from "./sessionText";
import { execState, isPartlyDone } from "./workoutState";

/** "nodata": c'e' un'attivita' ma e' vuota o non si sa di quale seduta sia. "unsent": l'atleta non l'ha mai avuta. "away": era
 * assente, e il coach non l'ha tenuta. */
export type SessionGroup = "done" | "partial" | "missing" | "nodata" | "pending" | "unsent" | "away";

export interface LiveWorkout extends Pick<WorkoutContent, "discipline" | "structure" | "title"> {
  id: string;
  status: string;
  planned_date: string;
  completed_at: string | null;
  completion_source?: string | null;
  completed_by_athlete?: boolean;
  completion_outcome?: string | null;
  completed_activity_id?: string | null;
  activity_minutes?: number | null;
  activity_rpe?: number | null;
}

export interface SessionNow {
  id: string;
  date: string;
  discipline: Discipline;
  title: string;
  group: SessionGroup;
  /** Cio' che non e' andato come previsto, in due o tre parole. Vuoto: e' andata come previsto. */
  word: string;
  /** La frase con i numeri, per chi vuole sapere: «4 ripetute su 5 in zona, media 251 W». */
  detail: string;
  minutes: number | null;
  planned: number;
  rpe: number | null;
  /** Facile, svolta, e manca l'RPE per giudicarla: anche quando la parola dice altro, per esempio che e' piu' lunga. */
  noRpe: boolean;
  /** Diversa da com'era nel feedback: il messaggio non lo sa ancora. */
  changed: boolean;
}

export interface ExtraActivity { id: string; date: string; discipline: string; label: string; minutes: number }

export interface WeekCounts { done: number; partial: number; missing: number; nodata: number; pending: number; unsent: number; /** Giorni assente della settimana, anche senza sedute. */ away?: number }

export interface WeekResult {
  sessions: SessionNow[];
  extras: ExtraActivity[];
  counts: WeekCounts;
  /** Sedute che contano nel totale: svolte, in parte e senza attivita'. */
  due: number;
  /** Svolte su quelle che contano, in percentuale. Null: nessuna, o troppe senza dati. */
  adherence: number | null;
  /** Minuti svolti e previsti delle stesse sedute; quelle senza dati restano fuori da tutti e due. */
  minutes: number;
  planned: number;
  /** Cambiate dopo il feedback; anche quelle tolte o spostate, che nella settimana non ci sono piu'. */
  changed: SessionNow[];
}

type Judged = Pick<FeedbackInput, "metrics" | "response" | "sessions" | "activities">;

const GROUPS: Record<SessionResult["outcome"], SessionGroup> = {
  completed: "done", over: "done", moved: "done", partial: "partial", short: "partial", substituted: "missing", not_recorded: "missing",
  data_unavailable: "nodata", ambiguous: "nodata", pending: "pending"
};
const DAY = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** Le due o tre parole di una seduta svolta. */
function doneWord(v: Verdict | null, over: boolean): string {
  if (v?.kind === "low") return "qualità sotto il previsto";
  if (v?.kind === "too_much") return "qualità oltre il previsto";
  const beyond = [over && "più lunga", v?.kind === "harder" && "più dura"].filter(Boolean);
  if (beyond.length) return `${beyond.join(" e ")} del previsto`;
  if (v?.kind === "no_rpe") return "RPE mancante";
  return v?.kind === "no_data" || v?.kind === "not_judged" ? "senza giudizio" : "";
}

const OUTCOME_WORDS: Partial<Record<SessionGroup, string>> = { partial: "in parte", missing: "senza attività", nodata: "senza dati", pending: "in programma", unsent: "mai inviata", away: "assente" };

type JudgedSession = Pick<SessionResult, "outcome" | "confidence">;
/**
 * Dove conta una seduta adesso, uguale in ogni pagina (ADR 0093). Finche' non risulta svolta vale cio' che sa solo il
 * feedback: un'attivita' abbinata senza certezza, che sulla seduta non si scrive (ADR 0090), dati che non si leggono,
 * un'attivita' che non si sa di quale seduta sia.
 */
export function groupOf(w: Pick<LiveWorkout, "status" | "planned_date" | "completed_at" | "completion_outcome">, s: JudgedSession | null | undefined, today: string, neverSent: boolean, away = false): { group: SessionGroup; asJudged: boolean } {
  const e = execState(w, today, neverSent, away);
  const now: SessionGroup = e === "done" ? (isPartlyDone(w) ? "partial" : "done") : e === "unsent" || (e === "unrecorded" && w.status === "draft") ? "unsent" : e === "away" ? "away" : e === "unrecorded" ? "missing" : "pending";
  if (!s) return { group: now, asJudged: false };
  const then = GROUPS[s.outcome];
  const asJudged = then === now || ((now === "missing" || now === "away") && (then === "nodata" || s.confidence === "medium")) || (now === "unsent" && then !== "done" && then !== "partial") || (s.outcome === "moved" && !w.completed_at);
  return { group: asJudged ? then : now, asJudged };
}

export interface WeekResultInput {
  /** Le sedute di quella settimana, anche annullate. */
  workouts: LiveWorkout[];
  /** Una seduta dell'atleta, di qualunque settimana. Null: le sedute non sono ancora lette, e vale il feedback. */
  find: ((id: string) => LiveWorkout | undefined) | null;
  period: { start: string; end: string };
  input?: Judged | null;
  today: string;
  params: FeedbackParams;
  minutesOf: (w: LiveWorkout) => number;
  neverSent: (w: LiveWorkout) => boolean;
  /** La seduta e' in un giorno assente e non conta; quanti giorni assente ha la settimana (ADR 0097). */
  away?: (w: LiveWorkout) => boolean;
  daysAway?: number;
}

export function weekResult(o: WeekResultInput): WeekResult {
  const judged = new Map((o.input?.sessions ?? []).map((s) => [s.workout_id, s]));
  const live = o.workouts.filter((w) => w.status === "draft" || w.status === "approved");
  const seen = new Set(live.map((w) => w.id));
  const away = [...judged.values()].filter((s) => !seen.has(s.workout_id)).map((s) => fromJudged(s, o));
  // Tolta, sostituita o spostata in un'altra settimana dopo il feedback: qui non conta piu', come in Squadra e in Settimana.
  const sessions = [...live.map((w) => fromLive(w, judged.get(w.id) ?? null, o)), ...(o.find ? [] : away)].sort((a, b) => a.date.localeCompare(b.date));
  const gone = o.find ? away.map((s) => ({ ...s, word: goneWord(o.find!(s.id)), changed: true })) : [];
  const n = (g: SessionGroup) => sessions.filter((s) => s.group === g).length;
  const counts: WeekCounts = { done: n("done"), partial: n("partial"), missing: n("missing"), nodata: n("nodata"), pending: n("pending"), unsent: n("unsent"), ...(o.daysAway ? { away: o.daysAway } : {}) };
  const due = counts.done + counts.partial + counts.missing;
  const counted = sessions.filter((s) => s.group === "done" || s.group === "partial" || s.group === "missing");
  const readable = due > 0 && (counts.nodata / (due + counts.nodata)) * 100 <= o.params.unknown_max_share_pct;
  return {
    sessions, counts, due,
    extras: extrasOf(o.input),
    adherence: readable ? Math.round((counts.done / due) * 100) : null,
    // Un altro sport al suo posto non e' tempo svolto di quella seduta; segnata a mano senza minuti vale il previsto.
    minutes: Math.round(counted.reduce((t, s) => t + (s.group === "missing" ? 0 : s.minutes ?? s.planned), 0)),
    planned: Math.round(counted.reduce((t, s) => t + s.planned, 0)),
    changed: [...sessions.filter((s) => s.changed), ...gone]
  };
}

/** Dov'e' finita una seduta che nella settimana non c'e' piu'. */
function goneWord(w: LiveWorkout | undefined): string {
  if (!w) return "eliminata";
  if (w.status === "cancelled") return "tolta";
  return w.status === "superseded" ? "sostituita" : `spostata a ${dayText(w.planned_date)}`;
}

/** L'attivita' fatta quel giorno al posto della seduta: «fatta bici, 40 min». */
function insteadOf(s: SessionResult, input: Judged | null | undefined): string {
  const a = ((input?.activities ?? []) as ActivityResult[]).find((x) => x.substitutes === s.workout_id || s.activity_ids?.includes(x.activity_id));
  return a ? `fatta ${(a.discipline === "other" ? "un'altra attività" : disciplineLabel(a.discipline)).toLowerCase()}, ${hoursText(a.minutes)}` : "fatto un altro sport";
}

function fromJudged(s: SessionResult, o: WeekResultInput): SessionNow {
  const group = GROUPS[s.outcome];
  const v = verdictOf(s, { ...o.input!, params: o.params } as never);
  return {
    id: s.workout_id, date: s.date, discipline: s.discipline, title: s.title || disciplineLabel(s.discipline), group,
    word: group === "done" ? doneWord(v, s.outcome === "over") : s.outcome === "substituted" ? insteadOf(s, o.input) : OUTCOME_WORDS[group]!,
    detail: v?.text ?? "", minutes: s.done_minutes, planned: s.planned_minutes ?? 0, rpe: s.rpe ?? null, noRpe: group === "done" && v?.kind === "no_rpe", changed: false
  };
}

/**
 * Rigenerare cambierebbe qualcosa: c'e' un'attivita', e sta nella settimana. Il server legge solo quella: un lungo di
 * domenica fatto lunedi', o una seduta segnata a mano senza attivita', resterebbero com'erano (ADR 0088).
 */
function serverWouldSee(w: LiveWorkout, period: { start: string; end: string }): boolean {
  if (!w.completed_at || !w.completed_activity_id) return false;
  if (w.completion_source !== "intervals") return true;
  const day = DAY(w.completed_at);
  return day >= period.start && day <= period.end;
}

function fromLive(w: LiveWorkout, s: SessionResult | null, o: WeekResultInput): SessionNow {
  const { group: now, asJudged } = groupOf(w, s, o.today, o.neverSent(w), o.away?.(w));
  const planned = s?.planned_minutes ?? o.minutesOf(w);
  const base = { id: w.id, date: w.planned_date, discipline: w.discipline, title: w.title || disciplineLabel(w.discipline), planned };
  if (s && asJudged) {
    const rpe = s.rpe ?? w.activity_rpe ?? null;
    const old = fromJudged(s, o);
    // L'RPE arrivato dopo da' il giudizio subito, con la stessa regola del server (ADR 0086).
    if (old.noRpe && w.activity_rpe != null) {
      const v = judgeSession({ ...s, verdict: undefined }, w.activity_rpe, o.params);
      return { ...old, ...base, word: doneWord(v, s.outcome === "over"), detail: v?.text ?? "", rpe, noRpe: false, changed: true };
    }
    return { ...old, ...base, rpe, minutes: s.done_minutes ?? w.activity_minutes ?? null };
  }
  const minutes = w.activity_minutes ?? null;
  const rpe = w.activity_rpe ?? null;
  const changed = !!s && (now === "done" || now === "partial" ? serverWouldSee(w, o.period) : true);
  if (now !== "done") return { ...base, group: now, word: OUTCOME_WORDS[now]!, detail: "", minutes, rpe, noRpe: false, changed };
  const over = w.completion_outcome === "over";
  // Segnata a mano: RPE e minuti li ha scritti il coach o l'atleta. Non c'e' altro da giudicare.
  const easy = w.completion_source !== "manual" && w.discipline !== "strength" && isEasy(w);
  const v = easy ? judgeSession({ outcome: "completed", discipline: w.discipline, easy: true, activity_ids: [] } as unknown as SessionResult, rpe, o.params) : null;
  // Una seduta di qualita' svolta dopo il feedback: le ripetute le legge solo il server.
  const unread = !!s && changed && !easy && w.discipline !== "strength" && w.completion_source !== "manual";
  return { ...base, group: now, word: doneWord(v, over) || (unread ? "senza giudizio" : ""), detail: v?.text ?? (w.completion_source === "manual" ? (w.completed_by_athlete ? "L'ha segnata l'atleta" : "Segnata a mano") : ""), minutes, rpe, noRpe: v?.kind === "no_rpe", changed };
}

const EXTRA = new Set(["extra", "out_of_plan", "other"]);
function extrasOf(input: Judged | null | undefined): ExtraActivity[] {
  return ((input?.activities ?? []) as ActivityResult[]).filter((a) => EXTRA.has(a.classification))
    .map((a) => ({ id: a.activity_id, date: a.date, discipline: a.discipline, label: a.discipline === "other" ? "Altra attività" : disciplineLabel(a.discipline), minutes: a.minutes }))
    .sort((x, y) => x.date.localeCompare(y.date));
}

/** Ore di una settimana per le barre: previste anche quelle ancora da fare, svolte fino ad adesso. */
export function weekMinutes(r: WeekResult): { planned: number; done: number } {
  return { planned: Math.round(r.planned + r.sessions.reduce((t, s) => t + (s.group === "pending" ? s.planned : 0), 0)), done: r.minutes };
}

/** Solo cio' che non e' andato come previsto: «2 in parte, 1 senza attività, 1 diversa dal previsto». */
export function weekWords(r: WeekResult): string {
  const other = r.sessions.filter((s) => s.group === "done" && / previsto$/.test(s.word)).length;
  return [restText({ ...r.counts, pending: 0 }), other && `${other} ${other === 1 ? "diversa" : "diverse"} dal previsto`].filter(Boolean).join(", ");
}

/** I numeri accanto alla parola: «4 ripetute su 5 in zona, media 251 W, RPE 7». Senza ripetere la parola. */
export function sessionNote(s: Pick<SessionNow, "detail" | "rpe">): string {
  const rest = s.detail.replace(/^(più dura del previsto|facile come previsto|RPE mancante|riuscita)(, |$)/i, "");
  return [rest, s.rpe !== null && !/\bRPE \d/.test(rest) ? `RPE ${s.rpe}` : ""].filter(Boolean).join(", ");
}

/** «assente tutta la settimana», «2 giorni assente». */
export const awayText = (days: number): string => (days >= 7 ? "assente tutta la settimana" : days === 1 ? "1 giorno assente" : `${days} giorni assente`);

/** Cio' che «7 di 10 svolte» non dice: «2 in parte, 1 senza attività, 1 senza dati». */
export function restText(c: WeekCounts): string {
  return [
    c.partial && `${c.partial} in parte`, c.missing && `${c.missing} senza attività`, c.nodata && `${c.nodata} senza dati`,
    c.unsent && `${c.unsent} mai ${c.unsent === 1 ? "inviata" : "inviate"}`, c.pending && `${c.pending} in programma`,
    c.away && awayText(c.away)
  ].filter(Boolean).join(", ");
}

/** «7 di 10 svolte»; vuoto se non c'e' ancora niente da contare. */
export const doneText = (r: Pick<WeekResult, "counts" | "due">): string => (r.due ? `${r.counts.done} di ${r.due} svolte` : "");
