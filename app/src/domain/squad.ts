// Pagina «Squadra» (ADR 0091): una riga per atleta con la settimana conclusa, la forma, la gara
// e ciò che aspetta il coach. Un ordine solo per le righe, per le voci di un atleta e per il pulsante principale:
//   1 ciò che è fermo e riguarda una seduta di oggi o domani; 2 i feedback, tutti insieme; 3 il resto, per data.
// A pari livello prima la data più vicina, poi ciò che non funziona, poi il nome. Funzioni pure, provate in squad.test.ts.
import type { RouteLocationRaw } from "vue-router";
import { addDaysISO, daysBetween, weekdayName, weekStartISO } from "@shared/workouts/calendar.ts";
import { absenceOn, isAway, outOfCount, type Limit, type TimeOff } from "@shared/workouts/absences.ts";
import type { Discipline } from "@shared/workouts/structure.ts";
import { isOpen } from "@shared/access/reports.ts";
import { type CoachReport, firstOpen, reportDetail, reportShort, reportTitle } from "./athleteReports";
import { type CoachProposal, isAlready, proposalDetail, proposalPart, proposalTitle } from "./proposals";
import { absenceToSend, type AbsenceRow, type FoundAbsence } from "@shared/workouts/absenceEvent.ts";
import { daysSpan, returnToConfirm } from "./absenceChanges";
import { neverHad, type SyncableWorkout } from "@shared/workouts/sync.ts";
import { DISCIPLINE_NAME, disciplineOfProblem, missingValues } from "@shared/workouts/icuDiff.ts";
import { type FoundRace, type Race, type RaceRow, raceTasks, undecided } from "@shared/workouts/raceEvent.ts";
import { formatDate, fromTo } from "../constants";
import { claudeErrorText } from "./claudeErrors";
import { currentRequest, NO_ANSWER, type RequestRow } from "./planRequest";
import { latestLoad } from "./loadChart";
import { raceEvents } from "./planWeeks";
import { raceChanges, raceChangesFrom } from "./raceChanges";
import { unsentOf, type Rows } from "./sendPlan";
import { isSweetSpotProblem, isZoneCountProblem, usingProblem, TODO_DRAFT_DAYS, TODO_FEEDBACK_WEEKS, TODO_PLAN_DAYS, TODO_SEND_DAYS, type TodoInput, type TodoWorkout } from "./todo";
import { groupOf } from "./weekResult";
import { isZoneChangeReason } from "./zoneChange";

export const RANK = { soon: 1, feedback: 2, rest: 3, none: 9 } as const;
/** Oltre questi giorni accanto alla forma c'è la data del dato. */
export const FORM_FRESH_DAYS = 2;
/** Una gara B si vede solo nei giorni che la precedono. */
export const RACE_B_DAYS = 7;

export interface SquadLink {
  text: string;
  detail?: string;
  to: RouteLocationRaw;
}

export interface SquadItem {
  key: string;
  kind: "feedback" | "key" | "report" | "other";
  /** Due o tre parole: la riga ne mostra una sola. */
  short: string;
  /** La frase intera, nell'elenco che si apre da «+2». */
  text: string;
  detail?: string;
  /** Dove si guarda: ci porta la riga dell'atleta, senza aprire finestre. */
  to: RouteLocationRaw;
  /** Dove si agisce, dal pulsante principale: apre la finestra giusta, non esegue nulla. */
  act: RouteLocationRaw;
  verb: string;
  /** Qualcosa non funziona: rosso, con l'icona. */
  broken: boolean;
  /** Ci sta lavorando Claude: si dice, ma non e' una cosa da fare. */
  waiting?: boolean;
  /** Il giorno che riguarda: la prima seduta, o il primo giorno senza piano. */
  date: string | null;
  rank: number;
  /** Una voce che raccoglie più sedute le elenca una per una. */
  links?: SquadLink[];
}

export interface SquadRow {
  id: string;
  name: string;
  firstName: string;
  items: SquadItem[];
  /** Settimana conclusa; null finché non è letta. */
  week: { done: number; partial: number; missing: number } | null;
  /** `since`: la data del dato, solo se non è recente. */
  form: { value: number; since: string | null } | null;
  /** «torna lun 18», o «al massimo 45 min», se oggi è assente. */
  away: string | null;
  /** `label` nella colonna («48», «domani», «B dom»); `long` per il telefono («48 g»). */
  race: { label: string; long: string } | null;
}

export interface WeekWorkout {
  id: string;
  athlete_id: string;
  planned_date: string;
  discipline: Discipline;
  /** Tenuta dal coach in un'assenza: conta (ADR 0097). */
  absence_id?: string | null;
  status: SyncableWorkout["status"];
  completed_at: string | null;
  completion_outcome: string | null;
}

