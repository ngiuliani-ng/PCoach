// Che cosa serve a Claude per scegliere la qualita' (ADR 0080): la metodologia dell'atleta spiegata, la gara verso cui
// va il blocco e le ultime sedute di qualita' da cui progredire. Funzioni pure.
import { addDaysISO, daysBetween, weekStartISO } from "@shared/workouts/calendar.ts";
import type { StepDuration, WorkoutContent, WorkoutStructure } from "@shared/workouts/structure.ts";
import { timeByZone, zoneLabel } from "@shared/workouts/structure.ts";
import { formatPace, type PaceContext } from "@shared/workouts/thresholds.ts";
import { INTENSITY_OPTIONS } from "../constants";
import type { AthleteTrainingProfile } from "../schema/types.generated";
import { isEasy } from "./alignMinutes";
import type { PlanWeek, PlanWithWeeks, RaceEvent } from "./planWeeks";
import type { TrainingHistory } from "./trainingHistory";
import { weekMetaOf } from "@shared/workouts/planWeek.ts";

export type IntensityModel = AthleteTrainingProfile["methodology_preferences"]["intensity_distribution_model"];
type TargetEvent = NonNullable<AthleteTrainingProfile["goals"]["target_events"]>[number];

/** Con «Misto»: nelle ultime settimane prima di una gara A vale il polarizzato, prima il piramidale. */
export const RACE_PERIOD_WEEKS = 8;
/** Con «Piramidale» l'intensita' alta e' la parte piu' piccola ma non manca: quota indicativa nelle settimane di carico. */
export const PYRAMID_HIGH: readonly [number, number] = [0.03, 0.07];

const PYRAMIDAL = "minuti in intensità bassa > media > alta. L'alta è la parte più piccola ma non manca mai nelle settimane di carico: indicativamente il 3-7% dei minuti. Con una sola seduta di qualità a settimana può alternarsi alla soglia fra una settimana e l'altra, con richiami brevi (allunghi, ripetute corte) dove la seduta è di soglia";
const POLARIZED = "circa 75-80% dei minuti in intensità bassa, 5% in media, 15-20% in alta: l'alta supera sempre la media";
/** Descrizioni confermate dal coach il 30/12/2026, dalle fonti di ADR 0080. */
const METHOD_TEXT: Record<IntensityModel, string> = {
  piramidale: PYRAMIDAL,
  polarizzato_80_20: POLARIZED,
  soglia_prevalente: "la media (soglia) è circa metà di tutti i minuti: 40-50% bassa, 45-50% media, 5-10% alta",
  misto: `fino a ${RACE_PERIOD_WEEKS} settimane da una gara A vale il piramidale (${PYRAMIDAL}). Nelle ultime ${RACE_PERIOD_WEEKS} vale il polarizzato (${POLARIZED})`
};

/** La metodologia scelta per l'atleta come la legge Claude. */
export function methodForPrompt(model: IntensityModel) {
  return { modello: model, significato: METHOD_TEXT[model] ?? "" };
}

/** Modello che vale per una settimana: «Misto» cambia avvicinandosi a una gara A. */
function modelIn(model: IntensityModel, weekStart: string, races: RaceEvent[]): IntensityModel {
  if (model !== "misto") return model;
  const near = races.some((r) => {
    const k = daysBetween(weekStart, weekStartISO(r.date)) / 7;
    return r.priority === "A" && k >= 0 && k <= RACE_PERIOD_WEEKS;
  });
  return near ? "polarizzato_80_20" : "piramidale";
}

/** Settimane su cui si guarda la distribuzione: carico intero, con la qualita'. */
export function methodWeeks(weeks: PlanWeek[], noQuality: (weekStart: string) => boolean): PlanWeek[] {
  return weeks.filter((w) => w.phase.startsWith("carico") && !noQuality(w.weekStart));
}

const pct = (n: number) => `${(Math.round(n * 1000) / 10).toLocaleString("it-IT")}%`;

