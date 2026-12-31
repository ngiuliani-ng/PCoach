// Le modifiche ai blocchi di una seduta (ADR 0092): zona, durata, ordine. Cambiano la struttura ricevuta, che e' la
// bozza dell'editor. Una chiave dice quale blocco: «2», oppure «2.0» per una parte di una ripetuta. Funzioni pure.
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { stepSeconds, sweetSpotTarget, type Discipline, type StepRole, type WorkoutBlock, type WorkoutRepeat, type WorkoutStep, type WorkoutStructure, type ZoneTarget } from "@shared/workouts/structure.ts";

export type Unit = "min" | "s" | "km" | "m";
export const UNITS: Unit[] = ["min", "s", "km", "m"];
const isTime = (u: Unit) => u === "min" || u === "s";
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
export const isRepeat = (b: WorkoutBlock | undefined): b is WorkoutRepeat => b?.kind === "repeat";

// ---------- Quale blocco ----------
export function blockKeys(s: WorkoutStructure): string[] {
  return s.steps.flatMap((b, i) => (isRepeat(b) ? b.steps.map((_, j) => `${i}.${j}`) : [`${i}`]));
}
export function stepAt(s: WorkoutStructure, key: string): { i: number; j: number | null; block: WorkoutBlock; step: WorkoutStep } | null {
  if (!key) return null;
  const [i, j] = key.split(".").map(Number);
  const block = s.steps[i];
  if (!block) return null;
  if (!isRepeat(block)) return { i, j: null, block, step: block };
  return block.steps[j] ? { i, j, block, step: block.steps[j] } : null;
}
/** Il blocco da aprire per primo: la parte di lavoro della prima ripetuta, o il primo blocco. */
export function firstKey(s: WorkoutStructure): string {
  const i = s.steps.findIndex((b) => isRepeat(b) && b.steps.length > 0);
  return i >= 0 ? `${i}.0` : s.steps.length ? keyOf(s, 0) : "";
}
const keyOf = (s: WorkoutStructure, i: number, j: number | null = 0) => (isRepeat(s.steps[i]) ? `${i}.${j ?? 0}` : `${i}`);

// ---------- Zona ----------
/** Una zona sola; con un intervallo aperto, la zona toccata lo allarga o lo stringe dal lato piu' vicino. */
export function withZone(t: ZoneTarget | null, zone: number): ZoneTarget {
  if (!t || t.sweet_spot || !t.zone_to || t.zone_to === t.zone) return { zone };
  let [from, to] = [t.zone, t.zone_to];
  if (zone < from) from = zone;
  else if (zone > to) to = zone;
  else if (zone - from < to - zone) from = zone;
  else to = zone;
  return from === to ? { zone: from } : { zone: from, zone_to: to };
}
export function withRange(t: ZoneTarget | null, on: boolean, max: number): ZoneTarget {
  const zone = t?.sweet_spot ? 3 : t?.zone ?? 2;
  if (!on) return { zone };
  const from = Math.min(zone, max - 1);
  return { zone: from, zone_to: from + 1 };
}
export const withSweetSpot = (on: boolean): ZoneTarget => (on ? sweetSpotTarget() : { zone: 3 });

// ---------- Durata ----------
export function unitOf(step: WorkoutStep): Unit {
  if (step.duration.type === "time") return step.duration.seconds % 60 === 0 ? "min" : "s";
  return step.duration.meters >= 1000 && step.duration.meters % 100 === 0 ? "km" : "m";
}
/** L'unita' scelta dal coach, finche' il blocco misura la stessa grandezza. */
export const shownUnit = (step: WorkoutStep, chosen: Unit | undefined): Unit =>
  chosen && isTime(chosen) === (step.duration.type === "time") ? chosen : unitOf(step);