export interface SquadInput extends TodoInput {
  /** Sedute della settimana conclusa, con ciò che è arrivato sul calendario. */
  lastWeek: { workouts: WeekWorkout[]; rows: Rows; /** Le sedute come le ha viste il feedback, per id. */ judged?: Record<string, Parameters<typeof groupOf>[1]> } | null;
  /** Piani chiesti a Claude e non ancora chiusi, o andati male da poco (ADR 0094). */
  requests?: RequestRow[];
  /** Assenze di tutti, con quelle trovate sui loro calendari (ADR 0097). */
  off?: { absences: AbsenceRow[]; found: Record<string, FoundAbsence[]>; limits?: (Limit & { athlete_id: string })[] };
  /** Che cosa c'e' sui calendari per le gare delle schede, e le gare scritte dagli atleti (ADR 0099). */
  races?: { rows: RaceRow[]; found: Record<string, FoundRace[]> };
  /** Segnalazioni degli atleti (ADR 0103). */
  reports?: CoachReport[];
  /** Che cosa chiedono di cambiare nella loro scheda (ADR 0104). */
  proposals?: CoachProposal[];
  /** Chi ha ritirato il consenso (ADR 0101). */
  withdrawn?: Set<string>;
  /** Adesso, in millisecondi: dice se una richiesta aspetta ancora. */
  now?: number;
}

type Athlete = TodoInput["athletes"][number];

const page = (id: string, tab: string, query?: Record<string, string>): RouteLocationRaw => ({ name: "athlete", params: { id, tab }, query });
const many = (n: number, one: string, more: string) => (n === 1 ? one : `${n} ${more}`);
/** «mar 13 ott». */
const dayText = (date: string) => `${weekdayName(date).slice(0, 3)} ${formatDate(date, false)}`;
/** «lun 18». */
const shortDay = (date: string) => `${weekdayName(date).slice(0, 3)} ${Number(date.slice(8))}`;
const earliest = (dates: (string | null | undefined)[]) => dates.filter((d): d is string => !!d).sort()[0] ?? null;
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
/** «il 18», «l'8», «l'11». */
const onDay = (date: string) => { const d = Number(date.slice(8)); return d === 8 || d === 11 ? `l'${d}` : `il ${d}`; };

/** «5–11 ottobre», «28 settembre–4 ottobre»; `brief` per il telefono: «28 set–4 ott». */
export function weekSpan(start: string, brief = false): string {
  const end = addDaysISO(start, 6);
  const month = (d: string) => new Intl.DateTimeFormat("it-IT", { month: "long" }).format(new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, 1));
  const day = (d: string) => String(Number(d.slice(8)));
  if (month(start) === month(end)) return `${day(start)}–${day(end)} ${month(end)}`;
  if (brief) return `${formatDate(start, false)}–${formatDate(end, false)}`;
  return `${day(start)} ${month(start)}–${day(end)} ${month(end)}`;
}

const PLAN_DIALOGS: Record<RequestRow["kind"], string> = { initial: "genera", continue: "prosegui", regenerate: "ripianifica" };

/** Lunedì dell'ultima settimana conclusa. */
export const lastWeekStart = (today: string): string => addDaysISO(weekStartISO(today), -7);

const hasKey = (a: Athlete) => !!a.profile?.integrations?.intervals_icu_api_key?.trim();

