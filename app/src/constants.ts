// Costanti condivise: opzioni dei menu a tendina, prompt di default per Claude
// e il profilo "vuoto" di un nuovo atleta. Porting a parità funzionale da index.html.
import type { Component } from "vue";
import { Barbell, Bike, Runner, Shoe, Waves } from "./components/ui/icons";
import type { AthleteTrainingProfile } from "./schema/types.generated";
import { DEFAULT_METHODOLOGY } from "@shared/workouts/methodology.ts";

export type DayKey = AthleteTrainingProfile["constraints"]["days_available"][number]["day"];

export const DAY_LABELS: [DayKey, string][] = [
  ["lunedi", "Lunedì"], ["martedi", "Martedì"], ["mercoledi", "Mercoledì"],
  ["giovedi", "Giovedì"], ["venerdi", "Venerdì"], ["sabato", "Sabato"], ["domenica", "Domenica"]
];

// Discipline di ALLENAMENTO: righe con un proprio volume settimanale misurabile.
// "Triathlon" non ci sta perché non ha un volume proprio: è nuoto+bici+corsa,
// già rappresentabili come tre righe separate.
export const TRAINING_SPORT_OPTIONS: [string, string][] = [
  ["running", "Corsa"], ["cycling", "Bici"], ["swimming", "Nuoto"],
  ["strength", "Palestra"]
];

// Icona di ogni disciplina nella vista grafica del piano (§8); Runner per le
// discipline non riconosciute (dato libero nel JSON generato da Claude).
export const DISCIPLINE_ICONS: Record<string, Component> = {
  running: Shoe,
  cycling: Bike,
  swimming: Waves,
  strength: Barbell,
};
export function disciplineIcon(discipline: string | null | undefined): Component {
  return (discipline && DISCIPLINE_ICONS[discipline]) || Runner;
}
// Etichetta leggibile della disciplina; le chiavi non riconosciute restano come sono.
export function disciplineLabel(discipline: string | null | undefined): string {
  if (!discipline) return "";
  const match = [...TRAINING_SPORT_OPTIONS, ...EVENT_DISCIPLINE_OPTIONS].find(([v]) => v === discipline);
  return match ? match[1] : discipline;
}

// Discipline di GARA/RISULTATO: qui "Triathlon" è corretto, è una categoria di evento
// (con la sua distanza/durata indicata a parte), non un bucket di volume.
export const EVENT_DISCIPLINE_OPTIONS: [string, string][] = [
  ["running", "Corsa"], ["cycling", "Bici"], ["swimming", "Nuoto"],
  ["triathlon", "Triathlon"], ["other", "Altro"]
];

export const LEVEL_OPTIONS: [string, string][] = [
  ["principiante", "Principiante"], ["intermedio", "Intermedio"],
  ["avanzato", "Avanzato"], ["esperto_agonista", "Esperto/agonista"]
];

export const OBJECTIVE_OPTIONS: [string, string][] = [
  ["forma_fisica_generale", "Forma fisica generale"],
  ["miglioramento_ftp", "Miglioramento FTP"],
  ["miglioramento_vo2max", "Miglioramento VO2max"],
  ["miglioramento_soglia", "Miglioramento soglia"],
  ["preparazione_gara", "Preparazione gara"],
  ["ripartenza_post_stop", "Ripartenza post-stop"],
  ["altro", "Altro"]
];

// Obiettivi "di sviluppo": possono comparire come principale o secondario.
// "Preparazione gara" e "Ripartenza post-stop" non sono obiettivi fisiologici ma
// modalità che definiscono l'impianto dell'intero piano: solo come principale.
export const SHARED_OBJECTIVE_OPTIONS = OBJECTIVE_OPTIONS.filter(
  ([v]) => v !== "preparazione_gara" && v !== "ripartenza_post_stop"
);

export const INTENSITY_OPTIONS: [string, string][] = [
  ["polarizzato_80_20", "Polarizzato 80/20"], ["piramidale", "Piramidale"],
  ["soglia_prevalente", "Soglia prevalente"], ["misto", "Misto"]
];

export const LIFESTYLE_FACTOR_OPTIONS: [string, string][] = [
  ["turni_lavoro_variabili", "Turni di lavoro variabili"],
  ["viaggia_spesso", "Viaggia spesso"],
  ["sonno_spesso_disturbato", "Sonno spesso disturbato"],
  ["stress_lavorativo_elevato", "Stress lavorativo elevato"],
  ["carichi_familiari_elevati", "Carichi familiari elevati"]
];

// Fonte di ogni rilevazione: manuale o sincronizzata da Intervals.icu.
// Pronta ad accogliere in futuro altre fonti sincronizzate (es. Garmin)
// aggiungendo voci qui, senza altre modifiche.
export const SOURCE_OPTIONS: [string, string][] = [
  ["manual", "Manuale"],
  ["intervals_icu_sync", "Intervals.icu (sync)"]
];

export type MetricFieldDef = {
  key: string;
  label: string;
  type: "text" | "number" | "select";
  options?: [string, string][];
  /** Spesso vuoto: sta dietro «Altri dati» nella rilevazione (ADR 0060). */
  optional?: boolean;
  /** Come si scrive il valore nella riga di una rilevazione in sola lettura (ADR 0068). */
  brief: (value: string) => string;
};

