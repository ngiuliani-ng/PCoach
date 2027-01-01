// «Che cosa cambia» con un'assenza o un limite (ADR 0097): una proposta per ogni seduta dei giorni toccati. PCoach propone,
// il coach decide riga per riga e niente parte senza la sua conferma. Funzioni pure.
import { isAway, type Absence, type AbsenceKind, type Limit, type TimeOff } from "@shared/workouts/absences.ts";
import { addDaysISO, daysBetween, weekdayName, weekStartISO } from "@shared/workouts/calendar.ts";
import { contentOf, workoutTotals, type WorkoutContent } from "@shared/workouts/structure.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { disciplineLabel, formatDate, fromTo } from "../constants";
import { ENDURANCE, fitMinutes } from "./alignMinutes";
import type { LoadRules } from "./loadRules";
import type { RaceEvent } from "./planWeeks";
import { isQuality } from "./qualityGuide";
import { reduceSession } from "./reduceWeek";
import { toEasy, type EditableWorkout } from "./replanScope";

export interface AbsenceWorkout extends EditableWorkout { status: string; absence_id?: string | null }

/** «move» porta la seduta al giorno scelto; «keep» la lascia, si vede e parte come le altre. */
export type AbsenceChoice = "remove" | "shorten" | "easy" | "keep" | { move: string };

export interface AbsenceRow<W extends AbsenceWorkout = AbsenceWorkout> {
  workout: W;
  /** Gia' svolta: resta, e non c'e' niente da scegliere. */
  done: boolean;
  before: number;
  /** Minuti se si accorcia o si rende facile; null se non si puo'. */
  shortTo: number | null;
  easyTo: number | null;
  choice: AbsenceChoice;
  /** Giorni della stessa settimana in cui si puo' spostare. */
  moveTo: string[];
}

export interface AbsenceInput<W extends AbsenceWorkout = AbsenceWorkout> {
  /** L'assenza che si sta scrivendo, o un limite su tutto lo sport. */
  absence: Pick<Absence, "kind" | "start_date" | "end_date" | "max_minutes"> & { id?: string; disciplines?: Limit["disciplines"]; /** Com'era prima di cambiarla: null se non si allenava, altrimenti i minuti. Cio' che il coach ha tenuto resta tenuto. */ wasMax?: number | null };
  workouts: W[];
  today: string;
  /** Le altre assenze e gli altri limiti, e la settimana tipo: dicono dove una seduta si puo' spostare. */
  off: TimeOff;
  isOpen: (date: string) => boolean;
  rules: LoadRules;
  pace?: PaceContext | null;
}

const OBJECTIVE = "Volume facile, senza lavoro intenso.";
const minutesOf = (w: WorkoutContent, pace?: PaceContext | null) => Math.round(workoutTotals(w, pace).seconds / 60);
const copy = (w: WorkoutContent): WorkoutContent => JSON.parse(JSON.stringify(contentOf(w))) as WorkoutContent;
const hasSteps = (w: WorkoutContent) => (ENDURANCE as string[]).includes(w.discipline) && !!w.structure?.steps.length;

/** La seduta ai minuti dati: palestra e sedute senza blocchi cambiano solo la durata. */
function shortened(w: WorkoutContent, minutes: number, rules: LoadRules, pace?: PaceContext | null): WorkoutContent {
  return hasSteps(w) ? fitMinutes(copy(w), minutes, rules, pace).workout : { ...copy(w), duration_min: minutes };
}
const easy = (w: WorkoutContent, minutes: number, pace?: PaceContext | null): WorkoutContent => ({ ...toEasy(w, pace, minutes), objective: OBJECTIVE });

