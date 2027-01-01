// Che cosa dice l'atleta e che cosa legge di risposta (ADR 0103): parole neutre, uguali per tutti, e mai un consiglio.
// Funzioni pure.
import { type Mood, type OwnReport, readReport, type ReportReason, type SessionSaid } from "@shared/access/reports.ts";
import type { OwnSession, OwnView } from "@shared/access/ownView.ts";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import { disciplineLabel } from "../constants";
import type { Saying } from "../services/own";
import { longDay } from "./ownSession";

export const MOOD_CHOICES: [Mood, string][] = [["good", "Bene"], ["so_so", "Così così"], ["bad", "Male"]];
export const MOOD_WORDS: Record<Mood, string> = { good: "stai bene", so_so: "stai così così", bad: "stai male" };
/** Dopo «Male». «Molta stanchezza» e' la stessa cosa di «Poche energie», detta di tutta la giornata. */
export const BAD_CHOICES: [ReportReason, string][] = [["ill", "Una malattia"], ["pain", "Un dolore"], ["low_energy", "Molta stanchezza"]];
export const CANNOT_CHOICES: [ReportReason, string][] = [["cannot", "Non posso"], ["low_energy", "Poche energie"]];

const SAID: Record<ReportReason, string> = { cannot: "non posso", low_energy: "poche energie", ill: "una malattia", pain: "un dolore" };
export const dayWord = (day: string, today: string) => (day === today ? "oggi" : day === addDaysISO(today, 1) ? "domani" : day === addDaysISO(today, -1) ? "ieri" : longDay(day, false));

/** Una segnalazione, o una che aspetta ancora la rete. */
export type ShownReport = OwnReport & { waiting?: boolean };
/** «Hai scritto: non posso, da domani a giovedì 22, solo corsa». */
export function reportTitle(r: ShownReport, today: string): string {
  const what = r.reason ? (r.from_mood && r.reason === "low_energy" ? "molta stanchezza" : SAID[r.reason]) : "che non riuscivi";
  const when = r.to_day > r.from_day ? `da ${dayWord(r.from_day, today)} a ${dayWord(r.to_day, today)}` : dayWord(r.from_day, today);
  return [`Hai scritto: ${what}`, when, r.discipline && `solo ${disciplineLabel(r.discipline).toLowerCase()}`].filter(Boolean).join(", ");
}

/** Che cosa ha deciso il coach, una riga per seduta. */
export function answerLines(r: ShownReport, today: string): string[] {
  const WHAT = { moved: "spostata", shorter: "più corta", changed: "cambiata", removed: "tolta", kept: "resta com'è" };
  const lines = (r.answer?.items ?? []).map((i) => `${i.title}, ${dayWord(i.day, today)}: ${WHAT[i.what]}${i.what === "moved" && i.to ? ` a ${dayWord(i.to, today)}${i.shorter ? ", più corta" : ""}` : ""}`);
  if (r.answer?.absent) lines.unshift(r.to_day > r.from_day ? `Assente da ${dayWord(r.from_day, today)} a ${dayWord(r.to_day, today)}` : `Assente ${dayWord(r.from_day, today)}`);
  return lines.length ? lines : ["Ha letto quello che hai scritto."];
}

/** La segnalazione aperta che riguarda una seduta. */
export const reportOn = (s: OwnSession, reports: ShownReport[]): ShownReport | null =>
  reports.find((r) => r.state === "open" && r.from_day <= s.planned_date && r.to_day >= s.planned_date && (!r.discipline || r.discipline === s.discipline)) ?? null;

export type SessionAsk = "tell" | "done" | "not_done" | "cannot";
/** Che cosa si puo' dire di una seduta: prima la cosa piu' probabile. Vuoto: ha gia' detto tutto, e si cambia con «Cambia». */
export function asksOf(s: OwnSession, reports: ShownReport[], today: string): SessionAsk[] {
  if (s.said) return [];
  if (s.done) return ["tell"];
  if (s.planned_date < today) return ["done", "not_done"];
  const cannot: SessionAsk[] = reportOn(s, reports) ? [] : ["cannot"];
  return s.planned_date === today ? ["done", ...cannot] : cannot;
}

/** Che cosa ha scritto di una seduta ancora senza attivita'. Di una fatta basta «Fatta». */
export function saidLine(s: OwnSession): string {
  if (!s.said || s.done) return "";
  return s.said.said === "not_done" ? "Hai scritto che non l'hai fatta" : "Hai scritto che l'hai fatta: i dati arrivano dall'orologio";
}

/** Le sue parole fra virgolette, se ci sono. */
export const wordsOf = (x: { words: string | null } | null | undefined): string => (x?.words ? `«${x.words}»` : "");

/** La pagina con cio' che aspetta ancora la rete, come se fosse gia' partito. `waiting`: le sedute di cui aspetta qualcosa. */
export type ShownView = Omit<OwnView, "reports"> & { reports: ShownReport[] };
export function withWaiting(view: OwnView, queue: Saying[]): { view: ShownView; waiting: Set<string> } {
  let { mood, sessions } = view;
  let reports: ShownReport[] = view.reports;
  const waiting = new Set<string>();
  for (const { body } of queue) {
    // Un telefono rimasto senza rete da ieri e' gia' a oggi, la pagina no.
    if (body.action === "mood" && body.day >= view.today) mood = body.mood as Mood;
    if (body.action === "withdraw") reports = reports.filter((r) => r.id !== body.id);
    if (body.action === "seen") reports = reports.map((r) => (r.id === body.id ? { ...r, seen: true } : r));
    if (body.action === "report") {
      const read = readReport(body, sessions, body.day);
      if (!read.ok) continue;
      if (read.value.from_mood && body.day >= view.today) mood = "bad";
      reports = [...reports, { ...read.value, id: String(body.id), state: "open", answer: null, answered_at: null, seen: false, waiting: true }];
    }
    if (body.action === "session") {
      const said: SessionSaid = { said: body.said as SessionSaid["said"], minutes: (body.minutes as number) ?? null, rpe: (body.rpe as number) ?? null, words: (body.words as string) || null };
      sessions = sessions.map((s) => (s.id === body.workout_id ? { ...s, said } : s));
      waiting.add(String(body.workout_id));
    }
  }
  return { view: { ...view, mood, sessions, reports }, waiting };
}
