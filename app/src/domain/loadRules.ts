// Regole di «Minuti e carico» (ADR 0078): scelte del coach valide per tutti gli atleti, in
// app_settings.load_rules. Crescita e scarico stanno invece nella scheda di ogni atleta.

export interface LoadRules {
  /** Calo della settimana di tapering rispetto all'ultima di carico, se la gara non ne indica uno (in %). */
  taper_pct: number;
  /** Calo della settimana di una gara A, gara esclusa (in %). */
  race_pct: number;
  /** Calo di una settimana ridotta: dopo una gara A e all'inizio di un rientro (in %). */
  light_pct: number;
  /** Crescita massima da una settimana all'altra nel rientro (in %). */
  comeback_growth_pct: number;
  /** Riscaldamento minimo di una seduta di qualita', prima di allunghi e ripetute. */
  warmup_min_running: number;
  warmup_min_cycling: number;
  /** Riscaldamento massimo di una seduta di qualita' quando PCoach aggiunge minuti. */
  warmup_max_running: number;
  warmup_max_cycling: number;
}

export const DEFAULT_LOAD_RULES: LoadRules = { taper_pct: 45, race_pct: 55, light_pct: 25, comeback_growth_pct: 10, warmup_min_running: 15, warmup_min_cycling: 30, warmup_max_running: 30, warmup_max_cycling: 40 };

const RANGES: Record<keyof LoadRules, [number, number]> = {
  taper_pct: [0, 80], race_pct: [0, 90], light_pct: [5, 60], comeback_growth_pct: [1, 30], warmup_min_running: [5, 60], warmup_min_cycling: [5, 90], warmup_max_running: [10, 60], warmup_max_cycling: [10, 90]
};
export const LOAD_RULE_KEYS = Object.keys(DEFAULT_LOAD_RULES) as (keyof LoadRules)[];

/** Errori per valore; vuoto se sono tutti validi. */
export function validateLoadRules(r: LoadRules): Partial<Record<keyof LoadRules, string>> {
  const errors: Partial<Record<keyof LoadRules, string>> = {};
  for (const key of LOAD_RULE_KEYS) {
    const [min, max] = RANGES[key];
    const v = r[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) errors[key] = `Valore tra ${min} e ${max}.`;
  }
  for (const d of ["running", "cycling"] as const) {
    if (!errors[`warmup_min_${d}`] && r[`warmup_min_${d}`] > r[`warmup_max_${d}`]) errors[`warmup_min_${d}`] = "Il minimo non può superare il massimo.";
  }
  return errors;
}

/** Regole effettive: quelle salvate se valide, altrimenti le predefinite, una per una. */
export function resolveLoadRules(raw: unknown): LoadRules {
  const merged = { ...DEFAULT_LOAD_RULES };
  if (raw && typeof raw === "object") {
    for (const key of LOAD_RULE_KEYS) {
      const v = (raw as Record<string, unknown>)[key];
      const [min, max] = RANGES[key];
      if (typeof v === "number" && v >= min && v <= max) merged[key] = v;
    }
  }
  return merged;
}
