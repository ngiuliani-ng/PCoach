// Che cosa l'atleta scrive di se' e che cosa propone al coach (ADR 0104). Nome, email, eta', sesso e peso li scrive da solo;
// giorni, gare e «Da sapere» li decide il coach. Modulo puro: lo usano athlete-app, per controllare cio' che arriva, e l'app.
import { addDaysISO, isISODate } from "../workouts/calendar.ts";
import { giveRaceIds, type Race } from "../workouts/raceEvent.ts";
import { isEmail, normalEmail } from "./invite.ts";
import type { Checked } from "./reports.ts";

export const DAYS = ["lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato", "domenica"] as const;
export const FACTORS = ["turni_lavoro_variabili", "viaggia_spesso", "sonno_spesso_disturbato", "stress_lavorativo_elevato", "carichi_familiari_elevati"] as const;
export const RACE_SPORTS = ["running", "cycling", "swimming", "triathlon", "other"] as const;
export const SEXES = ["female", "male", "unspecified"] as const;
export type Sex = (typeof SEXES)[number];

/** Un giorno della settimana; `minutes` null: senza un limite. */
export interface DayAsk { day: string; active: boolean; minutes: number | null }
export interface AboutAsk { factors: string[]; note: string }
export interface RaceAsk { name: string; date: string; discipline: string; distance: string; priority: string; goal: string }
export type ProposalKind = "days" | "race" | "about";
export type ProposalValue = DayAsk[] | AboutAsk | RaceAsk;
export interface Proposal {
  id: string;
  kind: ProposalKind;
  /** La gara, con l'identificativo della scheda; di una nuova, quello che avra'. */
  race_id: string | null;
  /** null: la gara e' da togliere. */
  value: ProposalValue | null;
  /** Com'era quando l'ha scritta; null: una gara nuova. */
  was: ProposalValue | null;
  state: "open" | "accepted" | "refused" | "withdrawn";
}
export type StoredProposal = Proposal & { created_at: string; answered_at: string | null; seen_at: string | null };
export const PROPOSAL_COLUMNS = "id, kind, race_id, value, was, state, created_at, answered_at, seen_at";

export interface Identity { name: string; surname: string; email: string; birth_year: number | null; sex: Sex; weight_kg: number | null }
/** Che cosa dice la scheda delle cose che l'atleta puo' cambiare o proporre. */
export interface OwnCard {
  identity: Identity;
  sports: string[];
  /** `usual`: che cosa fa di solito quel giorno, scritto dal coach. */
  days: (DayAsk & { usual: string })[];
  about: AboutAsk;
  races: (RaceAsk & { id: string })[];
}

export const NAME_MAX = 60;
export const NOTE_MAX = 300;
export const BIRTH_FROM = 1920;
export const WEIGHT_RANGE = [25, 200] as const;
export const MINUTES_RANGE = [10, 720] as const;
/** Una gara piu' lontana e' quasi di sicuro un anno sbagliato. */
const RACE_AHEAD_DAYS = 1100;

/** Piu' in la' di cosi' un testo di una riga non si legge. */
const LINE_MAX = 200;
/** Il nome finisce anche nelle indicazioni a Claude: lettere, e cio' che sta nei nomi. */
const PERSON = /^\p{L}[\p{L}\p{M}'’. -]*$/u;

const line = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const number = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const no = (error: string, field?: string): { ok: false; error: string; field?: string } => ({ ok: false, error, field });

interface Stored {
  identity?: Record<string, unknown> | null;
  disciplines?: unknown;
  goals?: { target_events?: unknown } | null;
  constraints?: { days_available?: unknown; second_week?: { days_available?: unknown } | null } | null;
  training_status?: { lifestyle_factors?: unknown; lifestyle_factors_note?: unknown } | null;
}
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);

