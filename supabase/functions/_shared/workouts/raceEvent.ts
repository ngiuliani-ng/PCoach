// Le gare della scheda sul calendario di Intervals.icu (ADR 0099). Che cosa manca si ricava: la scheda dice le gare, la
// tabella race_events che cosa c'e' sul calendario. L'obiettivo resta in PCoach. Il database resta a intervals-sync e
// athlete-checks; le chiamate arrivano da icuClient.ts gia' con la chiave.
import { disciplineOfType } from "../feedback/normalize.ts";
import { addDaysISO, daysBetween, isISODate } from "./calendar.ts";
import type { IcuCall } from "./icuClient.ts";
import { createOnce } from "./sendOnce.ts";

export type RacePriority = "A" | "B" | "C";
/** Una gara come sta nella scheda. `intervals_event_id`: l'ha scritta l'atleta sul calendario, e vale quell'evento. */
export interface Race {
  id?: string;
  name?: string | null;
  date?: string | null;
  discipline?: string | null;
  distance_or_duration?: string | null;
  priority?: string | null;
  intervals_event_id?: number | null;
}
export interface RaceRow {
  athlete_id: string;
  race_id: string;
  name: string;
  /** Giorno dell'evento sul calendario, o del tentativo. */
  race_date: string;
  remote_event_id: number | null;
  /** Cio' che e' stato inviato. Con una creazione senza risposta: i giorni in cui l'evento puo' essere nato (`triedHash`). */
  remote_hash: string | null;
  sync_state: "synced" | "error" | null;
  last_error: string | null;
  /** L'evento l'ha creato l'atleta: PCoach ne aggiorna giorno e priorita', e non lo toglie. */
  adopted: boolean;
}
export interface FoundRace { id: number; name: string; date: string; priority: RacePriority; discipline: string; distance: string;
  /** Una gara della scheda gia' legata a questo evento: l'atleta l'ha spostata a `date` o, con `gone`, l'ha tolta. */
  race?: string; gone?: boolean }

const PREFIX = "pcoach:race:";
const CATEGORIES = "RACE_A,RACE_B,RACE_C";
const TYPES: Record<string, string> = { running: "Run", cycling: "Ride", swimming: "Swim" };
/** Due gare entro questi giorni, dello stesso sport, possono essere la stessa. */
const SAME_DAYS = 2;

/** Le gare scritte prima non hanno un identificativo: se ne ricava uno da giorno e nome, sempre uguale. */
export function raceId(r: Race): string {
  if (r.id) return r.id;
  let h = 0x811c9dc5;
  for (const c of `${r.date ?? ""}|${r.name ?? ""}`) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193) >>> 0;
  return `r${h.toString(16)}`;
}
/** Da' un identificativo alle gare che non l'hanno, sempre lo stesso: cosi' resta quello anche cambiando giorno o nome. */
export function giveRaceIds(races: Race[] | null | undefined): void {
  const used = new Set((races ?? []).map((r) => r.id).filter(Boolean));
  for (const r of races ?? []) {
    if (r.id) continue;
    const base = raceId(r);
    r.id = base;
    for (let n = 2; used.has(r.id); n++) r.id = `${base}-${n}`;
    used.add(r.id);
  }
}
const priorityOf = (r: Race): RacePriority => (r.priority === "A" || r.priority === "B" ? r.priority : "C");
const nameOf = (r: Race) => (r.name ?? "").trim();
/** Sul calendario va una gara con nome e giorno, da oggi in poi. */
const sendable = (r: Race, today: string) => !!nameOf(r) && isISODate(r.date) && r.date >= today;

