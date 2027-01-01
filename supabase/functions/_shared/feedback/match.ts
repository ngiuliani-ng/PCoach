// Abbinamento deterministico fra sedute approvate e attivita' (ADR 0019, regole R1-R7 di
// docs/audit/2026-10-feedback/04), dopo le attivita' scelte dal coach (R0, ADR 0066). Ogni attivita' appartiene al massimo a una seduta; una
// seduta senza attivita' non e' mai "non svolta": e' "non registrata", "dato non disponibile"
// o "in programma". Nei casi che le regole non separano l'esito e' "ambiguo".
import { addDaysISO, daysBetween, weekdayName } from "../workouts/calendar.ts";
import { flattenSteps, peakZone, timeByZone, workoutTotals } from "../workouts/structure.ts";
import { outOfCount, type TimeOff } from "../workouts/absences.ts";
import { isEasy } from "../workouts/easy.ts";
import type { PaceContext } from "../workouts/thresholds.ts";
import { LOW_MAX } from "../workouts/intensity.ts";
import type { FeedbackParams } from "./params.ts";
import type {
  ActivityResult, Confidence, MatchMethod, NormalizedActivity, PlannedWorkout, SessionOutcome, SessionResult
} from "./types.ts";

/** Rapporto di durata compatibile con un abbinamento non confermato da Intervals.icu. */
const COMPATIBLE: [number, number] = [0.5, 1.5];
/** Fra due attivita' dello stesso sport nello stesso giorno, quella con questo rapporto e' la seduta (ADR 0090). */
const FITS: [number, number] = [0.8, 1.2];

export interface MatchInput {
  workouts: PlannedWorkout[];
  /** Sedute di altri giorni: le loro attivita' non sono di quelle in `workouts` (ADR 0090). */
  others?: Pick<PlannedWorkout, "id" | "remote_event_id" | "activity_choice">[];
  activities: NormalizedActivity[];
  /** Data della valutazione (oggi nel fuso del coach): le sedute da oggi in poi sono "in programma". */
  today: string;
  params: FeedbackParams;
  /** Scale di passo dell'atleta per la durata degli step a distanza (ADR 0030); senza, stima fissa. */
  pace?: PaceContext | null;
  /** true se il giorno e' coperto da un piano. */
  inPlan: (date: string) => boolean;
  /** Assenze e limiti: una seduta di quei giorni senza attivita' non conta (ADR 0097). */
  off?: TimeOff;
}

export interface MatchResult {
  /** Senza le sedute che l'atleta non ha mai avuto e che non hanno un'attivita': stanno in `neverSent`. */
  sessions: SessionResult[];
  activities: ActivityResult[];
  neverSent: string[];
  /** In un giorno assente e senza attivita': anche queste fuori da `sessions`. */
  away: string[];
}

function plannedOf(w: PlannedWorkout, pace?: PaceContext | null) {
  const totals = workoutTotals(w, pace);
  return {
    minutes: Math.round(totals.seconds / 60),
    meters: totals.allDistance && totals.meters > 0 ? totals.meters : null
  };
}

