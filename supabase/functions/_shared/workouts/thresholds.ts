// Soglie di riferimento della scheda (ADR 0030, 0096): il valore che vale in un giorno, la stima della durata degli step
// a distanza dal passo della zona e l'FTP sui rulli. Modulo puro condiviso tra app ed Edge Function. Le differenze con
// Intervals.icu stanno in icuDiff.ts.
//
// Formato su Intervals.icu (sport-settings): threshold_pace in metri al secondo, ftp in watt; le
// pace_zones sono percentuali della velocita' di soglia (vedi zoneModels.ts).
import { zoneCountOf } from "./zones.ts";
import type { ZoneModels } from "./zoneModels.ts";

/** "4:05" → 245 secondi; null se il testo non e' un passo valido. */
export function parsePace(text: string | null | undefined): number | null {
  const m = /^\s*(\d{1,2}):([0-5]\d)\s*$/.exec(text ?? "");
  if (!m) return null;
  const s = Number(m[1]) * 60 + Number(m[2]);
  return s > 0 ? s : null;
}

/** 245 → "4:05". */
export function formatPace(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export interface LogEntry { date?: string | null; [k: string]: unknown }
export interface ThresholdsLike {
  running?: { zone_system?: string | null; thresholds_log?: LogEntry[] | null; measure?: string | null } | null;
  cycling?: { zone_system?: string | null; thresholds_log?: LogEntry[] | null; indoor_pct?: number | null; measure?: string | null } | null;
  swimming?: { thresholds_log?: LogEntry[] | null } | null;
}
export interface ProfileLike {
  disciplines?: { sport?: string }[] | null;
  physiological_thresholds?: ThresholdsLike | null;
}

const filled = (v: unknown) => v !== undefined && v !== null && v !== "";

/** Le rilevazioni che contengono quel valore, dalla piu' vecchia. Un campo vuoto vuol dire «come prima» (ADR 0096). */
export function entriesWith<T extends LogEntry>(log: T[] | null | undefined, key: string): T[] {
  return (log ?? []).filter((e) => filled(e[key])).sort((a, b) => String(a.date ?? "").localeCompare(String(b.date ?? "")));
}

/**
 * La rilevazione da cui viene un valore: l'ultima che lo contiene, con data fino a `day`. Un giorno prima della prima
 * rilevazione usa la prima, l'unica nota; senza giorno vale l'ultima.
 */
export function entryOf<T extends LogEntry>(log: T[] | null | undefined, key: string, day?: string | null): T | undefined {
  const list = entriesWith(log, key);
  return day ? list.filter((e) => String(e.date ?? "") <= day).at(-1) ?? list[0] : list.at(-1);
}

/** Campi che parlano di una rilevazione, non di un valore: una nota vecchia non vale per la soglia nuova. */
const ABOUT = ["date", "source", "note", "test_type"];

/** L'ultimo valore noto di ogni campo, in una voce sola: cio' che vale oggi. Data, fonte e nota sono dell'ultima rilevazione. */
export function latestValues<T extends LogEntry>(log: T[] | null | undefined): T | undefined {
  const list = [...(log ?? [])].sort((a, b) => String(a.date ?? "").localeCompare(String(b.date ?? "")));
  const last = list.at(-1);
  return last && list.reduce<T>((out, e) => ({ ...out, ...Object.fromEntries(Object.entries(e).filter(([k, v]) => filled(v) && (e === last || !ABOUT.includes(k)))) }), {} as T);
}

export interface CurrentThresholds {
  /** Passo di soglia della corsa, secondi al km. */
  runningPace: number | null;
  /** CSS del nuoto, secondi ai 100 m. */
  swimmingCss: number | null;
  /** FTP della bici, watt. */
  cyclingFtp: number | null;
}

/** Soglie che valgono in un giorno, o quelle correnti: ognuna dall'ultima rilevazione che la contiene. */
export function currentThresholds(t: ThresholdsLike | null | undefined, day?: string | null): CurrentThresholds {
  const ftp = Number(entryOf(t?.cycling?.thresholds_log, "ftp_watts", day)?.ftp_watts);
  return {
    runningPace: parsePace(entryOf(t?.running?.thresholds_log, "threshold_pace_per_km", day)?.threshold_pace_per_km as string | undefined),
    swimmingCss: parsePace(entryOf(t?.swimming?.thresholds_log, "css_pace_per_100m", day)?.css_pace_per_100m as string | undefined),
    cyclingFtp: ftp > 0 ? ftp : null
  };
}

// ---------- Battiti (ADR 0105) ----------

/** Gli sport che si possono seguire a battiti. */
export type HeartSport = "running" | "cycling";
export interface Heart {
  /** FC di soglia, battiti al minuto. */
  lthr: number | null;
  /** FC massima: serve solo a scrivere le zone su Intervals.icu. */
  max: number | null;
}

/** I battiti che valgono in un giorno, o quelli correnti: ognuno dall'ultima rilevazione che lo contiene. */
export function heartOf(t: ThresholdsLike | null | undefined, sport: HeartSport, day?: string | null): Heart {
  const at = (key: string) => { const v = Number(entryOf(t?.[sport]?.thresholds_log, key, day)?.[key]); return v > 0 ? v : null; };
  return { lthr: at("lthr_bpm"), max: at("max_hr_bpm") };
}

// ---------- Rulli (ADR 0096) ----------

/** In meno della strada, per tutti gli atleti, finche' il coach non lo cambia nelle Impostazioni. */
export const DEFAULT_INDOOR_PCT = 5;
export const INDOOR_PCT_MAX = 30;

/** Errore della percentuale dei rulli, oppure null. */
export function indoorPctError(v: unknown): string | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= INDOOR_PCT_MAX && Math.abs(v * 10 - Math.round(v * 10)) < 1e-6 ? null : `Da 0 a ${INDOOR_PCT_MAX}, al massimo un decimale.`;
}

