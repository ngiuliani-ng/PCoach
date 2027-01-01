// Come l'atleta legge una seduta, la settimana e la strada verso la gara (ADR 0102): watt e passi sono gli stessi che vede
// il coach (zoneTargets.ts), le zone hanno anche un nome. Funzioni pure.
import type { OwnAbsence, OwnPhase, OwnRace, OwnSession, OwnWeek } from "@shared/access/ownView.ts";
import { addDaysISO, daysBetween } from "@shared/workouts/calendar.ts";
import { isLow, isStride } from "@shared/workouts/easy.ts";
import { flattenSteps, peakZone, stepSeconds, zoneLabel, type WorkoutStep, type ZoneTarget } from "@shared/workouts/structure.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { hoursText } from "./sessionText";
import { formatMeters, ROLE_LABELS } from "./workoutState";
import { targetRange, type ZoneScales } from "./zoneTargets";

/** Le zone in parole. Con cinque zone valgono le prime cinque. */
export const ZONE_WORDS = ["molto piano", "facile", "medio", "forte", "molto forte", "quasi al massimo", "al massimo"];
export function zoneWords(target: ZoneTarget | null | undefined): string {
  if (!target) return "";
  if (target.sweet_spot) return "fra medio e forte";
  const word = (z: number) => ZONE_WORDS[Math.min(Math.max(z, 1), 7) - 1];
  return target.zone_to && target.zone_to > target.zone ? `da ${word(target.zone)} a ${word(target.zone_to)}` : word(target.zone);
}

/** Un numero grande con il resto piccolo: «fino a» 151 «W», 4:21–4:05 «al km». */
export interface BigValue { before: string; number: string; unit: string }
const UNITS: Record<string, string> = { "/km": "al km", "/100 m": "ai 100 m" };
function split(text: string): BigValue {
  const m = /^(\D*?)([\d:,.]+(?:–[\d:,.]+)?)\s*(.*)$/.exec(text);
  return m ? { before: m[1].trim(), number: m[2], unit: UNITS[m[3]] ?? m[3] } : { before: "", number: text, unit: "" };
}
function lengthOf(s: WorkoutStep): BigValue {
  if (s.duration.type === "distance") return split(formatMeters(s.duration.meters));
  const n = s.duration.seconds;
  if (n < 60) return { before: "", number: String(n), unit: "s" };
  if (n % 60) return { before: "", number: `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`, unit: "min" };
  const text = hoursText(n / 60);
  return text.includes("h ") ? { before: "", number: text, unit: "" } : split(text);
}

export interface OwnStep {
  long: BigValue;
  /** Watt o passo; senza soglia, o con i battiti, la zona. null: step senza zona. */
  value: BigValue | null;
  /** «Riscaldamento, facile», e che cosa ha scritto il coach. */
  how: string;
  zone: number | null;
}
export interface OwnPart { times: string; steps: OwnStep[] }

export function ownParts(s: OwnSession, scales: ZoneScales): OwnPart[] {
  const step = (x: WorkoutStep): OwnStep => {
    const range = targetRange(x.target, s.discipline, s.primary_target, scales);
    const zone = zoneLabel(x.target);
    const words = [ROLE_LABELS[x.role] ?? "", zoneWords(x.target)].filter(Boolean).join(", ");
    return {
      long: lengthOf(x), zone: peakZone(x.target), how: [words.charAt(0).toUpperCase() + words.slice(1), x.cue?.trim()].filter(Boolean).join(". "),
      value: range ? split(range) : zone ? { before: "", number: zone, unit: s.primary_target === "hr" ? "dei battiti" : "" } : null
    };
  };
  return (s.structure?.steps ?? []).map((b) => (b.kind === "step" ? { times: "", steps: [step(b)] } : { times: `${b.count} volte${b.label?.trim() ? `, ${b.label.trim()}` : ""}`, steps: b.steps.map(step) }));
}

