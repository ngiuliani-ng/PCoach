// Che cosa dire a un atleta (ADR 0104): una seduta di oggi o domani e' cambiata, c'e' un piano nuovo, un messaggio, una
// risposta. Una notifica sola per giro, e mai il motivo: sul telefono bloccato la legge chiunque. Cio' che cambia piu' in la'
// si legge in PCoach. Modulo puro: legge e invia la funzione notify, che di notte aspetta le 7.
import type { OwnMessage, OwnSession } from "../access/ownView.ts";
import { addDaysISO } from "../workouts/calendar.ts";
import { type Notice, QUIET_FROM, QUIET_TO } from "./notices.ts";

/** Che cosa l'atleta sa gia'. */
export interface Known {
  /** Per ogni seduta il giorno e l'impronta: «2027-01-05 1c9a04f2». */
  sessions: Record<string, string>;
  /** L'ultimo giorno guardato: una seduta oltre, domani, non e' nuova. */
  until: string;
  /** Le settimane degli ultimi messaggi: una correzione dopo l'approvazione non e' un messaggio nuovo. */
  weeks: string[];
  /** Le risposte che non ha ancora letto. */
  answers: string[];
}
/** Fin dove si ricordano le sedute: un piano mandato oggi sta tutto qui. */
export const KNOWN_DAYS = 120;
/** Quanti messaggi si ricordano. */
export const KNOWN_WEEKS = 5;
/** Da quante sedute nuove insieme e' un piano, e non un'aggiunta. */
const PLAN_SESSIONS = 3;

/** Impronta di cio' che l'atleta legge. Se cambia questa formula, tutti ricevono una volta «e' cambiata». */
function print(s: OwnSession): string {
  let h = 0x811c9dc5;
  for (const c of JSON.stringify([s.discipline, s.title, s.notes_for_athlete ?? "", s.duration_min, s.structure, s.primary_target])) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193) >>> 0;
  return h.toString(16);
}
export interface AthleteFacts {
  today: string;
  /** Le sedute di adesso, anche quelle fatte. */
  sessions: OwnSession[];
  messages: OwnMessage[];
  /** Le segnalazioni e le proposte a cui il coach ha risposto, e che l'atleta non ha ancora letto. */
  answers: string[];
}
/** Da ricordare fino al prossimo giro. Anche le sedute gia' fatte: se torna sui suoi passi, non sono nuove. */
export const knownOf = (f: AthleteFacts): Known => ({
  sessions: Object.fromEntries(f.sessions.filter((s) => s.planned_date >= f.today).map((s) => [s.id, `${s.planned_date} ${print(s)}`])),
  until: addDaysISO(f.today, KNOWN_DAYS), weeks: f.messages.slice(0, KNOWN_WEEKS).map((m) => m.week), answers: f.answers
});

const dayOf = (known: string) => known.slice(0, 10);

/** Che cosa e' cambiato oggi o domani, in una frase; vuoto se niente. */
function nearText(f: AthleteFacts, before: Known["sessions"], now: Known["sessions"]): string {
  const tomorrow = addDaysISO(f.today, 1);
  const near = (d: string) => d === f.today || d === tomorrow;
  const done = new Set(f.sessions.filter((s) => s.done).map((s) => s.id));
  const changes: { day: string; what: "changed" | "moved" | "new" | "removed" }[] = [];
  for (const id of new Set([...Object.keys(before), ...Object.keys(now)])) {
    const was = before[id], is = now[id];
    // Fatta: e' l'atleta che l'ha cambiata.
    if (was === is || done.has(id)) continue;
    const [from, to] = [was ? dayOf(was) : "", is ? dayOf(is) : ""];
    if (from === to) { if (near(to)) changes.push({ day: to, what: "changed" }); continue; }
    if (near(from)) changes.push({ day: from, what: to ? "moved" : "removed" });
    if (near(to)) changes.push({ day: to, what: "new" });
  }
  if (!changes.length) return "";
  const word = (d: string) => (d === f.today ? "oggi" : "domani");
  const days = [...new Set(changes.map((c) => c.day))].sort().map(word);
  if (changes.length === 1) return { changed: `La seduta di ${days[0]} è cambiata`, moved: `La seduta di ${days[0]} è stata spostata`, removed: `La seduta di ${days[0]} è stata tolta`, new: `Una seduta nuova per ${days[0]}` }[changes[0].what];
  return days.length === 1 ? `Il programma di ${days[0]} è cambiato` : "Il programma di oggi e domani è cambiato";
}

/** La notifica da mandare adesso, o null. `before`: cio' che sapeva al giro di prima. */
export function athleteNotice(f: AthleteFacts, before: Known): Pick<Notice, "title" | "body" | "url" | "tag"> | null {
  const now = knownOf(f);
  const added = f.sessions.filter((s) => !s.done && s.planned_date >= f.today && s.planned_date <= before.until && !(s.id in before.sessions)).length;
  // Con l'elenco pieno, tolto un messaggio ne rientra uno vecchio: non e' nuovo.
  const oldest = before.weeks.length < KNOWN_WEEKS ? "" : before.weeks.at(-1)!;
  const changed = added >= PLAN_SESSIONS ? "Il tuo coach ha mandato gli allenamenti nuovi" : nearText(f, before.sessions, now.sessions);
  const lines = [
    now.answers.some((id) => !before.answers.includes(id)) ? { text: "Il tuo coach ti ha risposto", url: "#/" } : null,
    changed ? { text: changed, url: added >= PLAN_SESSIONS ? "#/settimana" : "#/" } : null,
    now.weeks.some((w) => w > oldest && !before.weeks.includes(w)) ? { text: "Un messaggio dal tuo coach", url: "#/messaggi" } : null,
  ].filter((x) => x !== null);
  return lines.length ? { title: lines[0].text, body: lines.slice(1).map((l) => l.text).join("\n"), url: lines[0].url, tag: "atleta" } : null;
}

/**
 * Quando l'atleta legge nella notifica un cambiamento alla seduta di oggi fatto adesso: al prossimo giro, alle 7, o mai perche'
 * oggi e' finito. Dopo le 20:30 il prossimo giro e' gia' di notte.
 */
export const tellsToday = (hour: number, minute: number): "soon" | "at7" | "never" => (hour < QUIET_TO ? "at7" : hour * 60 + minute >= QUIET_FROM * 60 - 30 ? "never" : "soon");
export const isQuiet = (hour: number): boolean => hour < QUIET_TO || hour >= QUIET_FROM;