/**
 * Scarto fra la proposta e la metodologia, una frase o null. `shares`: quote bassa, media e alta delle settimane di
 * carico (`methodWeeks`). `where`: a che cosa si riferiscono, se non a tutto («nella corsa»). Solo un avviso: decide il coach.
 */
export function methodIssue(model: IntensityModel, shares: readonly number[] | null, weeks: PlanWeek[], races: RaceEvent[], where = ""): string | null {
  if (!shares || !weeks.length) return null;
  const models = new Set(weeks.map((w) => modelIn(model, w.weekStart, races)));
  if (models.size > 1) return null; // «Misto» a cavallo del periodo di gara: nessuna quota unica con cui confrontarsi
  const [, medium, high] = shares;
  const name = `«${INTENSITY_OPTIONS.find(([v]) => v === model)?.[1] ?? model}»`;
  const at = `${where ? `${where}, ` : ""}nelle settimane di carico`;
  switch ([...models][0]) {
    case "piramidale":
      if (high < PYRAMID_HIGH[0]) return `Intensità alta al ${pct(high)} ${at}: con ${name} è indicativamente il 3-7%.`;
      return high > medium ? `Intensità alta al ${pct(high)} e media al ${pct(medium)} ${at}: con ${name} la media è di più.` : null;
    case "polarizzato_80_20":
      return high <= medium ? `Intensità alta al ${pct(high)} e media al ${pct(medium)} ${at}: con ${name} l'alta è di più.` : null;
    case "soglia_prevalente":
      return medium < 0.35 ? `Intensità media al ${pct(medium)} ${at}: con ${name} è circa metà dei minuti.` : null;
    default: return null;
  }
}

/** Sotto questa quota di sedute svolte una settimana conta come saltata: la stessa del livello proposto (ADR 0077). */
const DONE_ENOUGH = 0.6;

/**
 * Settimane di carico che vengono dopo una settimana leggera o saltata: li' sale una cosa sola (ADR 0080). E' prudenza,
 * non un risultato degli studi. Prima del periodo valgono le fasi salvate nei piani e cio' che risulta svolto.
 */
export function cautiousWeeks(weeks: PlanWeek[], plans: PlanWithWeeks[], history: TrainingHistory | null): { settimana: string; dopo: string }[] {
  // Il motivo va detto: senza, Claude scriveva all'atleta di «giorni saltati» dopo uno scarico.
  const light = (w: { phase?: string; isDeload: boolean }) =>
    w.phase === "raccordo" ? "una settimana leggera" : w.phase === "gara" || w.phase === "tapering" ? "una gara" : w.phase === "pausa" ? "una settimana di pausa" : w.isDeload ? "una settimana di scarico" : null;
  const reason = (w: PlanWeek, i: number): string | null => {
    if (!w.phase.startsWith("carico")) return null;
    if (i > 0) return light(weeks[i - 1]);
    const before = addDaysISO(w.weekStart, -7);
    const meta = weekMetaOf(plans, before);
    const planned = meta?.reduced ? "una settimana ridotta" : meta && light({ phase: meta.phase, isDeload: meta.is_deload });
    if (planned) return planned;
    // Una settimana ancora in corso, o fuori dallo storico, non dice se e' stata saltata.
    const done = history?.weeks.find((x) => x.weekStart === before && !x.current);
    if (!done) return null;
    const all = Object.values(done.disciplines);
    const wanted = all.reduce((t, d) => t + d.planned, 0);
    if (done.missing) return "una settimana senza attività registrate";
    return wanted > 0 && all.reduce((t, d) => t + d.done, 0) / wanted < DONE_ENOUGH ? "una settimana con poche sedute svolte" : null;
  };
  return weeks.flatMap((w, i) => { const dopo = reason(w, i); return dopo ? [{ settimana: w.weekStart, dopo }] : []; });
}

