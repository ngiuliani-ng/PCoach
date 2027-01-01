// Le segnalazioni degli atleti, lette dal coach (ADR 0103): le parole, quali sedute aspettano una risposta e che cosa si
// dice all'atleta. La risposta la compone PCoach da cio' che e' cambiato e partito: il coach sposta, accorcia e toglie come
// sempre. Funzioni pure.
import { type AnswerItem, isOpen, lowStreak, type MoodDay, type ReportAnswer, type SessionBefore, type SessionSaid, type StoredReport } from "@shared/access/reports.ts";
import type { AbsenceKind } from "@shared/workouts/absences.ts";
import type { AbsenceRow } from "@shared/workouts/absenceEvent.ts";
import { localSyncState, type SyncableWorkout, type SyncRow } from "@shared/workouts/sync.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { dayWord } from "./ownSay";
import { minutesOf, versionChanges } from "./sessionText";

export interface CoachReport extends StoredReport { athlete_id: string; before: SessionBefore[] }

const WORDS = { cannot: "non riesce", low_energy: "poche energie", ill: "malattia", pain: "dolore" };
/** «malattia», «non riesce»: accanto alla seduta. Dopo 90 giorni il motivo non c'e' piu'. */
export const reportWord = (r: Pick<CoachReport, "reason" | "from_mood">): string =>
  !r.reason ? "segnalazione" : r.reason === "low_energy" && r.from_mood ? "molta stanchezza" : WORDS[r.reason];
/** «oggi», «da domani a giovedì 22», «da giovedì 8» se dura ancora. */
export function reportDays(r: Pick<CoachReport, "from_day" | "to_day">, today: string): string {
  if (r.to_day > r.from_day) return `da ${dayWord(r.from_day, today)} a ${dayWord(r.to_day, today)}`;
  return r.from_day < today ? `da ${dayWord(r.from_day, today)}` : dayWord(r.from_day, today);
}
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** «Malattia, oggi», «Non riesce, domani»: in Squadra basta il primo giorno. */
export const reportShort = (r: CoachReport, today: string): string =>
  `${upper(reportWord(r))}, ${r.to_day > r.from_day ? `da ${dayWord(r.from_day, today)}` : reportDays(r, today)}`;
export const reportTitle = (r: CoachReport, today: string): string => `${upper(reportWord(r))}, ${reportDays(r, today)}`;
/** Le sue parole, e se riesce ad allenarsi. */
export const reportDetail = (r: Pick<CoachReport, "can_train" | "words">): string =>
  [r.can_train === null ? "" : r.can_train ? "Riesce ad allenarsi." : "Non riesce ad allenarsi.", r.words && `«${r.words}»`].filter(Boolean).join(" ");
/** Il tipo gia' scelto in «Segna assente». */
export const absenceKindOf = (r: Pick<CoachReport, "reason">): AbsenceKind => (r.reason === "ill" ? "illness" : r.reason === "pain" ? "injury" : "away");

export const openReports = (rows: CoachReport[], athleteId: string | null | undefined, today: string): CoachReport[] =>
  rows.filter((r) => r.athlete_id === athleteId && isOpen(r, today)).sort((a, b) => a.from_day.localeCompare(b.from_day) || a.created_at.localeCompare(b.created_at));

// ---------- A che punto e' ogni seduta ----------
type Workout = SyncableWorkout & { superseded_by?: string | null; absence_id?: string | null };
export interface Now {
  workouts: Workout[];
  rows: Record<string, SyncRow | undefined>;
  absences: (AbsenceRow & { days_at?: string })[];
  today: string;
  pace?: PaceContext | null;
}
/**
 * `open`: aspetta il coach. `waiting`: il coach l'ha cambiata, ma l'atleta non ce l'ha ancora. `settled`: risposta, con che
 * cosa si dice all'atleta. `over`: svolta, o passata.
 */
export type SessionAnswer = { state: "open" | "waiting" | "over" } | { state: "settled"; item: AnswerItem };

/** L'evento e' ancora sul calendario dell'atleta. Senza la riga non si sa, quindi si aspetta. */
const isThere = (row: SyncRow | undefined) => !row || row.pending_delete || (row.remote_event_id != null && row.state !== "removed" && row.state !== "unlinked");
// Senza `today`: di un giorno passato direbbe a posto anche una modifica mai inviata.
const arrived = (w: Workout, now: Now) => w.status === "approved" && !w.needs_review && (!!w.completed_at || localSyncState(w, now.rows[w.id]) === "synced");
/** Quella che ha preso il suo posto, anche dopo piu' cambi; null se alla fine e' stata tolta. */
function replacementOf(w: Workout, now: Now): Workout | null {
  let next: Workout | undefined = w;
  for (let i = 0; next?.status === "superseded" && i < 20; i++) { const id: string | null | undefined = next.superseded_by; next = id ? now.workouts.find((x) => x.id === id) : undefined; }
  return next && (next.status === "approved" || next.status === "draft") ? next : null;
}

