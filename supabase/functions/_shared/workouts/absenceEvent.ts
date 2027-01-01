// L'assenza sul calendario di Intervals.icu (ADR 0097): un evento solo, con il nome «Assente» e mai il motivo. Le chiamate
// arrivano da icuClient.ts gia' con la chiave; il database resta a intervals-sync e athlete-checks.
import type { Absence, AbsenceKind, TimeOff } from "./absences.ts";
import { addDaysISO, daysBetween } from "./calendar.ts";
import type { IcuCall } from "./icuClient.ts";
import { createOnce } from "./sendOnce.ts";

/** Assenza con lo stato del suo evento, come sta nel database. */
export interface AbsenceRow extends Absence {
  athlete_id: string;
  return_checked_at: string | null;
  remote_event_id: number | null;
  /** I giorni dell'ultimo invio; finche' non si sa se l'evento e' nato, quelli in cui cercarlo. */
  remote_hash: string | null;
  sync_state: "synced" | "error" | null;
  last_error: string | null;
  /** L'evento l'ha creato l'atleta: PCoach ne aggiorna le date, e non lo toglie. */
  adopted: boolean;
  pending_delete: boolean;
}

export interface AbsenceEventPayload {
  category: "HOLIDAY";
  start_date_local: string;
  end_date_local: string;
  name: string;
  training_availability: "UNAVAILABLE" | "LIMITED";
  external_id: string;
}

const PREFIX = "pcoach:absence:";
const KINDS: Record<string, AbsenceKind> = { HOLIDAY: "away", SICK: "illness", INJURED: "injury" };
const CATEGORIES = Object.keys(KINDS).join(",");

/**
 * La fine di un evento e' la mezzanotte del giorno DOPO: cosi' Intervals.icu risponde per gli eventi di un giorno (non e'
 * scritto nella sua documentazione). Se fosse sbagliato si cambia qui, e in `lastDay`.
 */
const endOf = (lastDay: string) => `${addDaysISO(lastDay, 1)}T00:00:00`;
const lastDay = (e: RemoteAbsence): string => {
  const start = e.start_date_local.slice(0, 10);
  const end = e.end_date_local ?? "";
  if (!end) return start;
  const last = /T00:00(:00)?$/.test(end) || end.length === 10 ? addDaysISO(end.slice(0, 10), -1) : end.slice(0, 10);
  return last < start ? start : last;
};

export function buildAbsenceEvent(a: Absence): AbsenceEventPayload {
  return {
    category: "HOLIDAY", start_date_local: `${a.start_date}T00:00:00`, end_date_local: endOf(a.end_date),
    // max_training_time non si scrive: non si sa se siano secondi o minuti. I minuti li dice il nome.
    name: a.max_minutes === null ? "Assente" : `Poco tempo: ${a.max_minutes} min al giorno`,
    training_availability: a.max_minutes === null ? "UNAVAILABLE" : "LIMITED", external_id: PREFIX + a.id
  };
}
export const absenceHash = (a: Absence): string => JSON.stringify([a.start_date, a.end_date, a.max_minutes]);

/** Una creazione e' rimasta senza risposta: l'evento puo' esserci. */
const uncertain = (a: AbsenceRow) => a.remote_event_id == null && a.sync_state === "error";
const needsEvent = (a: AbsenceRow) => daysBetween(a.start_date, a.end_date) >= 1;

/** Giorni in cui cercare un evento di cui non si sa: quelli di adesso e quelli dei tentativi prima. */
function attemptOf(a: AbsenceRow): { from: string; to: string } {
  const [from, to] = a.remote_event_id == null && a.remote_hash ? (JSON.parse(a.remote_hash) as [string, string]) : [a.start_date, a.end_date];
  return { from: from < a.start_date ? from : a.start_date, to: to > a.end_date ? to : a.end_date };
}
/** Da salvare prima di creare: se ci si interrompe, dice dove cercare anche dopo aver cambiato le date. */
export const attemptHash = (a: AbsenceRow): string => { const t = attemptOf(a); return JSON.stringify([t.from, t.to, "?"]); };

/** Un evento serve da due giorni in su, e finche' l'assenza non e' passata. Chi ne ha gia' uno, o forse, lo tiene aggiornato. */
export function absenceToSend(a: AbsenceRow, today: string): boolean {
  if (a.pending_delete) return a.remote_event_id != null || uncertain(a);
  if (a.end_date < today && a.remote_event_id == null) return false;
  if (a.remote_event_id != null) return a.remote_hash !== absenceHash(a);
  return needsEvent(a) || uncertain(a);
}

export interface RemoteAbsence { id: number; category?: string; name?: string | null; external_id?: string | null; start_date_local: string; end_date_local?: string | null }
/** `id` anche se non e' andata: l'evento c'e', ma con giorni diversi. */
export type AbsenceSent = { ok: true; id: number | null } | { ok: false; error: string; missing?: boolean; id?: number | null };

const search = (from: string, to: string) => `/events?oldest=${from}&newest=${to}&category=${CATEGORIES}`;