function itemsOf(a: Athlete, input: SquadInput): SquadItem[] {
  const { today } = input;
  const tomorrow = addDaysISO(today, 1);
  const out: SquadItem[] = [];
  const mine = <T extends { athlete_id: string }>(list: T[]) => list.filter((x) => x.athlete_id === a.id);
  /** `soon`: ferma o riguarda una seduta che parte, quindi con la data di oggi o domani passa davanti ai feedback. */
  const add = (i: Omit<SquadItem, "rank" | "act" | "kind" | "broken" | "date"> & Partial<Pick<SquadItem, "act" | "kind" | "broken" | "date">>, soon = false) => {
    const date = i.date ?? null;
    out.push({ kind: "other", broken: false, act: i.to, ...i, date, rank: i.kind === "feedback" ? RANK.feedback : soon && date && date <= tomorrow ? RANK.soon : RANK.rest });
  };

  const check = input.checks?.find((c) => c.athlete_id === a.id);
  const noKey = !hasKey(a);
  const badKey = !noKey && check?.key_status === "invalid";
  const keyStops = noKey || badKey;
  const workouts = mine(input.workouts).filter((w) => w.planned_date >= today).sort((x, y) => x.planned_date.localeCompare(y.planned_date));

  // Ciò che deve ancora arrivare sul calendario dell'atleta: gli invii falliti hanno la loro voce.
  const failed = workouts.filter((w) => input.syncErrors.has(w.id));
  const to = addDaysISO(today, TODO_SEND_DAYS);
  const unsent = input.sync ? unsentOf(mine(input.sync.approved).filter((w) => !input.syncErrors.has(w.id)), mine(input.sync.closed), input.sync.rows, today, to) : { create: [], update: [], remove: [] };
  const sending = [...unsent.create, ...unsent.update];
  const removals = unsent.remove.map((id) => input.sync!.rows[id]!.synced_date!);
  // Solo la chiave ferma anche ciò che va tolto dal calendario: zone e soglie no.
  const waiting = [...failed.map((w) => w.planned_date), ...sending.map((w) => w.planned_date), ...(keyStops ? removals : [])];
  const stops = (n: number) => (n ? `Ferma ${many(n, "una seduta", "sedute")} da inviare.` : undefined);

  // Una causa copre le sue conseguenze: un valore diverso ferma le sedute che lo usano (ADR 0096), e si dice solo se ce n'e'.
  // Dopo un passaggio fra 5 e 7 zone si aspettano le sedute da verificare: Intervals.icu cambia con il loro primo invio.
  const waits = (text: string) => isZoneCountProblem(text) && workouts.some((w) => w.discipline === disciplineOfProblem(text) && isZoneChangeReason(w.needs_review));
  const problems = (list: string[] | undefined) => (check?.key_status === "valid" ? list ?? [] : []).filter((text) => !waits(text)).map((text) => ({ text, using: usingProblem(text, workouts) })).filter((p) => p.using.length);
  const ofZones = problems(check?.zone_problems);
  const zones = ofZones.filter((p) => !isSweetSpotProblem(p.text));
  const sweetSpot = ofZones.filter((p) => isSweetSpotProblem(p.text));
  const thresholds = problems(check?.threshold_problems);
  const missing = missingValues(a.profile, workouts);
  const held = new Set([...ofZones, ...thresholds, ...missing].flatMap((p) => p.using.map((w) => w.id)));
  const toGo = new Set([...failed, ...sending].map((w) => w.id));
  /** Quante sedute da inviare ferma una causa, e la prima che la usa, anche se gia' inviata. */
  const cause = (list: { using: TodoWorkout[] }[]) => {
    const using = [...new Map(list.flatMap((p) => p.using).map((w) => [w.id, w])).values()];
    return { stopped: stops(using.filter((w) => toGo.has(w.id)).length), date: earliest(using.map((w) => w.planned_date)) };
  };
  /** Si sceglie nella Scheda, dalla soglia di quello sport: più sport, uno per uno. */
  const differ = (list: { text: string; using: TodoWorkout[] }[]) => {
    const c = cause(list);
    const sports = [...new Set(list.map((p) => disciplineOfProblem(p.text)))].filter((s) => s !== null);
    return {
      detail: withStopped(`${list.map((p) => p.text).join("; ")}.`, c.stopped), date: c.date, to: page(a.id, "profilo", { parte: `soglia-${sports[0]}` }),
      links: sports.length < 2 ? undefined : sports.map((s) => ({ text: DISCIPLINE_NAME[s], detail: list.filter((p) => disciplineOfProblem(p.text) === s).map((p) => p.text.replace(/^[^,:(]+[,:]? ?/, "")).join("; "), to: page(a.id, "profilo", { parte: `soglia-${s}` }) }))
    };
  };
  for (const r of mine(input.reports ?? []).filter((x) => isOpen(x, today))) {
    const session = firstOpen(r);
    const to = page(a.id, "piano", { settimana: weekStartISO(session?.planned_date ?? (r.from_day < today ? today : r.from_day)), ...(session ? { seduta: session.id } : {}) });
    add({ key: `report-${r.id}`, kind: "report", short: reportShort(r, today), text: reportTitle(r, today), detail: reportDetail(r) || undefined, verb: `Rispondi a ${firstNameOf(a)}`, date: r.from_day < today ? today : r.from_day, to }, true);
  }

  // Una cosa che la scheda dice gia' si chiude da se' aprendola: non e' da fare.
  for (const p of mine(input.proposals ?? []).filter((x) => x.state === "open" && !isAlready(x, a.profile))) {
    add({ key: `proposal-${p.id}`, short: proposalTitle(p), text: proposalTitle(p), detail: proposalDetail(p) || undefined, verb: "Guarda la richiesta", to: page(a.id, "profilo", { parte: proposalPart(p) }) });
  }

  const withStopped = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(" ") || undefined;

  if (input.withdrawn?.has(a.id)) {
    add({
      key: "consent", broken: true, short: "Consenso ritirato", text: "Ha ritirato il consenso", detail: "PCoach non legge più i suoi dati e non li manda a Claude.",
      // Con la data di oggi passa davanti a tutto: da adesso non si va avanti.
      verb: "Apri l'accesso", date: today, to: page(a.id, "profilo", { parte: "accesso" })
    }, true);
  }
  if (keyStops) {
    add({
      key: "icu-key", kind: "key", broken: true, short: noKey ? "Manca la chiave" : "Chiave non valida", text: noKey ? "Chiave Intervals.icu mancante" : "Chiave Intervals.icu non valida",
      detail: withStopped("PCoach non legge carico, zone e attività.", stops(waiting.length)), verb: noKey ? "Aggiungi la chiave" : "Cambia la chiave", date: earliest(waiting),
      to: page(a.id, "profilo", { parte: "intervals" })
    }, true);
  }
  if (zones.length) {
    add({ key: "icu-zones", broken: true, short: "Zone diverse", text: "Zone diverse da Intervals.icu", verb: "Confronta le zone", ...differ(zones) }, true);
  }
  if (thresholds.length) {
    add({
      key: "icu-thresholds", broken: true, short: thresholds.length === 1 ? "Soglia diversa" : "Soglie diverse", text: `${thresholds.length === 1 ? "Soglia diversa" : "Soglie diverse"} da Intervals.icu`,
      verb: thresholds.length === 1 ? "Confronta la soglia" : "Confronta le soglie", ...differ(thresholds)
    }, true);
  }
  for (const m of missing) {
    const { stopped, date } = cause([m]);
    add({
      key: m.metric === "hr" ? `missing-${m.sport}-hr` : `missing-${m.sport}`, broken: true, short: m.metric === "hr" ? "FC di soglia mancante" : "Soglia mancante", text: `Manca ${m.name}`, detail: stopped, verb: "Aggiungi la soglia", date,
      to: page(a.id, "profilo", { parte: `soglia-${m.sport}` })
    }, true);
  }
  if (sweetSpot.length) {
    add({ key: "icu-sweet-spot", broken: true, short: "Sweet Spot diverso", text: "Sweet Spot diverso da Intervals.icu", verb: "Confronta lo Sweet Spot", ...differ(sweetSpot) }, true);
  }

  const sessionLinks = (list: TodoWorkout[], why = false): SquadLink[] | undefined => list.length < 2 ? undefined : list.map((w) => ({
    text: `${w.title || "Seduta senza nome"}, ${dayText(w.planned_date)}`, detail: (why && w.needs_review) || undefined, to: page(a.id, "piano", { seduta: w.id })
  }));
  // Un invio fallito per un valore diverso riparte sistemando quello.
  const failures = keyStops ? [] : failed.filter((w) => !held.has(w.id));
  if (failures.length) {
    add({
      key: "sync-error", broken: true, short: many(failures.length, "Invio fallito", "invii falliti"), text: many(failures.length, "Un invio non riuscito", "invii non riusciti"),
      detail: failures.length === 1 ? `${failures[0].title || "Seduta senza nome"}, ${dayText(failures[0].planned_date)}` : undefined,
      verb: failures.length === 1 ? "Riprova l'invio" : "Riprova gli invii", date: failures[0].planned_date, links: sessionLinks(failures), to: page(a.id, "piano", { seduta: failures[0].id }),
      act: page(a.id, "piano", { settimana: weekStartISO(failures[0].planned_date), dialogo: "sincronizza" })
    }, true);
  }
  const toSend = keyStops ? [] : sending.filter((w) => !held.has(w.id));
  const unsentDates = [...toSend.map((w) => w.planned_date), ...(keyStops ? [] : removals)];
  if (unsentDates.length) {
    const weeks = [...new Set(unsentDates.map(weekStartISO))].sort();
    const n = unsentDates.length;
    const fresh = unsent.create.filter((w) => !held.has(w.id));
    add({
      key: "unsent", short: `${n} da ${toSend.length ? "inviare" : "togliere"}`,
      text: toSend.length ? many(n, "Una seduta da inviare", "sedute da inviare") : many(n, "Una seduta da togliere dal calendario", "sedute da togliere dal calendario"),
      detail: toSend.length ? [
        fresh.length ? `${fresh.length} mai ${fresh.length === 1 ? "inviata" : "inviate"}` : "",
        toSend.length > fresh.length ? `${toSend.length - fresh.length} da aggiornare` : "",
        removals.length ? `${removals.length} da togliere` : ""
      ].filter(Boolean).join(", ") : undefined,
      verb: `${toSend.length ? "Invia" : "Togli"} ${n === 1 ? "la seduta" : "le sedute"}`, date: earliest(unsentDates), to: page(a.id, "piano", { settimana: weeks[0] }), act: page(a.id, "piano", { settimana: weeks[0], dialogo: "sincronizza" }),
      links: weeks.length < 2 ? undefined : weeks.map((w) => ({ text: `Settimana ${weekSpan(w)}`, to: page(a.id, "piano", { settimana: w, dialogo: "sincronizza" }) }))
    }, true);
  }
  // Assenze (ADR 0097): non arrivate sul calendario, da decidere, e il rientro da confermare.
  const absences = mine(input.off?.absences ?? []);
  const late = keyStops ? [] : absences.filter((x) => absenceToSend(x, today));
  if (late.length) {
    const first = late.map((x) => (x.start_date < today ? today : x.start_date)).sort()[0];
    const failedToo = late.some((x) => x.last_error);
    add({
      key: "absence-unsent", broken: failedToo, short: failedToo ? "Assenza non partita" : "Assenza da inviare", text: many(late.length, failedToo ? "Un'assenza non arrivata sul calendario" : "Un'assenza da inviare", "assenze da inviare"),
      detail: late.map((x) => daysSpan(x.start_date, x.end_date)).join("; "), verb: "Invia l'assenza", date: first, to: page(a.id, "piano", { settimana: weekStartISO(first) }), act: page(a.id, "piano", { settimana: weekStartISO(first), dialogo: "sincronizza" })
    }, true);
  }
  for (const f of input.off?.found[a.id] ?? []) {
    const touched = workouts.filter((w) => w.planned_date >= f.start_date && w.planned_date <= f.end_date);
    // Senza sedute in quei giorni si vede solo nella Scheda.
    if (!touched.length) continue;
    add({
      key: `absence-found-${f.id}`, short: "Assenza da decidere", text: `Assente sul suo calendario, ${daysSpan(f.start_date, f.end_date)}`, detail: `In quei giorni: ${many(touched.length, "una seduta", "sedute")}.`,
      verb: "Decidi sull'assenza", date: touched[0].planned_date, to: page(a.id, "profilo", { parte: "assenze" })
    }, true);
  }
  for (const x of absences) {
    const back = returnToConfirm(x, today, absences);
    if (back) add({ key: `return-${x.id}`, short: `Rientro ${shortDay(back)}`, text: `Rientro ${shortDay(back)}`, detail: "Da confermare, o da allungare.", verb: "Conferma il rientro", date: back, to: page(a.id, "piano", { settimana: weekStartISO(back) }), act: page(a.id, "piano", { settimana: weekStartISO(back), dialogo: "rientro", assenza: x.id }) });
  }
  // Gare (ADR 0099): non arrivate, o cambiate dopo l'invio. Una mai inviata si vede nella Scheda e nella sua settimana.
  const races = (a.profile?.goals?.target_events ?? []) as Race[];
  const raceRows = mine(input.races?.rows ?? []);
  const stale = keyStops || !input.races ? [] : raceTasks(races, raceRows, today).filter((t) => t.before || t.error);
  if (stale.length) {
    const failedToo = stale.some((t) => t.error);
    const removing = stale.every((t) => t.op === "delete");
    const verb = removing ? "Togli" : failedToo ? "Riprova" : "Aggiorna";
    add({
      key: "race-unsent", broken: failedToo, short: failedToo ? "Gara non partita" : removing ? "Gara da togliere" : "Gara da aggiornare",
      text: stale.length > 1 ? `${stale.length} gare da sistemare sul calendario` : failedToo ? "Una gara non arrivata sul calendario" : removing ? "Una gara da togliere dal calendario" : "Una gara da aggiornare sul calendario",
      detail: stale.map((t) => `${t.name}, ${dayText((t.date ?? t.before)!)}`).join("; "), verb: `${verb} ${stale.length > 1 ? "le gare" : "la gara"}`, date: earliest(stale.map((t) => t.date ?? t.before)),
      to: page(a.id, "profilo", { dialogo: "gara", gara: stale.map((t) => t.id).join(",") })
    });
  }
  const planEnd = input.plans?.find((x) => x.athlete_id === a.id)?.end_date ?? null;
  const toDecide = { verb: "Decidi sulla gara", to: page(a.id, "profilo", { parte: "calendario" }) };
  for (const f of undecided(input.races?.found[a.id], races, raceRows)) {
    // Gia' nel piano, e l'atleta l'ha spostata o tolta: il piano conta sul giorno di prima.
    if (f.race) add({ key: `race-moved-${f.id}`, short: f.gone ? "Gara tolta" : "Gara spostata", text: f.gone ? "Una gara che non c'è più sul suo calendario" : `Una gara spostata sul suo calendario, ${dayText(f.date)}`, detail: f.name, date: f.date, ...toDecide });
    // Nuova: solo se cade nel piano. Le altre aspettano nella Scheda.
    else if (f.date >= today && !!planEnd && f.date <= planEnd) add({ key: `race-found-${f.id}`, short: "Gara da decidere", text: `Una gara sul suo calendario, ${dayText(f.date)}`, detail: f.name, date: f.date, ...toDecide });
  }
  const toVerify = workouts.filter((w) => w.needs_review);
  if (toVerify.length) {
    add({
      key: "needs-review", short: many(toVerify.length, "Da verificare", "da verificare"), text: many(toVerify.length, "Una seduta da verificare", "sedute da verificare"),
      detail: toVerify.length === 1 ? `${toVerify[0].title || "Seduta senza nome"}, ${dayText(toVerify[0].planned_date)}: ${toVerify[0].needs_review}` : undefined,
      verb: toVerify.length === 1 ? "Verifica la seduta" : "Verifica le sedute", date: toVerify[0].planned_date, links: sessionLinks(toVerify, true), to: page(a.id, "piano", { seduta: toVerify[0].id })
    }, true);
  }
  const drafts = workouts.filter((w) => w.status === "draft" && !w.needs_review && w.planned_date <= addDaysISO(today, TODO_DRAFT_DAYS));
  if (drafts.length) {
    add({
      key: "drafts", short: many(drafts.length, "1 bozza", "bozze"), text: many(drafts.length, "Una seduta in bozza", "sedute in bozza"), detail: `${fromTo(drafts[0].planned_date, "Dal")}.`,
      verb: drafts.length === 1 ? "Approva la bozza" : "Approva le bozze", date: drafts[0].planned_date, to: page(a.id, "piano", { settimana: weekStartISO(drafts[0].planned_date) })
    });
  }

  // Feedback: l'ultima versione di ogni settimana recente, dalla più nuova.
  for (const r of latestReviews(a.id, input)) {
    const week = `Feedback ${weekSpan(r.period_start)}`;
    const place = page(a.id, "feedback", { feedback: r.id });
    if (r.status === "draft") add({ key: `review-${r.id}`, kind: "feedback", short: "Feedback", text: `${week} da approvare`, verb: "Leggi il feedback", to: place });
    else if (!keyStops) add({ key: `review-${r.id}`, kind: "feedback", broken: true, short: "Feedback fallito", text: `${week} non preparato`, detail: r.error ? claudeErrorText(r.error) : undefined, verb: "Riprova il feedback", to: place });
  }

  // Un piano gia' chiesto (ADR 0094) prende il posto della voce che lo faceva chiedere.
  const request = currentRequest(mine(input.requests ?? []), today, input.now ?? 0);
  if (request) {
    const { row, state } = request;
    const place = page(a.id, "piano", { dialogo: PLAN_DIALOGS[row.kind] });
    const span = `${row.weeks === 1 ? "Una settimana" : `${row.weeks} settimane`} ${fromTo(row.from_date, "dal")}`;
    if (state === "waiting") add({ key: "request", short: "Proposta in arrivo", text: "Proposta in preparazione", detail: `${span}.`, verb: "Guarda la richiesta", waiting: true, to: place });
    else if (state === "ready") add({ key: "request", short: "Proposta da leggere", text: "Proposta da leggere", detail: `${span}.`, verb: "Leggi la proposta", date: today, to: place });
    else if (state === "manual") add({ key: "request", short: "Risposta da incollare", text: "Risposta di Claude da incollare", detail: `${span}.`, verb: "Incolla la risposta", date: today, to: place });
    else add({ key: "request", broken: true, short: "Proposta non riuscita", text: "Proposta non riuscita", detail: row.error ? claudeErrorText(row.error) : NO_ANSWER, verb: "Richiedi la proposta", date: today, to: place });
  }

  if (input.plans) {
    const plan = input.plans.find((p) => p.athlete_id === a.id);
    const end = plan?.end_date ?? null;
    const asked = !!request && request.row.kind !== "regenerate";
    if (asked) {
      // Gia' detto sopra.
    } else if (!plan) {
      add({ key: "plan", short: "Piano da fare", text: "Piano da fare", detail: "Non c'è un piano.", verb: "Genera il piano", date: today, to: page(a.id, "piano"), act: page(a.id, "piano", { dialogo: "genera" }) });
    } else if (end && end <= addDaysISO(today, TODO_PLAN_DAYS)) {
      const over = end < today;
      add({
        key: "plan", short: over ? "Piano da fare" : end === today ? "Piano finisce oggi" : `Piano finisce ${onDay(end)}`, text: over ? "Piano da fare" : "Il piano finisce",
        detail: `${over ? "È finito" : "Ultimo giorno:"} ${weekdayName(end)} ${formatDate(end, false)}.`, verb: "Prosegui il piano", date: over ? today : addDaysISO(end, 1),
        to: page(a.id, "piano"), act: page(a.id, "piano", { dialogo: "prosegui" })
      });
    }
    const races = raceEvents(a.profile?.goals?.target_events);
    const changes = raceChanges(plan?.weeks_meta ?? [], races, today);
    const from = changes ? raceChangesFrom(plan?.weeks_meta ?? [], races, today)! : "";
    if (changes && !(request?.row.kind === "regenerate" && request.row.from_date <= from)) {
      add({ key: "races", short: "Gare cambiate", text: "Gare cambiate", detail: changes, verb: "Ripianifica", date: from, to: page(a.id, "piano", { settimana: from }), act: page(a.id, "piano", { dialogo: "ripianifica", da: from }) });
    }
  }
  return out.sort(compareItems);
}

/**
 * Da approvare o non riusciti, fra le ultime settimane con un feedback. Una bozza mai approvata esce quando ce n'e' una
 * piu' nuova con un messaggio: non si manda piu', resta nello Storico (ADR 0093).
 */
function latestReviews(athleteId: string, input: SquadInput) {
  const latest = new Map<string, SquadInput["reviews"][number]>();
  for (const r of input.reviews) {
    if (r.athlete_id !== athleteId || r.status === "superseded") continue;
    const seen = latest.get(r.period_start);
    if (!seen || r.revision > seen.revision) latest.set(r.period_start, r);
  }
  const written = [...latest.values()].filter((r) => r.status === "draft" || r.status === "approved").map((r) => r.period_start).sort().at(-1) ?? "";
  return [...latest.values()].sort((x, y) => y.period_start.localeCompare(x.period_start)).slice(0, TODO_FEEDBACK_WEEKS)
    .filter((r) => (r.status === "draft" && r.period_start === written) || r.status === "analysis_failed" || r.status === "generation_failed");
}

/** Ciò che si dice in cima alle pagine dell'atleta (ADR 0109): non il feedback da leggere, le bozze e ciò che è da inviare, che hanno
 *  il pulsante e la loro pagina, né il rientro nella Settimana, che lo chiede già. */
export const isFix = (i: SquadItem, tab: string): boolean => !isUnread(i) && i.key !== "drafts" && i.key !== "unsent" && !(tab === "piano" && i.key.startsWith("return-"));

const LATER = "9999";
function compareItems(x: SquadItem | undefined, y: SquadItem | undefined): number {
  return (x?.rank ?? RANK.none) - (y?.rank ?? RANK.none) || (x?.date ?? LATER).localeCompare(y?.date ?? LATER) || Number(y?.broken ?? false) - Number(x?.broken ?? false);
}

/** «48», «domani», «oggi» alla prossima gara A; «B dom» nei sette giorni prima di una B che viene prima della A. Senza una gara A
 *  davanti conta la prossima, con la sua lettera: «B 32». */
function raceOf(a: Athlete, today: string): SquadRow["race"] {
  const next = (p: string | null, within = Infinity) => raceEvents(a.profile?.goals?.target_events)
    .filter((r) => (!p || r.priority === p) && r.date >= today && daysBetween(today, r.date) <= within).sort((x, y) => x.date.localeCompare(y.date))[0];
  const near = (n: number) => (n === 0 ? "oggi" : n === 1 ? "domani" : null);
  const b = next("B", RACE_B_DAYS);
  const a1 = next("A");
  if (b && !(a1 && a1.date <= b.date)) {
    const label = `B ${near(daysBetween(today, b.date)) ?? weekdayName(b.date).slice(0, 3)}`;
    return { label, long: label };
  }
  const main = a1 ?? next(null);
  if (!main) return null;
  const days = daysBetween(today, main.date);
  const letter = main.priority === "A" ? "" : `${main.priority} `;
  return { label: letter + (near(days) ?? days), long: letter + (near(days) ?? `${days} g`) };
}

/** «gara A fra 48 giorni», «gara A domani», «gara B dom», «gara B fra 32 giorni». */
export function raceText(race: SquadRow["race"]): string {
  if (!race) return "";
  const [, letter = "A", when] = /^(?:([BC]) )?(.*)$/.exec(race.label)!;
  return `gara ${letter} ${/^\d+$/.test(when) ? `fra ${when} giorni` : when}`;
}

/** Dove si torna ad allenarsi: due assenze attaccate contano come una. */
function awayOf(a: Athlete, { off, today }: SquadInput): string | null {
  const mine = (off?.absences ?? []).filter((x) => x.athlete_id === a.id && !x.pending_delete);
  const now = absenceOn({ absences: mine, limits: [] }, today);
  if (!now) return null;
  if (now.max_minutes !== null) return `al massimo ${now.max_minutes} min`;
  let back = addDaysISO(today, 1);
  while (isAway({ absences: mine, limits: [] }, back)) back = addDaysISO(back, 1);
  return `torna ${shortDay(back)}`;
}

function formOf(a: Athlete, today: string): SquadRow["form"] {
  const log = (a.profile as { training_status?: { load_metrics_log?: { date?: string; tsb?: number | null }[] } } | null)?.training_status?.load_metrics_log;
  const last = latestLoad(log, today);
  return last ? { value: last.tsb, since: daysBetween(last.date, today) > FORM_FRESH_DAYS ? last.date : null } : null;
}

function weekOf(a: Athlete, input: SquadInput): SquadRow["week"] {
  if (!input.lastWeek) return null;
  const { workouts, rows, judged } = input.lastWeek;
  const mine: TimeOff = { absences: (input.off?.absences ?? []).filter((x) => x.athlete_id === a.id && !x.pending_delete), limits: (input.off?.limits ?? []).filter((x) => x.athlete_id === a.id) };
  // Senza chiave il piano arriva all'atleta per altre vie, e le sedute contano (ADR 0090).
  const groups = workouts.filter((w) => w.athlete_id === a.id).map((w) => groupOf(w, judged?.[w.id], input.today, hasKey(a) && neverHad(w, rows[w.id], input.today), outOfCount(mine, w)).group);
  const n = (g: string) => groups.filter((x) => x === g).length;
  return { done: n("done"), partial: n("partial"), missing: n("missing") };
}

export function buildSquad(input: SquadInput): SquadRow[] {
  return input.athletes
    .map((a) => ({ id: a.id, name: a.name, firstName: firstNameOf(a), items: itemsOf(a, input), week: weekOf(a, input), form: formOf(a, input.today), away: awayOf(a, input), race: raceOf(a, input.today) }))
    .sort((x, y) => compareItems(x.items[0], y.items[0]) || x.name.localeCompare(y.name, "it"));
}

const firstNameOf = (a: Athlete) => (a.profile as { identity?: { nome?: string } } | null)?.identity?.nome?.trim() || a.name;
/** Nome senza cognome, salvo che due atleti si chiamino uguale. */
const callName = (r: SquadRow, rows: SquadRow[]) => (rows.some((x) => x.id !== r.id && x.firstName === r.firstName) ? r.name : r.firstName);

export interface SquadAction { text: string; to: RouteLocationRaw }

const isUnread = (i: SquadItem) => i.kind === "feedback" && !i.broken;

/**
 * Pulsante principale di Squadra: prima chi non riesce oggi o domani (ADR 0103), poi i feedback, che si leggono uno dopo
 * l'altro; poi la prima cosa da sistemare, con il nome. La chiave dipende dall'atleta: si propone solo se non c'è altro. null: niente da fare.
 */
export function squadAction(rows: SquadRow[]): SquadAction | null {
  const asked = rows.flatMap((r) => r.items).find((i) => i.kind === "report" && i.rank === RANK.soon);
  if (asked) return { text: asked.verb, to: asked.act };
  const unread = rows.flatMap((r) => r.items.filter(isUnread));
  if (unread.length) return { text: unread.length === 1 ? "Leggi il feedback" : `Leggi ${unread.length === 8 || unread.length === 11 ? "gli" : "i"} ${unread.length} feedback`, to: unread[0].act };
  const pick = (skipKey: boolean) => {
    for (const r of rows) {
      const i = r.items.find((x) => !x.waiting && (!skipKey || x.kind !== "key"));
      if (i) return { text: i.kind === "report" ? i.verb : `${callName(r, rows)}: ${lower(i.verb)}`, to: i.act };
    }
    return null;
  };
  return pick(true) ?? pick(false);
}

/**
 * Pulsante sulle pagine di un atleta: la sua prima cosa da fare, saltando quella già aperta (`isOpen`); poi il prossimo
 * feedback di un altro atleta; poi il primo di Squadra che ha qualcosa.
 */
export function nextAction(rows: SquadRow[], athleteId: string, isOpen: (i: SquadItem) => boolean): SquadAction | null {
  const own = rows.find((r) => r.id === athleteId)?.items.find((i) => !i.waiting && !isOpen(i));
  if (own) return { text: own.verb, to: own.act };
  const others = rows.filter((r) => r.id !== athleteId);
  const next = others.find((r) => r.items.some(isUnread));
  if (next) return { text: `Prossimo: ${callName(next, rows)}`, to: next.items.find(isUnread)!.act };
  const first = others.find((r) => r.items.some((i) => !i.waiting));
  return first ? { text: `Prossimo: ${callName(first, rows)}`, to: first.items.find((i) => !i.waiting)!.to } : null;
}
