// Differenze fra la scheda e Intervals.icu (ADR 0096, 0105): soglia, FTP sui rulli, numero e limiti delle zone, Sweet Spot e
// battiti, in un solo elenco. Lo leggono la Scheda e le Anomalie («Quale vale?»), l'invio, che ferma solo le sedute che usano il valore
// diverso, il controllo periodico e la scrittura su Intervals.icu. Modulo puro condiviso tra app ed Edge Function.
//
// Uno step parte come «Z4» e Intervals.icu lo traduce con la sua soglia e i suoi limiti: se sono diversi da quelli di PCoach
// l'atleta riceve altri watt, o un altro passo.
import { flattenSteps, usesSweetSpot, type WorkoutContent } from "./structure.ts";
import { ZONE_COUNTS, zoneCountOf, type ZoneCount, type ZoneDiscipline } from "./zones.ts";
import { modelKeyForMetric } from "./intensity.ts";
import { measuresOf } from "./measures.ts";
import { currentThresholds, formatPace, heartOf, indoorFtp, indoorPctError, indoorPctOf, type HeartSport, type ProfileLike } from "./thresholds.ts";
import {
  icuSweetSpotBody, icuZonesUpdate, icuZoneCount, sportSettingsFor, sweetSpotText, ZONE_MODEL_INFO, type IcuSportSettings, type ZoneModels
} from "./zoneModels.ts";

export type DiffValue = "threshold" | "indoor" | "zones" | "bounds" | "sweet_spot" | "lthr" | "hr_zones" | "hr_bounds";
export const DIFF_VALUES: DiffValue[] = ["threshold", "indoor", "zones", "bounds", "sweet_spot", "lthr", "hr_zones", "hr_bounds"];

export interface IcuDiff {
  discipline: ZoneDiscipline;
  value: DiffValue;
  /** Misura delle sedute che lo usano. */
  metric: "power" | "pace" | "hr";
  /** «Passo di soglia», «FTP sui rulli», «Limiti Z2, Z3». */
  name: string;
  /** Com'e' in PCoach; null se il valore c'e' solo su Intervals.icu. */
  pcoach: string | null;
  /** Com'e' su Intervals.icu; null se manca. */
  intervals: string | null;
  /** Il valore di Intervals.icu che PCoach puo' prendere (watt, secondi, numero di zone); null se non si puo'. */
  take: number | null;
  /** Uguale per tutti gli atleti: in PCoach si cambia nelle Impostazioni. */
  shared: boolean;
  /** Perche' non si puo' scrivere su Intervals.icu, oppure null. */
  locked: string | null;
  /** Battiti in scheda, ma lo sport non va a frequenza: conta solo se una seduta li usa. */
  aside?: true;
  /** Su Intervals.icu manca tutto lo sport: riguarda ogni sua seduta, in qualunque misura. */
  whole?: true;
}

/** Tolleranze decise dal coach: 1 secondo, 1 W, 1 punto percentuale sui limiti, 2 battiti. */
const TOLERANCE = { threshold: 1, bound: 1, bpm: 2 } as const;

export const DISCIPLINE_NAME: Record<ZoneDiscipline, string> = { running: "Corsa", cycling: "Bici", swimming: "Nuoto" };
const IN_SPORT: Record<ZoneDiscipline, string> = { running: "la corsa", cycling: "la bici", swimming: "il nuoto" };
const THRESHOLD_NAME: Record<ZoneDiscipline, string> = { running: "Passo di soglia", cycling: "FTP", swimming: "CSS" };
const UNIT: Record<"running" | "swimming", { meters: number; text: string }> = { running: { meters: 1000, text: "/km" }, swimming: { meters: 100, text: "/100 m" } };
const DISCIPLINES: ZoneDiscipline[] = ["cycling", "running", "swimming"];