/** Nella riga: il valore del lavoro principale, «289–330 W»; senza una soglia le parole, «molto forte». */
export function mainValue(s: OwnSession, scales: ZoneScales, pace?: PaceContext | null): string {
  const steps = flattenSteps(s.structure).filter((x) => peakZone(x.target) !== null);
  const hard = steps.filter((x) => !isLow(x) && !isStride(x, s.discipline));
  const work = hard.filter((x) => x.role === "work");
  const seconds = new Map<string, number>();
  const first = new Map<string, ZoneTarget>();
  for (const x of work.length ? work : hard.length ? hard : steps) {
    const key = x.target!.sweet_spot ? "SS" : zoneLabel(x.target);
    seconds.set(key, (seconds.get(key) ?? 0) + stepSeconds(x, s.discipline, pace));
    if (!first.has(key)) first.set(key, x.target!);
  }
  const top = [...seconds].sort((a, b) => b[1] - a[1])[0];
  if (!top) return "";
  const target = first.get(top[0])!;
  return targetRange(target, s.discipline, s.primary_target, scales) ?? zoneWords(target);
}

// ---------- Giorni ----------
/** «fatta», «in parte»; una seduta passata senza attivita' lo dice. Vuoto: deve ancora venire. */
export function ownWord(s: OwnSession, today: string): string {
  if (s.done) return s.done.partial ? "in parte" : "fatta";
  return s.planned_date < today ? "non arrivata" : "";
}
export const sessionsOn = (list: OwnSession[], date: string) => list.filter((s) => s.planned_date === date);
/** Le sedute del primo giorno, dopo questo, che ne ha ancora da fare. */
export function nextSessions(list: OwnSession[], today: string): OwnSession[] {
  const date = list.find((s) => s.planned_date > today && !s.done)?.planned_date;
  return date ? sessionsOn(list, date).filter((s) => !s.done) : [];
}
export const awayOn = (list: OwnAbsence[], date: string): OwnAbsence | null => list.find((a) => a.from <= date && a.to >= date) ?? null;

/** «martedì 13 ottobre». */
export function longDay(date: string, withMonth = true): string {
  return new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", ...(withMonth ? { month: "long" } : {}) }).format(new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)));
}
/** «oggi», «domani», «fra 47 giorni». */
export function inDays(date: string, today: string): string {
  const n = daysBetween(today, date);
  return n <= 0 ? "oggi" : n === 1 ? "domani" : `fra ${n} giorni`;
}

// ---------- Gara ----------
export const nextRace = (races: OwnRace[], today: string): OwnRace | null => races.find((r) => r.priority === "A" && r.date >= today) ?? null;

const PHASE_NAMES: Record<OwnPhase, string> = { start: "Si comincia", load: "Si costruisce", easy: "Si recupera", taper: "Verso la gara", race: "Si gara", pause: "Pausa" };
export const PHASE_HELP = "Si costruisce: il lavoro cresce da una settimana all'altra. Si recupera: meno lavoro, per assorbirlo. Verso la gara: si cala, per arrivare riposati. Da preparare: il coach non l'ha ancora scritta.";
export interface RoadPhase { kind: "phase"; name: string; weeks: { week: string; now: boolean; past: boolean }[]; from: string; to: string; now: boolean; past: boolean }
export interface RoadRace { kind: "race"; race: OwnRace; past: boolean }

/** Le fasi in fila, con le gare al loro posto. La settimana di una gara e' la gara, non una fase a parte. */
export function road(weeks: OwnWeek[], races: OwnRace[], today: string): (RoadPhase | RoadRace)[] {
  const out: (RoadPhase | RoadRace)[] = [];
  let open: RoadPhase | null = null;
  for (const w of weeks) {
    const end = addDaysISO(w.week, 6);
    const inside = races.filter((r) => r.date >= w.week && r.date <= end);
    if (!(w.phase === "race" && inside.length)) {
      const name = w.phase ? PHASE_NAMES[w.phase] : "Da preparare";
      const cell = { week: w.week, now: w.week <= today && end >= today, past: end < today };
      if (!open || open.name !== name) { open = { kind: "phase", name, weeks: [], from: w.week, to: end, now: false, past: true }; out.push(open); }
      open.weeks.push(cell);
      open.to = end;
      open.now ||= cell.now;
      open.past &&= cell.past;
    }
    if (inside.length) { out.push(...inside.map((race): RoadRace => ({ kind: "race", race, past: race.date < today }))); open = null; }
  }
  return out;
}

/** «15 h 30» o «21,1 km»: com'e' scritta nella scheda. */
export const raceFacts = (r: OwnRace): string => [r.distance, r.goal && `obiettivo ${r.goal}`].filter(Boolean).join(", ");