/** La percentuale che vale per un atleta: la sua, altrimenti quella di tutti. */
export function indoorPctOf(t: ThresholdsLike | null | undefined, general: number): number {
  const own = t?.cycling?.indoor_pct;
  return own !== null && own !== undefined && !indoorPctError(own) ? own : general;
}

/** FTP sui rulli, al watt. */
export const indoorFtp = (ftp: number, pct: number): number => Math.round((ftp * (100 - pct)) / 100);

// ---------- Stima della durata degli step a distanza ----------

/** Dati per stimare il passo di una zona: secondi al metro alla soglia e limiti delle zone (in %
 * della velocita' di soglia, dal modello di Impostazioni per il sistema di zone dell'atleta). */
export interface PaceScale {
  secondsPerMeter: number;
  bounds: number[];
}
export type PaceContext = Partial<Record<"running" | "swimming", PaceScale>>;

/** Scale di passo dell'atleta; una disciplina senza soglia resta fuori (stima fissa). */
export function paceContextOf(t: ThresholdsLike | null | undefined, models: ZoneModels): PaceContext {
  const now = currentThresholds(t);
  const out: PaceContext = {};
  const run = models.running_pace[zoneCountOf(t?.running?.zone_system)];
  if (now.runningPace && run) out.running = { secondsPerMeter: now.runningPace / 1000, bounds: run.bounds };
  const swim = models.swimming_pace[7];
  if (now.swimmingCss && swim) out.swimming = { secondsPerMeter: now.swimmingCss / 100, bounds: swim.bounds };
  return out;
}

/**
 * Velocita' di una zona in % della soglia, per stimare la durata (decisione del coach, ADR 0030):
 * le zone intermedie al centro fra i loro limiti; Z1, che va da 0 al primo limite, e l'ultima zona,
 * che comprende tutto cio' che sta sopra il suo limite, al loro unico limite noto. Un intervallo di
 * zone (zone..zone_to) vale la media fra la zona piu' bassa e la piu' alta.
 */
export function zoneSpeedPct(bounds: number[], zone: number, zoneTo?: number | null): number {
  const n = bounds.length + 1;
  const one = (z: number) => (z <= 1 ? bounds[0] : z >= n ? bounds[n - 2] : (bounds[z - 2] + bounds[z - 1]) / 2);
  const lo = Math.min(Math.max(1, zone), n);
  const hi = Math.min(Math.max(lo, zoneTo ?? lo), n);
  return (one(lo) + one(hi)) / 2;
}

/** Secondi per coprire una distanza nella zona indicata, oppure null senza una scala. */
export function distanceSeconds(meters: number, zone: { zone: number; zone_to?: number | null } | null, scale: PaceScale | undefined): number | null {
  if (!scale || !zone) return null;
  const pct = zoneSpeedPct(scale.bounds, zone.zone, zone.zone_to);
  return pct > 0 ? (meters * scale.secondsPerMeter * 100) / pct : null;
}