function ratioOf(w: PlannedWorkout, acts: NormalizedActivity[], pace?: PaceContext | null): { ratio: number | null; basis: "time" | "distance" | null } {
  const planned = plannedOf(w, pace);
  if (planned.meters) {
    const meters = acts.reduce((s, a) => s + (a.meters ?? 0), 0);
    if (meters > 0) return { ratio: round2(meters / planned.meters), basis: "distance" };
  }
  if (planned.minutes > 0) return { ratio: round2(acts.reduce((s, a) => s + a.minutes, 0) / planned.minutes), basis: "time" };
  return { ratio: null, basis: null };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const compatible = (r: number | null) => r === null || (r >= COMPATIBLE[0] && r <= COMPATIBLE[1]);

export function outcomeOf(ratio: number | null, p: FeedbackParams): SessionOutcome {
  if (ratio === null) return "completed";
  if (ratio > p.completed_max_pct / 100) return "over";
  if (ratio >= p.completed_min_pct / 100) return "completed";
  if (ratio >= p.partial_min_pct / 100) return "partial";
  return "short";
}

/** Seduta di qualita' e zona da cui si misura il lavoro di qualita' (o null): lavoro oltre
 * l'intensita' bassa, cioe' oltre la Z2 in ogni modello di zone (ADR 0050). Gli allunghi non bastano, e un
 * tratto continuo in Z3 e' qualita' anche se non e' segnato come lavoro (ADR 0083). */
export function qualityZone(w: PlannedWorkout): number | null {
  if (isEasy(w)) return null;
  const hard = flattenSteps(w.structure).filter((s) => (peakZone(s.target) ?? 0) > LOW_MAX);
  const work = hard.filter((s) => s.role === "work");
  const zones = (work.length ? work : hard).map((s) => Math.max(s.target!.zone, LOW_MAX + 1));
  return zones.length ? Math.min(...zones) : null;
}

/** Minuti svolti in una metrica dalla zona `from` in su; null se un'attivita' non li ha. */
function minutesFrom(w: PlannedWorkout, acts: NormalizedActivity[], from: number): number | null {
  const metric = w.primary_target;
  if (metric === "none" || !acts.length || (metric === "power" && acts.some((a) => !a.sensors.power))) return null;
  if (acts.some((a) => !a.zone_seconds[metric] || a.off?.[metric])) return null;
  return acts.reduce((t, a) => t + a.zone_seconds[metric]!.slice(from - 1).reduce((s, x) => s + x, 0), 0) / 60;
}
const plannedFrom = (w: PlannedWorkout, from: number, pace?: PaceContext | null) =>
  timeByZone(w, pace).reduce((t, z) => t + (z.zone !== null && z.zone >= from ? z.seconds : 0), 0) / 60;

/** Seduta facile: minuti oltre la Z2, tolti gli allunghi previsti. */
function aboveEasy(w: PlannedWorkout, acts: NormalizedActivity[], pace?: PaceContext | null): number | null {
  const done = minutesFrom(w, acts, LOW_MAX + 1);
  return done === null ? null : Math.max(0, Math.round(done - plannedFrom(w, LOW_MAX + 1, pace)));
}

function quality(w: PlannedWorkout, acts: NormalizedActivity[], pace?: PaceContext | null): SessionResult["quality"] {
  const from = qualityZone(w);
  if (from === null) return null;
  const base = { metric: w.primary_target, from_zone: from, planned_min: Math.round(plannedFrom(w, from, pace)) };
  if (!acts.length) return { ...base, done_min: null, ratio: null };
  const metric = w.primary_target;
  if (metric === "none") return { ...base, done_min: null, ratio: null, reason: "seduta senza metrica di intensità" };
  // A battiti si guarda l'RPE (ADR 0105): i minuti in zona si dicono, se ci sono, ma non misurano la seduta.
  if (metric === "hr") { const done = minutesFrom(w, acts, from); return { ...base, done_min: done === null ? null : Math.round(done), ratio: null }; }
  if (metric === "power" && acts.some((a) => !a.sensors.power)) {
    return { ...base, done_min: null, ratio: null, reason: "potenza non misurata da un misuratore" };
  }
  const off = acts.find((a) => a.off?.[metric])?.off?.[metric];
  if (off) return { ...base, done_min: null, ratio: null, reason: off };
  // Due attivita' misurate con soglie diverse non si sommano.
  const field = metric === "power" ? "ftp" : "threshold_pace";
  if (new Set(acts.map((a) => a.meter?.[field]).filter(Boolean)).size > 1) return { ...base, done_min: null, ratio: null, reason: "le sue attività sono misurate con soglie diverse" };
  const done = minutesFrom(w, acts, from);
  if (done === null) return { ...base, done_min: null, ratio: null, reason: `tempo nelle zone di ${metric === "pace" ? "passo" : "potenza"} non disponibile` };
  const doneMin = Math.round(done);
  return { ...base, done_min: doneMin, ratio: base.planned_min > 0 ? round2(doneMin / base.planned_min) : null };
}

export function matchWeek(input: MatchInput): MatchResult {
  const { params: p, today } = input;
  const pace = input.pace;
  const workouts = [...input.workouts].sort((a, b) => a.planned_date.localeCompare(b.planned_date) || a.slot - b.slot);
  const usable = input.activities.filter((a) => a.status === "ok" && a.discipline !== "other");
  // Un'attivita' abbinata all'evento di una seduta di un altro giorno, o scelta dal coach per quella, e' sua.
  const elsewhere = (a: NormalizedActivity) => (input.others ?? []).some((o) => o.activity_choice?.included.includes(a.id)
    || (o.remote_event_id != null && o.remote_event_id === a.paired_event_id && !o.activity_choice?.excluded.includes(a.id)));
  const freeActs = new Set(usable.filter((a) => !elsewhere(a)).map((a) => a.id));
  const results = new Map<string, SessionResult>();
  const ambiguousActs = new Set<string>();
  const substitutes = new Map<string, string>();

  const base = (w: PlannedWorkout): SessionResult => {
    const planned = plannedOf(w, pace);
    return {
      workout_id: w.id, revision: w.revision, date: w.planned_date, weekday: weekdayName(w.planned_date), discipline: w.discipline, title: w.title,
      outcome: "not_recorded", activity_ids: [], method: null, confidence: null,
      planned_minutes: planned.minutes, planned_meters: planned.meters, done_minutes: null,
      ratio: null, ratio_basis: null, easy: isEasy(w), key_session: qualityZone(w) !== null, quality: null
    };
  };
  const assign = (w: PlannedWorkout, acts: NormalizedActivity[], method: MatchMethod, confidence: Confidence, outcome?: SessionOutcome) => {
    const { ratio, basis } = ratioOf(w, acts, pace);
    acts.forEach((a) => freeActs.delete(a.id));
    results.set(w.id, {
      ...base(w),
      outcome: outcome ?? outcomeOf(ratio, p),
      activity_ids: acts.map((a) => a.id),
      method, confidence,
      done_minutes: Math.round(acts.reduce((s, a) => s + a.minutes, 0)),
      ratio, ratio_basis: basis,
      quality: quality(w, acts, pace),
      ...(isEasy(w) ? { above_easy_min: aboveEasy(w, acts, pace) } : {})
    });
  };
  const isFree = (w: PlannedWorkout) => !results.has(w.id);
  const freeOn = (date: string, discipline: string) =>
    usable.filter((a) => freeActs.has(a.id) && a.date === date && a.discipline === discipline);

  const excludes = (w: PlannedWorkout, a: NormalizedActivity) => !!w.activity_choice?.excluded.includes(a.id);

  // R0: attivita' scelte dal coach (ADR 0066). Di un doppione vale la copia tenuta. Se su
  // Intervals.icu non ne resta nessuna, la seduta segue le regole automatiche.
  const keptId = new Map(input.activities.map((a) => [a.id, a.duplicate_of ?? a.id]));
  for (const w of workouts) {
    const chosen = new Set((w.activity_choice?.included ?? []).map((id) => keptId.get(id) ?? id));
    const acts = usable.filter((a) => freeActs.has(a.id) && chosen.has(a.id));
    if (acts.length) assign(w, acts, "coach_choice", "confirmed");
  }

  // Una seduta che quel giorno l'atleta non aveva sul calendario non si abbina per giorno (ADR 0090): vale se il coach le ha
  // scelto un'attivita', se l'ha segnata svolta o se l'evento e' abbinato.
  const hidden = (w: PlannedWorkout) => !!w.not_on_calendar && !w.completed_at;
  // Due attivita' dello stesso sport nel giorno di una seduta sola: se una sola ha la durata giusta e' quella, l'altra e' in
  // piu' (ADR 0090). Un avvio per sbaglio, o un tragitto, puo' arrivare prima della seduta vera.
  const alone = (w: PlannedWorkout) => workouts.filter((x) => !hidden(x) && x.planned_date === w.planned_date && x.discipline === w.discipline).length === 1;
  const fittingOf = (w: PlannedWorkout, acts: NormalizedActivity[]): NormalizedActivity | null => {
    if (acts.length !== 2) return null;
    const fits = acts.filter((a) => { const r = ratioOf(w, [a], pace).ratio; return r !== null && r >= FITS[0] && r <= FITS[1]; });
    return fits.length === 1 ? fits[0] : null;
  };
  const freeFor = (w: PlannedWorkout, day: string) => freeOn(day, w.discipline).filter((a) => !excludes(w, a));
  const fitting = (w: PlannedWorkout) => (alone(w) && !hidden(w) ? fittingOf(w, freeFor(w, w.planned_date)) : null);

  // R1: evento abbinato su Intervals.icu, che abbina la prima attivita' arrivata.
  for (const w of workouts.filter(isFree)) {
    if (w.remote_event_id == null) continue;
    const a = usable.find((x) => freeActs.has(x.id) && x.paired_event_id === w.remote_event_id && !excludes(w, x));
    if (!a) continue;
    const better = a.date === w.planned_date && a.discipline === w.discipline ? fitting(w) : null;
    if (better && better.id !== a.id && !workouts.some((x) => x.remote_event_id != null && x.remote_event_id === better.paired_event_id)) assign(w, [better], "same_day", "high");
    else assign(w, [a], "paired_event", "confirmed");
  }

  // R2-R4: stesso giorno e stessa disciplina.
  const groups = new Map<string, PlannedWorkout[]>();
  for (const w of workouts.filter((x) => isFree(x) && !hidden(x))) {
    const key = `${w.planned_date}|${w.discipline}`;
    groups.set(key, [...(groups.get(key) ?? []), w]);
  }
  for (const [key, ws] of groups) {
    const [date, discipline] = key.split("|");
    const acts = freeOn(date, discipline).filter((a) => !ws.every((w) => excludes(w, a))).sort((a, b) => a.start_local.localeCompare(b.start_local));
    if (!acts.length) continue;
    if (ws.length === 1 && acts.length === 1) {
      assign(ws[0], acts, "same_day", "high");
    } else if (ws.length === acts.length) {
      const ordered = [...ws].sort((a, b) => a.slot - b.slot);
      if (ordered.every((w, i) => !excludes(w, acts[i]) && compatible(ratioOf(w, [acts[i]], pace).ratio))) ordered.forEach((w, i) => assign(w, [acts[i]], "same_day_order", "medium"));
      else markAmbiguous(ws, acts);
    } else if (ws.length === 1) {
      const only = fitting(ws[0]);
      if (only) { assign(ws[0], [only], "same_day", "high"); continue; }
      const { ratio } = ratioOf(ws[0], acts, pace);
      if (ratio === null || (ratio >= p.partial_min_pct / 100 && ratio <= p.completed_max_pct / 100)) assign(ws[0], acts, "split", "medium");
      else markAmbiguous(ws, acts);
    } else {
      markAmbiguous(ws, acts);
    }
  }
  function markAmbiguous(ws: PlannedWorkout[], acts: NormalizedActivity[]) {
    for (const w of ws) results.set(w.id, { ...base(w), outcome: "ambiguous", activity_ids: acts.map((a) => a.id) });
    acts.forEach((a) => { freeActs.delete(a.id); ambiguousActs.add(a.id); });
  }

  // Spostata in PCoach senza inviarla: se nel primo giorno non c'e' un'attivita' si guarda l'altro (ADR 0090), dopo le
  // sedute che in quel giorno ci sono davvero.
  for (const w of workouts.filter((x) => isFree(x) && x.other_day)) {
    const acts = freeFor(w, w.other_day!);
    const a = acts.length === 1 ? acts[0] : fittingOf(w, acts);
    if (a) assign({ ...w, planned_date: w.other_day! }, [a], "same_day", "high");
  }

  // R5 (spostamento a un altro giorno) non si applica (ADR 0043): un'attivita' in un giorno senza
  // seduta della sua disciplina resta "extra", e la seduta senza attivita' "non registrata". Una
  // seduta davvero spostata si sposta di data in PCoach o su Intervals.icu e vale R1 o R2.

  // R6: sostituzione con un'altra disciplina nello stesso giorno (non conta come completata).
  const absent = (w: PlannedWorkout) => !!input.off && outOfCount(input.off, w);
  for (const w of workouts.filter((x) => isFree(x) && !hidden(x) && !absent(x) && x.planned_date < today)) {
    const a = usable.find((x) => freeActs.has(x.id) && x.date === w.planned_date && x.discipline !== w.discipline);
    if (!a) continue;
    freeActs.delete(a.id);
    substitutes.set(a.id, w.id);
    results.set(w.id, { ...base(w), outcome: "substituted", activity_ids: [a.id], method: "substitution", confidence: "low" });
  }

  // R7: sedute rimaste senza attivita'. Quella di un giorno passato che l'atleta non ha mai avuto non e' mancata.
  const neverSent = new Set(workouts.filter((w) => isFree(w) && hidden(w) && w.planned_date < today).map((w) => w.id));
  const away = new Set<string>();
  for (const w of workouts.filter((x) => isFree(x) && !neverSent.has(x.id))) {
    const unavailableSameDay = input.activities.some(
      (a) => a.status === "unavailable" && a.date === w.planned_date && (a.discipline === w.discipline || a.discipline === "other")
    );
    const outcome: SessionOutcome = w.planned_date >= today ? "pending" : unavailableSameDay ? "data_unavailable" : "not_recorded";
    if (outcome === "not_recorded" && absent(w)) away.add(w.id);
    else results.set(w.id, { ...base(w), outcome });
  }

  const matchedBy = new Map<string, string>();
  for (const r of results.values()) {
    if (r.outcome !== "ambiguous" && r.outcome !== "substituted") r.activity_ids.forEach((id) => matchedBy.set(id, r.workout_id));
  }
  const activities: ActivityResult[] = input.activities.map((a) => {
    const common = { activity_id: a.id, date: a.date, weekday: weekdayName(a.date), discipline: a.discipline, minutes: Math.round(a.minutes) };
    if (a.status === "unavailable") return { ...common, classification: "unavailable" };
    if (a.status === "duplicate") return { ...common, classification: "duplicate" };
    if (matchedBy.has(a.id)) return { ...common, classification: "matched", workout_id: matchedBy.get(a.id) };
    if (substitutes.has(a.id)) return { ...common, classification: "substitute", substitutes: substitutes.get(a.id) };
    if (ambiguousActs.has(a.id)) return { ...common, classification: "ambiguous" };
    if (a.discipline === "other") return { ...common, classification: "other" };
    return { ...common, classification: input.inPlan(a.date) ? "extra" : "out_of_plan" };
  });
  return { sessions: workouts.filter((w) => !neverSent.has(w.id) && !away.has(w.id)).map((w) => results.get(w.id)!), activities, neverSent: [...neverSent], away: [...away] };
}

/** Lunedi'-domenica come elenco di date, per comodita' dei chiamanti. */
export function datesOf(start: string, end: string): string[] {
  return Array.from({ length: daysBetween(start, end) + 1 }, (_, i) => addDaysISO(start, i));
}
