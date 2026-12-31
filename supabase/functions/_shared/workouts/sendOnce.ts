// Scritture su Intervals.icu che non creano doppioni e non cancellano cio' che ha messo l'atleta (ADR 0089):
// - una creazione parte solo se si e' potuto controllare che non ci sia gia'; se la risposta si perde, si rilegge e
//   non si ripete;
// - un aggiornamento rilegge l'evento prima di scriverlo: se il giorno non cambia resta l'ora scelta dall'atleta, e
//   se l'atleta l'ha cambiato dopo l'anteprima ci si ferma.
// Le chiamate arrivano da icuClient.ts, gia' con la chiave; il database resta all'Edge Function intervals-sync.
import { addDaysISO } from "./calendar.ts";
import type { IcuCall, IcuResult } from "./icuClient.ts";
import { type IcuDocStep, type IntervalsEventPayload, remoteEventHash } from "./intervals.ts";
import type { ManualActivityPayload } from "./manualActivity.ts";
import { changedRemotely, isLeftover, type SyncableWorkout, type SyncRow } from "./sync.ts";

export interface IcuEvent {
  id: number;
  updated?: string | null;
  external_id?: string | null;
  description?: string | null;
  start_date_local?: string;
  name?: string;
  type?: string;
  workout_doc?: { steps?: IcuDocStep[] } | null;
}

/** Attesa prima di rileggere dopo una creazione senza risposta: Intervals.icu puo' starla ancora salvando. */
export const RECHECK_MS = 2_000;
/** Giorni prima e dopo in cui si cerca un evento di cui non si sa l'esito: intanto puo' essere stato spostato. */
const SEARCH_DAYS = 14;
const UNKNOWN = "Non si sa se è arrivata: riprova, e se c'è già non verrà creata due volte.";
const wait = (ms: number) => new Promise<unknown>((r) => setTimeout(r, ms));

/** `seen`: cio' che c'era gia' prima di creare; dopo, non puo' essere la cosa appena creata. */
type Found<T> = { ok: true; found: T | null; seen?: number[] } | { ok: false; error: string };
type Find<T> = (uncertain: boolean, seen?: number[]) => Promise<Found<T>>;
export type Created<T> =
  | { ok: true; item: T | null; /** C'era gia': creata da un tentativo di cui si era persa la risposta. */ existing: boolean }
  | { ok: false; error: string; uncertain: boolean };

/**
 * Crea una cosa sola. `find` cerca quella gia' creata; se non riesce a leggere, non si crea nulla. Dopo una creazione
 * senza risposta si cerca una volta ancora, e se non c'e' l'esito resta sconosciuto: decide il tentativo dopo.
 */
export async function createOnce<T>(find: Find<T>, create: () => Promise<IcuResult>, uncertainBefore: boolean, sleep = wait): Promise<Created<T>> {
  const before = await find(uncertainBefore);
  if (!before.ok) return { ok: false, error: before.error, uncertain: uncertainBefore };
  if (before.found) return { ok: true, item: before.found, existing: true };
  const res = await create();
  if (res.ok) return { ok: true, item: res.data as T | null, existing: false };
  if (!res.uncertain) return { ok: false, error: res.error, uncertain: false };
  await sleep(RECHECK_MS);
  const after = await find(true, before.seen);
  if (after.ok && after.found) return { ok: true, item: after.found, existing: false };
  return { ok: false, error: `${res.error} ${UNKNOWN}`, uncertain: true };
}

/** Testo senza spazi e a capo, che Intervals.icu puo' cambiare. */
const bare = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, "");

/**
 * L'evento di una seduta: per identificativo di PCoach e, se l'esito di una creazione e' incerto, per nome, testo, sport e
 * giorno. Il testo serve: l'atleta puo' avere scritto da se' un allenamento con lo stesso nome, e quello non si tocca.
 */
async function findEvent(icu: IcuCall, payload: IntervalsEventPayload, uncertain: boolean, seen: number[] = []): Promise<Found<IcuEvent>> {
  const day = payload.start_date_local.slice(0, 10);
  const span = uncertain ? SEARCH_DAYS : 0;
  const res = await icu("GET", `/events?oldest=${addDaysISO(day, -span)}&newest=${addDaysISO(day, span)}&category=WORKOUT`);
  if (!res.ok) return { ok: false, error: res.error };
  const events = (Array.isArray(res.data) ? res.data : []) as IcuEvent[];
  const own = events.find((e) => e.external_id === payload.external_id);
  if (own || !uncertain) return { ok: true, found: own ?? null, seen: events.map((e) => e.id) };
  // Un evento con l'identificativo di un'altra seduta non e' questo, anche se ha lo stesso nome.
  const alike = events.find((e) => !e.external_id && !seen.includes(e.id) && e.name === payload.name && e.type === payload.type
    && (e.start_date_local ?? "").slice(0, 10) === day && bare(e.description) === bare(payload.description));
  return { ok: true, found: alike ?? null, seen: events.map((e) => e.id) };
}