/** Una riga per seduta, da oggi in poi, con la proposta gia' scelta. Nei giorni passati non cambia nessuna seduta. */
export function absenceRows<W extends AbsenceWorkout>(o: AbsenceInput<W>): AbsenceRow<W>[] {
  const a = o.absence;
  const care = a.kind === "illness" || a.kind === "injury";
  const inside = (d: string) => d >= a.start_date && d <= a.end_date;
  const mine = o.workouts.filter((w) => (w.status === "draft" || w.status === "approved") && w.planned_date >= o.today && inside(w.planned_date) && (!a.disciplines || a.disciplines.includes(w.discipline)))
    .sort((x, y) => x.planned_date.localeCompare(y.planned_date));
  const out: AbsenceRow<W>[] = [];
  for (const w of mine) {
    const before = minutesOf(w, o.pace);
    const row = { workout: w, before, shortTo: null, easyTo: null, moveTo: [] as string[] };
    if (w.completed_at) { out.push({ ...row, done: true, choice: "keep" }); continue; }
    // Con poco tempo resta una seduta sola: quella di qualita', o la piu' lunga.
    const max = a.max_minutes;
    const stays = max !== null && w === mine.filter((x) => x.planned_date === w.planned_date && !x.completed_at)
      .sort((x, y) => Number(isQuality(y)) - Number(isQuality(x)) || minutesOf(y, o.pace) - minutesOf(x, o.pace))[0];
    const hard = isQuality(w);
    let shortTo: number | null = null;
    let easyTo: number | null = null;
    if (stays) {
      const target = Math.min(max, before);
      if (before > max && !(hard && care)) {
        const got = minutesOf(shortened(w, max, o.rules, o.pace), o.pace);
        // Le ripetute non ci stanno: resta la versione facile.
        if (got <= max) shortTo = got;
      }
      if (hard && (care || before > max)) easyTo = target;
      if (shortTo === null && easyTo === null && before <= max) continue;
    }
    const monday = weekStartISO(w.planned_date);
    const moveTo = Array.from({ length: 7 }, (_, i) => addDaysISO(monday, i)).filter((d) => d >= o.today && !inside(d) && o.isOpen(d) && !isAway(o.off, d, w.discipline));
    const kept = !!a.id && w.absence_id === a.id && (a.wasMax === null || (a.wasMax !== undefined && a.max_minutes !== null && (!stays || before > a.wasMax)));
    out.push({ ...row, done: false, shortTo, easyTo, moveTo, choice: kept ? "keep" : shortTo !== null ? "shorten" : easyTo !== null ? "easy" : "remove" });
  }
  return out;
}

/** Il contenuto nuovo di una seduta; null se si toglie, la stessa seduta se si tiene. */
export function applyChoice(row: AbsenceRow, choice: AbsenceChoice, rules: LoadRules, pace?: PaceContext | null): WorkoutContent | null {
  const w = row.workout;
  if (row.done || choice === "keep") return copy(w);
  if (choice === "remove") return null;
  if (choice === "shorten") return shortened(w, row.shortTo ?? row.before, rules, pace);
  if (choice === "easy") return easy(w, row.easyTo ?? row.before, pace);
  return { ...copy(w), planned_date: choice.move };
}

/** Minuti della seduta dopo la scelta. Spostarla non ne perde. */
export const minutesAfter = (row: AbsenceRow, choice: AbsenceChoice = row.choice): number =>
  row.done || choice === "keep" || typeof choice === "object" ? row.before : choice === "shorten" ? row.shortTo ?? row.before : choice === "easy" ? row.easyTo ?? row.before : 0;

/** Minuti persi: le sedute tolte o accorciate e non spostate. Non si recuperano e non passano a un altro sport. */
export const lostMinutes = (rows: AbsenceRow[]): number => rows.reduce((t, r) => t + r.before - minutesAfter(r), 0);

/** Le gare dentro l'assenza restano: le toglie solo il coach, dalla Scheda. */
export const racesInside = <R extends Pick<RaceEvent, "date">>(races: R[], a: { start_date: string; end_date: string }, today: string): R[] =>
  races.filter((r) => r.date >= today && r.date >= a.start_date && r.date <= a.end_date);

// ---------- Assenza cambiata o tolta ----------

/** Seduta che l'assenza aveva tolto, in un giorno tornato libero. `short`: com'e' se la settimana intanto e' stata ridotta. */
export interface RestoreRow<W extends AbsenceWorkout = AbsenceWorkout> { workout: W; before: number; short: WorkoutContent | null; choice: RestoreChoice }
export type RestoreChoice = "restore" | "short" | "easy" | "leave";

/**
 * Sedute da rimettere: solo dove il giorno e' tornato libero e non c'e' gia' quello sport. Dopo le ferie si rimettono; dopo
 * malattia o infortunio decide il coach, e finche' non sceglie restano tolte. In una settimana ridotta dopo averle tolte la
 * proposta e' la versione corta.
 */
