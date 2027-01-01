// Le sedute di un atleta come le vede lui (ownView.ts), dal database. Le leggono athlete-app, per mostrarle, e notify, per
// sapere che cosa e' cambiato. Solo per le Edge Function.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { AROUND_DAYS, VERSION_COLUMNS, VERSION_EVENTS, type VersionEvent } from "../feedback/assigned.ts";
import { addDaysISO } from "../workouts/calendar.ts";
import { OWN_SAID_COLUMNS, OWN_SENT_COLUMNS, OWN_SESSION_COLUMNS, type OwnSession, seenSessions, type SentState, type StoredSaid, type StoredSession, versionsNeeded } from "./ownView.ts";

/** Quante righe da' il database in una risposta: oltre taglierebbe senza dirlo. */
const PAGE = 1000;
/** Gli identificativi vanno nell'indirizzo della richiesta, che non puo' essere troppo lungo. */
const IDS = 100;
async function everyPage<T>(read: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[] | null> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await read(from, from + PAGE - 1);
    if (error) return null;
    out.push(...data as T[]);
    if ((data as T[]).length < PAGE) return out;
  }
}
type One<T> = T | T[] | null | undefined;
const one = <T>(v: One<T>): T | null => (Array.isArray(v) ? v[0] : v) ?? null;

/** Le sedute che l'atleta vede fra due giorni. null se non si sono potute leggere. */
export async function sessionsOf(admin: SupabaseClient, athleteId: string, from: string, to: string, today: string): Promise<OwnSession[] | null> {
  // Anche i giorni intorno: una seduta spostata in PCoach e non inviata sta ancora nel giorno di prima.
  const workouts = await everyPage<StoredSession & { workout_sync?: (SentState & { provider: string })[]; session_reports?: One<StoredSaid> }>((a, b) =>
    admin.from("workouts").select(`${OWN_SESSION_COLUMNS}, workout_sync(${OWN_SENT_COLUMNS}), session_reports(${OWN_SAID_COLUMNS})`).eq("athlete_id", athleteId)
      .gte("planned_date", addDaysISO(from, -AROUND_DAYS)).lte("planned_date", addDaysISO(to, AROUND_DAYS)).order("id").range(a, b));
  if (!workouts) return null;
  const said = workouts.flatMap((w) => one(w.session_reports) ?? []);
  const rows = workouts.map(({ workout_sync: sync, session_reports: _said, ...workout }) => ({ workout, sent: sync?.find((x) => x.provider === "intervals_icu") ?? null }));
  const changed = versionsNeeded(rows), parts: string[][] = [];
  for (let i = 0; i < changed.length; i += IDS) parts.push(changed.slice(i, i + IDS));
  const versions = await Promise.all(parts.map((ids) => everyPage<VersionEvent>((a, b) =>
    admin.from("workout_events").select(VERSION_COLUMNS).in("workout_id", ids).in("type", VERSION_EVENTS).order("id").range(a, b))));
  // Senza le versioni inviate si vedrebbero le modifiche che il coach non ha ancora mandato.
  if (versions.some((v) => !v)) return null;
  return seenSessions(rows, versions.flatMap((v) => v!), from, to, today, said);
}