/**
 * Sedute di cui non si sapeva l'esito e che sul calendario ci sono: si riconoscono leggendo la settimana, cosi' una
 * seduta poi annullata o sostituita si puo' rimuovere invece di restare doppia.
 */
export function adoptEvents<R extends { workout_id: string; remote_event_id: number | null; create_uncertain: boolean; external_id: string }>(rows: R[], events: IcuEvent[]): { row: R; event: IcuEvent }[] {
  return rows.flatMap((row) => {
    if (!row.create_uncertain || row.remote_event_id != null) return [];
    const event = events.find((e) => e.external_id === row.external_id);
    return event ? [{ row, event }] : [];
  });
}

/** Con lo stesso giorno resta l'ora messa dall'atleta: PCoach decide il giorno, non l'ora. */
export function keepAthleteTime(payload: IntervalsEventPayload, remoteStart: string | null | undefined): IntervalsEventPayload {
  if (!remoteStart || remoteStart.slice(0, 10) !== payload.start_date_local.slice(0, 10)) return payload;
  const time = remoteStart.slice(10);
  return /^T\d{2}:\d{2}/.test(time) ? { ...payload, start_date_local: payload.start_date_local.slice(0, 10) + time } : payload;
}

export interface SendEventInput {
  payload: IntervalsEventPayload;
  /** Evento da aggiornare; null: da creare. */
  targetId: number | null;
  /** Una creazione precedente e' rimasta senza risposta. */
  uncertainBefore: boolean;
  /** Com'era l'evento dopo l'ultimo invio; null se il coach ha scelto di sovrascriverlo. */
  sent: Pick<SyncRow, "remote_updated" | "remote_hash"> | null;
  /** Prima di creare: si segna che l'esito e' incerto, cosi' un'interruzione non fa perdere la traccia. */
  beforeCreate: () => Promise<void>;
  sleep?: (ms: number) => Promise<unknown>;
}
export type SendEventResult =
  | { ok: true; event: IcuEvent | null; id: number | null; created: boolean }
  | { ok: false; reason: "missing" | "changed" | "failed" | "uncertain"; error: string };

const MISSING: SendEventResult = { ok: false, reason: "missing", error: "L'evento non esiste più su Intervals.icu: riapri l'anteprima per ricrearlo." };
const failed = (error: string): SendEventResult => ({ ok: false, reason: "failed", error });

export async function sendEvent(icu: IcuCall, i: SendEventInput): Promise<SendEventResult> {
  const { payload } = i;
  const write = async (current: IcuEvent): Promise<SendEventResult> => {
    const res = await icu("PUT", `/events/${current.id}`, keepAthleteTime(payload, current.start_date_local));
    if (!res.ok) return res.status === 404 ? MISSING : failed(res.error);
    const event = res.data as IcuEvent | null;
    return { ok: true, event, id: event?.id ?? current.id, created: false };
  };

  if (i.targetId != null) {
    const res = await icu("GET", `/events/${i.targetId}`);
    if (!res.ok) return res.status === 404 ? MISSING : failed(res.error);
    const current = { ...(res.data as IcuEvent), id: i.targetId };
    const changed = i.sent && changedRemotely(i.sent, { id: current.id, updated: current.updated ?? null, hash: remoteEventHash(current) });
    // Gia' uguale a cio' che si sta per scrivere: e' l'invio di prima, andato a buon fine senza risposta.
    if (changed && remoteEventHash(current) !== remoteEventHash(payload)) {
      return { ok: false, reason: "changed", error: "L'atleta l'ha cambiata su Intervals.icu nel frattempo: rileggi la settimana e scegli quale tenere." };
    }
    return write(current);
  }

  const made = await createOnce<IcuEvent>(
    (uncertain, seen) => findEvent(icu, payload, uncertain, seen),
    async () => { await i.beforeCreate(); return icu("POST", "/events", payload); },
    i.uncertainBefore, i.sleep
  );
  if (!made.ok) return { ok: false, reason: made.uncertain ? "uncertain" : "failed", error: made.error };
  if (made.existing && made.item) {
    const res = await write(made.item);
    // Trovata ma non aggiornata: l'id non e' ancora salvato, quindi al prossimo tentativo si cerca di nuovo.
    return !res.ok && res.reason === "failed" ? { ...res, reason: "uncertain" } : res;
  }
  return { ok: true, event: made.item, id: made.item?.id ?? null, created: true };
}