export function restoreRows<W extends AbsenceWorkout & { absence_id?: string | null; updated_at?: string }>(o: {
  absence: Pick<Absence, "id" | "kind">; now: { start_date: string; end_date: string } | null; workouts: W[]; today: string; off: TimeOff; rules: LoadRules;
  /** La riduzione di una settimana, dal suo lunedi'. */
  reducedOn?: (monday: string) => { on: string; kept_quality: boolean } | null | undefined; pace?: PaceContext | null;
}): RestoreRow<W>[] {
  const active = o.workouts.filter((w) => w.status === "draft" || w.status === "approved");
  const inside = (d: string) => !!o.now && d >= o.now.start_date && d <= o.now.end_date;
  return o.workouts.filter((w) => w.status === "cancelled" && w.absence_id === o.absence.id && w.planned_date >= o.today && !inside(w.planned_date) && !isAway(o.off, w.planned_date, w.discipline)
    && !active.some((x) => x.planned_date === w.planned_date && x.discipline === w.discipline))
    .sort((a, b) => a.planned_date.localeCompare(b.planned_date))
    .map((workout) => {
      const cut = o.reducedOn?.(weekStartISO(workout.planned_date));
      const short = cut && (workout.updated_at ?? "").slice(0, 10) <= cut.on ? reduceSession(workout, { keepQuality: cut.kept_quality, rules: o.rules, pace: o.pace }) : null;
      return { workout, before: minutesOf(workout, o.pace), short, choice: o.absence.kind !== "away" ? "leave" : short ? "short" : "restore" };
    });
}
export const restoredMinutes = (r: RestoreRow, pace?: PaceContext | null, choice: RestoreChoice = r.choice): number => (choice === "leave" ? 0 : choice === "short" && r.short ? minutesOf(r.short, pace) : r.before);

// ---------- Che cosa si salva ----------

export interface AbsenceItem extends WorkoutContent {
  id: string;
  revision: number;
  /** Lo stato che il coach ha visto: se intanto e' cambiato non si salva niente. */
  was: string;
  status: "draft" | "approved" | "cancelled";
  slot: number;
  needs_review: string | null;
  absence_id: string | null;
}
type Stored = AbsenceWorkout & { slot: number };

/**
 * Le sedute cambiate, come si salvano insieme all'assenza. «Tieni» vale come accettata: non torna da verificare per quel
 * giorno. `freeSlot` da' il posto libero in un giorno, oltre a quelli appena dati.
 */
export function absenceItems(o: {
  /** L'assenza o il limite che cambia le sedute; null al rientro. */
  absenceId: string | null; rows: AbsenceRow<Stored>[]; restores: RestoreRow<Stored>[]; rules: LoadRules; pace?: PaceContext | null;
  freeSlot: (date: string, id: string, given: ReadonlySet<number>) => number; isDayIssue: (reason: string) => boolean;
  /** Era gia' stata mandata: rimessa torna approvata, le altre tornano bozze. */
  wasSent: (id: string) => boolean;
}): AbsenceItem[] {
  // Due sedute portate nello stesso giorno vogliono due posti.
  const given = new Map<string, Set<number>>();
  const slotOn = (date: string, id: string) => {
    const mine = given.get(date) ?? new Set<number>();
    const slot = o.freeSlot(date, id, mine);
    given.set(date, mine.add(slot));
    return slot;
  };
  const keepReason = (w: Stored) => (w.needs_review && o.isDayIssue(w.needs_review) ? null : w.needs_review);
  const item = (w: Stored, content: WorkoutContent, over: Pick<AbsenceItem, "status" | "absence_id"> & { slot?: number }): AbsenceItem => ({ ...content, id: w.id, revision: w.revision, was: w.status, slot: w.slot, needs_review: keepReason(w), ...over });
  return [
    ...o.rows.flatMap((r): AbsenceItem[] => {
      const w = r.workout;
      if (r.done) return [];
      // Tenuta: si segna, cosi' conta anche se quel giorno l'atleta e' assente.
      if (r.choice === "keep" && keepReason(w) === w.needs_review && (!o.absenceId || w.absence_id === o.absenceId)) return [];
      const neu = applyChoice(r, r.choice, o.rules, o.pace);
      if (!neu) return [item(w, copy(w), { status: "cancelled", absence_id: o.absenceId })];
      const moved = neu.planned_date !== w.planned_date;
      return [item(w, neu, { status: w.status as "draft" | "approved", absence_id: moved ? null : o.absenceId, ...(moved ? { slot: slotOn(neu.planned_date, w.id) } : {}) })];
    }),
    ...o.restores.filter((r) => r.choice !== "leave").map((r) => item(r.workout, r.choice === "easy" ? easy(r.workout, r.before, o.pace) : r.choice === "short" && r.short ? copy(r.short) : copy(r.workout), { status: o.wasSent(r.workout.id) ? "approved" : "draft", absence_id: null, slot: slotOn(r.workout.planned_date, r.workout.id) }))
  ];
}

