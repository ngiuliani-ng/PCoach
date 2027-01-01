// Che cosa vede l'atleta in PCoach (ADR 0102): solo cio' che ha sul calendario, nella versione e nel giorno in cui gli e'
// arrivato. Bozze, modifiche non inviate e cio' che il coach scrive per se' non escono dal server. Funzioni pure: le usa
// athlete-app, e l'app per i tipi.
import type { OwnLoad } from "./ownLoad.ts";
import type { OwnCard, OwnProposal } from "./proposals.ts";
import type { Mood, OwnReport, SessionSaid } from "./reports.ts";
import { SENT_COLUMNS, type SentRow, type VersionEvent } from "../feedback/assigned.ts";
import { addDaysISO, daysBetween, weekStartISO } from "../workouts/calendar.ts";
import { type PlanWithWeeks, type StoredWeekMeta, weekPlanOf } from "../workouts/planWeek.ts";
import type { WorkoutContent } from "../workouts/structure.ts";
import { type WorkoutStatus, wasSent } from "../workouts/sync.ts";
import type { LogEntry, ThresholdsLike } from "../workouts/thresholds.ts";
import type { ZoneModels } from "../workouts/zoneModels.ts";

/** Cio' che arriva sul calendario. L'obiettivo no (`intervalsDescription`): lo scrive il coach per se', e qui non esce. */
type SentContent = Omit<WorkoutContent, "objective">;
/** Una seduta com'e' nel database, con la sua riga di Intervals.icu. */
export interface StoredSession extends SentContent {
  id: string;
  status: WorkoutStatus;
  revision: number;
  slot: number;
  completed_at: string | null;
  completion_source: string | null;
  completion_outcome: string | null;
  completed_activity_id: string | null;
  completed_by_athlete: boolean;
  activity_minutes: number | null;
  activity_rpe: number | null;
  athlete_rpe: number | null;
}
/** «Fatta» solo perche' l'ha detto l'atleta: puo' ancora cambiare idea. Non piu' se il coach l'ha registrata, o ha scritto un altro sforzo. */
export const isOnlySaid = (w: Pick<StoredSession, "completed_by_athlete" | "completed_activity_id" | "activity_rpe" | "athlete_rpe">): boolean =>
  !!w.completed_by_athlete && !w.completed_activity_id && w.activity_rpe === w.athlete_rpe;
export type SentState = SentRow & { pending_delete: boolean };
export const OWN_SENT_COLUMNS = `${SENT_COLUMNS}, pending_delete`;
export const OWN_SESSION_COLUMNS = "id, status, revision, slot, planned_date, discipline, title, notes_for_athlete, duration_min, structure, primary_target, completed_at, completion_source, completion_outcome, completed_activity_id, completed_by_athlete, activity_minutes, activity_rpe, athlete_rpe";

/** Cio' che l'atleta ha fatto di una seduta. `mine`: l'ha detto lui, senza orologio, e puo' ancora cambiare idea. */
export interface OwnDone { minutes: number | null; rpe: number | null; partial: boolean; mine: boolean }
export interface OwnSession extends SentContent { id: string; slot: number; done: OwnDone | null; /** Che cosa ne ha scritto lui (ADR 0103). */ said: SessionSaid | null }
export type StoredSaid = SessionSaid & { workout_id: string };
export const OWN_SAID_COLUMNS = "workout_id, said, minutes, rpe, words";

const PARTIAL = new Set(["partial", "short"]);

/** La versione arrivata all'atleta di chi e' stata cambiata dopo l'invio: va letta dalla cronologia. */
export function versionsNeeded(rows: { workout: StoredSession; sent: SentState | null }[]): string[] {
  return rows.filter(({ workout: w, sent }) => wasSent(sent) && sent!.synced_revision > 0 && w.revision > sent!.synced_revision).map(({ workout }) => workout.id);
}

/** Il giorno in cui l'atleta la vede, o null se non l'ha. */
function seenDay(w: StoredSession, sent: SentState | null, today: string): string | null {
  const active = w.status === "approved" || w.status === "draft";
  // Svolta: e' successo. Spostata dal coach senza inviare e fatta nel giorno che aveva sul calendario, vale quello.
  if (w.completed_at && w.status === "approved") {
    return (w.completion_source === "intervals" || w.completed_by_athlete) && wasSent(sent) && sent!.synced_date === w.completed_at.slice(0, 10) ? sent!.synced_date : w.planned_date;
  }
  if (!wasSent(sent)) return null;
  const day = sent!.synced_date ?? w.planned_date;
  // Tolta o sostituita dal coach, ma il calendario dell'atleta non lo sa ancora: la vede finche' non parte.
  if (!active) return sent!.pending_delete && sent!.remote_event_id != null && day >= today ? day : null;
  return day;
}