/** Dalla scheda solo cio' che e' suo: niente livello, metodo, note del coach o chiave. */
export function ownCard(p: Stored): OwnCard {
  const i = p.identity ?? {};
  // Chi ha due settimane tipo (ADR 0110) vede un elenco solo: il giorno e' suo se lo e' in una delle due, con il tempo piu' lungo.
  const weeks = [p.constraints?.days_available, p.constraints?.second_week?.days_available].map(rows).filter((w, i) => !i || w.length);
  const races = rows(p.goals?.target_events).map((r) => ({ ...r }) as Race & Record<string, unknown>);
  giveRaceIds(races);
  return {
    identity: {
      name: line(i.nome, 200), surname: line(i.cognome, 200), email: line(i.email, 254), birth_year: number(i.birth_year), weight_kg: number(i.weight_kg),
      sex: SEXES.includes(i.biological_sex as Sex) ? i.biological_sex as Sex : "unspecified",
    },
    sports: rows(p.disciplines).map((d) => line(d.sport, 40)).filter(Boolean),
    days: DAYS.map((day) => {
      const all = weeks.map((w) => w.find((x) => x.day === day));
      const open = all.filter((d) => d?.active === true);
      const mine = open.length ? open : all.slice(0, 1);
      // Zero vale come vuoto: nessun limite.
      const minutes = mine.map((d) => number(d?.max_duration_minutes) || null);
      return { day, active: open.length > 0, minutes: minutes.includes(null) ? null : Math.max(...minutes.map(Number)), usual: [...new Set(mine.map((d) => line(d?.fixed_activity, 200)).filter(Boolean))].join(" / ") };
    }),
    about: aboutOf(p.training_status?.lifestyle_factors, p.training_status?.lifestyle_factors_note),
    races: races.map((r) => ({
      id: r.id!, name: line(r.name, 200), date: isISODate(r.date) ? r.date : "", discipline: line(r.discipline, 40), distance: line(r.distance_or_duration, 200), priority: line(r.priority, 1), goal: line(r.target_result, 200),
    })).sort((a, b) => a.date.localeCompare(b.date)),
  };
}
const aboutOf = (factors: unknown, note: unknown): AboutAsk => ({ factors: FACTORS.filter((f) => Array.isArray(factors) && factors.includes(f)), note: typeof note === "string" ? note.trim() : "" });

/** Com'e' adesso nella scheda cio' di cui parla una proposta; null: una gara che non c'e'. */
export function cardValue(card: Pick<OwnCard, "days" | "about" | "races">, kind: ProposalKind, raceId: string | null): ProposalValue | null {
  if (kind === "days") return card.days.map(({ day, active, minutes }) => ({ day, active, minutes }));
  if (kind === "about") return card.about;
  const r = card.races.find((x) => x.id === raceId);
  return r ? { name: r.name, date: r.date, discipline: r.discipline, distance: r.distance, priority: r.priority, goal: r.goal } : null;
}

/** Lo stesso contenuto. In un giorno di riposo il tempo non conta. */
export function sameValue(a: ProposalValue | null, b: ProposalValue | null): boolean {
  const plain = (v: ProposalValue | null) => {
    if (!v) return "";
    if (Array.isArray(v)) return JSON.stringify(v.map((d) => [d.day, d.active, d.active ? d.minutes : null]));
    return JSON.stringify("factors" in v ? [[...v.factors].sort(), v.note.trim()] : [v.name.trim(), v.date, v.discipline, v.distance.trim(), v.priority, v.goal.trim()]);
  };
  return plain(a) === plain(b);
}
/**
 * La scheda con dentro cio' che l'atleta ha cambiato, e basta: quello che nel frattempo ha cambiato il coach resta. null: la
 * gara non c'e' piu'.
 */
export function withAsked(p: Pick<Proposal, "kind" | "value" | "was">, now: ProposalValue | null): ProposalValue | null {
  if (!p.value || !now) return p.value;
  if (p.kind === "days") {
    const [asked, was] = [p.value as DayAsk[], (p.was ?? []) as DayAsk[]];
    return (now as DayAsk[]).map((d) => {
      const [a, b] = [asked.find((x) => x.day === d.day), was.find((x) => x.day === d.day)];
      return a && !sameValue([a], b ? [b] : null) ? a : d;
    });
  }
  if (p.kind === "about") {
    const [asked, was, here] = [p.value, p.was ?? { factors: [], note: "" }, now] as AboutAsk[];
    return { factors: FACTORS.filter((f) => (asked.factors.includes(f) === was.factors.includes(f) ? here : asked).factors.includes(f)), note: asked.note === was.note ? here.note : asked.note };
  }
  // Una gara nuova che c'e' gia' l'ha messa il coach: se l'atleta intanto l'ha corretta, adesso chiede di cambiarla.
  if (!p.was) return p.value;
  const [asked, was, here] = [p.value, p.was, now] as RaceAsk[];
  return Object.fromEntries((Object.keys(here) as (keyof RaceAsk)[]).map((k) => [k, asked[k] === was[k] ? here[k] : asked[k]])) as unknown as RaceAsk;
}
/**
 * La scheda dice gia' cio' che l'atleta chiede. Una gara da togliere che non c'e' piu' e' tolta; una nuova c'e' anche se il
 * coach l'ha scritta a mano, con lo stesso nome e lo stesso giorno.
 */
export function isInCard(p: Pick<Proposal, "kind" | "race_id" | "value" | "was">, card: Pick<OwnCard, "days" | "about" | "races">): boolean {
  const now = cardValue(card, p.kind, p.race_id);
  if (sameValue(withAsked(p, now), now)) return true;
  if (p.kind !== "race" || p.was || now) return false;
  const [asked, name] = [p.value as RaceAsk, (s: string) => s.trim().toLowerCase()];
  return card.races.some((r) => r.date === asked.date && name(r.name) === name(asked.name));
}

