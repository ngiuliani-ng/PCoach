// Metodologia (ADR 0095): un valore per tutti nelle Impostazioni e un'eccezione nella scheda dell'atleta. Le Impostazioni
// stanno in app_settings.load_rules.methodology; l'app e il feedback settimanale leggono da qui quale vale.

export type IntensityModel = "polarizzato_80_20" | "piramidale" | "soglia_prevalente" | "misto";

export interface Methodology {
  intensity_distribution_model: IntensityModel;
  /** Settimane di carico e di scarico, «3:1». */
  load_deload_pattern: string;
  load_increase_min_pct: number;
  load_increase_max_pct: number;
  deload_decrease_pct: number;
}

/** Metodologia nella scheda: i campi possono mancare. `custom` dice che l'atleta ha la sua. */
export type AthleteMethodology = Partial<Record<keyof Methodology, unknown>> & { custom?: unknown };

export const DEFAULT_METHODOLOGY: Methodology = {
  intensity_distribution_model: "polarizzato_80_20", load_deload_pattern: "3:1", load_increase_min_pct: 5, load_increase_max_pct: 10, deload_decrease_pct: 33
};
export const METHODOLOGY_KEYS = Object.keys(DEFAULT_METHODOLOGY) as (keyof Methodology)[];
const MODELS: readonly string[] = ["polarizzato_80_20", "piramidale", "soglia_prevalente", "misto"];
export const METHODOLOGY_RANGES = { load_increase_min_pct: [0, 50], load_increase_max_pct: [0, 50], deload_decrease_pct: [5, 80] } as const;
type PctKey = keyof typeof METHODOLOGY_RANGES;
const PCT_KEYS = Object.keys(METHODOLOGY_RANGES) as PctKey[];

const isPct = (key: PctKey, v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= METHODOLOGY_RANGES[key][0] && v <= METHODOLOGY_RANGES[key][1];
/** Da 1 a 8 settimane di carico e da 1 a 4 di scarico. */
const isPattern = (v: unknown): v is string => typeof v === "string" && /^[1-8]:[1-4]$/.test(v.trim());

/** Errori per campo; vuoto se tutti i valori sono validi. */
export function validateMethodology(m: Methodology): Partial<Record<keyof Methodology, string>> {
  const errors: Partial<Record<keyof Methodology, string>> = {};
  if (!MODELS.includes(m.intensity_distribution_model)) errors.intensity_distribution_model = "Scegli una distribuzione.";
  if (!isPattern(m.load_deload_pattern)) errors.load_deload_pattern = "Scegli le settimane di carico e di scarico.";
  for (const key of PCT_KEYS) if (!isPct(key, m[key])) errors[key] = `Da ${METHODOLOGY_RANGES[key][0]} a ${METHODOLOGY_RANGES[key][1]}.`;
  if (!errors.load_increase_min_pct && !errors.load_increase_max_pct && m.load_increase_min_pct > m.load_increase_max_pct) errors.load_increase_min_pct = "Il minimo supera il massimo.";
  return errors;
}

/** Metodologia per tutti: i valori salvati se validi, altrimenti quelli di partenza, uno per uno. */
export function resolveMethodology(raw: unknown): Methodology {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Methodology = { ...DEFAULT_METHODOLOGY };
  if (MODELS.includes(r.intensity_distribution_model as string)) out.intensity_distribution_model = r.intensity_distribution_model as IntensityModel;
  if (isPattern(r.load_deload_pattern)) out.load_deload_pattern = r.load_deload_pattern.trim();
  for (const key of PCT_KEYS) if (isPct(key, r[key])) out[key] = r[key] as number;
  if (out.load_increase_min_pct > out.load_increase_max_pct) [out.load_increase_min_pct, out.load_increase_max_pct] = [out.load_increase_max_pct, out.load_increase_min_pct];
  return out;
}

const isEmpty = (v: unknown) => v === undefined || v === null || v === "";

/**
 * L'atleta ha una metodologia sua. Le schede di prima dell'ADR 0095 non lo dicono: hanno la loro se un valore scritto e'
 * diverso da quelli di partenza, cosi' chi li aveva cambiati li tiene e gli altri seguono le Impostazioni.
 */
export function hasOwnMethodology(own: AthleteMethodology | null | undefined): boolean {
  if (!own) return false;
  if (typeof own.custom === "boolean") return own.custom;
  return METHODOLOGY_KEYS.some((k) => !isEmpty(own[k]) && own[k] !== DEFAULT_METHODOLOGY[k]);
}

/** I valori che valgono per l'atleta, senza `custom`. I suoi restano come sono scritti: chi li usa controlla i limiti. */
export function methodologyOf<T extends AthleteMethodology>(own: T | null | undefined, general: Methodology): Omit<T, "custom" | keyof Methodology> & Methodology {
  if (!own || !hasOwnMethodology(own)) return { ...general } as never;
  const { custom: _custom, ...values } = own;
  return values as never;
}

/** La stessa scheda con la metodologia che vale, per chi legge solo la scheda (richiesta a Claude, calcoli del piano). */
export function withMethodology<P extends { methodology_preferences?: AthleteMethodology | null }>(profile: P, general: Methodology): P {
  return { ...profile, methodology_preferences: methodologyOf(profile.methodology_preferences, general) };
}