/** «12–16 gen», «30 gen–2 feb», «12 gen». */
export function daysSpan(from: string, to: string): string {
  if (from === to) return formatDate(from, false);
  return from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}–${formatDate(to, false)}` : `${formatDate(from, false)}–${formatDate(to, false)}`;
}
export const KIND_LABELS: Record<AbsenceKind, string> = { away: "Ferie o impegno", illness: "Malattia", injury: "Infortunio" };

/** «Niente corsa», «Corsa: evita salite ripide», «Niente corsa e nuoto». */
export function limitText(l: Pick<Limit, "disciplines" | "avoid">): string {
  const names = new Intl.ListFormat("it").format(l.disciplines.map((d) => disciplineLabel(d).toLowerCase()));
  return l.avoid ? `${names.charAt(0).toUpperCase()}${names.slice(1)}: evita ${l.avoid}` : `Niente ${names}`;
}
/** «fino al 31 ott», o i giorni se deve ancora cominciare. */
export const limitWhen = (l: Pick<Limit, "start_date" | "end_date">, today: string): string => (l.start_date > today ? daysSpan(l.start_date, l.end_date) : `fino ${fromTo(l.end_date, "al")}`);

// ---------- Rientro ----------

/** Da quanti giorni prima si chiede se rientra, e per quanti dopo la domanda resta. */
export const RETURN_BEFORE_DAYS = 2;
export const RETURN_AFTER_DAYS = 7;
/** Le ferie brevi non chiedono nulla. */
const RETURN_AWAY_DAYS = 7;
/** Giorni dopo il rientro con le sedute da guardare. */
export const RETURN_DAYS = 3;

type Returning = Pick<Absence, "id" | "kind" | "start_date" | "end_date" | "max_minutes"> & { return_checked_at?: string | null; pending_delete?: boolean };
/**
 * Il primo giorno dopo l'assenza, se adesso va confermato il rientro; null se non serve. `all`: le assenze dell'atleta. Due
 * assenze attaccate sono una sola: si chiede dopo l'ultima, e conta quanto e' stato fermo in tutto.
 */
export function returnToConfirm(a: Returning, today: string, all: Returning[]): string | null {
  if (a.return_checked_at || a.pending_delete || !a.kind) return null;
  const back = addDaysISO(a.end_date, 1);
  const others = all.filter((x) => x.id !== a.id && !x.pending_delete && x.max_minutes === null);
  if (others.some((x) => x.start_date <= back && x.end_date >= back)) return null;
  let start = a.start_date;
  let care = a.kind !== "away";
  for (let before = a as Returning | undefined; before; before = others.find((x) => x.start_date < start && x.end_date >= addDaysISO(start, -1))) {
    start = before.start_date;
    care ||= before.kind !== "away";
  }
  if (!care && daysBetween(start, a.end_date) + 1 < RETURN_AWAY_DAYS) return null;
  return today >= addDaysISO(back, -RETURN_BEFORE_DAYS) && today <= addDaysISO(back, RETURN_AFTER_DAYS) ? back : null;
}

/** «Rientra lunedì 18?»; passato quel giorno, «Si allena di nuovo da lunedì 18?». */
export const returnQuestion = (back: string, today: string): string => `${back <= today ? "Si allena di nuovo da" : "Rientra"} ${weekdayName(back)} ${Number(back.slice(8))}?`;

/** Le sedute dei primi giorni dopo il rientro. Dopo malattia o infortunio quelle di qualita' si propongono facili. */
export function returnRows<W extends AbsenceWorkout>(o: { kind: AbsenceKind | null; back: string; workouts: W[]; today: string; pace?: PaceContext | null }): AbsenceRow<W>[] {
  const to = addDaysISO(o.back, RETURN_DAYS - 1);
  return o.workouts.filter((w) => (w.status === "draft" || w.status === "approved") && !w.completed_at && w.planned_date >= o.back && w.planned_date >= o.today && w.planned_date <= to)
    .sort((a, b) => a.planned_date.localeCompare(b.planned_date))
    .map((workout) => {
      const before = minutesOf(workout, o.pace);
      const hard = isQuality(workout) && (ENDURANCE as string[]).includes(workout.discipline);
      return { workout, done: false, before, shortTo: null, easyTo: hard ? before : null, moveTo: [], choice: hard && o.kind !== "away" ? "easy" : "keep" };
    });
}

/** Dopo il salvataggio: le sedute da mandare, e il periodo che toccano. */
export interface ToSend { from: string; to: string; only: string[] }
