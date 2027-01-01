// La proposta come la legge il coach (ADR 0094): una riga per settimana, con le sedute dentro e gli avvisi accanto a cio'
// di cui parlano. Vale per il piano intero e per «Solo i minuti» e «Solo la qualita'». Funzioni pure.
import type { WorkoutContent } from "@shared/workouts/structure.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import type { PlanWeek, RaceEvent } from "./planWeeks";
import { stayIds, type ProposalEdits } from "./proposalEdit";
import { isQuality } from "./qualityGuide";
import type { DiffDay, PlanNote, Proposal } from "./regeneration";
import type { WorkoutUpdate } from "./replanScope";
import { dayText, hoursText, mainWork, minutesOf } from "./sessionText";

export type OldSession = WorkoutContent & { id: string; slot: number; status: string; completed_at: string | null };
export type NewSession = WorkoutContent & { needs_review: string | null };

/** `keep` resta com'e'; `add` nuova; `replace` prende il posto di `old`; `remove` tolta; `out` nuova, lasciata fuori dal coach. */
export type ItemKind = "keep" | "add" | "replace" | "remove" | "out";
export interface PlanItem<T extends OldSession = OldSession> {
  /** «n12» dal posto nella risposta di Claude, «o…» dall'id della seduta in piano. */
  key: string;
  date: string;
  kind: ItemKind;
  old: T | null;
  neu: NewSession | null;
  /** Posto nella risposta di Claude, per i ritocchi. */
  index: number | null;
  /** Quella di Claude, messa da parte dal coach. */
  aside: NewSession | null;
  /** Il coach ha tenuto una seduta che la proposta toglieva. */
  stayed: boolean;
  issue: string | null;
  quality: boolean;
}
export interface PlanWeekView<T extends OldSession = OldSession> {
  start: string;
  week: PlanWeek;
  /** Minuti di oggi in piano; null: non c'erano sedute. */
  before: number | null;
  after: number;
  items: PlanItem<T>[];
  notes: string[];
}

/** La seduta come sara' applicando: null se non ci sara'. */
export const finalOf = <T extends OldSession>(i: PlanItem<T>): T | NewSession | null => (i.kind === "keep" ? i.old : i.kind === "remove" || i.kind === "out" ? null : i.neu);