/** Giorni di attivita' guardati prima di togliere un evento: chi l'ha fatta puo' averla abbinata a mano. */
const PAIRING_DAYS = 28;

/** Attivita' di una seduta: quella registrata e quelle scelte dal coach. */
export const activitiesOf = (w: { completed_activity_id: string | null; activity_choice?: { included: string[] } | null }): string[] =>
  [...new Set([...(w.completed_activity_id ? [w.completed_activity_id] : []), ...(w.activity_choice?.included ?? [])])];

/**
 * Un'attivita' e' abbinata a questo evento? Si guardano le recenti, tutte, e quelle della seduta. null: non si e' potuto
 * leggere. Un'attivita' che non c'e' piu' non e' abbinata.
 */
export async function eventPaired(icu: IcuCall, eventId: number, activityIds: string[], today: string): Promise<boolean | null> {
  type Ref = { id?: string | number; paired_event_id?: number | null };
  const recent = await icu("GET", `/activities?oldest=${addDaysISO(today, -PAIRING_DAYS)}&newest=${addDaysISO(today, 1)}`);
  if (!recent.ok || !Array.isArray(recent.data)) return null;
  const list = recent.data as Ref[];
  if (list.some((a) => a.paired_event_id === eventId)) return true;
  for (const id of activityIds.filter((x) => !list.some((a) => String(a.id) === x))) {
    const one = await icu("GET", `/activity/${encodeURIComponent(id)}`);
    if (!one.ok && one.status !== 404) return null;
    if (one.ok && (one.data as Ref | null)?.paired_event_id === eventId) return true;
  }
  return false;
}

/**
 * Prima di togliere l'evento rimasto di una seduta svolta o passata (ADR 0090) si rilegge: null se si puo' togliere,
 * altrimenti il motivo. Un evento che non c'e' piu' si puo' togliere: l'esito e' lo stesso.
 */
export async function leftoverProblem(
  icu: IcuCall, w: Pick<SyncableWorkout, "status" | "planned_date" | "completed_at"> & Parameters<typeof activitiesOf>[0], eventId: number, today: string
): Promise<{ changed: boolean; error: string } | null> {
  const res = await icu("GET", `/events/${eventId}`);
  if (!res.ok) return res.status === 404 ? null : { changed: false, error: res.error };
  const day = ((res.data as IcuEvent | null)?.start_date_local ?? "").slice(0, 10);
  if (!isLeftover(w, day, today)) return { changed: true, error: "Nel frattempo è cambiata: rileggi la settimana." };
  const paired = await eventPaired(icu, eventId, activitiesOf(w), today);
  if (paired === null) return { changed: false, error: "Non riesco a leggere le attività su Intervals.icu: riprova." };
  return paired ? { changed: true, error: "Su Intervals.icu è abbinata a un'attività: resta dov'è." } : null;
}

interface IcuActivityRef { id?: string | number; external_id?: string | null }

/** Registra una seduta segnata a mano (ADR 0054), una volta sola. */
export async function createManualActivity(icu: IcuCall, payload: ManualActivityPayload, sleep?: (ms: number) => Promise<unknown>): Promise<Created<IcuActivityRef>> {
  const day = payload.start_date_local.slice(0, 10);
  return createOnce<IcuActivityRef>(
    async () => {
      const res = await icu("GET", `/activities?oldest=${day}&newest=${day}`);
      if (!res.ok) return { ok: false, error: res.error };
      const list = (Array.isArray(res.data) ? res.data : []) as IcuActivityRef[];
      return { ok: true, found: list.find((a) => a.id != null && a.external_id === payload.external_id) ?? null };
    },
    async () => {
      const res = await icu("POST", "/activities/manual", payload);
      // Un evento non abbinabile non deve impedire la registrazione: si riprova senza abbinamento.
      if (res.ok || res.uncertain || res.status < 400 || res.status >= 500 || res.status === 401 || res.status === 403 || res.status === 429 || payload.paired_event_id == null) return res;
      const { paired_event_id: _paired, ...unpaired } = payload;
      return icu("POST", "/activities/manual", unpaired);
    },
    false, sleep
  );
}