export function valueIn(step: WorkoutStep, unit: Unit): number {
  const d = step.duration;
  const raw = d.type === "time" ? (unit === "min" ? d.seconds / 60 : d.seconds) : unit === "km" ? d.meters / 1000 : d.meters;
  return +raw.toFixed(2);
}
/** Il numero scritto a mano: «4,5», «1:30» (minuti e secondi), «1.200» metri. NaN se non e' un numero. */
export function parseValue(raw: string, unit: Unit): number {
  const text = raw.trim();
  const clock = /^(\d+):([0-5]?\d)$/.exec(text);
  if (clock && isTime(unit)) return (Number(clock[1]) * 60 + Number(clock[2])) / (unit === "min" ? 60 : 1);
  if (unit === "m" && /^\d{1,3}(\.\d{3})+$/.test(text)) return Number(text.replaceAll(".", ""));
  return /^\d*[.,]?\d*$/.test(text) && /\d/.test(text) ? Number(text.replace(",", ".")) : NaN;
}
export function setValue(step: WorkoutStep, value: number, unit: Unit): void {
  const v = Number.isFinite(value) && value > 0 ? value : 0;
  step.duration = isTime(unit)
    ? { type: "time", seconds: Math.round(unit === "min" ? v * 60 : v) }
    : { type: "distance", meters: Math.round(unit === "km" ? v * 1000 : v) };
}
/** Da minuti a chilometri (e ritorno) la durata resta circa la stessa, con il passo della sua zona. */
export function changeUnit(step: WorkoutStep, unit: Unit, discipline: Discipline, pace?: PaceContext | null): void {
  if (isTime(unit) === (step.duration.type === "time")) return;
  if (isTime(unit)) {
    const minutes = stepSeconds(step, discipline, pace) / 60;
    setValue(step, minutes >= 5 ? Math.round(minutes) : Math.max(0.5, Math.round(minutes * 2) / 2), "min");
    return;
  }
  const seconds = step.duration.type === "time" ? step.duration.seconds : 0;
  const perKm = stepSeconds({ ...step, duration: { type: "distance", meters: 1000 } }, discipline, pace);
  const meters = perKm > 0 ? (seconds / perKm) * 1000 : 1000;
  setValue(step, Math.max(25, meters >= 1000 ? Math.round(meters / 500) * 500 : Math.round(meters / 25) * 25), "m");
}
/** Uno scatto di − o +: piu' largo quando il blocco e' lungo. Mai sotto uno scatto. */
export function bumpValue(step: WorkoutStep, direction: 1 | -1, unit: Unit): void {
  const now = valueIn(step, unit);
  const v = direction < 0 ? now - 0.001 : now;
  const by = unit === "min" ? (v >= 20 ? 5 : 1) : unit === "s" ? (v >= 60 ? 15 : 5) : unit === "km" ? 0.5 : v >= 400 ? 100 : v >= 100 ? 50 : 25;
  const next = direction < 0 ? Math.ceil(now / by - 1e-9) * by - by : Math.floor(now / by + 1e-9) * by + by;
  setValue(step, Math.max(by, next), unit);
}
/** «4'», «90"», «1,5 km», «400 m»: sta sotto un blocco stretto. */
export function shortLength(step: WorkoutStep): string {
  const d = step.duration;
  if (d.type === "distance") return d.meters >= 1000 ? `${(d.meters / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1 })} km` : `${d.meters} m`;
  if (d.seconds < 60 || (d.seconds < 120 && d.seconds % 60)) return `${d.seconds}"`;
  const [m, s] = [Math.floor(d.seconds / 60), d.seconds % 60];
  return s ? `${m}'${String(s).padStart(2, "0")}"` : `${m}'`;
}

