// Quale piano descrive una settimana (ADR 0073). Modulo puro condiviso tra app ed Edge Function: ancora del
// ciclo e feedback usano la stessa regola. Dopo «Prosegui» il piano attivo e' quello futuro e la settimana in
// corso sta in uno chiuso; dopo «Ripianifica» la stessa settimana puo' stare in piu' piani.
import { addDaysISO } from "./calendar.ts";

/** Minuti decisi per una disciplina in una settimana (ADR 0077). */
export interface StoredMinutes {
  total: number;
  long: number | null;
  /** Tipo di settimana per i minuti: "carico", "scarico", "rientro", "iniziata", "ridotta"... */
  kind: string;
  /** Settimana di carico con una gara C: i minuti senza togliere il lungo. Settimana ridotta: quelli di prima, con il loro tipo. */
  full?: { total: number; long: number | null; kind?: string };
  /** Quota tolta per i giorni assenti (0-1), gia' calata da `total` (ADR 0097). */
  lost?: number;
  /** Rientro dopo una pausa: il carico a cui sta tornando. Ripianificando si riparte da questo. */
  level?: { total: number; long: number | null };
}

/** Settimana di un piano salvato (training_plans.weeks_meta). */
export interface StoredWeekMeta {
  week_start: string;
  label: string;
  is_deload: boolean;
  /** Settimana del ciclo di carico e scarico, da 1; assente senza uno schema riconoscibile. */
  cycle_week?: number;
  /** Fase con cui la settimana e' stata generata ("carico 2 di 3", "tapering", "gara"...); assente prima della 1.26.0. */
  phase?: string;
  /** Data della gara che cade nella settimana (la piu' importante), anche se non cambia la fase. */
  race_date?: string;
  /** Minuti decisi dal coach per disciplina (chiave: running, cycling...); assenti se li ha decisi Claude. */
  minutes?: Record<string, StoredMinutes>;
  /** Ridotta dal coach dal feedback (ADR 0083): non conta come carico per i piani dopo. */
  reduced?: { on: string; kept_quality: boolean };
  /** Dopo una pausa il coach ha fatto proseguire il ciclo: non si ripropone di ripartire (ADR 0097). */
  went_on?: boolean;
  /** Settimana tipo scelta: la prima o la seconda della scheda; assente con una sola (ADR 0110). */
  usual_week?: 1 | 2;
}

export interface PlanWithWeeks {
  status: string;
  start_date: string;
  end_date: string | null;
  created_at: string;
  weeks_meta: StoredWeekMeta[] | null;
}

/**
 * La settimana (lunedi' `weekStart`) secondo i piani dell'atleta: fra quelli non archiviati che la contengono
 * vale l'ultimo creato. Non l'ultimo iniziato: un piano futuro chiuso da una ripianificazione finisce, nel
 * database, nel suo primo giorno, e continuerebbe a contenere una settimana che non gli appartiene piu'.
 */
export function weekPlanOf<P extends PlanWithWeeks>(plans: P[], weekStart: string): { plan: P; meta: StoredWeekMeta } | null {
  const weekEnd = addDaysISO(weekStart, 6);
  let best: { plan: P; meta: StoredWeekMeta } | null = null;
  for (const p of plans) {
    if (p.status === "archived" || p.start_date > weekEnd || (p.end_date !== null && p.end_date < weekStart)) continue;
    const meta = p.weeks_meta?.find((m) => m.week_start === weekStart);
    if (meta && (!best || p.created_at >= best.plan.created_at)) best = { plan: p, meta };
  }
  return best;
}

/** Solo la voce della settimana, senza il piano. */
export function weekMetaOf(plans: PlanWithWeeks[], weekStart: string): StoredWeekMeta | null {
  return weekPlanOf(plans, weekStart)?.meta ?? null;
}

/** Tutte le settimane note dei piani, in ordine di data, ognuna una volta sola con la regola di `weekMetaOf`. */
export function knownWeeks(plans: PlanWithWeeks[]): StoredWeekMeta[] {
  const starts = new Set(plans.flatMap((p) => (p.weeks_meta ?? []).map((m) => m.week_start)));
  return [...starts].sort().map((s) => weekMetaOf(plans, s)).filter((m) => m !== null);
}
