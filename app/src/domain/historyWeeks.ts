// Lo Storico (ADR 0093): tutte le sedute, anche annullate e sostituite, una riga per settimana. Tre filtri: sport, esito
// e piano. Con un filtro si vedono le sedute, senza si vedono le settimane. Funzioni pure.
import { weekStartISO } from "@shared/workouts/calendar.ts";
import type { SessionGroup, SessionNow } from "./weekResult";

export interface HistoryItem {
  id: string;
  date: string;
  week: string;
  discipline: string;
  plan: string | null;
  status: string;
  needsReview: boolean;
  /** Dov'e' rispetto al calendario dell'atleta: "synced", "outdated", "error", "none"... */
  sync: string;
  /** Null per una seduta annullata o sostituita. */
  now: Pick<SessionNow, "group" | "word"> | null;
}

export interface HistoryFilter { key: string; label: string; test: (i: HistoryItem) => boolean }

const group = (...g: SessionGroup[]) => (i: HistoryItem) => !!i.now && g.includes(i.now.group);
/** Esiti, nell'ordine in cui si cercano. I primi quattro ci sono sempre, gli altri solo se hanno sedute. */
export const OUTCOME_FILTERS: (HistoryFilter & { always?: boolean })[] = [
  { key: "svolte", label: "Svolte", always: true, test: group("done") },
  { key: "in-parte", label: "In parte", always: true, test: group("partial") },
  { key: "senza-attivita", label: "Senza attività", always: true, test: group("missing") },
  { key: "chiuse", label: "Annullate o sostituite", always: true, test: (i) => !i.now },
  { key: "diverse", label: "Diverse dal previsto", test: (i) => i.now?.group === "done" && / previsto$/.test(i.now.word) },
  { key: "senza-dati", label: "Senza dati", test: group("nodata") },
  { key: "assente", label: "Assente", test: group("away") },
  { key: "mai-inviate", label: "Mai inviate", test: (i) => i.now?.group === "unsent" && i.status === "approved" },
  { key: "in-programma", label: "In programma", test: group("pending") },
  { key: "bozze", label: "Bozze", test: (i) => i.status === "draft" },
  { key: "da-verificare", label: "Da verificare", test: (i) => !!i.now && i.needsReview },
  { key: "da-aggiornare", label: "Da aggiornare su Intervals.icu", test: (i) => i.sync === "outdated" },
  { key: "non-partite", label: "Invii non riusciti", test: (i) => i.sync === "error" },
  { key: "approvate", label: "Approvate", test: (i) => i.status === "approved" },
  { key: "su-intervals", label: "Su Intervals.icu", test: (i) => i.sync === "synced" }
];

export interface HistoryChoice { sport: string | null; outcome: string | null; plan: string | null }

export function filterHistory(items: HistoryItem[], c: HistoryChoice): HistoryItem[] {
  const f = OUTCOME_FILTERS.find((x) => x.key === c.outcome);
  return items.filter((i) => (!c.sport || i.discipline === c.sport) && (!c.plan || i.plan === c.plan) && (!f || f.test(i)));
}

/** Le voci da mostrare nel filtro degli esiti, con quante sedute hanno con gli altri due filtri. */
export function outcomeOptions(items: HistoryItem[], c: HistoryChoice): { key: string; label: string; count: number }[] {
  const base = filterHistory(items, { ...c, outcome: null });
  return OUTCOME_FILTERS.map((f) => ({ key: f.key, label: f.label, count: base.filter(f.test).length, always: f.always }))
    .filter((f) => f.always || f.count || f.key === c.outcome).map(({ key, label, count }) => ({ key, label, count }));
}

/** Settimane dalla piu' recente, con le loro sedute in ordine di giorno. */
export function byWeek<T extends { date: string }>(items: T[]): { week: string; items: T[] }[] {
  const map = new Map<string, T[]>();
  for (const i of [...items].sort((a, b) => a.date.localeCompare(b.date))) {
    const w = weekStartISO(i.date);
    map.set(w, [...(map.get(w) ?? []), i]);
  }
  return [...map].map(([week, list]) => ({ week, items: list })).sort((a, b) => b.week.localeCompare(a.week));
}
