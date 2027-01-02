// La Scheda da leggere (ADR 0095): le parti, le soglie di oggi in una riga, che cosa e' cambiato e dove si corregge un
// errore. Funzioni pure.
import { addDaysISO, DAY_KEYS, daysBetween } from "@shared/workouts/calendar.ts";
import { entriesWith, heartOf, parsePace } from "@shared/workouts/thresholds.ts";
import { measuresOf } from "@shared/workouts/measures.ts";
import type { AthleteTrainingProfile } from "../schema/types.generated";
import { formatDate } from "../constants";
import { sortDatedLists } from "./athlete";
import { MAIN_THRESHOLD, type ThresholdSport } from "./profileErrors";
import { rulesByDay } from "./availability";
import { byKey } from "./stableText";
import { OLD_THRESHOLD_DAYS } from "./profileWarnings";
import type { UsualWeek } from "./usualWeeks";

type Profile = AthleteTrainingProfile;
export type Entry = Record<string, unknown> & { date?: string; note?: string; source?: string };
export const THRESHOLD_SPORTS: readonly ThresholdSport[] = ["running", "cycling", "swimming"];
export const THRESHOLD_UNIT = { running: "/km", cycling: "W", swimming: "/100 m" } as const;
export const THRESHOLD_NAME = { running: "Passo di soglia", cycling: "FTP", swimming: "CSS" } as const;
export const THRESHOLD_EXAMPLE = { running: "4:05", cycling: "250", swimming: "1:32" } as const;

/** Titoli delle parti che si aprono a destra; soglie e gare hanno il loro nome. */
export const PART_TITLES = {
  obiettivo: "Obiettivo", calendario: "Sul suo calendario", giorni: "Disponibilità", assenze: "Assenze e limiti", sapere: "Da sapere", discipline: "Discipline", metodologia: "Metodologia",
  dati: "Dati personali", intervals: "Intervals.icu", accesso: "Accesso", gestione: "Esporta, elimina"
} as const;
export type NamedPart = keyof typeof PART_TITLES;
export const isNamedPart = (p: string | null): p is NamedPart => !!p && p in PART_TITLES;
export const sportOfPart = (p: string | null): ThresholdSport | null => THRESHOLD_SPORTS.find((s) => p === `soglia-${s}`) ?? null;
/** «1.530 m»: il punto delle migliaia c'e' anche con quattro cifre. */
export const meters = (n: number): string => `${n.toLocaleString("it-IT", { useGrouping: "always" } as never)} m`;
/** Quanto e' lunga e quanto sale una gara: «102 km, 1.530 m di dislivello». */
export const raceSize = (e: { distance_or_duration?: string; elevation_m?: number } | null | undefined): string => [e?.distance_or_duration?.trim(), typeof e?.elevation_m === "number" && e.elevation_m > 0 && `${meters(e.elevation_m)} di dislivello`].filter(Boolean).join(", ");
/** Posizione della gara nell'elenco della scheda. */
export const raceOfPart = (p: string | null): number | null => { const m = /^gara-(\d+)$/.exec(p ?? ""); return m ? Number(m[1]) : null; };

/** Le sezioni del Profilo di prima: i link salvati e le notifiche portano ancora li'. */
const SECTIONS: Record<string, NamedPart> = {
  "sec-identita": "dati", "sec-intervals": "intervals", "sec-discipline": "discipline", "sec-stato": "sapere", "sec-obiettivi": "obiettivo",
  "sec-vincoli": "giorni", "sec-metodologia": "metodologia", "sec-note": "sapere", "sec-gestione": "gestione"
};
export function partOfSection(section: unknown, sport: unknown, sports: ThresholdSport[]): string | null {
  if (section === "sec-soglie") return `soglia-${THRESHOLD_SPORTS.find((s) => s === sport) ?? sports[0] ?? "running"}`;
  return typeof section === "string" ? SECTIONS[section] ?? null : null;
}
/** L'indirizzo aperto, con la sezione di prima letta come parte: serve a sapere se si e' gia' dove porta un comando. */
export const withPart = (query: Record<string, unknown>): Record<string, unknown> =>
  (query.parte || !query.sezione ? query : { ...query, parte: partOfSection(query.sezione, query.disciplina, []) });
/** La parte con il campo da correggere. */
export function partOfError(path: string): string {
  const [group, a] = path.split(".");
  if (group === "thresholds") return `soglia-${a}`;
  if (group === "races") return `gara-${a}`;
  return group === "days" || group === "days2" || group === "sessions" ? "giorni" : group === "disciplines" ? "discipline" : group === "method" ? "metodologia" : "dati";
}

/** La riga della Scheda che apre quella parte. */
export const rowOfPart = (part: string): string => (sportOfPart(part) ? "soglie" : raceOfPart(part) !== null || part === "calendario" ? "gare" : part);

