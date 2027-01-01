// Parole e numeri brevi di una seduta (ADR 0092): giorno, durata, lavoro principale e che cosa
// cambia fra due versioni. Le usano la Settimana, la seduta e il riepilogo prima di ogni invio. Funzioni pure.
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { flattenSteps, peakZone, stepSeconds, workoutTotals, zoneLabel, type WorkoutContent, type WorkoutStep } from "@shared/workouts/structure.ts";
import { isLow, isStride } from "@shared/workouts/easy.ts";
import { formatDate } from "../constants";
import { formatMeters } from "./workoutState";

type Pace = PaceContext | null | undefined;

/** «gio 15». */
export function dayText(date: string): string {
  const d = new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10));
  return `${new Intl.DateTimeFormat("it-IT", { weekday: "short" }).format(d)} ${d.getDate()}`;
}

/** «dom 29 nov», per i giorni lontani. */
export const dayMonthText = (date: string): string => `${dayText(date).split(" ")[0]} ${formatDate(date, false)}`;

/** «45 min», «1 h», «1 h 04». */
export function hoursText(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m / 60} h`;
}

/** Accanto ai minuti svolti quelli previsti si scrivono solo se la differenza si nota: un minuto in piu' non dice niente. */
export const offPlan = (done: number, planned: number) => Math.abs(done - planned) >= 5;

export const minutesOf = (w: Pick<WorkoutContent, "discipline" | "duration_min" | "structure">, pace?: Pace) => workoutTotals(w, pace).seconds / 60;

/** Il lavoro che da' senso alla seduta: «20 min in Z5», «6 km in Z4». Vuoto per una seduta facile o di palestra. */
export function mainWork(w: Pick<WorkoutContent, "discipline" | "structure">, pace?: Pace): string {
  const hard = flattenSteps(w.structure).filter((s) => peakZone(s.target) !== null && !isLow(s) && !isStride(s, w.discipline));
  const work = hard.filter((s) => s.role === "work");
  const byZone = new Map<string, typeof hard>();
  for (const s of work.length ? work : hard) {
    const zone = s.target?.sweet_spot ? "Sweet Spot" : zoneLabel(s.target);
    byZone.set(zone, [...(byZone.get(zone) ?? []), s]);
  }
  const seconds = (list: typeof hard) => list.reduce((t, s) => t + stepSeconds(s, w.discipline, pace), 0);
  const top = [...byZone].sort((a, b) => seconds(b[1]) - seconds(a[1]))[0];
  if (!top) return "";
  const [zone, steps] = top;
  const meters = steps.every((s) => s.duration.type === "distance") ? steps.reduce((t, s) => t + (s.duration.type === "distance" ? s.duration.meters : 0), 0) : null;
  return `${meters === null ? hoursText(seconds(steps) / 60) : formatMeters(meters)} in ${zone}`;
}

/** Il lavoro di una riga: quello principale, o la zona di una seduta tutta uguale («Z2»). */
export function rowWork(w: Pick<WorkoutContent, "discipline" | "structure">, pace?: Pace): string {
  const main = mainWork(w, pace);
  if (main) return main;
  const zones = new Set(flattenSteps(w.structure).filter((s) => !isStride(s, w.discipline)).map((s) => zoneLabel(s.target)));
  return zones.size === 1 ? [...zones][0] : "";
}

/** Quanto dura uno step: «15 min», «4:30 min», «30 s», «1 km». */
export function stepLength(s: WorkoutStep): string {
  if (s.duration.type === "distance") return formatMeters(s.duration.meters);
  const t = s.duration.seconds;
  return t < 60 ? `${t} s` : t % 60 ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")} min` : hoursText(t / 60);
}

/** Una differenza da leggere: prima e dopo, oppure solo una frase. */
export interface VersionChange { key: "day" | "minutes" | "work" | "title" | "sport" | "blocks" | "text"; from?: string; to: string }

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Che cosa cambia per l'atleta fra la versione che ha e quella nuova. Vuoto: per lui sono uguali. */
export function versionChanges(before: WorkoutContent, after: WorkoutContent, pace?: Pace): VersionChange[] {
  const out: VersionChange[] = [];
  if (before.planned_date !== after.planned_date) out.push({ key: "day", from: dayText(before.planned_date), to: dayText(after.planned_date) });
  if (before.discipline !== after.discipline) out.push({ key: "sport", to: "sport cambiato" });
  const [m0, m1] = [Math.round(minutesOf(before, pace)), Math.round(minutesOf(after, pace))];
  if (m0 !== m1) out.push({ key: "minutes", from: hoursText(m0), to: hoursText(m1) });
  const [w0, w1] = [mainWork(before, pace), mainWork(after, pace)];
  if (w0 !== w1) out.push({ key: "work", from: w0 || "facile", to: w1 || "facile" });
  else if (m0 === m1 && !(same(before.structure, after.structure) && before.primary_target === after.primary_target)) out.push({ key: "blocks", to: "blocchi cambiati" });
  if (before.title.trim() !== after.title.trim()) out.push({ key: "title", from: before.title.trim(), to: after.title.trim() });
  if ((before.notes_for_athlete ?? "").trim() !== (after.notes_for_athlete ?? "").trim() || (before.objective ?? "").trim() !== (after.objective ?? "").trim()) out.push({ key: "text", to: "testo cambiato" });
  return out;
}