/** Da dove viene il valore di una soglia: un test, una gara o una stima. */
const THRESHOLD_ORIGIN: MetricFieldDef = {
  key: "test_type", label: "Origine della soglia", type: "select", optional: true, brief: (v) => v.charAt(0).toLowerCase() + v.slice(1), options: [
    ["campo_time_trial", "Time trial in campo"], ["laboratorio", "Laboratorio"], ["stima_gara", "Stima da gara"],
    ["stima_orologio", "Stima dell'orologio"], ["stima_coach", "Stima del coach"], ["nessun_test", "Nessun test (stima)"]
  ]
};

export const RUN_THRESHOLD_FIELDS: MetricFieldDef[] = [
  { key: "threshold_pace_per_km", label: "Passo soglia (min/km)", type: "text", brief: (v) => `${v} /km` },
  { key: "lthr_bpm", label: "LTHR (bpm)", type: "number", optional: true, brief: (v) => `LTHR ${v}` },
  THRESHOLD_ORIGIN
];

export const BIKE_THRESHOLD_FIELDS: MetricFieldDef[] = [
  { key: "ftp_watts", label: "FTP (watt)", type: "number", brief: (v) => `FTP ${v} W` },
  // Senza FTP la bici va a frequenza, e serve la FC di soglia (ADR 0105).
  { key: "lthr_bpm", label: "LTHR (bpm)", type: "number", optional: true, brief: (v) => `LTHR ${v}` },
  THRESHOLD_ORIGIN
];

export const SWIM_THRESHOLD_FIELDS: MetricFieldDef[] = [
  { key: "css_pace_per_100m", label: "CSS (min/100m)", type: "text", brief: (v) => `CSS ${v} /100 m` }
];

// Formato della risposta richiesto a Claude per generare le sedute (ADR 0017). PCoach ricava
// da solo giorno della settimana e metrica dei target: Claude indica solo date e zone.
export const TRAINING_PLAN_JSON_SHAPE = `{
  "plan_name": "string",
  "weeks": [
    { "week_start": "YYYY-MM-DD (lunedì)", "label": "string", "is_deload": false }
  ],
  "workouts": [
    {
      "date": "YYYY-MM-DD (copiata dal calendario)",
      "day": "lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica (il giorno di quella data nel calendario)",
      "discipline": "running|cycling|swimming|strength",
      "title": "nome tecnico breve della seduta",
      "objective": "obiettivo della seduta in una frase",
      "notes": "istruzioni per l'atleta",
      "duration_min": null,
      "steps": [
        { "kind": "step", "role": "warmup|work|recovery|steady|cooldown", "duration_sec": 600, "distance_m": null, "zone": "Z2", "zone_to": null, "cue": "" },
        { "kind": "repeat", "count": 4, "label": "Serie principale", "steps": [
          { "kind": "step", "role": "work", "duration_sec": null, "distance_m": 1000, "zone": "Z5", "zone_to": null, "cue": "" },
          { "kind": "step", "role": "recovery", "duration_sec": 180, "distance_m": null, "zone": "Z1", "zone_to": null, "cue": "" }
        ] }
      ]
    }
  ]
}
Regole del formato:
- Scrivi il JSON compatto, senza indentazione, una seduta per riga con la virgola fra una e l'altra, e ometti i campi null o vuoti (distance_m, zone_to, cue, duration_min): la risposta ha un limite di lunghezza.
- date e day vengono dal calendario fornito: non calcolare tu il giorno della settimana di una data.
- Ogni step ha duration_sec (secondi) oppure distance_m (metri), mai entrambi.
- zone e zone_to sono zone da Z1 alla zona massima della disciplina indicata in "zone_per_disciplina" (zone_to solo per un intervallo, ad esempio Z2-Z3), oppure "SS" per lo Sweet Spot quando è ammesso. Niente percentuali, watt o passi assoluti: la metrica la sceglie PCoach (bici in potenza o frequenza cardiaca, corsa e nuoto in zone di passo).
- weeks: una voce per ogni settimana del calendario (campo "settimana"), con week_start il lunedì di quella settimana e is_deload true se la fase è "scarico".
- Una ripetuta (kind "repeat") contiene solo step, mai altre ripetute.
- Anche le sedute a ritmo costante hanno steps (un solo step "steady").
- Palestra (strength): steps vuoto, duration_min valorizzato, esercizi e serie in notes.`;

// Preferenze metodologiche del coach per la generazione (ADR 0020): l'unica parte del prompt del piano
// modificabile in Impostazioni. Regole fisse, dati e formato sono in services/planPrompt.ts.
export const DEFAULT_PLAN_PREFERENCES = `- Nella settimana di scarico c'è pochissimo lavoro intenso.
- La settimana di raccordo (fase "raccordo"), se presente, è leggera.
- Tieni conto del carico recente (CTL, ATL, TSB) e delle sedute senza un'attività registrata.
- Le ripetute di corsa e nuoto sono di solito a distanza, quelle di bici a tempo. Gli allunghi sono ripetute di circa 100 m.
- Niente palestra gambe il giorno prima di una seduta di qualità o del lungo.
- Nelle ultime 8 settimane prima di una gara A, ogni settimana di carico ha una qualità specifica nella disciplina della gara.`;