/** Minuti da Z4 in su di ogni settimana, tutte le discipline insieme: il lavoro duro si somma anche fra bici e corsa. */
export function hardMinutes(weeks: PlanWeek[], workouts: Pick<WorkoutContent, "planned_date" | "discipline" | "structure">[], pace?: PaceContext | null): number[] {
  return weeks.map((w) => Math.round(workouts.filter((x) => weekStartISO(x.planned_date) === w.weekStart)
    .flatMap((x) => timeByZone(x, pace)).reduce((t, z) => t + ((z.zone ?? 0) >= 4 ? z.seconds : 0), 0) / 60));
}

// ---------- Gara e obiettivo ----------

/** Chilometri di una distanza scritta a mano («10Km», «Mezza maratona», «5000 m»); null se non si capisce. */
export function distanceKm(text: string | null | undefined): number | null {
  const t = (text ?? "").toLowerCase().trim();
  const km = /^(\d+(?:[.,]\d+)?)\s*k/.exec(t);
  if (km) return Number(km[1].replace(",", ".")) || null;
  const m = /^(\d{3,5})\s*m(etri)?$/.exec(t);
  if (m) return Number(m[1]) / 1000;
  if (/mezza/.test(t)) return 21.0975;
  return /^maratona$/.test(t) ? 42.195 : null;
}

const PLAUSIBLE_PACE = [150, 600]; // secondi al km
/** Passo al km (secondi) di un risultato scritto a mano su una distanza di corsa; null se non si capisce. */
export function targetPace(result: string | null | undefined, km: number | null): number | null {
  if (!km) return null;
  const t = (result ?? "").toLowerCase().trim();
  const options: number[] = [];
  const hm = /^(\d{1,2})\s*h\s*(\d{1,2})?\s*(m|min|')?$/.exec(t);
  const min = /^(\d{1,3})\s*(m|min|minuti|'|’)$/.exec(t);
  const clock = /^(\d{1,3}):(\d{2})(?::(\d{2}))?$/.exec(t);
  if (hm) options.push(Number(hm[1]) * 3600 + Number(hm[2] ?? 0) * 60);
  else if (min) options.push(Number(min[1]) * 60);
  else if (clock?.[3]) options.push(Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]));
  // «1:35» puo' essere un'ora e 35 o un minuto e 35: vale la lettura con un passo possibile.
  else if (clock) options.push(Number(clock[1]) * 60 + Number(clock[2]), Number(clock[1]) * 3600 + Number(clock[2]) * 60);
  return options.map((s) => s / km).find((p) => p >= PLAUSIBLE_PACE[0] && p <= PLAUSIBLE_PACE[1]) ?? null;
}

/** La gara verso cui va il blocco: la prossima A, altrimenti la prossima. */
export function goalRace(races: RaceEvent[], fromDate: string): RaceEvent | null {
  const next = races.filter((r) => r.date >= fromDate);
  return next.find((r) => r.priority === "A") ?? next[0] ?? null;
}

export interface SeasonInput {
  fromDate: string;
  /** Ultimo giorno del periodo. */
  toDate: string;
  races: RaceEvent[];
  events: TargetEvent[] | undefined;
  /** Settimane dall'inizio del periodo a quella della gara, anche oltre il periodo. */
  weeks: PlanWeek[];
  /** Passo di soglia di corsa, secondi al km. */
  thresholdPace: number | null;
  /** Limiti delle zone di passo dell'atleta, in % della velocita' di soglia. */
  paceBounds?: number[];
  /** Lungo piu' lungo previsto da qui alla gara con i minuti decisi, nella disciplina della gara. */
  longestLong: number | null;
}