/** L'evento di un'assenza: per identificativo di PCoach e, se l'esito e' incerto, per nome e primo giorno. */
async function findAbsence(icu: IcuCall, a: AbsenceRow, doubtful: boolean, seen: number[] = []) {
  const { from, to } = attemptOf(a);
  const res = await icu("GET", search(from, to));
  if (!res.ok) return { ok: false as const, error: res.error };
  const events = (Array.isArray(res.data) ? res.data : []) as RemoteAbsence[];
  const { external_id, name } = buildAbsenceEvent(a);
  const own = events.find((e) => e.external_id === external_id)
    ?? (doubtful ? events.find((e) => !e.external_id && !seen.includes(e.id) && e.name === name && [a.start_date, from].includes(e.start_date_local.slice(0, 10))) : undefined);
  return { ok: true as const, found: own ?? null, seen: events.map((e) => e.id) };
}

/** Crea o aggiorna l'evento. Dopo la scrittura si confrontano i giorni salvati con quelli chiesti. Senza `id`: non ne serve uno. */
export async function sendAbsence(icu: IcuCall, a: AbsenceRow, sleep?: (ms: number) => Promise<unknown>): Promise<AbsenceSent> {
  const payload = buildAbsenceEvent(a);
  const check = (e: RemoteAbsence | null, id: number | null): AbsenceSent => {
    if (e?.start_date_local && (e.start_date_local.slice(0, 10) !== a.start_date || lastDay(e) !== a.end_date)) return { ok: false, id, error: "Intervals.icu ha salvato giorni diversi: controlla il calendario." };
    return { ok: true, id };
  };
  const update = async (id: number): Promise<AbsenceSent> => {
    // Nome e tipo di un evento dell'atleta restano i suoi.
    const { start_date_local, end_date_local, training_availability } = payload;
    const res = await icu("PUT", `/events/${id}`, a.adopted ? { start_date_local, end_date_local, training_availability } : payload);
    if (!res.ok) return res.status === 404 ? { ok: false, missing: true, error: "L'assenza non c'è più su Intervals.icu." } : { ok: false, error: res.error };
    return check(res.data as RemoteAbsence | null, id);
  };
  if (a.remote_event_id != null) return update(a.remote_event_id);

  if (!needsEvent(a)) {
    // Diventata di un giorno solo: se l'evento era nato lo stesso si tiene aggiornato, altrimenti non si crea.
    const before = await findAbsence(icu, a, true);
    return !before.ok ? { ok: false, error: before.error } : before.found ? update(before.found.id) : { ok: true, id: null };
  }
  const made = await createOnce<RemoteAbsence>((doubtful, seen) => findAbsence(icu, a, doubtful, seen), () => icu("POST", "/events", payload), uncertain(a), sleep);
  if (!made.ok) return { ok: false, error: made.error };
  if (made.existing && made.item) return update(made.item.id);
  return made.item?.id == null ? { ok: false, error: "Non si sa se è arrivata: riprova." } : check(made.item, made.item.id);
}

/** Toglie l'evento creato da PCoach. Se non c'e' gia' piu', l'esito e' lo stesso. */
export async function removeAbsence(icu: IcuCall, a: AbsenceRow): Promise<AbsenceSent> {
  if (a.adopted || (a.remote_event_id == null && !uncertain(a))) return { ok: true, id: null };
  let id = a.remote_event_id;
  if (id == null) {
    const made = await findAbsence(icu, a, true);
    if (!made.ok) return { ok: false, error: made.error };
    if (!made.found) return { ok: true, id: null };
    id = made.found.id;
  }
  const res = await icu("DELETE", `/events/${id}`);
  return res.ok || res.status === 404 ? { ok: true, id: null } : { ok: false, error: res.error };
}

// ---------- Assenze scritte dall'atleta su Intervals.icu ----------

export interface FoundAbsence { id: number; kind: AbsenceKind; start_date: string; end_date: string }

/**
 * Assenze dell'atleta che PCoach non ha, o che l'atleta ha cambiato dopo: non si importano da sole, decide il coach. Giorni gia'
 * segnati non si dicono. `mine`: le assenze in PCoach, comprese quelle da togliere.
 */
export function foundAbsences(events: RemoteAbsence[], mine: AbsenceRow[], ignored: number[], today: string): FoundAbsence[] {
  const off: TimeOff = { absences: mine.filter((a) => !a.pending_delete), limits: [] };
  return events.flatMap((e) => {
    const kind = KINDS[e.category ?? ""];
    if (!kind || !e.start_date_local || ignored.includes(e.id) || (e.external_id ?? "").startsWith(PREFIX)) return [];
    const found = { id: e.id, kind, start_date: e.start_date_local.slice(0, 10), end_date: lastDay(e) };
    if (found.end_date < today) return [];
    const own = mine.find((a) => a.remote_event_id === e.id);
    // Con le date di PCoach ancora da inviare la differenza e' la sua, non dell'atleta.
    if (own) return own.adopted && own.remote_hash === absenceHash(own) && (own.start_date !== found.start_date || own.end_date !== found.end_date) ? [found] : [];
    const covered = Array.from({ length: daysBetween(found.start_date, found.end_date) + 1 }, (_, i) => addDaysISO(found.start_date, i))
      .every((d) => off.absences.some((a) => a.start_date <= d && d <= a.end_date));
    return covered ? [] : [found];
  });
}

/** Lettura per il controllo periodico; null se Intervals.icu non risponde: resta cio' che si sapeva. */
export async function readAbsences(icu: IcuCall, from: string, to: string): Promise<RemoteAbsence[] | null> {
  const res = await icu("GET", search(from, to));
  return res.ok && Array.isArray(res.data) ? (res.data as RemoteAbsence[]) : null;
}
