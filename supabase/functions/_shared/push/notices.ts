// Che cosa dire al coach, e quando (ADR 0098). Subito solo cio' che riguarda oggi o domani; il resto in un riepilogo al
// giorno, alle 7, e solo se c'e' qualcosa di nuovo: cio' che succede dopo aspetta il giorno dopo. Dalle 21 alle 7 niente. Modulo puro: legge e invia la funzione notify.
import { isSoon, type Report } from "../access/reports.ts";
import { addDaysISO, daysBetween, weekStartISO } from "../workouts/calendar.ts";

export const QUIET_FROM = 21;
export const QUIET_TO = 7;
/** Una seduta appena cambiata puo' essere ancora in lavorazione: si aspetta prima di dirla. */
export const SETTLE_MINUTES = 60;
/** Un piano si dice quando finisce entro questi giorni, come in «Squadra». */
export const PLAN_DAYS = 7;
/** Ore in cui il riepilogo aspetta i feedback del giorno. Poi parte con quelli che ci sono. */
const FEEDBACK_WAIT = 3;

export interface Notice {
  /** Cio' che dice: finche' resta scritto fra le cose dette, non si ripete. */
  keys: string[];
  title: string;
  body: string;
  /** Pagina di PCoach che si apre toccandola. */
  url: string;
  tag: string;
}

export interface PendingWorkout { athlete_id: string; status: string; planned_date: string; updated_at: string; revision: number; completed_at: string | null; needs_review: string | null;
  sync: { state: string; remote_event_id: number | null; synced_revision: number; synced_date: string | null; pending_delete: boolean } | null }

/**
 * Giorno del calendario dell'atleta, oggi o domani, che non e' come l'ha deciso il coach; null se e' a posto. Non conta un
 * contenuto che cambia solo perche' e' cambiato PCoach: dopo un aggiornamento suonerebbe per tutti.
 */
export function unsentDay(w: PendingWorkout, today: string, now: Date): { date: string; missing: boolean } | null {
  const near = (d: string | null | undefined): d is string => d === today || d === addDaysISO(today, 1);
  if (now.getTime() - Date.parse(w.updated_at) < SETTLE_MINUTES * 60_000) return null;
  const s = w.sync;
  if (w.status === "cancelled" || w.status === "superseded") return s?.pending_delete && s.remote_event_id != null && near(s.synced_date) ? { date: s.synced_date, missing: false } : null;
  if (w.status !== "approved" || w.completed_at || w.needs_review || s?.state === "unlinked") return null;
  if (!s || s.remote_event_id == null || s.state === "removed") return near(w.planned_date) ? { date: w.planned_date, missing: true } : null;
  if (s.state !== "error" && w.revision <= s.synced_revision && (!s.synced_date || s.synced_date === w.planned_date)) return null;
  const date = near(w.planned_date) ? w.planned_date : near(s.synced_date) ? s.synced_date : null;
  return date ? { date, missing: false } : null;
}

