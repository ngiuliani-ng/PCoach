// Che cosa l'atleta dice al coach (ADR 0103): come sta, che non riesce, com'e' andata. Le sedute non cambiano finche' non
// decide il coach. Modulo puro: lo usano athlete-app (per controllare cio' che arriva), l'app e notify.
import { addDaysISO, daysBetween } from "../workouts/calendar.ts";
import type { WorkoutContent } from "../workouts/structure.ts";

export const MOODS = ["good", "so_so", "bad"] as const;
export type Mood = (typeof MOODS)[number];
export interface MoodDay { day: string; mood: Mood }

export const REASONS = ["cannot", "low_energy", "ill", "pain"] as const;
export type ReportReason = (typeof REASONS)[number];
export interface Report {
  id: string;
  /** null dopo 90 giorni: il motivo si cancella. */
  reason: ReportReason | null;
  from_day: string;
  to_day: string;
  /** Un solo sport; null: tutto il giorno. */
  discipline: string | null;
  workout_ids: string[];
  /** «Riesci ad allenarti?», solo con «Male». */
  can_train: boolean | null;
  words: string | null;
  from_mood: boolean;
  state: "open" | "answered" | "withdrawn";
}

/** `shorter`: spostata, e anche piu' corta. */
export interface AnswerItem { id: string; title: string; day: string; what: "moved" | "shorter" | "changed" | "removed" | "kept"; to?: string; shorter?: boolean }
/** Che cosa ha deciso il coach, seduta per seduta; `absent`: quei giorni li ha segnati assente. Vale da quando e' inviato. */
export interface ReportAnswer { absent: boolean; items: AnswerItem[] }
/** Una seduta com'era per l'atleta quando ha scritto. */
export type SessionBefore = { id: string } & Omit<WorkoutContent, "objective" | "notes_for_athlete">;
export const beforeOf = (s: SessionBefore): SessionBefore => ({
  id: s.id, planned_date: s.planned_date, discipline: s.discipline, title: s.title, duration_min: s.duration_min, structure: s.structure, primary_target: s.primary_target
});
/** Una segnalazione com'e' nel database, e come la rilegge l'atleta. */
export interface StoredReport extends Report { answer: ReportAnswer | null; answered_at: string | null; seen_at: string | null; created_at: string }
export type OwnReport = Omit<StoredReport, "created_at" | "seen_at"> & { seen: boolean };
export const REPORT_COLUMNS = "id, reason, from_day, to_day, discipline, workout_ids, can_train, words, from_mood, state, answer, answered_at, seen_at, created_at";

export const WORDS_MAX = 200;
/** Scritta senza rete, parte dopo con il suo giorno; oltre una settimana non serve piu' a nessuno. */
export const LATE_DAYS = 7;
/** Quanto avanti si puo' dire che non si riesce: piu' in la' le sedute cambiano ancora. */
export const AHEAD_DAYS = 60;
/** Giorni di fila «cosi' cosi'» o «male» da cui il coach lo legge accanto a «come sta». */
export const LOW_DAYS = 3;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v: unknown): v is string => typeof v === "string" && DAY.test(v) && addDaysISO(v, 0) === v;
export const readWords = (v: unknown): string | null => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, WORDS_MAX) : "") || null;

/** Il giorno in cui l'atleta l'ha scritto. Un telefono gia' a domani vale oggi; null se e' troppo vecchio o non e' una data. */
export const saidDay = (v: unknown, today: string): string | null => (!isDay(v) || v < addDaysISO(today, -LATE_DAYS) ? null : v > today ? today : v);

/** Malattia e dolore durano finche' l'atleta dice «Bene» o il coach risponde; il resto scade dopo l'ultimo giorno. */
export const isCare = (r: Pick<Report, "reason">): boolean => r.reason === "ill" || r.reason === "pain";
export const isOpen = (r: Report, today: string): boolean => r.state === "open" && (r.to_day >= today || isCare(r));
/** Riguarda oggi o domani: il coach lo legge per primo, e riceve la notifica. */
export const isSoon = (r: Report, today: string): boolean => isOpen(r, today) && r.from_day <= addDaysISO(today, 1);

/** Il giorno dopo «Male», o con una malattia o un dolore ancora aperti, la domanda diventa «Va meglio?». */
export const asksBetter = (moods: MoodDay[], reports: Report[], today: string): boolean =>
  moods.some((m) => m.day === addDaysISO(today, -1) && m.mood === "bad") || reports.some((r) => isCare(r) && isOpen(r, today) && r.from_day < today);

/** Giorni di fila non buoni, fino a oggi o a ieri; un giorno senza risposta interrompe: non si sa. 0 sotto i tre. */
export function lowStreak(moods: MoodDay[], today: string): number {
  const low = new Set(moods.filter((m) => m.mood !== "good").map((m) => m.day));
  const answered = moods.some((m) => m.day === today);
  let day = answered ? today : addDaysISO(today, -1), n = 0;
  while (low.has(day)) { n++; day = addDaysISO(day, -1); }
  return n >= LOW_DAYS ? n : 0;
}