const saidOf = (x: StoredSaid | undefined): SessionSaid | null => (x ? { said: x.said, minutes: x.minutes, rpe: x.rpe, words: x.words } : null);
/** Le sedute dell'atleta fra due giorni, in ordine. Se la versione inviata non si trova vale quella di adesso, come altrove (ADR 0090). */
export function seenSessions(rows: { workout: StoredSession; sent: SentState | null }[], versions: VersionEvent[], from: string, to: string, today: string, said: StoredSaid[] = []): OwnSession[] {
  return rows.flatMap(({ workout: w, sent }): OwnSession[] => {
    const day = seenDay(w, sent, today);
    if (!day || day < from || day > to) return [];
    const old = versionsNeeded([{ workout: w, sent }]).length ? versions.find((v) => v.workout_id === w.id && v.revision === sent!.synced_revision)?.after : null;
    const c: SentContent = { ...w, ...old };
    return [{
      id: w.id, slot: w.slot, planned_date: day, discipline: c.discipline, title: c.title, notes_for_athlete: c.notes_for_athlete,
      duration_min: c.duration_min, structure: c.structure, primary_target: c.primary_target,
      done: w.completed_at ? { minutes: w.activity_minutes, rpe: w.activity_rpe, partial: PARTIAL.has(w.completion_outcome ?? ""), mine: isOnlySaid(w) } : null,
      said: saidOf(said.find((x) => x.workout_id === w.id))
    }];
  }).sort((a, b) => a.planned_date.localeCompare(b.planned_date) || a.slot - b.slot);
}

// ---------- Assenze ----------
export interface StoredAbsence { start_date: string; end_date: string; max_minutes: number | null; remote_event_id: number | null; remote_hash: string | null; pending_delete: boolean }
/** Da quando a quando, e basta: il motivo lo sa il coach. */
export interface OwnAbsence { from: string; to: string }
export const OWN_ABSENCE_COLUMNS = "start_date, end_date, max_minutes, remote_event_id, remote_hash, pending_delete";

/** I giorni e i minuti dell'ultimo invio (`absenceHash`); di un'assenza scritta dall'atleta e non ancora toccata, i suoi. */
function sentAbsence(a: StoredAbsence): { from: string; to: string; minutes: number | null } {
  try {
    const [from, to, minutes] = JSON.parse(a.remote_hash ?? "") as [string, string, number | null];
    if (from && to && (minutes === null || typeof minutes === "number")) return { from, to, minutes };
  } catch { /* senza impronta valgono i giorni della riga */ }
  return { from: a.start_date, to: a.end_date, minutes: a.max_minutes };
}

/** Le assenze che l'atleta ha sul calendario, con le date che ha li'. Una di un giorno solo non ci va (ADR 0097): conta se quel giorno non gli resta niente da fare. */
export function seenAbsences(rows: StoredAbsence[], sessions: OwnSession[], from: string, to: string): OwnAbsence[] {
  return rows.flatMap((a): OwnAbsence[] => {
    if (a.remote_event_id != null) {
      const sent = sentAbsence(a);
      return sent.minutes === null ? [{ from: sent.from, to: sent.to }] : [];
    }
    const alone = a.start_date === a.end_date && a.max_minutes === null && !a.pending_delete && !sessions.some((s) => s.planned_date === a.start_date && !s.done);
    return alone ? [{ from: a.start_date, to: a.end_date }] : [];
  }).filter((a) => a.to >= from && a.from <= to).sort((a, b) => a.from.localeCompare(b.from));
}

// ---------- Messaggi ----------
export interface StoredMessage { period_start: string; revision: number; status: string; output_text: string | null; approved_at: string | null }
export interface OwnMessage { week: string; at: string; text: string }
export const OWN_MESSAGE_COLUMNS = "period_start, revision, status, output_text, approved_at";

/** L'ultimo testo approvato di ogni settimana, dal piu' recente: se il coach lo sta rifacendo vale ancora quello di prima. */
export function seenMessages(rows: StoredMessage[], most = 12): OwnMessage[] {
  const best = new Map<string, StoredMessage>();
  for (const r of rows) {
    if (!r.approved_at || !r.output_text?.trim() || (r.status !== "approved" && r.status !== "superseded")) continue;
    if ((best.get(r.period_start)?.revision ?? 0) < r.revision) best.set(r.period_start, r);
  }
  return [...best.values()].sort((a, b) => b.period_start.localeCompare(a.period_start)).slice(0, most).map((r) => ({ week: r.period_start, at: r.approved_at!, text: r.output_text!.trim() }));
}

