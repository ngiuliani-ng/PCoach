// Che cosa aveva davvero l'atleta sul calendario (ADR 0090): per conti, giudizi e abbinamenti vale la seduta arrivata su
// Intervals.icu, com'era. Una modifica non ancora inviata l'atleta non l'ha vista, e una seduta mai inviata non e'
// mancata. La versione inviata si legge dalla cronologia (workout_events), che salva il contenuto di ogni revisione.
// Regola unica per la scheda, «Sincronizza settimana» e il feedback del lunedi'.
import { onCalendar, wasSent } from "../workouts/sync.ts";
import type { WorkoutContent } from "../workouts/structure.ts";
import type { PlannedWorkout } from "./types.ts";

/** Riga di workout_sync con cio' che serve qui. */
export interface SentRow {
  remote_event_id: number | null;
  synced_revision: number;
  synced_date: string | null;
  state: string;
}
export const SENT_COLUMNS = "provider, remote_event_id, synced_revision, synced_date, state";
/** Le sedute dei giorni intorno si leggono lo stesso: una loro attivita' non va data a una seduta di questi giorni. */
export const AROUND_DAYS = 28;

/** Eventi della cronologia che portano il contenuto della seduta a quella revisione. */
export const VERSION_EVENTS = ["created", "edited", "moved"];
export const VERSION_COLUMNS = "workout_id, revision, at, after";
export interface VersionEvent {
  workout_id: string;
  revision: number;
  /** Quando e' stata fatta la modifica. */
  at: string;
  after: Partial<WorkoutContent> | null;
}

type Stored = Omit<PlannedWorkout, "remote_event_id" | "not_on_calendar" | "other_day">;
type RowOf = (id: string) => SentRow | null | undefined;
type Window = { start: string; end: string };
const within = (day: string | null | undefined, w: Window): day is string => !!day && day >= w.start && day <= w.end;

/** Righe lette con `workout_sync(SENT_COLUMNS)`: la riga di Intervals.icu di ogni seduta. */
export function sentRows(rows: { id: string; workout_sync?: (SentRow & { provider: string })[] }[]): RowOf {
  const byId = new Map(rows.map((r) => [r.id, r.workout_sync?.find((x) => x.provider === "intervals_icu") ?? null]));
  return (id) => byId.get(id);
}

/** Sedute con modifiche mai arrivate all'atleta: di queste serve la versione inviata. */
export function outdatedIds(workouts: Pick<Stored, "id" | "revision">[], rowOf: RowOf): string[] {
  return workouts.filter((w) => {
    const row = rowOf(w.id);
    return wasSent(row) && row!.synced_revision > 0 && w.revision > row!.synced_revision;
  }).map((w) => w.id);
}

/** Il coach l'ha messa in quel giorno quando il giorno era gia' arrivato: registra cio' che e' successo, non cambia programma. */
function movedAfterwards(w: Stored, versions: VersionEvent[]): boolean {
  const mine = versions.filter((v) => v.workout_id === w.id && v.after?.planned_date).sort((a, b) => a.revision - b.revision);
  const move = mine[mine.map((v) => v.after!.planned_date === w.planned_date).lastIndexOf(false) + 1];
  return !!move && move.at.slice(0, 10) >= w.planned_date;
}

/**
 * Le sedute come le aveva l'atleta. Se quella inviata era in un altro giorno, fra quelli che si guardano (`window`), i
 * giorni possibili sono due: prima quello inviato, a meno che il coach non l'abbia spostata a cose fatte; l'altro resta in
 * `other_day`, per quando nel primo non c'e' un'attivita'. Fuori da `window` nulla cambia giorno, perche' una seduta non
 * finisca in un'altra settimana. Se la versione inviata non si trova vale quella di adesso.
 */
export function asAssigned<W extends Stored>(workouts: W[], rowOf: RowOf, versions: VersionEvent[], window: Window, today: string): (W & PlannedWorkout)[] {
  return workouts.map((w) => {
    const row = rowOf(w.id);
    const base = { ...w, remote_event_id: row?.remote_event_id ?? null, not_on_calendar: w.planned_date <= today && !onCalendar(row, w.planned_date, today) };
    const sent = versions.find((v) => v.workout_id === w.id && v.revision === row?.synced_revision && v.after)?.after;
    if (!sent || !wasSent(row) || w.revision <= row!.synced_revision) return base;
    const { planned_date: _day, notes_for_athlete: _notes, ...content } = sent;
    const out = { ...base, ...content };
    const day = row!.synced_date;
    if (!day || day === w.planned_date || w.planned_date > today || !within(w.planned_date, window)) return out;
    const afterwards = movedAfterwards(w, versions);
    // Sul calendario e' ancora in un giorno che deve venire: l'atleta l'ha fatta prima solo se lo dice il coach.
    if (base.not_on_calendar) return afterwards ? { ...out, other_day: w.planned_date } : out;
    if (!within(day, window) || day > today) return out;
    return afterwards ? { ...out, other_day: day } : { ...out, planned_date: day, other_day: w.planned_date };
  });
}

/** Come `asAssigned`, leggendo le versioni che servono. null se non si sono potute leggere: abbinare quella di adesso sarebbe sbagliato. */
export async function readAssigned<W extends Stored>(
  workouts: W[], rowOf: RowOf, readVersions: (ids: string[]) => Promise<VersionEvent[] | null>, window: Window, today: string
): Promise<(W & PlannedWorkout)[] | null> {
  const ids = outdatedIds(workouts.filter((w) => within(w.planned_date, window)), rowOf);
  const versions = ids.length ? await readVersions(ids) : [];
  return versions && asAssigned(workouts, rowOf, versions, window, today);
}