export const logOf = (p: Profile, sport: ThresholdSport) => (p.physiological_thresholds?.[sport]?.thresholds_log ?? []) as Entry[];
/** Gli sport con una soglia: quelli che pratica, e quelli di cui ha gia' una rilevazione. */
export const sportsWithThreshold = (p: Profile): ThresholdSport[] => THRESHOLD_SPORTS.filter((s) => p.disciplines.some((d) => d.sport === s) || logOf(p, s).length);
const valueOf = (sport: ThresholdSport, e: Entry | undefined) => { const v = e?.[MAIN_THRESHOLD[sport]]; return v === undefined || v === null || v === "" ? null : String(v); };

export interface ThresholdCell { sport: ThresholdSport; value: string | null; /** Sotto la cifra: da quando vale, com'era. */ note: string; /** Da guardare: vecchia o mancante. */ strong: boolean }
/** La soglia di oggi di uno sport. */
export function thresholdCell(p: Profile, sport: ThresholdSport, today: string): ThresholdCell {
  const log = entriesWith(logOf(p, sport), MAIN_THRESHOLD[sport]);
  const now = log.at(-1), value = valueOf(sport, now);
  // A frequenza le zone vengono dalla FC di soglia (ADR 0105): senza, le sedute non partono.
  const beats = sport !== "swimming" && measuresOf(p.physiological_thresholds)[sport] === "hr" ? { lthr: heartOf(p.physiological_thresholds, sport).lthr } : null;
  if (!value && sport === "cycling") return { sport, value: null, note: beats?.lthr ? `a frequenza, FC di soglia ${beats.lthr}` : "manca anche la FC di soglia", strong: false };
  if (!value) return { sport, value: null, note: "", strong: true };
  // Una scheda vecchia puo' avere un passo che non si legge («4.05»): le sedute sono ferme come se mancasse.
  if (sport !== "cycling" && parsePace(value) === null) return { sport, value, note: "non si legge: scrivi minuti e secondi", strong: true };
  if (beats && !beats.lthr) return { sport, value, note: "manca la FC di soglia", strong: true };
  const days = now?.date ? daysBetween(now.date, today) : 0;
  if (days > OLD_THRESHOLD_DAYS) return { sport, value, note: `di ${Math.round(days / 30.4)} mesi fa`, strong: true };
  const before = valueOf(sport, log.at(-2));
  return { sport, value, note: [now?.date ? formatDate(now.date, false) : "senza data", beats ? (sport === "cycling" ? "a frequenza" : "facili a frequenza") : before && before !== value ? `era ${before}` : ""].filter(Boolean).join(", "), strong: false };
}

const PARTS_DATA: Record<string, (p: Profile) => unknown> = {
  soglie: (p) => p.physiological_thresholds,
  gare: (p) => p.goals.target_events ?? [],
  obiettivo: (p) => [p.goals.primary_objective, p.goals.primary_objective_detail, p.goals.secondary_objective, p.goals.secondary_objective_detail],
  giorni: (p) => p.constraints,
  sapere: (p) => [p.training_status?.lifestyle_factors, p.training_status?.lifestyle_factors_note, p.notes_free_text],
  discipline: (p) => p.disciplines, metodologia: (p) => p.methodology_preferences, dati: (p) => p.identity,
  intervals: (p) => p.integrations?.intervals_icu_api_key ?? ""
};
/** Un valore vuoto vale come uno che manca. */
const plain = (v: unknown) => JSON.stringify(v, (k, x) => (x === "" || x === null ? undefined : byKey(k, x)));
/** Le righe con modifiche da salvare. Gare e rilevazioni si confrontano in ordine di data, come si aprono. */
export function changedRows(now: Profile, saved: Profile | null | undefined): Set<string> {
  if (!saved) return new Set();
  const [a, b] = [now, saved].map((p) => { const copy = JSON.parse(JSON.stringify(p)) as Profile; sortDatedLists(copy); return copy; });
  return new Set(Object.keys(PARTS_DATA).filter((k) => plain(PARTS_DATA[k](a)) !== plain(PARTS_DATA[k](b))));
}

/** I sette giorni della settimana di `monday`, con quanto tempo ha l'atleta in quella settimana tipo (ADR 0110). */
export function weekDays(p: Profile, monday: string, which: UsualWeek | null = null) {
  const rules = rulesByDay(p.constraints, which);
  return DAY_KEYS.map((day, i) => ({ date: addDaysISO(monday, i), day, limit: rules[day] ?? null }));
}

/** Scegliere l'obiettivo decide anche la periodizzazione; il secondario non puo' essere lo stesso. */
export function setObjective(p: Profile, value: Profile["goals"]["primary_objective"]): void {
  p.goals.primary_objective = value;
  p.goals.periodization_model = value === "preparazione_gara" ? "race_peak_taper" : "continuous_improvement";
  if (p.goals.secondary_objective === value) p.goals.secondary_objective = "";
}