export interface RaceEventPayload { category: string; start_date_local: string; name: string; type: string; description: string; external_id: string }
export const buildRaceEvent = (r: Race): RaceEventPayload => ({
  category: `RACE_${priorityOf(r)}`, start_date_local: `${r.date}T00:00:00`, name: nameOf(r), type: TYPES[r.discipline ?? ""] ?? "Other",
  description: (r.distance_or_duration ?? "").trim(), external_id: PREFIX + raceId(r)
});
/** Di un evento dell'atleta contano solo giorno e priorita': il resto e' suo. */
export const raceHash = (r: Race, adopted = false): string => { const e = buildRaceEvent(r); return JSON.stringify([r.date, e.category, ...(adopted ? [] : [e.name, e.type, e.description])]); };

/** Giorni in cui puo' essere nato l'evento di una creazione senza risposta; nessuno se l'esito si sa. */
export function triedDays(row: RaceRow | null | undefined): string[] {
  if (!row || row.sync_state !== "error" || row.remote_event_id != null) return [];
  try {
    const days = (JSON.parse(row.remote_hash ?? "") as { tried?: unknown }).tried;
    if (Array.isArray(days) && days.length) return days.filter(isISODate);
  } catch { /* riga senza i giorni: vale il suo */ }
  return [row.race_date];
}
/** Da scrivere prima di creare: il giorno nuovo si aggiunge a quelli gia' tentati. */
export const triedHash = (row: RaceRow | null | undefined, date: string): string => JSON.stringify({ tried: [...new Set([...triedDays(row), date])].sort() });

/** Gare che un salvataggio ha aggiunto, tolto o cambiato in cio' che si vede sul calendario. */
export function changedRaces(before: Race[] | null | undefined, after: Race[] | null | undefined): Set<string> {
  const [a, b] = [before, after].map((list) => new Map((list ?? []).map((r) => [raceId(r), `${raceHash(r)}|${r.intervals_event_id ?? ""}`])));
  return new Set([...a.keys(), ...b.keys()].filter((id) => a.get(id) !== b.get(id)));
}

export interface RaceTask { id: string; op: "create" | "update" | "delete"; name: string;
  /** Giorno nuovo; null se si toglie. */
  date: string | null;
  /** Giorno che c'e' adesso sul calendario. */
  before: string | null;
  priority: RacePriority | null;
  /** L'ultimo tentativo non e' riuscito. */
  error: string | null }

/** Cio' che manca sul calendario, in ordine di giorno. Le gare passate restano com'erano. */
export function raceTasks(races: Race[] | null | undefined, rows: RaceRow[], today: string): RaceTask[] {
  const out: RaceTask[] = [];
  const kept = new Set<string>();
  for (const r of races ?? []) {
    const id = raceId(r);
    if (kept.has(id) || !sendable(r, today)) continue;
    kept.add(id);
    const row = rows.find((x) => x.race_id === id);
    if (row?.sync_state === "synced" && row.remote_hash === raceHash(r, row.adopted)) continue;
    const there = row?.remote_event_id ?? r.intervals_event_id ?? null;
    out.push({ id, op: there == null ? "create" : "update", name: nameOf(r), date: r.date!, before: row?.remote_event_id != null ? row.race_date : null, priority: priorityOf(r), error: row?.last_error ?? null });
  }
  for (const row of rows) {
    // Tolta, senza piu' un giorno, o spostata nel passato. Un evento dell'atleta resta.
    const last = [row.race_date, ...triedDays(row)].sort().at(-1)!;
    if (kept.has(row.race_id) || row.adopted || last < today || (row.remote_event_id == null && row.sync_state !== "error")) continue;
    out.push({ id: row.race_id, op: "delete", name: row.name, date: null, before: row.race_date, priority: null, error: row.last_error });
  }
  const day = (t: RaceTask) => t.date ?? t.before ?? "";
  return out.sort((a, b) => day(a).localeCompare(day(b)));
}

/** La gara riguarda quei giorni: ci va, o ci sta adesso. */
export const dueIn = (t: RaceTask, from: string, to: string): boolean => [t.date, t.before].some((d) => !!d && d >= from && d <= to);

