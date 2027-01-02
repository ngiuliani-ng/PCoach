// Dal piano e dallo storico ai minuti proposti, e dai minuti decisi alla richiesta, alla proposta riallineata e
// ai controlli (ADR 0077). Funzioni pure: il dialogo di generazione mostra e modifica, qui si calcola.
import { addDaysISO, dayIndex, daysBetween, weekdayName, weekStartISO } from "@shared/workouts/calendar.ts";
import { knownWeeks, type PlanWithWeeks, type StoredMinutes, type StoredWeekMeta } from "@shared/workouts/planWeek.ts";
import { workoutTotals, type Discipline, type WorkoutContent } from "@shared/workouts/structure.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import type { LoadProgression } from "@shared/feedback/params.ts";
import { disciplineLabel, formatDate, fromTo } from "../constants";
import { REPEAT_SHARE, type AbsencePlan } from "./absencePlan";
import { alignStrength, alignWorkouts, ENDURANCE, isEasy, withMinWarmup } from "./alignMinutes";
import type { LoadRules } from "./loadRules";
import type { PlanWeek } from "./planWeeks";
import type { PlanNote } from "./regeneration";
import type { TrainingHistory } from "./trainingHistory";
import { isFullFor, usualLongDay, type UsualFinder, type UsualWeek, type UsualWeeks } from "./usualWeeks";
import { CAP_DAYS, isEasySport, isEasyWeek, kindOf, nextLevel, reachable, RUN_CAP, sportsOf, type MinutesKind, type MinutesValue, type OwnCell, type PastMinutes, type WeekMinutes } from "./weekMinutes";

/** Cio' che decide il coach, salvato in plan_generations.targets per riprendere una proposta. */
export interface MinutesTargets {
  level: Partial<Record<Discipline, MinutesValue>>;
  /** Sedute a settimana; assente: non si chiede e non si controlla. */
  sessions: Partial<Record<Discipline, number>>;
  /** Giorno del lungo (0 = lunedi'). */
  longDay: Partial<Record<Discipline, number>>;
  /** Celle cambiate, per disciplina e lunedi' della settimana. */
  own: Partial<Record<Discipline, Record<string, OwnCell>>>;
  comeback: boolean;
  /** Il rientro l'ha scelto il coach: PCoach non lo accende e non lo spegne piu' (ADR 0097). */
  comebackOwn?: boolean;
  /** Dopo una pausa il ciclo prosegue invece di ripartire da carico 1. */
  goOn?: boolean;
  /** Settimana tipo scelta, per lunedi' (ADR 0110). */
  usual?: Record<string, UsualWeek>;
}
export const emptyTargets = (): MinutesTargets => ({ level: {}, sessions: {}, longDay: {}, own: {}, comeback: false });

/** true se il coach ha deciso i minuti di almeno una disciplina: altrimenti la generazione li lascia a Claude. */
export const hasMinutes = (t: MinutesTargets) => Object.keys(t.level).length > 0;

/** Discipline con una seduta lunga. */
export const hasLong = (d: Discipline) => d === "running" || d === "cycling";

/** Sotto questa quota di minuti svolti non si continua a crescere: si riparte dallo svolto. */
export const KEEP_GROWING = 0.8;
const VALID_DONE = 0.6;
const VALID_WEEKS = 4;
const MIN_VALID_WEEKS = 2;

type Planned = Pick<WorkoutContent, "planned_date" | "discipline" | "structure" | "duration_min">;
type Session = Planned & { status: string; completed_at: string | null; absence_id?: string | null };

const r5 = (n: number) => Math.round(n / 5) * 5;
const minutesOf = (w: Planned, pace?: PaceContext | null) => workoutTotals(w, pace).seconds / 60;
const isFull = (w: PlanWeek) => w.from === w.weekStart && w.to === addDaysISO(w.weekStart, 6);
const lower = (d: Discipline) => disciplineLabel(d).toLowerCase();

export interface LevelProposal {
  targets: Pick<MinutesTargets, "level" | "sessions" | "longDay">;
  lastLoad: Partial<Record<Discipline, MinutesValue>>;
  /** Da dove viene il livello, una frase per disciplina. */
  notes: string[];
  /** Il conto dietro ogni livello, per la spiegazione della tabella: «45 + 49 + 75 = 169, arrotondato a 170». */
  sums: string[];
}

