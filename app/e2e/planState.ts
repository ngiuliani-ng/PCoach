// Un piano da rifare (ADR 0094): la stagione finta del lunedì 12 ottobre, quattro discipline, e la risposta di Claude per
// le quattro settimane dal 19 ottobre al 15 novembre, con una gara B e l'inizio dello scarico prima della gara A.
import type { MockState } from "./mockBackend";
import { seasonState } from "./seasonState";

type Row = Record<string, unknown>;
export const PLAN_FROM = "2026-10-19";
const DAYS = ["lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato", "domenica"];
const add = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const s = (minutes: number, zone: number, role = "steady") => ({ kind: "step", role, duration_sec: minutes * 60, zone: `Z${zone}` });
const reps = (count: number, work: number, zone: number, rest: number) => ({ kind: "repeat", count, steps: [s(work, zone, "work"), s(rest, 1, "recovery")] });

/** Le sedute di una settimana, scritte come le scrive Claude. */
function week(monday: string, k: number, race = false): Row[] {
  const m = (minutes: number) => Math.max(20, Math.round((minutes * k) / 5) * 5);
  const on = (day: number, over: Row) => ({ date: add(monday, day), day: DAYS[day], objective: "", notes: "", ...over });
  return [
    on(0, { discipline: "swimming", title: "Nuoto continuo", steps: [s(m(45), 2)] }),
    on(1, { discipline: "cycling", title: `VO2max ${race ? 3 : 5} × 4'`, objective: "Alza il tetto aerobico prima della gara.", notes: "Le prime due devono sembrare facili.", steps: [s(20, 2, "warmup"), reps(race ? 3 : 5, 4, 5, 4), s(10, 1, "cooldown")] }),
    on(1, { discipline: "strength", title: "Forza: gambe e core", duration_min: 45, steps: [] }),
    on(2, { discipline: "running", title: `Soglia ${race ? 2 : 3} × 10'`, notes: "Passo costante, senza forzare la fine.", steps: [s(15, 2, "warmup"), reps(race ? 2 : 3, 10, 4, 3), s(10, 1, "cooldown")] }),
    on(3, { discipline: "running", title: "Corsa facile", steps: [s(m(50), 2)] }),
    on(5, { discipline: "cycling", title: "Fondo in bici", steps: [s(m(150), 2)] }),
    ...(race ? [] : [on(6, { discipline: "running", title: "Lungo collinare", steps: [s(m(110), 2)] })])
  ];
}

export function planState(): MockState {
  const state = seasonState();
  const data = state.tables.athletes[0].data as { disciplines: Row[]; physiological_thresholds: { swimming: Row } };
  data.disciplines.push({ sport: "swimming", level: "intermedio", years_practice: 3 }, { sport: "strength", level: "intermedio", years_practice: 3 });
  data.physiological_thresholds.swimming = { thresholds_log: [{ date: "2026-09-01", source: "manual", css_pace_per_100m: "1:45" }] };
  state.icuSportSettings.push({ id: 13, types: ["Swim"], ftp: null, lthr: null, max_hr: 190, threshold_pace: 100 / 105, power_zones: null, hr_zones: null, pace_zones: [77.5, 87.7, 94.3, 100, 103.4, 111.5, 999] });
  state.claudeResponse = {
    plan_name: "Verso la Maratona dei Colli",
    weeks: [0, 7, 14, 21].map((n) => ({ week_start: add(PLAN_FROM, n), label: "", is_deload: n === 14 })),
    workouts: [...week(PLAN_FROM, 0.8, true), ...week(add(PLAN_FROM, 7), 1.1), ...week(add(PLAN_FROM, 14), 0.7), ...week(add(PLAN_FROM, 21), 1.05)]
  };
  return state;
}