interface RemoteRace { id: number; category?: string; name?: string | null; type?: string | null; description?: string | null; external_id?: string | null; start_date_local: string }
const search = (from: string, to: string) => `/events?oldest=${from}&newest=${to}&category=${CATEGORIES}`;
async function read(icu: IcuCall, from: string, to: string) {
  const res = await icu("GET", search(from, to));
  return res.ok ? { ok: true as const, events: (Array.isArray(res.data) ? res.data : []) as RemoteRace[] } : { ok: false as const, error: res.error };
}
const sportOf = (type: string | null | undefined) => { const d = disciplineOfType(type ?? undefined); return d === "strength" ? "other" : d; };
/** Un triathlon su Intervals.icu puo' essere «Other»; senza uno sport chiaro decide il coach. */
const sportsMatch = (a: string, b: string) => a === b || [a, b].some((x) => x === "other" || x === "triathlon");

function toFound(e: RemoteRace): FoundRace | null {
  const priority = /^RACE_([ABC])$/.exec(e.category ?? "")?.[1] as RacePriority | undefined;
  return priority && e.start_date_local ? { id: e.id, name: (e.name ?? "").trim() || "Gara", date: e.start_date_local.slice(0, 10), priority, discipline: sportOf(e.type), distance: "" } : null;
}

/** La gara della scheda che puo' essere quella trovata: stesso sport, entro due giorni, non ancora legata a un evento. */
export function sameRace<R extends Race>(found: Pick<FoundRace, "date" | "discipline">, races: R[] | null | undefined, rows: RaceRow[]): R | null {
  return (races ?? []).filter((r) => isISODate(r.date) && Math.abs(daysBetween(r.date, found.date)) <= SAME_DAYS && sportsMatch(r.discipline ?? "other", found.discipline)
    && r.intervals_event_id == null && rows.find((x) => x.race_id === raceId(r))?.remote_event_id == null)
    .sort((a, b) => Math.abs(daysBetween(a.date!, found.date)) - Math.abs(daysBetween(b.date!, found.date)))[0] ?? null;
}

/** Gare che l'atleta ha messo sul calendario e che PCoach non ha. Non si copiano da sole: decide il coach. */
export function foundRaces(events: RemoteRace[], races: Race[] | null | undefined, rows: RaceRow[], ignored: number[], today: string): FoundRace[] {
  const linked = new Set((races ?? []).flatMap((r) => [r.intervals_event_id, rows.find((x) => x.race_id === raceId(r))?.remote_event_id]));
  return events.flatMap((e) => {
    const f = toFound(e);
    return !f || f.date < today || linked.has(e.id) || ignored.includes(e.id) || (e.external_id ?? "").startsWith(PREFIX) ? [] : [f];
  });
}
/**
 * Gare legate a un evento che l'atleta ha spostato o tolto: il piano conta sul giorno della scheda, quindi si dice e decide il
 * coach. Un evento che non compare nell'elenco si rilegge da solo: puo' essere finito fuori periodo.
 */