export interface NoticeFacts {
  today: string;
  /** Ora nel fuso del coach, 0-23. */
  hour: number;
  /** Oggi si preparano i feedback, da quest'ora; null negli altri giorni. */
  feedbackHour: number | null;
  names: Record<string, string>;
  unsent: { athlete_id: string; date: string; missing: boolean }[];
  /** Segnalazioni aperte degli atleti (ADR 0103). Il motivo qui non serve: sul telefono bloccato non si legge mai. */
  reports?: (Report & { athlete_id: string })[];
  /** Proposte aperte degli atleti (ADR 0104): aspettano il riepilogo. */
  proposals?: { id: string; athlete_id: string }[];
  /** Feedback dell'ultima settimana conclusa. `working`: PCoach ci sta ancora lavorando. */
  reviews: { id: string; athlete_id: string; state: "ready" | "failed" | "working" | "other" }[];
  /** Ultimo giorno del piano in corso di ogni atleta. */
  plans: { athlete_id: string; end_date: string }[];
  invalidKeys: string[];
  /** Chiavi di cui adesso non si sa: Intervals.icu non ha risposto. */
  unsureKeys: string[];
  /** Cio' che e' gia' stato detto. */
  told: Set<string>;
}

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`);

/** Notifiche da mandare adesso. `forget`: cose tornate a posto, da ridire se si rompono ancora. */
export function buildNotices(f: NoticeFacts): { notices: Notice[]; forget: string[] } {
  const forget = [...f.told].filter((k) => k.startsWith("key:") && ![...f.invalidKeys, ...f.unsureKeys].includes(k.slice(4)));
  if (f.hour < QUIET_TO || f.hour >= QUIET_FROM) return { notices: [], forget };
  const name = (id: string) => f.names[id] || "Un atleta";
  const isNew = (k: string) => !f.told.has(k);
  const notices: Notice[] = [];

  // Subito: una per atleta e giorno, anche con piu' sedute.
  const days = new Map<string, { athlete_id: string; date: string; missing: boolean }>();
  for (const u of f.unsent) {
    const key = `unsent:${u.athlete_id}:${u.date}`;
    days.set(key, { ...u, missing: u.missing || !!days.get(key)?.missing });
  }
  for (const [key, u] of [...days].sort((a, b) => a[1].date.localeCompare(b[1].date))) {
    if (!isNew(key)) continue;
    const when = u.date === f.today ? "oggi" : "domani";
    notices.push({
      keys: [key], tag: key, url: `#/atleta/${encodeURIComponent(u.athlete_id)}/piano?settimana=${weekStartISO(u.date)}`,
      title: u.missing ? `${name(u.athlete_id)}: seduta di ${when} non partita` : `${name(u.athlete_id)}: calendario di ${when} da aggiornare`, body: ""
    });
  }

  // Una per atleta e giorno, anche con piu' segnalazioni; una nuova suona di nuovo.
  const asked = new Map<string, { athlete_id: string; date: string; keys: string[] }>();
  for (const r of (f.reports ?? []).filter((x) => isSoon(x, f.today) && isNew(`report:${x.id}`))) {
    const date = r.from_day < f.today ? f.today : r.from_day, at = `report:${r.athlete_id}:${date}`;
    asked.set(at, { athlete_id: r.athlete_id, date, keys: [...(asked.get(at)?.keys ?? []), `report:${r.id}`] });
  }
  for (const [tag, r] of [...asked].sort((a, b) => a[1].date.localeCompare(b[1].date))) {
    notices.push({ keys: r.keys, tag, url: `#/atleta/${encodeURIComponent(r.athlete_id)}/piano?settimana=${weekStartISO(r.date)}`, title: `${name(r.athlete_id)}: segnalazione per ${r.date === f.today ? "oggi" : "domani"}`, body: "" });
  }

  // Il riepilogo, uno al giorno.
  const day = `summary:${f.today}`;
  // Ultima ora buona: le 7 o, il giorno del feedback, la fine dell'attesa.
  const until = f.feedbackHour === null ? QUIET_TO : Math.min(Math.max(QUIET_TO, f.feedbackHour) + FEEDBACK_WAIT, QUIET_FROM - 1);
  const waiting = f.hour < until && (!f.reviews.length || f.reviews.some((r) => r.state === "working"));
  if (isNew(day) && f.hour <= until && !waiting) {
    const ready = f.reviews.filter((r) => r.state === "ready" && isNew(`review:${r.id}`));
    const failed = f.reviews.filter((r) => r.state === "failed" && isNew(`review-failed:${r.id}`));
    const ending = f.plans.filter((p) => { const left = daysBetween(f.today, p.end_date); return left >= 0 && left <= PLAN_DAYS && isNew(`plan:${p.athlete_id}:${p.end_date}`); });
    const keys = f.invalidKeys.filter((id) => isNew(`key:${id}`));
    const asked = (f.proposals ?? []).filter((p) => isNew(`proposal:${p.id}`));
    const names = (rows: { athlete_id: string }[]) => list([...new Set(rows.map((r) => name(r.athlete_id)))]);
    const lines = [
      ready.length ? `${many(ready.length, "feedback", "feedback")} da leggere` : "",
      failed.length ? `Feedback non riuscito: ${names(failed)}` : "",
      asked.length ? `${asked.length === 1 ? "Proposta" : "Proposte"} di ${names(asked)}` : "",
      ending.length ? `${ending.length === 1 ? "Finisce il piano di" : "Finiscono i piani di"} ${names(ending)}` : "",
      keys.length ? `Chiave di Intervals.icu non valida: ${list(keys.map(name))}` : ""
    ].filter(Boolean);
    if (lines.length) {
      notices.push({
        keys: [day, ...ready.map((r) => `review:${r.id}`), ...failed.map((r) => `review-failed:${r.id}`), ...ending.map((p) => `plan:${p.athlete_id}:${p.end_date}`), ...keys.map((id) => `key:${id}`), ...asked.map((p) => `proposal:${p.id}`)],
        title: lines[0], body: lines.slice(1).join("\n"), url: "#/", tag: "summary"
      });
    }
  }
  return { notices, forget };
}

/** Secondi per cui il servizio del browser la tiene, se il telefono e' spento: dopo le 21 non deve suonare. */
export const timeToLive = (hour: number, minute: number): number => Math.max(60, (QUIET_FROM - hour) * 3600 - minute * 60);