/** Due proposte sulla stessa cosa: vale l'ultima. */
export const sameThing = (a: Pick<Proposal, "kind" | "race_id">, b: Pick<Proposal, "kind" | "race_id">): boolean => a.kind === b.kind && a.race_id === b.race_id;

/** `was`: com'erano i giorni per chi scriveva. */
function readDays(v: unknown, was: DayAsk[]): Checked<DayAsk[]> {
  const list = rows(v);
  const out: DayAsk[] = [];
  for (const before of was) {
    const d = list.find((x) => x.day === before.day);
    if (!d || typeof d.active !== "boolean") return no("Mancano dei giorni: riprova.");
    const minutes = number(d.minutes);
    // Un limite vecchio fuori misura, lasciato com'era, non lo ferma.
    if (d.active && minutes !== null && minutes !== before.minutes && !(Number.isInteger(minutes) && minutes >= MINUTES_RANGE[0] && minutes <= MINUTES_RANGE[1])) return no("Scegli quanto tempo hai.");
    out.push({ day: before.day, active: d.active, minutes: d.active ? minutes : before.minutes });
  }
  return out.some((d) => d.active) ? { ok: true, value: out } : no("Lascia almeno un giorno.");
}
function readRace(v: Record<string, unknown>, was: RaceAsk | null, today: string): Checked<RaceAsk> {
  // Un testo lungo del coach, lasciato com'era, non si taglia.
  const text = (k: "name" | "distance" | "goal", max: number) => { const t = line(v[k], LINE_MAX); return t === was?.[k] ? t : t.slice(0, max).trim(); };
  const r: RaceAsk = { name: text("name", 80), date: typeof v.date === "string" ? v.date : "", discipline: line(v.discipline, 40), distance: text("distance", 60), priority: line(v.priority, 1), goal: text("goal", 60) };
  if (!r.name) return no("Serve il nome.", "name");
  if (!isISODate(r.date)) return no("Serve la data.", "date");
  if (r.date < today) return no("È già passata.", "date");
  if (r.date > addDaysISO(today, RACE_AHEAD_DAYS)) return no("È troppo lontana: controlla l'anno.", "date");
  if (!(RACE_SPORTS as readonly string[]).includes(r.discipline) && r.discipline !== was?.discipline) return no("Scegli lo sport.", "discipline");
  if (!["A", "B", "C"].includes(r.priority)) return no("Scegli quanto conta.", "priority");
  return { ok: true, value: r };
}

/** Com'era la scheda sullo schermo di chi scriveva: senza rete puo' essere di ieri. Se l'app non lo dice, com'e' adesso. */
function readSeen(v: unknown, kind: ProposalKind, now: ProposalValue | null): ProposalValue | null {
  if (v === undefined) return now;
  if (kind === "days") { const l = rows(v); return DAYS.map((day) => { const d = l.find((x) => x.day === day); return { day, active: d?.active === true, minutes: number(d?.minutes) }; }); }
  const o = v && typeof v === "object" ? v as Record<string, unknown> : null;
  if (kind === "about") return aboutOf(o?.factors, o?.note);
  return o ? { name: line(o.name, LINE_MAX), date: line(o.date, 10), discipline: line(o.discipline, 40), distance: line(o.distance, LINE_MAX), priority: line(o.priority, 1), goal: line(o.goal, LINE_MAX) } : null;
}

export type NewProposal = Pick<Proposal, "kind" | "race_id" | "value" | "was">;
/**
 * Controlla una proposta arrivata dall'app. Di `value` vale solo cio' che e' diverso da `seen`, cio' che l'atleta aveva davanti:
 * il resto e' com'e' adesso nella scheda. `same`: la scheda e' gia' cosi', e non c'e' niente da chiedere.
 */
export function readProposal(body: Record<string, unknown>, card: OwnCard, today: string): Checked<NewProposal & { same: boolean }> {
  const kind = body.kind as ProposalKind;
  if (kind !== "days" && kind !== "race" && kind !== "about") return no("Richiesta non valida.");
  const raceId = kind !== "race" ? null : typeof body.race_id === "string" && body.race_id.length > 0 && body.race_id.length <= 64 ? body.race_id : "";
  if (raceId === "") return no("Richiesta non valida.");
  const now = cardValue(card, kind, raceId), seen = readSeen(body.seen, kind, now);
  const done = (asked: ProposalValue | null) => {
    const p = { kind, race_id: raceId, value: withAsked({ kind, value: asked, was: seen }, now), was: now };
    return { ok: true as const, value: { ...p, same: isInCard(p, card) } };
  };
  if (kind === "days") {
    const r = readDays(body.value, seen as DayAsk[]);
    if (!r.ok) return r;
    const all = done(r.value);
    return (all.value.value as DayAsk[]).some((d) => d.active) ? all : no("Lascia almeno un giorno.");
  }
  const v = body.value && typeof body.value === "object" && !Array.isArray(body.value) ? body.value as Record<string, unknown> : null;
  if (kind === "about") return v ? done({ ...aboutOf(v.factors, null), note: (typeof v.note === "string" ? v.note : "").trim().slice(0, Math.max(NOTE_MAX, (seen as AboutAsk).note.length)) }) : no("Richiesta non valida.");
  // «Non la faccio piu'». Se intanto il coach l'ha tolta, e' gia' cosi'.
  if (!v) return body.value === null ? done(null) : no("Richiesta non valida.");
  const r = readRace(v, seen as RaceAsk | null, today);
  return r.ok ? done(r.value) : r;
}