export function answerFor(b: SessionBefore, r: CoachReport, now: Now): SessionAnswer {
  const base = { id: b.id, title: b.title, day: b.planned_date };
  const w = now.workouts.find((x) => x.id === b.id);
  const row = now.rows[b.id];
  // Non c'e' fra quelle lette: non vuol dire tolta.
  if (!w) return { state: "open" };
  if (w.completed_at) return { state: "over" };
  const active = w.status === "approved" || w.status === "draft";
  const past = b.planned_date < now.today && (!active || w.planned_date < now.today);
  if (!active) {
    // Tolta vale quando sul calendario non c'e' piu'; sostituita, quando l'atleta ha quella nuova.
    const wait = { state: past ? "over" as const : "waiting" as const };
    if (isThere(row)) return wait;
    const next = w.status === "superseded" ? replacementOf(w, now) : null;
    if (next && !arrived(next, now)) return wait;
    return { state: "settled", item: { ...base, what: next ? "changed" : "removed" } };
  }
  // Il testo non cambia che cosa l'atleta deve fare.
  const changes = versionChanges({ ...b, objective: "", notes_for_athlete: "" }, w, now.pace).filter((c) => c.key !== "text").map((c) => c.key);
  if (changes.length) {
    if (!arrived(w, now)) return { state: past ? "over" : "waiting" };
    const shorter = minutesOf(w, now.pace) < minutesOf({ ...b }, now.pace) - 1;
    if (changes.includes("day")) return { state: "settled", item: { ...base, what: "moved", to: w.planned_date, ...(shorter ? { shorter } : {}) } };
    return { state: "settled", item: { ...base, what: shorter ? "shorter" : "changed" } };
  }
  if (r.answer?.items.some((i) => i.id === b.id && i.what === "kept")) return { state: "settled", item: { ...base, what: "kept" } };
  return { state: past ? "over" : "open" };
}

/** Le assenze di cui il coach ha deciso i giorni dopo la segnalazione, e che li coprono. Una segnalazione scaduta non aspetta piu' niente. */
function absencesFor(r: CoachReport, now: Now): string[] {
  if (!isOpen(r, now.today)) return [];
  const first = r.from_day > now.today ? r.from_day : now.today;
  return now.absences.filter((a) => a.athlete_id === r.athlete_id && !a.pending_delete && a.max_minutes === null && a.start_date <= first && a.end_date >= first && a.end_date >= r.to_day
    && Date.parse(a.days_at ?? "") >= Date.parse(r.created_at)).map((a) => a.id);
}

/** La risposta intera, quando ogni seduta ne ha una ed e' arrivata all'atleta; null finche' manca qualcosa. */
export function fullAnswer(r: CoachReport, now: Now): ReportAnswer | null {
  const all = r.before.map((b) => ({ b, now: answerFor(b, r, now) }));
  const covering = absencesFor(r, now), absent = covering.length > 0;
  // «Tieni» scrive sulla seduta quell'assenza: senza, o con una di prima, le sedute non sono ancora state rilette.
  const held = (id: string) => covering.includes(now.workouts.find((w) => w.id === id)?.absence_id ?? "");
  if (all.some((x) => x.now.state === "waiting" || (x.now.state === "open" && !held(x.b.id)))) return null;
  // Con l'assenza le tolte si capiscono da se': si dicono solo quelle che restano.
  const items = all.flatMap(({ b, now: n }): AnswerItem[] => (n.state === "open" ? [{ id: b.id, title: b.title, day: b.planned_date, what: "kept" }] : n.state === "settled" && !(absent && n.item.what === "removed") ? [n.item] : []));
  return absent || items.length ? { absent, items } : null;
}

/** La segnalazione a cui si risponde da questa seduta. */
export const reportFor = (id: string, reports: CoachReport[], now: Now): { report: CoachReport; waiting: boolean } | null => {
  for (const report of reports) {
    const b = report.before.find((x) => x.id === id);
    const state = b && answerFor(b, report, now).state;
    if (state === "open" || state === "waiting") return { report, waiting: state === "waiting" };
  }
  return null;
};
/** Nessuna seduta aspetta: si risponde dalla settimana, con «Segna assente» o «Segna come letta». */
export const isFree = (r: CoachReport, now: Now): boolean => !r.before.some((b) => ["open", "waiting"].includes(answerFor(b, r, now).state));
/** La prima seduta a cui rispondere. */
export const firstOpen = (r: CoachReport): SessionBefore | null => [...r.before].sort((a, b) => a.planned_date.localeCompare(b.planned_date))[0] ?? null;

/** Passata senza risposta: la seduta tiene il suo esito, e si legge che l'aveva scritto. */
export const toldBefore = (w: { id: string; planned_date: string; completed_at: string | null }, rows: CoachReport[], today: string): CoachReport | null =>
  w.completed_at || w.planned_date >= today ? null : rows.find((r) => r.state === "open" && r.workout_ids.includes(w.id)) ?? null;

// ---------- Com'e' andata, e come sta ----------
/** «Ha scritto: «gambe vuote»». Lo sforzo e' gia' fra i numeri della seduta. */
export function saidText(said: SessionSaid | null | undefined, done: boolean): string {
  if (!said) return "";
  const what = done ? "Ha scritto" : said.said === "not_done" ? "Ha scritto che non l'ha fatta" : "Ha scritto che l'ha fatta";
  return said.words ? `${what}: «${said.words}»` : done ? "" : `${what}.`;
}
/** Dopo «L'ho fatta» i dati dell'orologio possono metterci un po'. */
export const ARRIVING_DAYS = 2;

/** «così così da 3 giorni», solo da tre giorni di fila. */
export function lowText(moods: MoodDay[], today: string): string {
  const days = lowStreak(moods, today);
  if (!days) return "";
  const last = [...moods].sort((a, b) => a.day.localeCompare(b.day)).slice(-days);
  return `${last.some((m) => m.mood === "bad") ? "non sta bene" : "così così"} da ${days} giorni`;
}