/** Dentro la sua settimana un avviso non ripete quale settimana e'. */
export function noteText(text: string): string {
  const short = text.replace(/^Settimana del(?:l'| )[^:,(]+(?: \([^)]*\))?[:,] /, "");
  return short.charAt(0).toUpperCase() + short.slice(1);
}

interface ViewInput<T extends OldSession> {
  weeks: PlanWeek[];
  /** Sedute attive del periodo, com'e' adesso. */
  candidates: T[];
  notes: PlanNote[];
  races: RaceEvent[];
  pace?: PaceContext | null;
}

function build<T extends OldSession>(o: ViewInput<T>, items: PlanItem<T>[]): PlanWeekView<T>[] {
  const order = (i: PlanItem<T>) => (i.old?.slot ?? 0) + (i.kind === "keep" ? 0 : 0.5);
  for (const i of items) {
    const session = finalOf(i);
    const race = session && !i.old?.completed_at ? o.races.find((r) => r.date === i.date) : undefined;
    const found = i.kind === "keep" ? "" : i.neu?.needs_review;
    i.issue = found || (race ? `Quel giorno c'è «${race.name}».` : null);
    i.quality = !!session && isQuality(session);
  }
  return o.weeks.map((week) => {
    const inside = (date: string) => date >= week.from && date <= week.to;
    const mine = items.filter((i) => inside(i.date)).sort((a, b) => a.date.localeCompare(b.date) || order(a) - order(b));
    const was = o.candidates.filter((w) => inside(w.planned_date));
    const sum = (list: (WorkoutContent | null)[]) => Math.round(list.reduce((t, w) => t + (w ? minutesOf(w, o.pace) : 0), 0));
    return {
      start: week.weekStart, week, before: was.length ? sum(was) : null, after: sum(mine.map(finalOf)), items: mine,
      notes: o.notes.filter((n) => n.week === week.weekStart).map((n) => noteText(n.text))
    };
  });
}
const blank = { neu: null, old: null, index: null, aside: null, stayed: false, issue: null, quality: false };

/** Il piano intero: le differenze con le sedute di adesso, dopo i ritocchi. */
export function planView<T extends OldSession>(o: ViewInput<T> & { diff: DiffDay[]; proposal: Proposal; edits: ProposalEdits }): PlanWeekView<T>[] {
  const oldOf = (id: string) => o.candidates.find((w) => w.id === id)!;
  const items: PlanItem<T>[] = o.diff.flatMap((d) => d.items.map((i): PlanItem<T> => {
    if (i.kind === "add" || i.kind === "replace") {
      const index = o.proposal.index.get(i.neu)!;
      return { ...blank, key: `n${index}`, date: d.date, kind: i.kind, old: i.kind === "replace" ? oldOf(i.old.id) : null, neu: i.neu, index };
    }
    const aside = Object.entries(o.edits.sessions).find(([, e]) => e.out === i.old.id);
    return {
      ...blank, key: `o${i.old.id}`, date: d.date, kind: i.kind, old: oldOf(i.old.id), stayed: o.edits.stay.includes(i.old.id),
      ...(aside ? { index: Number(aside[0]), aside: o.proposal.written.get(Number(aside[0])) ?? null } : {})
    };
  }));
  for (const [at, e] of Object.entries(o.edits.sessions)) {
    const w = o.proposal.written.get(Number(at));
    // Senza una seduta al suo posto resta una riga, da cui si puo' rimettere.
    if (w && e.out !== undefined && !(e.out && o.candidates.some((c) => c.id === e.out))) items.push({ ...blank, key: `n${at}`, date: e.date ?? w.planned_date, kind: "out", index: Number(at), aside: w });
  }
  return build(o, items);
}

/** Le stesse sedute, cambiate sul posto: `skipped` sono quelle che il coach lascia com'erano. */
export function updatesView<T extends OldSession>(o: ViewInput<T> & { changes: WorkoutUpdate[]; skipped: string[] }): PlanWeekView<T>[] {
  return build(o, o.candidates.map((old): PlanItem<T> => {
    const neu = o.changes.find((c) => c.old.id === old.id)?.neu ?? null;
    const skipped = o.skipped.includes(old.id);
    return { ...blank, key: `o${old.id}`, date: old.planned_date, kind: neu && !skipped ? "replace" : "keep", old, neu: skipped ? null : neu, aside: skipped ? neu : null };
  }));
}

/** La riga di un indirizzo. Tenendo o rimettendo una seduta la riga cambia nome, ma resta la stessa. */
export function findItem<T extends OldSession>(weeks: PlanWeekView<T>[], key: string | null): PlanItem<T> | null {
  if (!key) return null;
  const all = weeks.flatMap((w) => w.items);
  return all.find((i) => i.key === key) ?? all.find((i) => (key[0] === "n" ? i.index === Number(key.slice(1)) : i.old?.id === key.slice(1))) ?? null;
}

/** L'ordine di lettura: prima la qualita' che cambia, poi il resto. */
export function readingOrder<T extends OldSession>(weeks: PlanWeekView<T>[]): { quality: PlanItem<T>[]; rest: PlanItem<T>[] } {
  const all = weeks.flatMap((w) => w.items);
  const first = (i: PlanItem<T>) => i.quality && i.kind !== "keep";
  return { quality: all.filter(first), rest: all.filter((i) => !first(i)) };
}

/** Che cosa c'era prima, solo se la differenza si nota: «era VO2max 5 × 4'», «era 30 min». */
export function wasText(old: WorkoutContent, neu: WorkoutContent, pace?: PaceContext | null): string {
  const flat = (s: string) => s.trim().toLowerCase();
  if (old.discipline !== neu.discipline || flat(old.title) !== flat(neu.title)) return `era ${old.title || "senza nome"}`;
  const [a, b] = [minutesOf(old, pace), minutesOf(neu, pace)];
  if (Math.abs(a - b) >= 5) return `era ${hoursText(a)}`;
  const [x, y] = [mainWork(old, pace), mainWork(neu, pace)];
  return x === y ? "" : `era ${x || "facile"}`;
}

/** Le sedute di qualita' di una settimana, a parole: «mar VO2max 3 × 4'». */
export const qualityWords = (w: PlanWeekView): { day: string; title: string; key: string }[] =>
  w.items.filter((i) => i.quality).map((i) => ({ day: dayText(i.date).split(" ")[0], title: finalOf(i)!.title, key: i.key }));

/** Da guardare prima di applicare, in ordine: le sedute con un avviso e le settimane («w2026-10-19»). */
export function toCheck(weeks: PlanWeekView[]): string[] {
  return weeks.flatMap((w) => [...(w.notes.length ? [`w${w.start}`] : []), ...w.items.filter((i) => i.issue).map((i) => i.key)]);
}

export interface PlanCounts {
  /** Sedute nel periodo dopo aver applicato. */
  total: number;
  added: number;
  changed: number;
  removed: number;
  kept: number;
  /** Nuove o cambiate con qualcosa da verificare: restano in bozza e non partono. */
  held: number;
}
export function planCounts(weeks: PlanWeekView[]): PlanCounts {
  const all = weeks.flatMap((w) => w.items);
  const n = (k: ItemKind) => all.filter((i) => i.kind === k).length;
  return {
    total: all.filter(finalOf).length, added: n("add"), changed: n("replace"), removed: n("remove"), kept: n("keep"),
    held: all.filter((i) => i.kind !== "keep" && i.neu?.needs_review).length
  };
}

/** Sedute di prima ancora sul calendario dell'atleta che restano li': quella nuova e' da verificare e non parte. */
export const leftBehind = <T extends OldSession>(weeks: PlanWeekView<T>[], onCalendar: (id: string) => boolean): T[] =>
  weeks.flatMap((w) => w.items).flatMap((i) => (i.kind === "replace" && i.neu?.needs_review && i.old && onCalendar(i.old.id) ? [i.old] : []));

/** Fase salvata nel piano, quando la nuova e' diversa: «era carico 3». */
export function wasPhase(before: string | undefined, now: string): string {
  if (!before || before === now) return "";
  const flat = (s: string) => s.replace(/ di \d+$/, "");
  return flat(before) === flat(now) ? "" : `era ${flat(before)}`;
}

/** Le sedute che «Tieni quella di ora» lascia in piano contano insieme a quelle scelte prima. */
export const keptWith = (kept: string[], edits: ProposalEdits): Set<string> => new Set([...kept, ...stayIds(edits)]);