/** «4:10/km», «262 W». */
export function thresholdText(discipline: ZoneDiscipline, v: number): string {
  return discipline === "cycling" ? `${Math.round(v)} W` : `${formatPace(v)}${UNIT[discipline].text}`;
}
const pcoachThreshold = (profile: ProfileLike | null | undefined, d: ZoneDiscipline, day?: string | null): number | null => {
  const now = currentThresholds(profile?.physiological_thresholds, day);
  return d === "cycling" ? now.cyclingFtp : d === "running" ? now.runningPace : now.swimmingCss;
};
/** La soglia su Intervals.icu nella stessa unita': watt, o secondi per km e per 100 m. */
function icuThreshold(s: IcuSportSettings, d: ZoneDiscipline): number | null {
  if (d === "cycling") return s.ftp && s.ftp > 0 ? s.ftp : null;
  return s.threshold_pace && s.threshold_pace > 0 ? UNIT[d].meters / s.threshold_pace : null;
}
const zonesOf = (profile: ProfileLike | null | undefined, d: ZoneDiscipline): ZoneCount =>
  d === "swimming" ? 7 : zoneCountOf(profile?.physiological_thresholds?.[d]?.zone_system);
const practised = (profile: ProfileLike | null | undefined, d: ZoneDiscipline) => (profile?.disciplines ?? []).some((x) => x?.sport === d);
const decimal = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/** I limiti diversi, con lo stesso numero di zone; null se coincidono. In percentuale, o in battiti. */
function boundsDiff(mine: number[], theirs: number[], hr = false): { name: string; mine: string; theirs: string } | null {
  const off = mine.map((b, i) => (Math.abs(b - theirs[i]) > (hr ? TOLERANCE.bpm : TOLERANCE.bound) ? i : -1)).filter((i) => i >= 0);
  const text = (list: number[]) => `${off.map((i) => decimal(list[i])).join(", ")}${hr ? " bpm" : "%"}`;
  const name = off.length === 1 ? `Limite Z${off[0] + 1}` : off.length < 4 ? `Limiti ${off.map((i) => `Z${i + 1}`).join(", ")}` : "Limiti delle zone";
  return off.length ? { name: hr ? `${name} di frequenza` : name, mine: text(mine), theirs: text(theirs) } : null;
}

/** FC di soglia e zone di frequenza: se lo sport va a battiti, o se la scheda ha una FC che una seduta potrebbe usare. */
function heartDiffs(profile: ProfileLike | null | undefined, discipline: HeartSport, s: IcuSportSettings, models: ZoneModels, day?: string | null): IcuDiff[] {
  const t = profile?.physiological_thresholds;
  const heart = heartOf(t, discipline, day);
  const used = measuresOf(t)[discipline] === "hr";
  if (!used && heart.lthr === null) return [];
  const out: IcuDiff[] = [];
  const key = modelKeyForMetric(discipline, "hr");
  const zones = zonesOf(profile, discipline);
  const write = icuZonesUpdate(key, zones, models, s, heart);
  const base = { discipline, metric: "hr" as const, shared: false, locked: write.ok ? null : write.error, ...(used ? {} : { aside: true as const }) };
  const theirs = s.lthr && s.lthr > 0 ? s.lthr : null;
  const same = heart.lthr !== null && theirs !== null && Math.abs(heart.lthr - theirs) <= TOLERANCE.bpm;
  if (!same && (heart.lthr !== null || theirs !== null)) {
    out.push({ ...base, value: "lthr", name: "FC di soglia", pcoach: heart.lthr === null ? null : `${heart.lthr} bpm`, intervals: theirs === null ? null : `${theirs} bpm`, take: theirs });
  }
  const count = icuZoneCount(s, key);
  if (count !== zones) {
    // Il numero di zone e' uno per sport: si prende da qui solo se lo sport va tutto a battiti.
    const alone = discipline === "cycling" && used && currentThresholds(t, day).cyclingFtp === null;
    out.push({ ...base, value: "hr_zones", name: "Zone di frequenza", pcoach: `${zones} zone`, intervals: count === null ? null : `${count} zone`, take: alone && (ZONE_COUNTS as readonly number[]).includes(count ?? 0) ? count : null });
  } else if (same || (heart.lthr === null && theirs !== null)) {
    // Con un'altra FC di soglia i battiti sono diversi per forza: prima si sistema quella.
    // Con 2 battiti di scarto fra le due soglie gli ultimi limiti ne hanno 3: basta che coincidano con una delle due.
    const from = (lthr: number) => boundsDiff(models[key][zones]!.bounds.map((b) => Math.round((lthr * b) / 100)), s.hr_zones!, true);
    const d = from(theirs!) && from(heart.lthr ?? theirs!);
    if (d) out.push({ ...base, value: "hr_bounds", name: d.name, pcoach: d.mine, intervals: d.theirs, take: null, shared: true });
  }
  return out;
}