export async function movedRaces(icu: IcuCall, events: RemoteRace[], races: Race[] | null | undefined, rows: RaceRow[], ignored: number[], from: string, to: string): Promise<FoundRace[]> {
  const out: FoundRace[] = [];
  for (const r of races ?? []) {
    const id = raceId(r);
    const row = rows.find((x) => x.race_id === id);
    const eventId = row?.remote_event_id;
    if (!row || eventId == null || row.race_date < from || row.race_date > to) continue;
    let event = events.find((e) => e.id === eventId);
    let gone = false;
    if (!event) {
      const res = await icu("GET", `/events/${eventId}`);
      if (!res.ok && res.status !== 404) continue;
      gone = !res.ok;
      event = res.ok ? res.data as RemoteRace : undefined;
    }
    const day = event?.start_date_local?.slice(0, 10);
    if (gone ? ignored.includes(eventId) : !day || day === row.race_date || day === r.date) continue;
    out.push({ id: eventId, name: nameOf(r), date: day ?? row.race_date, priority: priorityOf(r), discipline: r.discipline ?? "other", distance: "", race: id, ...(gone ? { gone } : {}) });
  }
  return out;
}
/** Che cosa resta da decidere fra cio' che ha letto il controllo periodico, con le gare e gli invii di adesso. */
export function undecided(found: FoundRace[] | null | undefined, races: Race[] | null | undefined, rows: RaceRow[]): FoundRace[] {
  const rowOf = (id: string) => rows.find((x) => x.race_id === id);
  const linked = new Set((races ?? []).flatMap((r) => [r.intervals_event_id, rowOf(raceId(r))?.remote_event_id]));
  return (found ?? []).filter((f) => {
    if (!f.race) return !linked.has(f.id);
    const r = (races ?? []).find((x) => raceId(x) === f.race);
    const row = rowOf(f.race);
    return !!r && (row?.remote_event_id ?? r.intervals_event_id) === f.id && (!!f.gone || (f.date !== r.date && f.date !== row?.race_date));
  });
}
/** Lettura per il controllo periodico; null se Intervals.icu non risponde: resta cio' che si sapeva. */
export async function readRaces(icu: IcuCall, from: string, to: string): Promise<RemoteRace[] | null> {
  const res = await read(icu, from, to);
  return res.ok ? res.events : null;
}

/**
 * `ask`: non si e' scritto niente, decide il coach. C'e' gia' una gara che puo' essere questa, o l'atleta l'ha spostata.
 * `uncertain`: non si sa se l'evento e' nato. `missing`: l'evento non c'e' piu'.
 */
export type RaceSent = { ok: true; id: number; date: string } | { ok: false; error: string; missing?: boolean; uncertain?: boolean; ask?: FoundRace };
export interface SendRaceOptions {
  /** Gare dell'atleta che il coach ha gia' detto di lasciare stare. */
  ignored?: number[];
  /** Giorno che il coach ha visto per l'evento dell'atleta; null se non si sa. */
  seenDay?: string | null;
  /** Subito prima di creare: segna che l'esito non si sa. Se non riesce non si crea. */
  beforeCreate?: () => Promise<boolean>;
  sleep?: (ms: number) => Promise<unknown>;
}