/** Gara, passo dell'obiettivo rispetto al livello di oggi e che cosa viene dopo il periodo. Null senza una gara. */
export function seasonForPrompt(o: SeasonInput) {
  const race = goalRace(o.races, o.fromDate);
  if (!race) return null;
  const event = o.events?.find((e) => e.date === race.date && (e.name ?? "").trim() === race.name) ?? o.events?.find((e) => e.date === race.date);
  const pace = race.discipline === "running" ? targetPace(event?.target_result, distanceKm(event?.distance_or_duration)) : null;
  // La zona in cui cade il passo dell'obiettivo: Claude scrive zone, non passi, e da solo la sbaglia.
  const pct = pace && o.thresholdPace ? (o.thresholdPace / pace) * 100 : null;
  const zone = pct && o.paceBounds?.length ? o.paceBounds.filter((b) => pct > b).length + 1 : null;
  const gap = pace && o.thresholdPace ? Math.round((o.thresholdPace / pace - 1) * 100) : null;
  return {
    gara: {
      nome: race.name, data: race.date, priorita: race.priority, disciplina: race.discipline ?? null,
      ...(event?.distance_or_duration ? { distanza: event.distance_or_duration } : {}),
      ...(event?.elevation_m ? { dislivello_m: event.elevation_m } : {}),
      ...(event?.target_result ? { risultato_obiettivo: event.target_result } : {}),
      settimane_dall_inizio: daysBetween(weekStartISO(o.fromDate), weekStartISO(race.date)) / 7,
      ...(pace ? { passo_obiettivo: `${formatPace(Math.round(pace))}/km` } : {}),
      ...(gap !== null ? { passo_obiettivo_rispetto_a_oggi: `${gap === 0 ? "uguale alla" : `${Math.abs(gap)}% più ${gap > 0 ? "veloce" : "lento"} della`} soglia attuale (${formatPace(o.thresholdPace!)}/km)` } : {}),
      ...(zone ? { zona_passo_obiettivo: `Z${zone}` } : {})
    },
    ...(o.longestLong ? { lungo_massimo_previsto_min: o.longestLong } : {}),
    fasi_dopo_il_periodo: o.weeks.filter((w) => w.weekStart > o.toDate).map((w) => ({ settimana: w.weekStart, fase: w.phase }))
  };
}

// ---------- Sedute di qualita' ----------

function durationText(d: StepDuration): string {
  if (d.type === "distance") return `${d.meters} m`;
  const min = Math.floor(d.seconds / 60);
  const sec = d.seconds % 60;
  return !min ? `${sec}"` : sec ? `${min}'${String(sec).padStart(2, "0")}"` : `${min}'`;
}

/** Struttura in una riga: «15' Z2 + 5x(1000 m Z4, 2'30" Z1) + 10' Z1». */
export function structureText(s: WorkoutStructure | null | undefined): string {
  const step = (x: { duration: StepDuration; target: Parameters<typeof zoneLabel>[0] }) => `${durationText(x.duration)} ${zoneLabel(x.target)}`.trim();
  return (s?.steps ?? []).map((b) => (b.kind === "repeat" ? `${b.count}x(${b.steps.map(step).join(", ")})` : step(b))).join(" + ");
}

/** Seduta con lavoro oltre la Z2, allunghi esclusi. */
export const isQuality = (w: Pick<WorkoutContent, "planned_date" | "discipline" | "structure" | "duration_min">) =>
  w.discipline !== "strength" && !!w.structure?.steps.length && !isEasy(w);

/** Sedute di qualita' inviate per disciplina, e quanto indietro si guarda. */
export const QUALITY_EXAMPLES = 6;
const QUALITY_DAYS = 56;

/** Ultime sedute di qualita' approvate prima del periodo, come le ha lasciate il coach, comprese quelle ancora in programma. */
export function lastQuality<T extends WorkoutContent & { status: string }>(all: T[], fromDate: string, today: string): T[] {
  const mine = all.filter((w) => w.status === "approved" && w.planned_date < fromDate && w.planned_date >= addDaysISO(today, -QUALITY_DAYS) && isQuality(w))
    .sort((a, b) => a.planned_date.localeCompare(b.planned_date));
  return mine.filter((w) => mine.filter((x) => x.discipline === w.discipline).slice(-QUALITY_EXAMPLES).includes(w));
}