/**
 * Tutte le differenze, sport per sport. Comprende i valori che ci sono solo su Intervals.icu (`pcoach` null). `day`: con le
 * soglie di quel giorno, per un'attivita' gia' fatta (feedback/yardstick.ts).
 */
export function icuDiffs(profile: ProfileLike | null | undefined, list: IcuSportSettings[], models: ZoneModels, day?: string | null): IcuDiff[] {
  const out: IcuDiff[] = [];
  for (const discipline of DISCIPLINES.filter((d) => practised(profile, d))) {
    const s = sportSettingsFor(list, discipline);
    const mine = pcoachThreshold(profile, discipline, day);
    const metric = discipline === "cycling" ? "power" as const : "pace" as const;
    const key = modelKeyForMetric(discipline, metric);
    const zones = zonesOf(profile, discipline);
    const base = { discipline, metric, shared: false, locked: null };
    if (!s) {
      out.push({ ...base, value: "zones", whole: true, name: "Zone", pcoach: `${zones} zone`, intervals: null, take: null, locked: `Su Intervals.icu manca ${IN_SPORT[discipline]}: va aggiunto lì, nelle impostazioni dello sport.` });
      continue;
    }
    const theirs = icuThreshold(s, discipline);
    if (mine === null ? theirs !== null : theirs === null || Math.abs(mine - theirs) > TOLERANCE.threshold) {
      out.push({
        ...base, value: "threshold", name: THRESHOLD_NAME[discipline],
        pcoach: mine === null ? null : thresholdText(discipline, mine), intervals: theirs === null ? null : thresholdText(discipline, theirs), take: theirs === null ? null : Math.round(theirs)
      });
    }
    if (discipline === "cycling" && mine && s.indoor_ftp !== undefined) {
      const indoor = indoorFtp(mine, indoorPctOf(profile?.physiological_thresholds, models.indoor_pct));
      const there = s.indoor_ftp && s.indoor_ftp > 0 ? s.indoor_ftp : null;
      // Più alto di quello di strada, o troppo più basso, non è una percentuale che si può salvare: si aggiorna Intervals.icu.
      const pct = there === null ? null : Math.round((1 - there / mine) * 1000) / 10;
      if (there === null || Math.abs(indoor - there) > TOLERANCE.threshold) {
        out.push({ ...base, value: "indoor", name: "FTP sui rulli", pcoach: `${indoor} W`, intervals: there === null ? null : `${Math.round(there)} W`, take: there !== null && !indoorPctError(pct) ? Math.round(there) : null });
      }
    }
    if (discipline !== "swimming") out.push(...heartDiffs(profile, discipline, s, models, day));
    // Senza FTP la bici va solo a battiti: le zone di potenza non servono a nessuna seduta.
    if (discipline === "cycling" && !mine) continue;
    const count = icuZoneCount(s, key);
    if (count !== zones) {
      out.push({
        ...base, value: "zones", name: "Zone", pcoach: `${zones} zone`, intervals: count === null ? null : `${count} zone`,
        take: discipline !== "swimming" && (ZONE_COUNTS as readonly number[]).includes(count ?? 0) ? count : null
      });
    } else if (mine) {
      const d = boundsDiff(models[key][zones]?.bounds ?? [], s[ZONE_MODEL_INFO[key].field]!);
      if (d) out.push({ ...base, value: "bounds", name: d.name, pcoach: d.mine, intervals: d.theirs, take: null, shared: true });
    }
    // Lo Sweet Spot vale solo in potenza (ADR 0063); letto senza quei campi non si confronta.
    if (discipline === "cycling" && s.sweet_spot_min !== undefined && s.sweet_spot_max !== undefined) {
      const there = s.sweet_spot_min && s.sweet_spot_max ? { min: s.sweet_spot_min, max: s.sweet_spot_max } : null;
      if (there?.min !== models.sweet_spot.min || there?.max !== models.sweet_spot.max) {
        out.push({ ...base, value: "sweet_spot", name: "Sweet Spot", pcoach: sweetSpotText(models.sweet_spot), intervals: there ? sweetSpotText(there) : null, take: null, shared: true });
      }
    }
  }
  return out;
}