export interface LevelInput {
  /** Ripianificazione: il livello e' quello gia' in piano. */
  replan: boolean;
  weeks: PlanWeek[];
  disciplines: Discipline[];
  plans: PlanWithWeeks[];
  workouts: Session[];
  history: TrainingHistory | null;
  progression: LoadProgression;
  /** La settimana prima del periodo era di una gara A. */
  afterRaceA: boolean;
  today: string;
  pace?: PaceContext | null;
  /** Assenze: settimane toccate, pause e rientri (ADR 0097). */
  absent?: AbsencePlan;
  /** Due settimane tipo (ADR 0110), e quale era in ogni settimana gia' in piano. */
  usual?: UsualWeeks | null;
  usualOf?: UsualFinder;
}

/** Livello, sedute e giorno del lungo proposti: dal piano se l'atleta lo sta seguendo, altrimenti da cio' che ha svolto. */
export function proposeLevel(o: LevelInput): LevelProposal {
  const out: LevelProposal = { targets: { level: {}, sessions: {}, longDay: {} }, lastLoad: {}, notes: [], sums: [] };
  // Discipline con la stessa spiegazione in una frase sola.
  const notes = new Map<string, Discipline[]>();
  const note = (d: Discipline, text: string) => notes.set(text, [...(notes.get(text) ?? []), d]);
  if (!o.weeks.length) return out;
  const start = o.weeks[0].weekStart;
  const active = o.workouts.filter((w) => w.status === "draft" || w.status === "approved");
  // Le sedute tolte da un'assenza dicono ancora com'era la settimana.
  const removed = o.workouts.filter((w) => w.status === "cancelled" && w.absence_id);
  const plannedIn = (weekStart: string, d: Discipline, all = false) => (all ? [...active, ...removed] : active).filter((w) => w.discipline === d && weekStartISO(w.planned_date) === weekStart);
  const kinds = o.weeks.map((w, i) => kindOf(w, o.weeks[i - 1], o.afterRaceA));
  /** Una settimana gia' in piano in cui lo sport era pieno: nella settimana tipo dell'altro non dice il suo livello. */
  const wasFull = (weekStart: string, d: Discipline) => isFullFor(o.usual, o.usualOf?.(weekStart), d);
  const known = knownWeeks(o.plans);
  const isLoad = (m: StoredWeekMeta | null) => !!m && !m.is_deload && !m.reduced;
  // Settimane di carico con sedute in piano prima del periodo, dalla piu' recente.
  const lostIn = (weekStart: string, d: Discipline) => o.absent?.losses.get(weekStart)?.share[d] ?? 0;
  const pauses = o.absent?.pauses ?? [];
  /** Le settimane con giorni assenti non dicono com'e' un carico normale: valgono come leggere. */
  const whole = (d: Discipline) => known.map((m) => (lostIn(m.week_start, d) || !wasFull(m.week_start, d) ? { ...m, is_deload: true } : m));
  const loadsBefore = known.filter((m) => m.week_start < start && isLoad(m)).reverse();

  /** L'ultimo scarico in cui lo sport era pieno, se non ce n'e' gia' un carico e se l'atleta l'ha seguito. */
  const fromDeload = (d: Discipline): { level: MinutesValue; week: string } | null => {
    const keep = 1 - o.progression.deload_decrease_pct / 100;
    if (keep <= 0 || validWeeks(d, whole(d), o.history).length >= MIN_VALID_WEEKS) return null;
    const last = known.filter((m) => m.is_deload && typeof m.cycle_week === "number" && wasFull(m.week_start, d) && !lostIn(m.week_start, d) && plannedIn(m.week_start, d).length).at(-1);
    const list = last ? plannedIn(last.week_start, d).map((w) => minutesOf(w, o.pace)).filter((m) => m >= 1) : [];
    if (!last || !list.length) return null;
    const mine = o.history?.weeks.find((w) => w.weekStart === last.week_start && !w.current)?.disciplines[d];
    if (o.history && last.week_start < weekStartISO(o.today) && (mine?.done ?? 0) / list.length < VALID_DONE) return null;
    return { week: last.week_start, level: { total: r5(list.reduce((t, m) => t + m, 0) / keep), long: hasLong(d) ? r5(Math.max(...list) / keep) : null } };
  };

  for (const d of o.disciplines) {
    const first = o.weeks.findIndex((w, i) => kinds[i] === "carico" && isFull(w) && isFullFor(o.usual, w.usual, d));
    const firstDay = (first >= 0 ? o.weeks[first] : o.weeks.at(-1)!).to;
    const fromSessions = (weekStart: string, all = false): MinutesValue | null => {
      // Sedute senza una durata calcolabile (una lezione di nuoto senza step) non dicono «zero minuti».
      const list = plannedIn(weekStart, d, all).map((w) => minutesOf(w, o.pace)).filter((m) => m >= 1);
      return list.length ? { total: r5(list.reduce((t, m) => t + m, 0)), long: hasLong(d) ? r5(Math.max(...list)) : null } : null;
    };
    // Dopo quattro settimane ferme i minuti di prima non dicono piu' il livello: lo sceglie il coach.
    const longPause = o.absent?.returns[d]?.filter((r) => r.long && r.back <= firstDay).at(-1);
    const since = longPause ? weekStartISO(longPause.back) : "";
    if (longPause && !known.some((m) => m.week_start >= since && m.minutes?.[d]?.level)) { note(d, "pausa lunga, scegli il livello"); continue; }
    const lastPlanned = loadsBefore.find((m) => !lostIn(m.week_start, d) && wasFull(m.week_start, d) && plannedIn(m.week_start, d).length)?.week_start ?? null;
    const before = known.filter((m) => m.week_start < start && m.week_start >= since && m.minutes?.[d] && wasFull(m.week_start, d));
    // Una pausa fuori dai piani conta lo stesso: dopo si riparte dal primo carico del ciclo.
    const past: PastMinutes[] = [...before.map((m) => ({ at: m.week_start, kind: pauses.includes(m.week_start) ? "pausa" : m.minutes![d].kind as MinutesKind, cycleWeek: m.cycle_week ?? null, value: m.minutes![d].full ?? m.minutes![d], repeat: lostIn(m.week_start, d) > REPEAT_SHARE })),
      ...pauses.filter((p) => p >= since && p < start && !before.some((m) => m.week_start === p)).map((p) => ({ at: p, kind: "pausa" as const, cycleWeek: null, value: { total: 0, long: null } }))].sort((a, b) => a.at.localeCompare(b.at));
    /** Il rientro cominciato prima del periodo, se dopo non c'e' ancora stato un carico intero: il livello a cui stava tornando. */
    const going = before.filter((m) => m.minutes![d].level || m.minutes![d].kind === "carico").at(-1)?.minutes![d].level;
    /** Fra l'ultimo carico e il primo del periodo c'e' una pausa: si riparte dal primo carico del ciclo interrotto. */
    const lastLoad = known.filter((m) => m.week_start < start && m.minutes?.[d]?.kind === "carico" && wasFull(m.week_start, d) && !pauses.includes(m.week_start)).at(-1)?.week_start;
    const afterPause = first >= 0 && !!lastLoad && pauses.some((m) => m > lastLoad && m < o.weeks[first].weekStart);

    let level: MinutesValue | null = null;
    let reference: string | null = lastPlanned; // settimana da cui vengono numero di sedute e giorno del lungo
    let asPlanned = false; // comprese le sedute tolte dall'assenza
    // Cio' che e' gia' in piano si legge dalla prima settimana piena di adesso, non da quella scelta ora.
    const here = (o.usual ? o.weeks.find((w, i) => kinds[i] === "carico" && isFull(w) && wasFull(w.weekStart, d)) : o.weeks[first])?.weekStart ?? null;
    // Una settimana di rientro ha meno minuti del carico a cui torna: ripianificando vale quello.
    const back = o.replan ? known.find((m) => m.week_start === here)?.minutes?.[d]?.level : undefined;
    if (back) {
      level = { total: back.total, long: back.long };
      reference = here && !lostIn(here, d) && plannedIn(here, d).length ? here : lastPlanned;
      note(d, "il livello a cui sta tornando");
    } else if (o.replan && !afterPause) {
      // Una settimana ridotta dal coach non dice il livello: vale quello che aveva prima (ADR 0083).
      const full = known.find((m) => m.week_start === here && m.reduced)?.minutes?.[d]?.full;
      // Con un'assenza le sedute tolte non ci sono piu': vale il carico deciso per quella settimana.
      const decided = here && lostIn(here, d) ? known.find((m) => m.week_start === here)?.minutes?.[d] : undefined;
      const was = full ?? (decided?.kind === "carico" ? decided.full ?? decided : undefined);
      // Ripianificata con l'assenza gia' scritta, le sedute perse non ci sono mai state: il loro numero viene da un'altra settimana.
      const lost = !!here && lostIn(here, d) > 0;
      asPlanned = lost && !decided?.full;
      level = was ? { total: was.total, long: was.long } : here ? fromSessions(here, asPlanned) : null;
      if (level && here && (!lost || (asPlanned && plannedIn(here, d, true).length))) reference = here;
      if (full) note(d, "i minuti prima della riduzione");
      else if (was || (level && lost)) note(d, "i minuti già in piano, senza contare l'assenza");
      else if (level) {
        note(d, "i minuti già in piano");
        out.sums.push(`${disciplineLabel(d)}: ${sumText(plannedIn(here!, d).map((w) => minutesOf(w, o.pace)).filter((m) => m >= 1), level.total)}, le sedute in piano nella settimana ${fromTo(here!, "del")}.`);
      }
    }
    if (!level && (going || past.some((w) => w.kind === "carico"))) {
      const share = doneShare(d, known.filter((m) => !lostIn(m.week_start, d)), o.history, o.today);
      if (going && (share === null || share >= KEEP_GROWING)) {
        level = { total: going.total, long: going.long };
        note(d, "il livello a cui stava tornando");
      } else if (share === null || share >= KEEP_GROWING) {
        const lead: PastMinutes[] = o.weeks.slice(0, Math.max(first, 0)).map((w, i) => ({ kind: isFull(w) || kinds[i] === "pausa" ? kinds[i] : "iniziata", cycleWeek: w.cycleWeek, value: { total: 0, long: null } }));
        const last = past.filter((w) => w.kind === "carico").at(-1)!.value;
        const next = first >= 0 ? nextLevel([...past, ...lead], o.weeks[first].cycleWeek!, o.progression) : last;
        level = next && { total: r5(next.total), long: next.long === null ? null : r5(next.long) };
        note(d, afterPause ? "dal primo carico del ciclo interrotto" : share === null ? "continua dal piano" : `svolto il ${Math.round(share * 100)}% del previsto, continua dal piano`);
      }
    }
    // Le settimane leggere in apertura calano dall'ultimo carico, se il livello viene dal piano.
    if (level && first >= 0) {
      const last = past.filter((w) => w.kind === "carico").at(-1)?.value ?? (lastPlanned && lastPlanned >= since ? fromSessions(lastPlanned) : null);
      if (last) out.lastLoad[d] = last;
    }
    // Uno sport che torna solo nello scarico: il suo carico pieno si ricava da li'.
    const light = o.usual && !level ? fromDeload(d) : null;
    if (light) {
      level = light.level;
      reference = light.week;
      note(d, `dallo scarico ${fromTo(light.week, "del")}, riportato a un carico pieno`);
    }
    if (!level) {
      const valid = validWeeks(d, whole(d), o.history);
      if (valid.length >= MIN_VALID_WEEKS) {
        const mine = valid.map((w) => w.disciplines[d]!);
        level = { total: r5(mine.reduce((t, w) => t + w.minutes!, 0) / mine.length), long: hasLong(d) ? r5(Math.max(...mine.map((w) => w.longest!))) : null };
        if (level.long !== null) level.long = Math.min(level.long, level.total);
        note(d, `media di ${valid.length} settimane svolte`);
        out.sums.push(`${disciplineLabel(d)}: media di ${valid.map((w) => `${Math.round(w.disciplines[d]!.minutes!)}' (${formatDate(w.weekStart, false)})`).join(", ")}.`);
      } else {
        note(d, emptyNote(d, o.history));
      }
    }
    if (!level) continue;
    out.targets.level[d] = level;

    const list: { date: string; minutes: number }[] = reference
      ? plannedIn(reference, d, asPlanned && reference === here).map((w) => ({ date: w.planned_date, minutes: minutesOf(w, o.pace) }))
      : recentSessions(d, whole(d), o.history);
    if (list.length) {
      out.targets.sessions[d] = list.length;
      if (hasLong(d)) out.targets.longDay[d] = dayIndex([...list].sort((a, b) => Math.round(b.minutes) - Math.round(a.minutes) || b.date.localeCompare(a.date))[0].date);
    }
  }
  out.notes = [...notes].map(([text, list]) => {
    const names = list.map((d, i) => (i ? lower(d) : disciplineLabel(d)));
    return `${names.length > 1 ? `${names.slice(0, -1).join(", ")} e ${names.at(-1)}` : names[0]}: ${text}.`;
  });
  return out;
}

/** «45 + 49 + 75 = 169, arrotondato a 170»; una sola seduta: «80». */
function sumText(minutes: number[], level: number): string {
  const total = Math.round(minutes.reduce((t, m) => t + m, 0));
  return `${minutes.map(Math.round).join(" + ")}${minutes.length > 1 ? ` = ${total}` : ""}${total !== level ? `, arrotondato a ${level}` : ""}`;
}

/** Quota di minuti svolti su quelli decisi nelle settimane concluse, attivita' fuori piano comprese. Una settimana
 * senza dati conta zero: per continuare a crescere serve sapere che l'atleta si e' allenato. Null: nessuna conclusa. */
function doneShare(d: Discipline, known: StoredWeekMeta[], history: TrainingHistory | null, today: string): number | null {
  const thisWeek = weekStartISO(today);
  const weeks = known.filter((m) => m.minutes?.[d] && m.week_start < thisWeek && (!history || m.week_start >= history.weeks[0].weekStart));
  const wanted = weeks.reduce((t, m) => t + m.minutes![d].total, 0);
  if (!wanted) return null;
  const done = weeks.reduce((t, m) => t + (history?.weeks.find((w) => w.weekStart === m.week_start)?.disciplines[d]?.minutes ?? 0), 0);
  return done / wanted;
}

/** Ultime settimane svolte che descrivono un carico normale: niente scarico, tapering e gara, e la disciplina seguita
 * almeno al 60% (senza un piano in quella settimana, almeno un'attivita'). */
function validWeeks(d: Discipline, known: StoredWeekMeta[], history: TrainingHistory | null) {
  return (history?.weeks ?? []).filter((w) => {
    const mine = w.disciplines[d];
    if (w.current || !mine || mine.minutes === null || known.some((m) => m.week_start === w.weekStart && (m.is_deload || m.reduced))) return false;
    const hasPlan = Object.values(w.disciplines).some((x) => x.planned > 0);
    return hasPlan ? mine.planned > 0 && mine.done / mine.planned >= VALID_DONE : true;
  }).slice(-VALID_WEEKS);
}

function recentSessions(d: Discipline, known: StoredWeekMeta[], history: TrainingHistory | null) {
  const week = validWeeks(d, known, history).at(-1)?.weekStart;
  return week ? history!.sessions.filter((s) => s.discipline === d && weekStartISO(s.date) === week) : [];
}

/** Con meno di due settimane valide non si propone nulla: si mostrano i numeri delle ultime quattro. */
function emptyNote(d: Discipline, history: TrainingHistory | null): string {
  const weeks = (history?.weeks ?? []).filter((w) => !w.current).slice(-4);
  const done = weeks.filter((w) => w.disciplines[d]?.minutes != null);
  if (!done.length) return "nessun minuto registrato nelle ultime 4 settimane";
  return `svolti ${done.map((w) => `${w.disciplines[d]!.minutes}' nella settimana ${fromTo(w.weekStart, "del")}`).join(", ")}: troppo poco per proporre un livello`;
}

/** Sedute di una disciplina in una settimana: quelle decise, meno la gara; null dove il numero non si chiede. */
export function sessionsIn(t: MinutesTargets, week: PlanWeek, d: Discipline, table: WeekMinutes[]): number | null {
  const row = table.find((w) => w.weekStart === week.weekStart);
  const cell = row?.cells[d];
  const n = row?.part?.[d] ?? t.sessions[d];
  if (n === undefined || !cell || !isFull(week) || week.phase === "raccordo") return null;
  if (cell.total === 0) return 0;
  // Minuti fissati dal coach dove la settimana tipo non ne prevede: quante sedute, lo decide Claude.
  if (!n) return null;
  const gone = row?.lost?.[d] ?? Math.round(n * (row?.lostShare?.[d] ?? 0));
  return Math.max(gone ? 1 : 0, n - gone - (week.races ?? []).filter((r) => sportsOf(r).includes(d)).length);
}

/** Minuti che non si possono raggiungere con le sedute e il lungo decisi, da dire prima di generare. */
export function impossibleMinutes(t: MinutesTargets, weeks: PlanWeek[], table: WeekMinutes[], dayMax: (d: Discipline, week: PlanWeek) => number[]): string[] {
  const out: string[] = [];
  for (const d of Object.keys(t.level) as Discipline[]) {
    for (const w of weeks) {
      const cell = table.find((x) => x.weekStart === w.weekStart)?.cells[d];
      const n = sessionsIn(t, w, d, table);
      if (!cell || !n) continue;
      const max = reachable(cell, n, dayMax(d, w));
      // Sotto i 10' e' solo l'arrotondamento della tabella: anche il riallineamento non avvisa.
      if (cell.total - max > 10) {
        out.push(`Settimana ${fromTo(w.weekStart, "del")}, ${lower(d)}: con ${n} ${n === 1 ? "seduta" : "sedute"} e un lungo di ${cell.long}' si arriva a ${max}', non a ${cell.total}'. Aggiungi una seduta o allunga il lungo.`);
        break; // una per disciplina: le altre settimane hanno la stessa causa
      }
    }
  }
  return out;
}

// ---------- Richiesta a Claude ----------

/** I minuti decisi come li legge Claude: una voce per settimana, solo le discipline con una cella compilata. */
export function minutesForPrompt(t: MinutesTargets, weeks: PlanWeek[], table: WeekMinutes[], usual?: UsualWeeks | null) {
  // Con due settimane tipo il lungo puo' cambiare giorno: allora si dice settimana per settimana.
  const longOn = (w: PlanWeek, d: Discipline) => usualLongDay(usual, w.usual, d, t.longDay[d]);
  const moves = (d: Discipline) => weeks.some((w) => table.find((x) => x.weekStart === w.weekStart)?.cells[d]?.long && longOn(w, d) !== t.longDay[d]);
  const dayText = (i: number) => weekdayName(addDaysISO("2024-01-01", i));
  return {
    settimane: weeks.map((w) => {
      const row = table.find((x) => x.weekStart === w.weekStart)!;
      return {
        settimana: w.weekStart,
        ...(isEasyWeek(row) ? { senza_qualita: true } : {}),
        ...Object.fromEntries((Object.keys(row.cells) as Discipline[]).map((d) => {
          const c = row.cells[d]!;
          const n = sessionsIn(t, w, d, table);
          return [d, { minuti: c.total, ...(c.long ? { lungo_min: c.long } : {}), ...(c.long && moves(d) && longOn(w, d) !== undefined ? { giorno_del_lungo: dayText(longOn(w, d)!) } : {}), ...(n !== null ? { sedute: n } : {}), ...(!isEasyWeek(row) && isEasySport(row, d) ? { senza_qualita: true } : {}) }];
        }))
      };
    }),
    giorno_del_lungo: Object.fromEntries((Object.keys(t.longDay) as Discipline[]).filter((d) => t.level[d]?.long && !moves(d)).map((d) => [d, dayText(t.longDay[d]!)]))
  };
}

// ---------- Proposta riallineata ----------

export interface AlignInput<T extends Planned> {
  workouts: T[];
  fixed: Planned[];
  targets: MinutesTargets;
  weeks: PlanWeek[];
  table: WeekMinutes[];
  rules: LoadRules;
  dayMax: (date: string) => number | null;
  /** Corse gia' svolte o previste prima del periodo. */
  runs: { date: string; minutes: number }[];
  pace?: PaceContext | null;
  /** Sedute scritte da Claude: un riscaldamento troppo corto si allunga. Quelle gia' in piano le ha viste il coach. */
  minWarmup?: boolean;
  /** Due settimane tipo: il giorno del lungo puo' cambiare (ADR 0110). */
  usual?: UsualWeeks | null;
}
export interface Aligned<T> {
  workouts: T[];
  /** Minuti scritti da Claude, per le sedute che PCoach ha cambiato. */
  before: Map<T, number>;
  warnings: string[];
  /** Gli stessi avvisi, con la settimana di cui parlano. */
  notes: PlanNote[];
}

const range = (w: PlanWeek, date: string) => date >= w.from && date <= w.to;
const week = (start: string) => `Settimana ${fromTo(start, "del")}`;

/** Porta la proposta ai minuti decisi e dice dove non ci riesce. La qualita' non cambia mai. */
export function alignProposal<T extends Planned & { title?: string }>(o: AlignInput<T>): Aligned<T> {
  const cell = (start: string, d: Discipline) => o.table.find((w) => w.weekStart === start)?.cells[d];
  const found: { at: string; text: string }[] = [];
  // Settimane e discipline in cui il motivo dello scarto e' gia' una seduta mancante: non si ripete sotto.
  const missing = new Set<string>();
  const res = alignWorkouts(o.minWarmup ? o.workouts.map((w) => withMinWarmup(w, o.rules, o.pace)) : o.workouts, {
    weeks: o.weeks, fixed: o.fixed, dayMax: o.dayMax, pace: o.pace, rules: o.rules,
    target: (start, d) => { const c = cell(start, d); return c ? { total: c.total, long: c.long, sessionMax: c.cap ?? null, exactLong: c.capped } : null; },
    sessions: (d, start) => sessionsIn(o.targets, o.weeks.find((w) => w.weekStart === start)!, d, o.table),
    longDay: (d, start) => usualLongDay(o.usual, o.weeks.find((w) => w.weekStart === start)?.usual, d, o.targets.longDay[d]) ?? null
  });
  const workouts = res.workouts;
  for (const i of res.issues) {
    if (i.reasons.some((r) => r.startsWith("manca") || r.startsWith("nessuna seduta"))) missing.add(i.weekStart + i.discipline);
    const why = i.reasons.length ? `: ${i.reasons.join(", ")}` : "";
    found.push({ at: i.weekStart, text: i.kind === "total" ? `${week(i.weekStart)}, ${lower(i.discipline)}: ${i.got}' invece di ${i.wanted}'${why}.` : `${week(i.weekStart)}, ${lower(i.discipline)}: seduta più lunga ${i.got}' invece di ${i.wanted}'${why}.` });
  }
  for (const w of o.weeks) {
    const c = cell(w.weekStart, "strength");
    if (!c) continue;
    const index = workouts.map((x, i) => (x.discipline === "strength" && range(w, x.planned_date) ? i : -1)).filter((i) => i >= 0);
    const kept = o.fixed.filter((x) => x.discipline === "strength" && range(w, x.planned_date)).reduce((t, x) => t + minutesOf(x), 0);
    if (!index.length) {
      if (c.total - kept > 10) {
        missing.add(w.weekStart + "strength");
        found.push({ at: w.weekStart, text: `${week(w.weekStart)}, palestra: ${Math.round(kept)}' invece di ${c.total}': ${kept ? "manca una seduta" : "nessuna seduta in settimana"}.` });
      }
      continue;
    }
    const s = alignStrength(index.map((i) => workouts[i]), Math.max(0, c.total - kept), o.dayMax);
    index.forEach((i, k) => { workouts[i] = s.workouts[k]; });
    if (s.off) found.push({ at: w.weekStart, text: `${week(w.weekStart)}, palestra: ${Math.round(s.got + kept)}' invece di ${c.total}'.` });
  }
  const before = new Map<T, number>();
  workouts.forEach((w, i) => {
    const was = Math.round(minutesOf(o.workouts[i], o.pace));
    if (Math.abs(minutesOf(w, o.pace) - was) >= 0.5) before.set(w, was);
  });
  found.push(...finalChecks({ ...o, workouts }, missing));
  found.sort((a, b) => a.at.localeCompare(b.at));
  return { workouts, before, warnings: found.map((f) => f.text), notes: found.map((f) => ({ week: weekStartISO(f.at), text: f.text })) };
}

/** Controlli sulle sedute vere, dopo il riallineamento: numero, qualita' dove non ci va, corsa troppo lunga. */
function finalChecks<T extends Planned & { title?: string }>(o: AlignInput<T>, missing: Set<string>): { at: string; text: string }[] {
  const out: { at: string; text: string }[] = [];
  const all: (Planned & { title?: string })[] = [...o.fixed, ...o.workouts];
  for (const w of o.weeks) {
    const row = o.table.find((x) => x.weekStart === w.weekStart);
    for (const d of Object.keys(row?.cells ?? {}) as Discipline[]) {
      const wanted = sessionsIn(o.targets, w, d, o.table);
      const n = all.filter((x) => x.discipline === d && range(w, x.planned_date)).length;
      if (wanted !== null && n !== wanted && !missing.has(w.weekStart + d)) out.push({ at: w.weekStart, text: `${week(w.weekStart)}, ${lower(d)}: ${n} ${n === 1 ? "seduta" : "sedute"} invece di ${wanted}.` });
    }
    if (row && (row.noQuality || row.easySports?.length)) {
      const hard = o.workouts.filter((x) => (ENDURANCE as string[]).includes(x.discipline) && isEasySport(row, x.discipline) && row.cells[x.discipline] && range(w, x.planned_date) && !isEasy(x));
      if (hard.length) out.push({ at: w.weekStart, text: `${week(w.weekStart)}: è una settimana senza qualità${isEasyWeek(row) ? "" : ` per ${new Intl.ListFormat("it").format(row.easySports!.map(lower))}`}, ma ${hard.map((x) => `«${x.title ?? disciplineLabel(x.discipline)}»`).join(", ")} ${hard.length === 1 ? "ha" : "hanno"} lavoro oltre la Z2.` });
    }
  }
  // Senza corse nei 30 giorni prima del periodo non c'e' un riferimento, come nella tabella.
  if (o.table.some((w) => w.cells.running) && o.runs.some((r) => daysBetween(r.date, o.weeks[0].from) <= CAP_DAYS)) {
    const mine = o.workouts.filter((x) => x.discipline === "running").sort((a, b) => a.planned_date.localeCompare(b.planned_date));
    const done = [...o.runs, ...o.fixed.filter((x) => x.discipline === "running").map((x) => ({ date: x.planned_date, minutes: minutesOf(x, o.pace) }))];
    for (const x of mine) {
      const minutes = minutesOf(x, o.pace);
      const longest = Math.max(0, ...done.filter((r) => r.date < x.planned_date && daysBetween(r.date, x.planned_date) <= CAP_DAYS).map((r) => r.minutes));
      if (longest > 0 && minutes > longest * RUN_CAP + 0.5) out.push({ at: x.planned_date, text: `${formatDate(x.planned_date, false)}, «${x.title ?? "Corsa"}»: ${Math.round(minutes)}', oltre il 110% della corsa più lunga dei 30 giorni prima (${Math.round(longest)}').` });
      done.push({ date: x.planned_date, minutes });
    }
  }
  return out;
}

/** Minuti da salvare nel piano per una settimana. In quella iniziata `earlier` e' cio' che c'e' gia' prima dell'inizio. */
export function storedMinutes(row: WeekMinutes, earlier: Partial<Record<Discipline, number>> = {}): Record<string, StoredMinutes> {
  return Object.fromEntries((Object.keys(row.cells) as Discipline[]).map((d) => {
    const c = row.cells[d]!;
    return [d, { total: c.total + (c.kind === "iniziata" ? Math.round(earlier[d] ?? 0) : 0), long: c.long, kind: c.kind, ...(c.full ? { full: c.full } : {}), ...(c.level ? { level: c.level } : {}), ...(c.cut && !c.own ? { lost: Math.round(c.cut * 100) / 100 } : {}) }];
  }));
}

/** Minuti per disciplina gia' fatti, o in programma, nella prima settimana prima dell'inizio del periodo. */
export function earlierInWeek(from: string, today: string, history: TrainingHistory | null, workouts: Session[], pace?: PaceContext | null): Partial<Record<Discipline, number>> {
  const start = weekStartISO(from);
  const out: Partial<Record<Discipline, number>> = {};
  const add = (d: Discipline, m: number) => { out[d] = (out[d] ?? 0) + m; };
  for (const s of history?.sessions ?? []) if (s.date >= start && s.date < from) add(s.discipline, s.minutes);
  for (const w of workouts) {
    if (w.status === "approved" && !w.completed_at && w.planned_date >= start && w.planned_date >= today && w.planned_date < from) add(w.discipline, minutesOf(w, pace));
  }
  return out;
}

/** Corse prima del periodo: svolte, e approvate ancora da svolgere. */
export function runsBefore(from: string, today: string, history: TrainingHistory | null, workouts: Session[], pace?: PaceContext | null): { date: string; minutes: number }[] {
  return [
    ...(history?.sessions ?? []).filter((s) => s.discipline === "running" && s.date < from).map(({ date, minutes }) => ({ date, minutes })),
    ...workouts.filter((w) => w.discipline === "running" && w.status === "approved" && !w.completed_at && w.planned_date >= today && w.planned_date < from).map((w) => ({ date: w.planned_date, minutes: minutesOf(w, pace) }))
  ];
}

/** Minuti ancora in programma nella settimana iniziata; null se da quel giorno a domenica non c'e' nulla. */
export function leftInWeek(from: string, workouts: Session[], pace?: PaceContext | null): Partial<Record<Discipline, MinutesValue>> | null {
  const end = addDaysISO(weekStartISO(from), 6);
  const list = workouts.filter((w) => (w.status === "draft" || w.status === "approved") && w.planned_date >= from && w.planned_date <= end);
  if (!list.length) return null;
  const out: Partial<Record<Discipline, MinutesValue>> = {};
  for (const w of list) {
    const m = minutesOf(w, pace);
    const cur = out[w.discipline] ?? { total: 0, long: hasLong(w.discipline) ? 0 : null };
    out[w.discipline] = { total: cur.total + m, long: cur.long === null ? null : Math.max(cur.long, m) };
  }
  return out;
}