/** Le segnalazioni che «Bene» chiude: una malattia o un dolore dei giorni prima. */
export const closedByGood = (reports: Report[], today: string): Report[] => reports.filter((r) => isCare(r) && isOpen(r, today) && r.from_day < today);

/** Cio' che l'atleta rilegge: quelle aperte, e le risposte finche' non le ha lette o il giorno non e' passato. */
export const ownReports = (rows: StoredReport[], today: string): OwnReport[] => rows
  .filter((r) => isOpen(r, today) || (r.state === "answered" && (!r.seen_at || r.to_day >= today)))
  .sort((a, b) => a.from_day.localeCompare(b.from_day) || a.created_at.localeCompare(b.created_at))
  .map(({ created_at: _at, seen_at, ...r }) => ({ ...r, seen: !!seen_at }));

export interface OpenSession { id: string; planned_date: string; discipline: string; done: unknown }
export type NewReport = Pick<Report, "reason" | "from_day" | "to_day" | "discipline" | "workout_ids" | "can_train" | "words" | "from_mood">;
/** `field`: il campo da correggere, se se ne chiede piu' di uno. */
export type Checked<T> = { ok: true; value: T } | { ok: false; error: string; field?: string };
const no = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Controlla una segnalazione arrivata dall'app. Le sedute le trova qui, fra quelle che l'atleta vede: la richiesta non le nomina. `today`: il giorno in cui l'ha scritta. */
export function readReport(body: Record<string, unknown>, sessions: OpenSession[], today: string): Checked<NewReport> {
  const reason = body.reason as ReportReason;
  if (!REASONS.includes(reason)) return no("Scegli che cosa succede.");
  const mood = body.from_mood === true;
  // Malattia e dolore si dicono da «Male»; «Non posso» da una seduta; le poche energie da tutti e due.
  if (mood ? reason === "cannot" : reason === "ill" || reason === "pain") return no("Scegli che cosa succede.");
  if (mood && typeof body.can_train !== "boolean") return no("Riesci ad allenarti? Scegli sì o no.");
  const from = mood ? today : body.from_day, to = mood || reason === "low_energy" ? from : body.to_day ?? from;
  if (!isDay(from) || !isDay(to)) return no("Scegli il giorno.");
  if (from < today) return no("È già passato.");
  if (to < from) return no("Viene prima dell'inizio.");
  if (daysBetween(today, to) > AHEAD_DAYS) return no("È troppo lontano: dillo al tuo coach.");
  const inDays = sessions.filter((s) => !s.done && s.planned_date >= from && s.planned_date <= to);
  const sport = typeof body.discipline === "string" && inDays.some((s) => s.discipline === body.discipline) ? body.discipline : null;
  return { ok: true, value: { reason, from_day: from, to_day: to, discipline: sport, workout_ids: inDays.filter((s) => !sport || s.discipline === sport).map((s) => s.id), can_train: mood ? body.can_train as boolean : null, words: readWords(body.words), from_mood: mood } };
}

export interface SessionSaid { said: "done" | "not_done"; minutes: number | null; rpe: number | null; words: string | null }
/** `recorded`: l'attivita' c'e' gia', e si dice solo lo sforzo. Senza, «L'ho fatta» vale con durata e sforzo. */
export function readSaid(body: Record<string, unknown>, session: { planned_date: string }, recorded: boolean, today: string): Checked<SessionSaid> {
  if (session.planned_date > today) return no("Questa seduta deve ancora arrivare.");
  const words = readWords(body.words);
  if (body.said === "not_done" && !recorded) return { ok: true, value: { said: "not_done", minutes: null, rpe: null, words } };
  if (body.said !== "done") return no("Scegli se l'hai fatta.");
  const rpe = body.rpe ?? null, minutes = recorded ? null : body.minutes ?? null;
  if (rpe !== null && !(Number.isInteger(rpe) && (rpe as number) >= 1 && (rpe as number) <= 10)) return no("Scegli un numero da 1 a 10.");
  if (minutes !== null && !(Number.isInteger(minutes) && (minutes as number) >= 5 && (minutes as number) <= 900)) return no("Scegli quanto è durata.");
  if (recorded && rpe === null) return no("Scegli un numero da 1 a 10.");
  return { ok: true, value: { said: "done", minutes: minutes as number | null, rpe: rpe as number | null, words } };
}
/** Basta a segnarla svolta: senza durata e sforzo resta una cosa detta, e decide il coach. */
export const countsAsDone = (s: SessionSaid): boolean => s.said === "done" && s.minutes !== null && s.rpe !== null;