/** true per un template del vecchio formato (prompt intero con i segnaposto dei dati): non si usa
 * piu' come preferenze, perche' ripeterebbe regole e dati. */
export function isLegacyPlanTemplate(text: string | null | undefined): boolean {
  return !!text && /\{\{(contesto_atleta_json|calendario_json|formato_training_plan_json)\}\}/.test(text);
}

// Tono del feedback settimanale: il predefinito vive nel modulo condiviso con weekly-feedback,
// che lo usa quando la colonna e' vuota (le regole sul contenuto sono fisse, ADR 0019).
export { DEFAULT_FEEDBACK_STYLE as DEFAULT_FEEDBACK_PROMPT } from "@shared/feedback/output.ts";

// Date come "YYYY-MM-DD" nel calendario locale: implementazione nel modulo condiviso con le
// Edge Function (aritmetica a mezzogiorno UTC, immune ai fusi orari).
import { addDaysISO, todayISO } from "@shared/workouts/calendar.ts";
export { addDaysISO, todayISO };

export function numOrNull(v: unknown): number | null {
  return v === "" || v === null || v === undefined ? null : Number(v as string);
}

// Data leggibile in italiano ("10 ott 2026", o "10 ott" con withYear=false). Una data
// "YYYY-MM-DD" e' interpretata come giorno locale, non come mezzanotte UTC; un valore
// non interpretabile viene restituito cosi' com'e'.
export function formatDate(value: string | null | undefined, withYear = true): string {
  if (!value) return "";
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const d = ymd ? new Date(+ymd[1], +ymd[2] - 1, +ymd[3]) : new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat("it-IT", withYear
    ? { day: "numeric", month: "short", year: "numeric" }
    : { day: "numeric", month: "short" }
  ).format(d);
}
const ELIDED = { dal: "dall'", Dal: "Dall'", al: "all'", del: "dell'", il: "l'" };
/** «dal 5 ott», «dall'8 ott», «al 1 nov», «all'11 nov», «il 4 gen», «l'8 gen». */
export const fromTo = (date: string, prep: keyof typeof ELIDED, withYear = false) => (["8", "11"].includes(String(Number(date.slice(8, 10)))) ? ELIDED[prep] : `${prep} `) + formatDate(date, withYear);

/** Data per esteso con il giorno della settimana: «Sabato 29 novembre 2026». */
export function formatLongDate(value: string | null | undefined): string {
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  if (!ymd) return value ?? "";
  const text = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(+ymd[1], +ymd[2] - 1, +ymd[3]));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Numero con segno esplicito e vero segno meno ("+4", "−12", "0"), per valori come il TSB
// dove il segno e' l'informazione principale.
export function formatSigned(n: number): string {
  const rounded = Math.round(n);
  if (rounded > 0) return `+${rounded}`;
  if (rounded < 0) return `−${Math.abs(rounded)}`;
  return "0";
}

export const PERIODIZATION_LABELS: Record<string, string> = {
  continuous_improvement: "Miglioramento continuo",
  race_peak_taper: "Picco e scarico verso la gara",
};

export function fullName(identity: { nome?: string; cognome?: string } | undefined): string {
  return [identity?.nome, identity?.cognome].filter((part) => part && part.trim()).join(" ");
}

export function blankProfile(): AthleteTrainingProfile {
  return {
    schema_version: "1.6.0",
    meta: { athlete_id: "", coach_id: "", created_at: todayISO(), updated_at: todayISO(), data_source: "manual" },
    identity: { nome: "", cognome: "", email: "", birth_year: undefined, biological_sex: "unspecified", weight_kg: undefined },
    disciplines: [],
    physiological_thresholds: {
      running: { zone_system: "7-zone", thresholds_log: [] },
      cycling: { zone_system: "7-zone", thresholds_log: [] },
      swimming: { thresholds_log: [] }
    },
    training_status: {
      load_metrics_log: [],
      lifestyle_factors: [],
      lifestyle_factors_note: ""
    },
    goals: {
      primary_objective: "forma_fisica_generale", primary_objective_detail: "",
      secondary_objective: "", secondary_objective_detail: "",
      periodization_model: "continuous_improvement", target_events: []
    },
    constraints: {
      days_available: DAY_LABELS.map(([day]) => ({ day, active: true, fixed_activity: "", max_duration_minutes: undefined })),
      sessions_per_week_target: undefined
    },
    // Con i valori di partenza segue la metodologia delle Impostazioni (ADR 0095).
    methodology_preferences: { ...DEFAULT_METHODOLOGY },
    notes_free_text: "",
    integrations: { intervals_icu_api_key: "" }
  };
}

/** Le pagine in cui si chiede un piano (`?dialogo=`): stanno all'indirizzo della Settimana. */
export const PLAN_PAGES: ReadonlySet<string> = new Set(["genera", "prosegui", "ripianifica"]);