/**
 * Differenze che fermano le sedute che usano quel valore. Un FTP sui rulli diverso non ne ferma: nessuna seduta parte ancora
 * «sui rulli». Un valore che in PCoach manca non e' una differenza, e la soglia mancante ha il suo motivo.
 */
export const stopsSessions = (d: IcuDiff): boolean => d.pcoach !== null && d.value !== "indoor";

const AGREES: Record<DiffValue, string> = { threshold: "diverso", indoor: "diverso", zones: "diverse", bounds: "diversi", sweet_spot: "diverso", lthr: "diversa", hr_zones: "diverse", hr_bounds: "diversi" };
/** «Passo di soglia diverso», «CSS diversa», «Limite Z3 diverso». */
export function diffTitle(d: IcuDiff): string {
  const how = d.value === "threshold" && d.discipline === "swimming" ? "diversa" : d.name.startsWith("Limite ") ? "diverso" : AGREES[d.value];
  return `${d.name} ${how}`;
}
const missingOnIcu = (d: IcuDiff) => (d.value === "zones" || d.value === "hr_zones" ? "nessuna" : "nessun valore");
/** «4:10/km in PCoach, 4:46/km su Intervals.icu». */
export const diffText = (d: IcuDiff): string => `${d.pcoach ?? "nessun valore"} in PCoach, ${d.intervals ?? (d.whole ? WHOLE : missingOnIcu(d))} su Intervals.icu`;
const WHOLE = "lo sport manca";
/** La frase di `problemText` dice che lo sport intero manca: tocca le sedute di ogni misura. */
export const isWholeProblem = (text: string): boolean => text.includes(`, ${WHOLE} su `);
/** Dentro una frase: «passo di soglia», ma «FTP» e «Sweet Spot» restano maiuscoli. */
export const inSentence = (s: string): string => (/^(FTP|CSS|FC|Sweet)/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
/** «Corsa, passo di soglia». */
export const diffName = (d: IcuDiff): string => `${DISCIPLINE_NAME[d.discipline]}, ${inSentence(d.name)}`;
/** Una frase intera, per gli elenchi fuori dalla Scheda: «Corsa, passo di soglia: …». Comincia sempre con lo sport. */
export const problemText = (d: IcuDiff): string => `${diffName(d)}: ${diffText(d)}`;
const ASIDE = "(a battiti) ";
/**
 * La frase da salvare fra i controlli. Una differenza che conta solo per le sedute a battiti non comincia con lo sport: un'app
 * aperta da prima della 1.49.0 la salta, invece di dire ferme quelle a passo. `readProblem` la rimette com'e'.
 */
export const savedProblem = (d: IcuDiff): string => (d.aside ? ASIDE : "") + problemText(d);
export const readProblem = (text: string): string => (text.startsWith(ASIDE) ? text.slice(ASIDE.length) : text);
/** La frase di `problemText` parla di battiti. */
export const isHeartProblem = (text: string): boolean => /^[^:]*(FC di soglia|di frequenza):/.test(text);
/** Lo sport di una frase di `problemText`, anche salvata da una versione di prima. */
export const disciplineOfProblem = (text: string): ZoneDiscipline | null => DISCIPLINES.find((d) => text.startsWith(DISCIPLINE_NAME[d])) ?? null;

// ---------- Che cosa si ferma ----------

export interface Alignment {
  /** false: le impostazioni di Intervals.icu non si sono lette, quindi non si sa. */
  read: boolean;
  diffs: IcuDiff[];
  /** Sport con la soglia che manca nella scheda. La bici senza FTP va a frequenza (ADR 0017) e non manca di niente. */
  missing: ZoneDiscipline[];
  /** Sport senza la FC di soglia nella scheda: ferma solo le sedute a battiti (ADR 0105). */
  missingHr?: HeartSport[];
}

export const MISSING_THRESHOLD: Record<ZoneDiscipline, string> = { running: "il passo di soglia della corsa", swimming: "la CSS del nuoto", cycling: "l'FTP della bici" };
export function missingThresholdSports(profile: ProfileLike | null | undefined): ZoneDiscipline[] {
  return (["running", "swimming"] as const).filter((d) => practised(profile, d) && pcoachThreshold(profile, d) === null);
}
export const MISSING_HR: Record<HeartSport, string> = { running: "la FC di soglia della corsa", cycling: "la FC di soglia della bici" };
export function missingHrSports(profile: ProfileLike | null | undefined): HeartSport[] {
  return (["running", "cycling"] as const).filter((d) => practised(profile, d) && heartOf(profile?.physiological_thresholds, d).lthr === null);
}

/** Un valore che nella scheda manca, e le sedute che lo aspettano. */
export interface MissingValue<T> { sport: ZoneDiscipline; metric: "pace" | "hr"; name: string; using: T[] }
/** La soglia di uno sport manca sempre; la FC di soglia solo se lo sport va a battiti o se una seduta li usa (ADR 0105). */
export function missingValues<T extends Session>(profile: ProfileLike | null | undefined, sessions: T[]): MissingValue<T>[] {
  const using = (sport: ZoneDiscipline, metric: "pace" | "hr") => sessions.filter((w) => w.discipline === sport && w.primary_target === metric && usesZones(w));
  const measures = measuresOf(profile?.physiological_thresholds);
  return [
    ...missingThresholdSports(profile).map((sport) => ({ sport, metric: "pace" as const, name: MISSING_THRESHOLD[sport], using: using(sport, "pace") })),
    ...missingHrSports(profile).map((sport) => ({ sport, metric: "hr" as const, name: MISSING_HR[sport], using: using(sport, "hr") })).filter((m) => m.using.length || measures[m.sport] === "hr")
  ];
}

/** `list` null: lettura non riuscita. */
export function alignmentOf(profile: ProfileLike | null | undefined, list: IcuSportSettings[] | null, models: ZoneModels): Alignment {
  return { read: !!list, diffs: list ? icuDiffs(profile, list, models) : [], missing: missingThresholdSports(profile), missingHr: missingHrSports(profile) };
}

type Session = Partial<Pick<WorkoutContent, "discipline" | "primary_target" | "structure">>;
/** La seduta ha almeno uno step con una zona: senza, soglie e zone non contano. */
export const usesZones = (w: Session): boolean => (w.primary_target ?? "none") !== "none" && flattenSteps(w.structure ?? null).some((s) => !!s.target);

/** La seduta usa quel valore. */
export function usesDiff(w: Session, d: IcuDiff): boolean {
  if (w.discipline !== d.discipline || d.value === "indoor" || (w.primary_target !== d.metric && !d.whole)) return false;
  return d.value === "sweet_spot" ? usesSweetSpot(w.structure ?? null) : usesZones(w);
}

export const UNREAD_SETTINGS = "Zone e soglie su Intervals.icu non lette: riprova.";

/** Il valore che la seduta usa e che nella scheda manca; null se c'e' tutto. */
export function missingOf(w: Session, a: Pick<Alignment, "missing" | "missingHr">): string | null {
  if (w.primary_target === "pace" && (a.missing as string[]).includes(w.discipline!)) return MISSING_THRESHOLD[w.discipline as ZoneDiscipline];
  return w.primary_target === "hr" && ((a.missingHr ?? []) as string[]).includes(w.discipline!) ? MISSING_HR[w.discipline as HeartSport] : null;
}

/** Perche' questa seduta non si crea ne' si aggiorna su Intervals.icu, oppure null. Le rimozioni partono sempre. */
export function blockOf(w: Session, a: Alignment | null | undefined): string | null {
  if (!a || !usesZones(w)) return null;
  if (!a.read) return UNREAD_SETTINGS;
  const missing = missingOf(w, a);
  if (missing) return `Manca ${missing} nella scheda.`;
  const d = a.diffs.filter(stopsSessions).find((x) => usesDiff(w, x));
  return d ? `${diffTitle(d)}: ${diffText(d)}.` : null;
}

/**
 * Le differenze da togliere su Intervals.icu perche' una seduta ferma possa partire; vuoto se non basta (un valore che non si
 * puo' scrivere, una soglia che manca, impostazioni non lette) o se non e' ferma.
 */
export function fixesFor(w: Session, a: Alignment | null | undefined): IcuDiff[] {
  if (!blockOf(w, a) || !a!.read || missingOf(w, a!)) return [];
  const list = a!.diffs.filter((d) => stopsSessions(d) && usesDiff(w, d));
  return list.some((d) => d.locked) ? [] : list;
}
/** Le differenze come sarebbero dopo averne tolte alcune. */
export const alignedAfter = (a: Alignment, fixes: IcuDiff[]): Alignment => ({ ...a, diffs: a.diffs.filter((d) => !fixes.some((f) => f.discipline === d.discipline && f.value === d.value)) });

// ---------- Scrittura su Intervals.icu ----------

/** I campi da scrivere, in una volta sola, per portare Intervals.icu ai valori indicati. */
export function sportUpdate(
  profile: ProfileLike | null | undefined, discipline: ZoneDiscipline, values: DiffValue[], s: IcuSportSettings, models: ZoneModels
): { ok: true; body: Record<string, unknown> } | { ok: false; error: string } {
  const mine = pcoachThreshold(profile, discipline);
  const body: Record<string, unknown> = {};
  if (values.includes("threshold")) {
    if (mine === null) return { ok: false, error: "La scheda non ha una soglia per questo sport." };
    if (discipline === "cycling") body.ftp = Math.round(mine);
    else body.threshold_pace = Math.round((UNIT[discipline].meters / mine) * 10000) / 10000;
  }
  if (values.includes("indoor")) {
    if (discipline !== "cycling" || mine === null) return { ok: false, error: "La scheda non ha un FTP." };
    body.indoor_ftp = indoorFtp(mine, indoorPctOf(profile?.physiological_thresholds, models.indoor_pct));
  }
  const count = zonesOf(profile, discipline);
  if (values.includes("zones") || values.includes("bounds")) {
    const zones = icuZonesUpdate(modelKeyForMetric(discipline, discipline === "cycling" ? "power" : "pace"), count, models, s);
    if (!zones.ok) return zones;
    Object.assign(body, zones.body);
  }
  if (discipline !== "swimming" && values.some((v) => v === "lthr" || v === "hr_zones" || v === "hr_bounds")) {
    const key = modelKeyForMetric(discipline, "hr");
    const heart = heartOf(profile?.physiological_thresholds, discipline);
    // I limiti la' sono battiti: con un'altra FC di soglia si riscrivono. Un altro numero di zone invece si scrive solo se lo si chiede.
    const onlyThreshold = !values.includes("hr_zones") && icuZoneCount(s, key) !== count;
    if (onlyThreshold && heart.lthr === null) return { ok: false, error: "La scheda non ha una FC di soglia per questo sport." };
    const zones = onlyThreshold ? null : icuZonesUpdate(key, count, models, s, heart);
    if (zones && !zones.ok) return zones;
    Object.assign(body, zones ? zones.body : { lthr: heart.lthr });
  }
  if (values.includes("sweet_spot")) Object.assign(body, icuSweetSpotBody(models.sweet_spot));
  return Object.keys(body).length ? { ok: true, body } : { ok: false, error: "Niente da aggiornare." };
}