// ---------- Nome che segue la serie ----------
export interface SeriesInTitle { count: number; length: string }
/** La serie come la cita un nome: «5 × 4'», «6 × 1 km». null se ora non e' valida. */
export function seriesOf(b: WorkoutBlock | undefined): SeriesInTitle | null {
  if (!isRepeat(b) || !b.steps.length || !(b.count > 0)) return null;
  const d = b.steps[0].duration;
  return (d.type === "time" ? d.seconds : d.meters) > 0 ? { count: b.count, length: shortLength(b.steps[0]) } : null;
}
const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Il nome cambia solo se cita proprio quella serie; altrimenti resta com'e' scritto. */
export function followTitle(title: string, before: SeriesInTitle | null, after: SeriesInTitle | null): string {
  if (!before || !after) return title;
  const length = escape(before.length).replace(/'/g, "['’′]").replace(/ /g, "\\s*");
  const whole = new RegExp(`(^|\\D)${before.count}(\\s*[×x]\\s*)${length}(?![\\d'’′"])`);
  return title.replace(whole, (_, lead: string, times: string) => `${lead}${after.count}${times}${after.length}`);
}

// ---------- Aggiungere, spostare, togliere: restituiscono la chiave del blocco da mostrare ----------
const step = (role: StepRole, zone: number, minutes: number): WorkoutStep => ({ kind: "step", role, duration: { type: "time", seconds: minutes * 60 }, target: { zone } });

/** Dopo il blocco scelto; il defaticamento resta in fondo. */
export function addBlock(s: WorkoutStructure, kind: "step" | "repeat", key: string): string {
  const at = key ? Number(key.split(".")[0]) : s.steps.length - 1;
  const chosen = s.steps[at];
  const last = at === s.steps.length - 1 && !!chosen && !isRepeat(chosen) && chosen.role === "cooldown";
  const i = last ? at : at + 1;
  s.steps.splice(i, 0, kind === "repeat" ? { kind: "repeat", count: 4, label: "Serie principale", steps: [step("work", 4, 3), step("recovery", 1, 2)] } : step("steady", 2, 10));
  return keyOf(s, i);
}
export function duplicateBlock(s: WorkoutStructure, key: string): string {
  const at = stepAt(s, key);
  if (!at) return key;
  s.steps.splice(at.i + 1, 0, clone(at.block));
  return keyOf(s, at.i + 1, at.j);
}
export function moveBlock(s: WorkoutStructure, key: string, direction: 1 | -1): string {
  const at = stepAt(s, key);
  const to = at ? at.i + direction : -1;
  if (!at || to < 0 || to >= s.steps.length) return key;
  const [b] = s.steps.splice(at.i, 1);
  s.steps.splice(to, 0, b);
  return keyOf(s, to, at.j);
}
export function removeBlock(s: WorkoutStructure, key: string): string {
  const at = stepAt(s, key);
  if (!at) return key;
  s.steps.splice(at.i, 1);
  return s.steps.length ? keyOf(s, Math.min(at.i, s.steps.length - 1)) : "";
}
export function addPart(s: WorkoutStructure, key: string): string {
  const at = stepAt(s, key);
  if (!at || !isRepeat(at.block)) return key;
  at.block.steps.push(step("recovery", 1, 2));
  return `${at.i}.${at.block.steps.length - 1}`;
}
export function movePart(s: WorkoutStructure, key: string, direction: 1 | -1): string {
  const at = stepAt(s, key);
  if (!at || at.j === null || !isRepeat(at.block)) return key;
  const to = at.j + direction;
  if (to < 0 || to >= at.block.steps.length) return key;
  const [p] = at.block.steps.splice(at.j, 1);
  at.block.steps.splice(to, 0, p);
  return `${at.i}.${to}`;
}
/** L'ultima parte non si toglie: si toglie la ripetuta. */
export function removePart(s: WorkoutStructure, key: string): string {
  const at = stepAt(s, key);
  if (!at || at.j === null || !isRepeat(at.block) || at.block.steps.length < 2) return key;
  at.block.steps.splice(at.j, 1);
  return `${at.i}.${Math.min(at.j, at.block.steps.length - 1)}`;
}
