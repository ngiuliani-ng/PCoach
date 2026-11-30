// Domini d'intensita' (bassa, media, alta) ricavati dai modelli di zone (ADR 0050). Modulo puro
// condiviso tra app (pannello della seduta, Modelli di zone, prompt del piano) ed Edge Function
// (analisi del feedback). Regola, uguale per ogni modello:
// - bassa: Z1 e Z2, fino alla soglia aerobica;
// - alta: le zone che iniziano dalla soglia in su. I limiti di un modello sono il massimo di ogni
//   zona, quindi la zona dopo un limite di 99% (FC, percentuali intere) inizia al 100%: conta come
//   soglia ogni limite da HIGH_FROM in su;
// - media: le zone in mezzo.
import type { Discipline, TargetMetric } from "./structure.ts";
import type { ZoneCount } from "./zones.ts";
import { ZONE_MODEL_INFO, type ZoneModelKey, type ZoneModels } from "./zoneModels.ts";

/** Ultima zona dell'intensita' bassa, in ogni modello. */
export const LOW_MAX = 2;
/** Limite (in % della soglia) da cui la zona successiva e' gia' alla soglia. */
export const HIGH_FROM = 99;

/** Domini d'intensita' di un modello: bassa fino a low_max, media fino a moderate_max, poi alta. */
export interface ZoneBands {
  /** Modello da cui vengono, per esempio «Bici, potenza». */
  model: string;
  zones: ZoneCount;
  low_max: number;
  moderate_max: number;
}

/** Modello di zone con cui si legge l'intensita' di una disciplina nella metrica data. La FC di corsa e
 * nuoto non ha un modello proprio: vale quello del passo, come per la stima della durata (ADR 0030). */
export function modelKeyForMetric(discipline: Discipline, metric: TargetMetric): ZoneModelKey {
  if (discipline === "cycling") return metric === "power" ? "cycling_power" : "cycling_hr";
  return discipline === "swimming" ? "swimming_pace" : "running_pace";
}

/** Domini d'intensita' del modello `key` a `zones` zone. */
export function intensityBands(models: ZoneModels, key: ZoneModelKey, zones: ZoneCount): ZoneBands {
  const bounds = models[key]?.[zones]?.bounds ?? [];
  // Zone che iniziano sotto la soglia: Z1 sempre, poi una per ogni limite sotto HIGH_FROM.
  const belowThreshold = 1 + bounds.filter((b) => b < HIGH_FROM).length;
  return { model: ZONE_MODEL_INFO[key].label, zones, low_max: LOW_MAX, moderate_max: Math.min(zones, Math.max(LOW_MAX, belowThreshold)) };
}

/** Dominio di una zona: 0 bassa, 1 media, 2 alta. */
export function domainOf(zone: number, b: Pick<ZoneBands, "low_max" | "moderate_max">): 0 | 1 | 2 {
  return zone <= b.low_max ? 0 : zone <= b.moderate_max ? 1 : 2;
}

const span = (from: number, to: number) => (from === to ? `Z${from}` : `Z${from}-Z${to}`);

/** «bassa Z1-Z2, media Z3-Z4, alta Z5-Z7»; senza zone alte «…, nessuna zona alta». */
export function domainsText(b: Pick<ZoneBands, "zones" | "low_max" | "moderate_max">): string {
  const parts = [`bassa ${span(1, b.low_max)}`];
  if (b.moderate_max > b.low_max) parts.push(`media ${span(b.low_max + 1, b.moderate_max)}`);
  parts.push(b.moderate_max < b.zones ? `alta ${span(b.moderate_max + 1, b.zones)}` : "nessuna zona alta");
  return parts.join(", ");
}

/** Descrizione salvata nel contratto del feedback: chi legge sa con quale regola si e' contato. */
export function domainsLabel(b: ZoneBands): string {
  return `${b.model}, ${b.zones} zone: ${domainsText(b)}`;
}

/** Prima zona alta, per «Z5 e oltre»; null se il modello non ne ha. */
export function firstHighZone(b: Pick<ZoneBands, "zones" | "moderate_max">): number | null {
  return b.moderate_max < b.zones ? b.moderate_max + 1 : null;
}
