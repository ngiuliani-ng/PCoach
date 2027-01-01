// «Il tuo carico» in parole (ADR 0104): il livello, e perche', preso dal piano. Mai sigle, voti o consigli. Funzioni pure.
import type { LoadLevel } from "@shared/access/ownLoad.ts";
import type { OwnPhase, OwnView } from "@shared/access/ownView.ts";
import { addDaysISO, daysBetween, weekStartISO } from "@shared/workouts/calendar.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { longDay } from "./ownSession";
import { minutesOf } from "./sessionText";

export const LOAD_WORDS: Record<LoadLevel, string> = { more: "più del solito", usual: "come al solito", less: "meno del solito" };
/** Entro questi giorni una gara principale si sente gia' nel carico. */
const RACE_NEAR_DAYS = 14;
/** Le ore spiegano il livello solo se differiscono davvero. */
const MARGIN = 0.1;

/** «È una settimana di carico, è previsto. La prossima si recupera.»; vuoto se il piano non dice niente. */
export function loadWhy(view: Pick<OwnView, "today" | "weeks" | "races" | "sessions">, level: LoadLevel, pace: PaceContext | null): string {
  const { today } = view, now = weekStartISO(today), next = addDaysISO(now, 7);
  // La fase si dice solo di settimane che l'atleta ha gia' ricevuto.
  const phaseOf = (week: string): OwnPhase | null => (view.sessions.some((s) => weekStartISO(s.planned_date) === week) ? view.weeks.find((w) => w.week === week)?.phase ?? null : null);
  const inWeek = (date: string, week = now) => weekStartISO(date) === week;
  const one = (r: { priority: string } | undefined) => (r?.priority === "A" ? "la gara" : "una gara");
  const phase = phaseOf(now), after = phaseOf(next);
  const race = view.races.find((r) => r.date >= today && r.priority !== "C" && (inWeek(r.date) || (r.priority === "A" && daysBetween(today, r.date) <= RACE_NEAR_DAYS)));
  const here = race && inWeek(race.date) ? `${race.date === today ? "Oggi" : longDay(race.date, false).replace(/ \d+$/, "").replace(/^./, (c) => c.toUpperCase())} c'è ${one(race)}` : "";
  const why = phase === "load" ? "È una settimana di carico" : here || (phase === "easy" ? "È una settimana di recupero" : race ? "La gara è vicina" : "");
  if (!why) return "";
  if (phase === "load" && level !== "less") {
    const then = after === "easy" ? " La prossima si recupera." : after === "race" ? ` La prossima c'è ${one(view.races.find((r) => r.priority !== "C" && inWeek(r.date, next)))}.` : "";
    return `${why}${level === "more" ? ", è previsto." : "."}${then}`;
  }
  if (level === "less" && (race || phase === "easy")) return race ? `${here || "La gara è vicina"}: è previsto.` : `${why}, è previsto.`;
  if (level === "usual") return `${why}.`;
  // Il livello non torna con la fase: solo il fatto, se le ore lo dicono davvero.
  const week = view.sessions.filter((s) => s.planned_date >= addDaysISO(today, -7) && s.planned_date < today);
  const planned = week.reduce((n, s) => n + minutesOf(s, pace), 0), done = week.reduce((n, s) => n + (s.done?.minutes ?? 0), 0);
  if (level === "more" && done > planned * (1 + MARGIN)) return "Hai fatto più di quanto previsto.";
  if (level === "less" && done < planned * (1 - MARGIN)) return "Dall'orologio è arrivato meno di quanto previsto.";
  return `${why}.`;
}
