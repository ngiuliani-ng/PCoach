// Il metro di un'attivita' (ADR 0096): soglia e zone con cui Intervals.icu ha misurato il tempo nelle zone, e che l'atleta
// aveva sull'orologio. Una seduta si giudica se quel metro e' uno di PCoach: quello in vigore quel giorno, quello di prima
// (la soglia nuova puo' arrivare a seduta gia' fatta) o, in bici, l'FTP sui rulli. Altrimenti la differenza si dice, e il
// resto del feedback esce lo stesso. Modulo puro, testato in yardstick.test.ts.
import { addDaysISO } from "../workouts/calendar.ts";
import { diffText, icuDiffs, inSentence, type IcuDiff } from "../workouts/icuDiff.ts";
import { currentThresholds, entryOf, indoorFtp, indoorPctOf, type ProfileLike } from "../workouts/thresholds.ts";
import { ICU_TYPE, sportSettingsFor, type IcuSportSettings, type ZoneModels } from "../workouts/zoneModels.ts";
import type { NormalizedActivity, RawActivity } from "./types.ts";

/** Campi di un'attivita' che dicono il suo metro, con i nomi delle impostazioni di Intervals.icu. */
export type Meter = Partial<Pick<IcuSportSettings, "ftp" | "lthr" | "threshold_pace" | "power_zones" | "hr_zones" | "pace_zones">>;

export function meterOf(a: RawActivity): Meter {
  const all: Meter = { ftp: a.icu_ftp, lthr: a.lthr, threshold_pace: a.threshold_pace, power_zones: a.icu_power_zones, hr_zones: a.icu_hr_zones, pace_zones: a.pace_zones };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : typeof v === "number" && v > 0)));
}

export interface YardstickContext {
  profile: ProfileLike;
  /** Impostazioni di oggi su Intervals.icu: valgono per cio' che l'attivita' non registra. */
  settings: IcuSportSettings[];
  models: ZoneModels;
}

const KEY = { cycling: "ftp_watts", running: "threshold_pace_per_km", swimming: "css_pace_per_100m" } as const;
const MISSING: Record<"running" | "swimming", string> = { running: "manca il passo di soglia nella scheda", swimming: "manca la CSS nella scheda" };

/** Perche' il tempo nelle zone di un'attivita' non si puo' usare, per misura. Vuoto se si puo'. */
export function offYardstick(a: NormalizedActivity, c: YardstickContext): NonNullable<NormalizedActivity["off"]> {
  const d = a.discipline;
  if (d !== "running" && d !== "cycling" && d !== "swimming") return {};
  const t = c.profile.physiological_thresholds;
  // I rulli e la corsa su sentiero possono avere impostazioni loro.
  const now = c.settings.find((s) => s.types?.includes(a.provider_type)) ?? sportSettingsFor(c.settings, d);
  const own = d === "cycling" ? a.meter?.ftp : a.meter?.threshold_pace;
  const meter = { ...(now ?? { id: 0 }), ...a.meter, types: [ICU_TYPE[d]] } as IcuSportSettings;
  const entry = entryOf(t?.[d]?.thresholds_log, KEY[d], a.date);
  const before = entry?.date ? addDaysISO(entry.date, -1) : a.date;
  // Senza la soglia nell'attivita' il confronto e' con le impostazioni di oggi, quindi vale anche quella di oggi.
  const days = [a.date, before, ...(own ? [] : [undefined])];
  let first: IcuDiff[] | null = null;
  for (const day of days) {
    const mine = currentThresholds(t, day);
    const value = d === "cycling" ? mine.cyclingFtp : d === "running" ? mine.runningPace : mine.swimmingCss;
    // Senza FTP la bici si prescrive a battiti: restano da confrontare le zone di frequenza.
    if (value === null && d !== "cycling") return { pace: MISSING[d] };
    const indoors = d === "cycling" && value !== null && !!meter.ftp && Math.abs(meter.ftp - indoorFtp(value, indoorPctOf(t, c.models.indoor_pct))) <= 1;
    const diffs = icuDiffs(c.profile, [meter], c.models, day)
      .filter((x) => x.discipline === d && x.pcoach !== null && x.value !== "indoor" && x.value !== "sweet_spot" && !(indoors && x.value === "threshold"));
    if (!diffs.length) return {};
    first ??= diffs;
  }
  return Object.fromEntries([...first!].reverse().map((x) => [x.metric, `${inSentence(x.name)} ${diffText(x)}`]));
}