/** Crea o aggiorna l'evento di una gara. */
export async function sendRace(icu: IcuCall, race: Race, row: RaceRow | null, races: Race[], rows: RaceRow[], today: string, o: SendRaceOptions = {}): Promise<RaceSent> {
  const payload = buildRaceEvent(race);
  const date = race.date!;
  const check = (e: RemoteRace | null, id: number): RaceSent =>
    e?.start_date_local && e.start_date_local.slice(0, 10) !== date ? { ok: false, error: "Intervals.icu ha salvato un giorno diverso: controlla il calendario." } : { ok: true, id, date };
  // Il tipo «Other» puo' non essere accettato: allora si scrive senza.
  const write = async (method: "POST" | "PUT", path: string, body: Partial<RaceEventPayload>) => {
    const res = await icu(method, path, body);
    if (res.ok || res.uncertain || body.type !== "Other" || (res.status !== 400 && res.status !== 422)) return res;
    const { type: _, ...rest } = body;
    return icu(method, path, rest);
  };
  /** `known`: il giorno che PCoach sa; con un altro l'ha spostata l'atleta, e non si rimette quello vecchio da soli. */
  const update = async (id: number, own: boolean, known: string | null): Promise<RaceSent> => {
    const now = await icu("GET", `/events/${id}`);
    if (!now.ok) return now.status === 404 ? { ok: false, missing: true, error: "Non c'è più sul suo calendario: riprova per rimetterla." } : { ok: false, error: now.error };
    const start = (now.data as RemoteRace | null)?.start_date_local ?? "";
    const day = start.slice(0, 10);
    if (known && day && day !== known && day !== date) {
      return { ok: false, error: "Sul suo calendario ha un altro giorno: decidi nella Scheda, in Gare.", ask: { id, name: nameOf(race), date: day, priority: priorityOf(race), discipline: race.discipline ?? "other", distance: "", race: raceId(race) } };
    }
    // Nello stesso giorno resta l'ora scritta dall'atleta.
    const start_date_local = day === date && /^T\d{2}:\d{2}/.test(start.slice(10)) ? start : payload.start_date_local;
    // Nome e sport di un evento dell'atleta restano i suoi.
    const res = await write("PUT", `/events/${id}`, own ? { ...payload, start_date_local } : { category: payload.category, start_date_local });
    return res.ok ? check(res.data as RemoteRace | null, id) : { ok: false, error: res.error };
  };
  if (row?.remote_event_id != null) return update(row.remote_event_id, !row.adopted, row.race_date);
  if (race.intervals_event_id != null) {
    // L'atleta ha tolto la sua: il coach la manda, e se ne crea una.
    const linked = await update(race.intervals_event_id, false, o.seenDay ?? null);
    if (linked.ok || !linked.missing) return linked;
  }

  const tried = triedDays(row);
  const days = [date, ...tried].sort();
  const around = { from: addDaysISO(days[0], -SAME_DAYS), to: addDaysISO(days.at(-1)!, SAME_DAYS) };
  let similar: FoundRace | null = null;
  const made = await createOnce<RemoteRace>(async (_doubtful, seen) => {
    const res = await read(icu, around.from, around.to);
    if (!res.ok) return { ok: false, error: res.error };
    // Il nome da solo non basta: puo' averla scritta l'atleta. Basta solo per un evento comparso subito dopo la creazione.
    const own = res.events.find((e) => e.external_id === payload.external_id)
      ?? (seen ? res.events.find((e) => !e.external_id && !seen.includes(e.id) && (e.name ?? "").trim() === payload.name && e.start_date_local.slice(0, 10) === date) : undefined);
    if (!own && !seen) similar = foundRaces(res.events, races, rows, o.ignored ?? [], today).find((f) => Math.abs(daysBetween(date, f.date)) <= SAME_DAYS && sportsMatch(race.discipline ?? "other", f.discipline)) ?? null;
    return similar ? { ok: false, error: "same" } : { ok: true, found: own ?? null, seen: res.events.map((e) => e.id) };
  }, async () => {
    if (o.beforeCreate && !(await o.beforeCreate())) return { ok: false, status: 0, error: "Non riesco a salvare lo stato della gara: riprova.", uncertain: false };
    return write("POST", "/events", payload);
  }, tried.length > 0, o.sleep);
  if (similar) return { ok: false, ask: similar, error: `Sul suo calendario c'è già «${(similar as FoundRace).name}»: è la stessa? Decidi nella Scheda, in Gare.` };
  if (!made.ok) return { ok: false, error: made.error, uncertain: made.uncertain };
  if (made.item?.id == null) return { ok: false, error: "Non si sa se è arrivata: riprova.", uncertain: true };
  return made.existing ? update(made.item.id, true, null) : check(made.item, made.item.id);
}

/** Toglie l'evento creato da PCoach. Se non c'e' gia' piu', l'esito e' lo stesso. */
export async function removeRace(icu: IcuCall, row: RaceRow): Promise<{ ok: true } | { ok: false; error: string }> {
  if (row.adopted) return { ok: true };
  let ids = row.remote_event_id == null ? [] : [row.remote_event_id];
  const days = triedDays(row).sort();
  if (days.length) {
    // Solo cio' che porta l'identificativo di PCoach: una gara con lo stesso nome puo' essere dell'atleta.
    const res = await read(icu, addDaysISO(days[0], -SAME_DAYS), addDaysISO(days.at(-1)!, SAME_DAYS));
    if (!res.ok) return { ok: false, error: res.error };
    ids = res.events.filter((e) => e.external_id === PREFIX + row.race_id).map((e) => e.id);
  }
  for (const id of ids) {
    const gone = await icu("DELETE", `/events/${id}`);
    if (!gone.ok && gone.status !== 404) return { ok: false, error: gone.error };
  }
  return { ok: true };
}