/** I campi della scheda che l'atleta scrive da solo. */
export const IDENTITY_KEYS = { name: "nome", surname: "cognome", email: "email", birth_year: "birth_year", sex: "biological_sex", weight_kg: "weight_kg" } as const;
/** Controlla cio' che l'atleta scrive di se': solo i campi mandati, e con i nomi della scheda. */
export function readIdentity(body: Record<string, unknown>, today: string): Checked<Record<string, string | number>> {
  const out: Record<string, string | number> = {};
  const has = (k: keyof Identity) => body[k] !== undefined;
  if (has("name")) {
    const name = line(body.name, NAME_MAX);
    if (!name) return no("Serve il nome.", "name");
    if (!PERSON.test(name)) return no("Solo lettere.", "name");
    out[IDENTITY_KEYS.name] = name;
  }
  if (has("surname")) {
    const surname = line(body.surname, NAME_MAX);
    if (surname && !PERSON.test(surname)) return no("Solo lettere.", "surname");
    out[IDENTITY_KEYS.surname] = surname;
  }
  if (has("email")) {
    const email = normalEmail(body.email);
    if (!isEmail(email)) return no(email ? "Non sembra un'email." : "Serve per entrare.", "email");
    out[IDENTITY_KEYS.email] = email;
  }
  if (has("birth_year")) {
    const [year, last] = [body.birth_year, Number(today.slice(0, 4))];
    if (!(Number.isInteger(year) && (year as number) >= BIRTH_FROM && (year as number) <= last)) return no(`Da ${BIRTH_FROM} a ${last}.`, "birth_year");
    out[IDENTITY_KEYS.birth_year] = year as number;
  }
  if (has("sex")) {
    if (!SEXES.includes(body.sex as Sex)) return no("Richiesta non valida.");
    out[IDENTITY_KEYS.sex] = body.sex as string;
  }
  if (has("weight_kg")) {
    const kg = number(body.weight_kg);
    if (kg === null || kg < WEIGHT_RANGE[0] || kg > WEIGHT_RANGE[1]) return no(`Da ${WEIGHT_RANGE[0]} a ${WEIGHT_RANGE[1]}.`, "weight_kg");
    out[IDENTITY_KEYS.weight_kg] = Math.round(kg * 10) / 10;
  }
  return Object.keys(out).length ? { ok: true, value: out } : no("Non c'è niente da salvare.");
}

/**
 * Un cambio rimasto in attesa da un altro giorno, e intanto la scheda e' cambiata: vale quella. `seen`: per ogni campo, i valori
 * che l'atleta aveva davanti; piu' d'uno se l'ha riscritto prima che partisse. `value`: i campi gia' controllati (readIdentity).
 * Nello stesso giorno vale l'atleta, che certe cose le sa meglio.
 */
export function isStale(body: Record<string, unknown>, value: Record<string, string | number>, now: Identity, today: string): boolean {
  if (typeof body.day !== "string" || body.day >= today || !body.seen || typeof body.seen !== "object") return false;
  const seen = body.seen as Record<string, unknown>, text = (v: unknown) => String(v ?? "").trim();
  return (Object.keys(IDENTITY_KEYS) as (keyof Identity)[]).some((k) => body[k] !== undefined && ![value[IDENTITY_KEYS[k]], ...[seen[k]].flat()].some((v) => text(v) === text(now[k])));
}

/** Che cosa rilegge l'atleta: quelle aperte, l'ultima per cosa, e le risposte finche' non le ha lette. */
export type OwnProposal = Proposal;
export function ownProposals(list: StoredProposal[]): OwnProposal[] {
  const sorted = [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return sorted.filter((p, i) => (p.state === "open" && !sorted.slice(0, i).some((x) => x.state === "open" && sameThing(x, p))) || ((p.state === "accepted" || p.state === "refused") && !p.seen_at))
    .map(({ created_at: _c, answered_at: _a, seen_at: _s, ...p }) => p);
}