// ---------- Gare e strada verso la gara ----------
export interface OwnRace { name: string; date: string; priority: string; discipline: string | null; distance: string | null; goal: string | null }
export type OwnPhase = "start" | "load" | "easy" | "taper" | "race" | "pause";
export interface OwnWeek { week: string; phase: OwnPhase | null }

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export function ownRaces(events: unknown): OwnRace[] {
  return (Array.isArray(events) ? events : []).flatMap((e: Record<string, unknown>): OwnRace[] => {
    const date = text(e?.date);
    return date ? [{ name: text(e.name) ?? "Gara", date, priority: text(e.priority) ?? "", discipline: text(e.discipline), distance: text(e.distance_or_duration), goal: text(e.target_result) }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date));
}

const PHASES: [RegExp, OwnPhase][] = [[/^carico/i, "load"], [/^scarico/i, "easy"], [/^tapering/i, "taper"], [/^gara/i, "race"], [/^pausa/i, "pause"], [/^raccordo/i, "start"]];
const phaseOf = (m: Pick<StoredWeekMeta, "phase" | "is_deload">): OwnPhase => PHASES.find(([re]) => re.test(m.phase ?? ""))?.[1] ?? (m.is_deload ? "easy" : "load");

/** Oltre, la strada non si legge: una gara piu' lontana si conta in giorni. */
const MOST_WEEKS = 40;
const BACK_WEEKS = 8;

/** Le settimane dal piano di adesso alla prossima gara principale, o alla fine del piano. Senza piano non c'e' una strada. */
export function ownWeeks(plans: PlanWithWeeks[], races: OwnRace[], today: string): OwnWeek[] {
  const known = plans.filter((p) => p.status !== "archived").flatMap((p) => (p.weeks_meta ?? []).map((m) => m.week_start)).sort();
  const now = weekStartISO(today);
  if (!known.length || known.at(-1)! < now) return [];
  const goal = races.find((r) => r.priority === "A" && r.date >= today);
  const active = plans.find((p) => p.status === "active");
  const back = addDaysISO(now, -7 * BACK_WEEKS);
  const begin = active ? weekStartISO(active.start_date) : known[0];
  const start = [begin < back ? back : begin, now].sort()[0];
  const end = goal ? weekStartISO(goal.date) : known.at(-1)!;
  const count = Math.min(MOST_WEEKS, Math.floor(daysBetween(start, end) / 7) + 1);
  return Array.from({ length: count }, (_, i) => {
    const week = addDaysISO(start, i * 7);
    const meta = weekPlanOf(plans, week)?.meta;
    return { week, phase: meta ? phaseOf(meta) : null };
  });
}

// ---------- Soglie ----------
/** Solo i valori da cui nascono watt, passi e battiti: niente note, test o altro. */
export function ownThresholds(t: ThresholdsLike | null | undefined): ThresholdsLike {
  const log = (list: LogEntry[] | null | undefined, ...keys: string[]) => (list ?? []).map((e) => [e, keys.filter((k) => e[k] != null && e[k] !== "")] as const)
    .filter(([, has]) => has.length).map(([e, has]) => ({ date: e.date ?? null, ...Object.fromEntries(has.map((k) => [k, e[k]])) }));
  return {
    running: { zone_system: t?.running?.zone_system ?? null, measure: t?.running?.measure ?? null, thresholds_log: log(t?.running?.thresholds_log, "threshold_pace_per_km", "lthr_bpm") },
    cycling: { zone_system: t?.cycling?.zone_system ?? null, measure: t?.cycling?.measure ?? null, thresholds_log: log(t?.cycling?.thresholds_log, "ftp_watts", "lthr_bpm") },
    swimming: { thresholds_log: log(t?.swimming?.thresholds_log, "css_pace_per_100m") }
  };
}

/** La risposta di athlete-app. */
export interface OwnView {
  /** Oggi secondo il server, e i giorni di cui ci sono le sedute. */
  today: string;
  from: string;
  to: string;
  sessions: OwnSession[];
  absences: OwnAbsence[];
  /** Come sta oggi, se l'ha detto; `better`: la domanda e' «Va meglio?». */
  mood: Mood | null;
  better: boolean;
  reports: OwnReport[];
  /** Che cosa dice la scheda delle cose sue, e che cosa ha chiesto di cambiare (ADR 0104). */
  me: OwnCard;
  proposals: OwnProposal[];
  /** null: i dati non bastano, e non se ne parla. */
  load: OwnLoad | null;
  messages: OwnMessage[];
  races: OwnRace[];
  weeks: OwnWeek[];
  thresholds: ThresholdsLike;
  zone_models: ZoneModels;
}
/** Settimana scorsa, questa e la prossima. */
export function ownWindow(today: string): { from: string; to: string } {
  const now = weekStartISO(today);
  return { from: addDaysISO(now, -7), to: addDaysISO(now, 13) };
}
