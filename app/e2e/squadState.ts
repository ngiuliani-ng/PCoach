// Dieci atleti finti per la pagina «Squadra» (ADR 0091): oggi è sabato 10 ottobre 2026, la settimana conclusa è 28 settembre–4 ottobre.
import { ATHLETE_ID, createState, type MockState } from "./mockBackend";
import { NEXT_UI_KEY } from "../src/composables/useNextUi";
import type { Page } from "@playwright/test";

type Row = Record<string, unknown>;

/** Accende la nuova interfaccia prima di aprire l'app. */
export async function withNextUi(page: Page) {
  await page.addInitScript((key) => localStorage.setItem(key, "1"), NEXT_UI_KEY);
}

const NAMES: [string, string][] = [
  ["Giulia", "Ferri"], ["Davide", "Conti"], ["Luca", "De Santis"], ["Alessandra", "Martinelli Fontanarosa"], ["Tommaso", "Greco"],
  ["Marco", "Testa"], ["Sara", "Montanari"], ["Paolo", "Rizzi"], ["Elena", "Prandi"], ["Chiara", "Bellini"]
];
export const athleteId = (n: number) => (n ? `ATL${String(n + 1).padStart(5, "0")}` : ATHLETE_ID);
const DAYS = ["2026-09-28", "2026-09-29", "2026-09-30", "2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04"];

export function squadState(): MockState {
  const s = createState();
  const [base] = s.tables.athletes;
  const [workout] = s.tables.workouts;
  const [plan] = s.tables.training_plans;
  const [review] = s.tables.weekly_reviews;
  let id = 900;
  const uid = () => `00000000-0000-4000-9000-${String(id++).padStart(12, "0")}`;
  const forms = [7, 4, 8, 8, 3, 8, 0, 0, 2, 3];
  s.tables.athletes = NAMES.map(([nome, cognome], i) => {
    const data = structuredClone(base.data) as { meta: Row; identity: Row; training_status: Row; goals: Row };
    Object.assign(data.identity, { nome, cognome });
    data.meta.athlete_id = athleteId(i);
    data.training_status.load_metrics_log = [{ date: i === 6 ? "2026-10-02" : "2026-10-10", ctl: 40, atl: 40 - forms[i], tsb: forms[i] }];
    return { id: athleteId(i), data, updated_at: "2026-10-01T10:00:00Z" };
  });
  const goals = (i: number) => (s.tables.athletes[i].data as { goals: { target_events: Row[] } }).goals;
  goals(0).target_events = [{ date: "2026-11-13", name: "Mezza dei Colli", priority: "A", discipline: "running" }];
  goals(5).target_events = [{ date: "2026-11-27", name: "Maratona", priority: "A", discipline: "running" }];
  goals(9).target_events = [{ date: "2026-10-18", name: "Dieci km", priority: "B", discipline: "running" }, { date: "2026-12-11", name: "Mezza", priority: "A", discipline: "running" }];
  s.tables.training_plans = NAMES.map((_, i) => ({ ...plan, id: `plan-${i}`, athlete_id: athleteId(i), weeks_meta: [], end_date: i === 8 ? "2026-10-16" : "2026-11-29" })).filter((_, i) => i !== 7);
  s.tables.workouts = [];
  s.tables.workout_sync = [];
  const put = (i: number, over: Row, sync: Row | null = {}) => {
    const w = { ...workout, id: uid(), athlete_id: athleteId(i), plan_id: `plan-${i}`, ...over } as Row;
    s.tables.workouts.push(w);
    if (sync) s.tables.workout_sync.push({ workout_id: w.id, provider: "intervals_icu", remote_event_id: id, external_id: `pcoach:${w.id}`, synced_revision: 1, synced_date: w.planned_date, remote_updated: "t1", state: "synced", pending_delete: false, create_uncertain: false, last_error: null, last_warning: null, ...sync });
    return w;
  };
  // Settimana conclusa: svolte, in parte, senza attività.
  const past: [number, number, number][] = [[2, 0, 3], [5, 0, 0], [3, 0, 0], [6, 0, 1], [2, 0, 1], [4, 2, 1], [4, 0, 0], [0, 0, 0], [3, 0, 0], [6, 0, 0]];
  past.forEach(([done, partial, missing], i) => {
    for (let k = 0; k < done + partial + missing; k++) {
      const performed = k < done + partial;
      put(i, { planned_date: DAYS[k], title: "Corsa", completed_at: performed ? `${DAYS[k]}T18:00:00Z` : null, completion_source: performed ? "intervals" : null, completion_outcome: performed ? (k < done ? "completed" : "partial") : null });
    }
  });
  const check = (i: number, over: Row = {}) => ({ athlete_id: athleteId(i), checked_at: "2026-10-10T08:20:00Z", key_status: "valid", zone_problems: [], threshold_problems: [], ...over });
  s.tables.athlete_checks = NAMES.map((_, i) => check(i));
  // Davide: chiave non valida, con una seduta di domani che non parte.
  s.tables.athlete_checks[1] = check(1, { key_status: "invalid" });
  put(1, { planned_date: "2026-10-11", title: "Fondo" }, null);
  // Luca: un invio fallito oggi e una seduta da verificare.
  put(2, { planned_date: "2026-10-10", title: "Ripetute" }, { state: "error", remote_event_id: null, synced_revision: 0, last_error: "503" });
  put(2, { planned_date: "2026-10-14", title: "Lungo", needs_review: "Durata oltre il massimo del giorno: 90 min su 60." });
  // Alessandra: soglia diversa, due sedute da verificare e una bozza.
  s.tables.athlete_checks[3] = check(3, { threshold_problems: ["Corsa, passo di soglia: 4:46/km in PCoach, 4:35/km su Intervals.icu"] });
  put(3, { planned_date: "2026-10-11", title: "Soglia" }, null);
  put(3, { planned_date: "2026-10-13", title: "VO2max", needs_review: "Zone cambiate." });
  put(3, { planned_date: "2026-10-15", title: "Tempo", needs_review: "Zone cambiate." });
  put(3, { planned_date: "2026-10-16", title: "Facile", status: "draft" }, null);
  // Tommaso: tre bozze dalla settimana prossima e tre sedute da verificare, senza altro.
  for (const d of ["2026-10-13", "2026-10-15", "2026-10-17"]) put(4, { planned_date: d, title: "Corsa", needs_review: "Giorno non disponibile." });
  // Feedback da approvare: Giulia, Marco, Sara; Sara ha anche delle bozze.
  s.tables.weekly_reviews = [0, 5, 6].map((i) => ({ ...review, id: `rev-${i}`, athlete_id: athleteId(i), period_start: "2026-09-28", period_end: "2026-10-04" }));
  for (const d of ["2026-10-12", "2026-10-13"]) put(6, { planned_date: d, title: "Corsa", status: "draft" }, null);
  return s;
}
