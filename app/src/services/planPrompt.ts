// Costruzione pura (testabile) del prompt della generazione (ADR 0020): regole fisse e formato nel
// codice, preferenze metodologiche del coach, dati dell'atleta e calendario calcolati da PCoach.
import { addDaysISO, todayISO, TRAINING_PLAN_JSON_SHAPE } from "../constants";
import type { TimeOff } from "@shared/workouts/absences.ts";
import { weekStartISO } from "@shared/workouts/calendar.ts";
import type { PoolLength } from "@shared/workouts/pool.ts";
import { yearsOfPractice, zoneLimits, type ZoneDiscipline } from "../domain/athlete";
import type { AthleteTrainingProfile } from "../schema/types.generated";
import { measuresOf, MIN_HR_WORK_SECONDS } from "@shared/workouts/measures.ts";
import { workoutTotals, zoneLabel, flattenSteps } from "@shared/workouts/structure.ts";
import { domainsText, intensityBands, modelKeyForMetric } from "@shared/workouts/intensity.ts";
import { resolveZoneModels, sweetSpotText, type ZoneModels } from "@shared/workouts/zoneModels.ts";
import type { ZoneCount } from "@shared/workouts/zones.ts";
import type { WorkoutContent } from "@shared/workouts/structure.ts";
import { entryOf, latestValues, type LogEntry, type PaceContext } from "@shared/workouts/thresholds.ts";
import { dayName, planningCalendar } from "../domain/availability";
import { periodEnd, type PlanWeek } from "../domain/planWeeks";
import { DEFAULT_LOAD_RULES, type LoadRules } from "../domain/loadRules";
import type { minutesForPrompt } from "../domain/minutesPlan";
import { hasTwoWeeks, usualNames } from "../domain/usualWeeks";
import { methodForPrompt, structureText, type cautiousWeeks, type seasonForPrompt } from "../domain/qualityGuide";
import { historyForPrompt, type TrainingHistory } from "../domain/trainingHistory";
import { loadProgressionOf } from "@shared/feedback/params.ts";
import type { FeedbackInput } from "@shared/feedback/contract.ts";

/** Seduta esistente come la vede Claude: sintetica, senza identificativi interni. */
export interface PromptWorkout extends WorkoutContent {
  status: string;
  completed_at: string | null;
  /** Esito e dati dell'attivita' abbinata, se riconosciuta da Intervals.icu (ADR 0021). */
  completion_outcome?: string | null;
  activity_minutes?: number | null;
  activity_rpe?: number | null;
}

function esito(w: PromptWorkout): string {
  if (w.completed_at) return w.completion_outcome === "partial" || w.completion_outcome === "short" ? "svolta in parte" : "svolta";
  return w.planned_date < todayISO() ? "nessuna attività registrata" : "in programma";
}

function summarize(w: PromptWorkout, pace?: PaceContext | null) {
  const totals = workoutTotals(w, pace);
  const zones = [...new Set(flattenSteps(w.structure).map((s) => zoneLabel(s.target)).filter(Boolean))];
  return {
    date: w.planned_date,
    day: dayName(w.planned_date),
    discipline: w.discipline,
    title: w.title,
    minutes: Math.round(totals.seconds / 60),
    zones,
    esito: esito(w),
    ...(w.activity_minutes != null ? { minuti_svolti: Math.round(w.activity_minutes) } : {}),
    ...(w.activity_rpe != null ? { rpe: w.activity_rpe } : {})
  };
}

/** Seduta di qualita' con la sua struttura: da qui Claude progredisce (ADR 0080). */
function qualityDetail(w: PromptWorkout, pace?: PaceContext | null) {
  const { zones: _zones, ...rest } = summarize(w, pace);
  return { ...rest, struttura: structureText(w.structure) };
}

/** Analisi settimanale calcolata da PCoach (feedback_input), anche non ancora approvata (decisione D-09). */
export interface RecentReview {
  period_start: string;
  period_end: string;
  input: FeedbackInput;
}

type DisciplineVolume = { planned_min: number; matched_min: number; extra_min?: number; observed_min?: number; volume_ratio: number | null; deviation: { direction: string; level: string } | null };

/** Settimane di riepilogo inviate a Claude e mostrate al coach prima di generare (ADR 0067). */
export const REVIEW_WEEKS = 4;

/** Sedute svolte per intero e in parte (ADR 0088) e minuti realmente svolti in una settimana, attivita' fuori piano comprese; null se il contratto e' incompleto. */
export function reviewFacts(r: RecentReview): { start: string; end: string; done: number; partial: number; assigned: number; minutes: number } | null {
  const m = r.input?.metrics;
  if (!m?.sessions) return null;
  const volumes = Object.values((m.by_discipline ?? {}) as Record<string, DisciplineVolume>);
  return {
    start: r.period_start, end: r.period_end, done: m.sessions.completed + m.sessions.moved, partial: m.sessions.partial, assigned: m.sessions.assigned,
    minutes: volumes.reduce((t, v) => t + (v.observed_min ?? v.matched_min), 0)
  };
}

/**
 * Riepilogo dei soli dati calcolati di una valutazione: mai il testo scritto da Claude o dal coach.
 * Tollerante: un contratto incompleto o di una versione precedente da' null e viene tralasciato.
 */
export function reviewSummaryForPrompt(r: RecentReview) {
  const m = r.input?.metrics;
  const s = m?.sessions;
  if (!m || !s) return null;
  const volumes = (m.by_discipline ?? {}) as Record<string, DisciplineVolume>;
  const level = (v: DisciplineVolume["deviation"]) =>
    !v ? null : v.level === "in_line" ? "in linea" : `${v.level === "minor" ? "lieve" : "rilevante"}, ${v.direction === "above" ? "sopra" : "sotto"}`;
  return {
    settimana: `${r.period_start}/${r.period_end}`,
    completa: r.input.period?.complete ?? null,
    sedute: {
      assegnate: s.assigned, svolte: s.completed, svolte_in_parte: s.partial, spostate: s.moved,
      nessuna_attivita_registrata: s.not_recorded, non_valutabili: s.unknown, extra: s.extra
    },
    tasso_completamento: m.completion_rate?.reportable ? m.completion_rate.value : null,
    volume_per_disciplina: Object.fromEntries(Object.entries(volumes).map(([d, v]) => [d, {
      previsti_min: v.planned_min, svolti_min: v.matched_min, extra_min: v.extra_min ?? null, totale_svolto_min: v.observed_min ?? null, rapporto: v.volume_ratio, scostamento: level(v.deviation)
    }])),
    variazione_volume: m.trend?.comparable ? { percentuale: m.trend.endurance_minutes?.change_pct ?? null, rispetto_attesa: m.trend.within_expected ?? null } : null,
    rpe_medio: r.input.response?.rpe?.mean ?? null,
    copertura_rpe: r.input.response?.rpe?.coverage ?? null,
    limitazioni: r.input.limitations ?? []
  };
}

/** Nome con cui Claude chiama l'atleta: solo il nome di battesimo (decisione del coach D-UX-7). */
export function promptName(profile: AthleteTrainingProfile): string {
  return profile.identity?.nome?.trim() || "l'atleta";
}

/**
 * Identita' inviata a Claude (D-UX-7): nome di battesimo ed eta' invece di cognome e anno di nascita.
 * L'email e' un recapito per il coach e non va a Claude; l'altezza non serve a un piano (ADR 0072).
 */
function promptIdentity(profile: AthleteTrainingProfile) {
  const { nome, birth_year, biological_sex, weight_kg } = profile.identity ?? {};
  const year = Number(todayISO().slice(0, 4));
  return {
    nome: nome?.trim() || null,
    eta: typeof birth_year === "number" && birth_year > 1900 ? year - birth_year : null,
    biological_sex: biological_sex ?? null,
    weight_kg: typeof weight_kg === "number" ? weight_kg : null
  };
}

/** Intensita' bassa, media e alta di ogni disciplina con zone, dal modello della sua metrica (ADR 0050):
 * le stesse fasce con cui il feedback misura la distribuzione. */
function intensityByDiscipline(profile: AthleteTrainingProfile, models: ZoneModels): Record<ZoneDiscipline, string> {
  const limits = zoneLimits(profile);
  // Le zone della corsa sono quelle del passo, anche se le facili vanno a battiti: la qualita' resta a passo.
  const metric = { running: "pace", swimming: "pace", cycling: measuresOf(profile.physiological_thresholds).cycling } as const;
  const out = {} as Record<ZoneDiscipline, string>;
  for (const d of ["running", "cycling", "swimming"] as ZoneDiscipline[]) {
    out[d] = domainsText(intensityBands(models, modelKeyForMetric(d, metric[d]), limits[d] as ZoneCount));
  }
  return out;
}

/** Giorni di sedute passate inviate a Claude, contati da oggi (ADR 0072). */
export const RECENT_DAYS = 28;

/**
 * Sedute approvate prima dell'inizio del periodo, divise fra passate (ultimi RECENT_DAYS giorni da oggi: svolte o
 * senza un'attivita' registrata) e ancora in programma. Le bozze restano fuori: l'atleta non le ha mai viste.
 */
export function workoutsBeforePeriod<T extends { status: string; planned_date: string; completed_at: string | null }>(all: T[], fromDate: string, today = todayISO()): { recent: T[]; upcoming: T[] } {
  const before = all.filter((w) => w.status === "approved" && w.planned_date < fromDate);
  const upcoming = before.filter((w) => w.planned_date >= today && !w.completed_at);
  return { recent: before.filter((w) => !upcoming.includes(w) && w.planned_date >= addDaysISO(today, -RECENT_DAYS)), upcoming };
}

/** Sotto questo CTL il carico registrato e' troppo poco per dire qualcosa (ADR 0072). */
export const MIN_CTL = 5;
const LOAD_DAYS = 30;

/** CTL, ATL e TSB degli ultimi 30 giorni, l'ultimo valore di ogni settimana; una frase se lo storico non basta. */
function weeklyLoad(log: { date: string; ctl?: number; atl?: number; tsb?: number }[] | undefined) {
  const cutoff = addDaysISO(todayISO(), -LOAD_DAYS);
  const recent = (log ?? []).filter((e) => e.date >= cutoff && typeof e.ctl === "number").sort((a, b) => a.date.localeCompare(b.date));
  if ((recent.at(-1)?.ctl ?? 0) < MIN_CTL) return "storico di carico insufficiente";
  const byWeek = new Map(recent.map((e) => [weekStartISO(e.date), e]));
  const round = (n: number | undefined) => (typeof n === "number" ? Math.round(n * 10) / 10 : null);
  return [...byWeek].map(([settimana, e]) => ({ settimana, ctl: round(e.ctl), atl: round(e.atl), tsb: round(e.tsb) }));
}

/** Copia senza le percentuali lasciate vuote: un campo vuoto non e' una scelta del coach. */
function withoutEmptyPct<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o ?? {}).filter(([k, v]) => !k.endsWith("_pct") || typeof v === "number")) as T;
}

/**
 * I valori che valgono oggi. Data, test e nota sono della rilevazione da cui viene il passo o l'FTP: una con i soli battiti non
 * deve farli sembrare nuovi. La FC massima serve solo alle zone di Intervals.icu (ADR 0105).
 */
function thresholdForPrompt(log: LogEntry[] | undefined, main: string): Record<string, unknown> | undefined {
  const { vo2max_estimated: _vo2max, max_hr_bpm: _max, ...now } = (latestValues(log) ?? {}) as Record<string, unknown>;
  const from = entryOf(log, main) ?? entryOf(log, "lthr_bpm");
  if (!from) return undefined;
  for (const k of ["date", "source", "test_type", "note"]) if (from[k]) now[k] = from[k]; else delete now[k];
  return now;
}

export function buildAthleteContextForPrompt(profile: AthleteTrainingProfile, recent: PromptWorkout[] = [], reviews: RecentReview[] = [], pace?: PaceContext | null, models?: ZoneModels | null, upcoming: PromptWorkout[] = [], history: TrainingHistory | null = null, pool: PoolLength | null = null) {
  const power = measuresOf(profile.physiological_thresholds).cycling === "power";
  // La periodizzazione deriva dall'obiettivo: a Claude bastano obiettivo, gare e fasi del calendario.
  const { periodization_model: _model, ...goals } = profile.goals ?? {};

  return {
    identity: promptIdentity(profile),
    // Volume, picco e calo non si scrivono piu' a mano: li dice lo storico (ADR 0074).
    // Gli anni di pratica si contano dall'anno in cui ha iniziato (ADR 0095).
    disciplines: (profile.disciplines ?? []).map((d) => ({ sport: d.sport, level: d.level, years_practice: yearsOfPractice(d, profile.meta?.created_at, todayISO()) })),
    storico_allenamento: historyForPrompt(history),
    // Sistema di zone dell'atleta (D-UX-3): le sedute restano entro queste zone.
    zone_per_disciplina: zoneLimits(profile),
    // Lunghezza a cui devono tornare gli step a distanza del nuoto (ADR 0099).
    vasca_m: pool && profile.disciplines?.some((d) => d.sport === "swimming") ? pool : undefined,
    // Intensita' di ogni zona, come la misura il feedback (ADR 0050).
    intensita_per_disciplina: intensityByDiscipline(profile, models ?? resolveZoneModels(null)),
    // Sweet Spot (ADR 0063): solo con la bici in potenza, altrimenti null e Claude non lo usa.
    sweet_spot_bici: power ? `${sweetSpotText((models ?? resolveZoneModels(null)).sweet_spot)} dell'FTP` : null,
    // Solo quando la bici si segue a battiti (ADR 0105).
    bici_a_frequenza: !power && profile.disciplines?.some((d) => d.sport === "cycling") ? true : undefined,
    latest_thresholds: {
      running: thresholdForPrompt(profile.physiological_thresholds?.running?.thresholds_log as LogEntry[] | undefined, "threshold_pace_per_km"),
      cycling: thresholdForPrompt(profile.physiological_thresholds?.cycling?.thresholds_log as LogEntry[] | undefined, "ftp_watts"),
      swimming: latestValues(profile.physiological_thresholds?.swimming?.thresholds_log as LogEntry[] | undefined)
    },
    training_status: {
      lifestyle_factors: profile.training_status?.lifestyle_factors,
      lifestyle_factors_note: profile.training_status?.lifestyle_factors_note,
      carico_settimanale: weeklyLoad(profile.training_status?.load_metrics_log)
    },
    goals: { ...goals, target_events: goals.target_events?.map(({ id: _id, intervals_event_id: _event, ...race }) => withoutEmptyPct(race)) },
    constraints: constraintsForPrompt(profile.constraints),
    methodology_preferences: withoutEmptyPct(profile.methodology_preferences),
    notes_free_text: profile.notes_free_text,
    recent_workouts: recent.map((w) => summarize(w, pace)),
    sedute_in_programma: upcoming.map((w) => summarize(w, pace)),
    recent_reviews: reviews.map(reviewSummaryForPrompt).filter((x) => x !== null)
  };
}

/** Con due settimane tipo (ADR 0110) giorni e attivita' stanno solo nel calendario, che sa gia' quale vale. */
function constraintsForPrompt(c: AthleteTrainingProfile["constraints"]): Record<string, unknown> & { sessions_per_week_target?: number } {
  if (!hasTwoWeeks(c)) return { ...c };
  const { days_available: _days, week_name: _name, second_week: _second, ...rest } = c;
  return { ...rest, settimane_tipo: Object.values(usualNames(c)) };
}
/** Quale settimana tipo ha scelto il coach, settimana per settimana; vuoto con una sola. */
function usualForPrompt(c: AthleteTrainingProfile["constraints"], weeks: PlanWeek[] = []): string {
  const names = usualNames(c);
  const list = weeks.flatMap((w) => (w.usual ? [{ settimana: w.weekStart, tipo: names[w.usual] }] : []));
  return hasTwoWeeks(c) && list.length ? `
Settimane tipo: l'atleta ne ha due e il coach ha scelto quale vale in ogni settimana. Giorni, durate e "attivita_prevista" del calendario sono già quelli giusti. Uno sport va solo nelle settimane in cui il calendario lo prevede, salvo indicazioni diverse del coach:
${JSON.stringify(list)}
` : "";
}

export interface PlanPromptInput {
  weeks: number;
  fromDate: string;
  /** Settimane del piano con la fase del ciclo, riportate nel calendario. */
  planWeeks?: PlanWeek[];
  /** Assenze e limiti, riportati nel calendario senza il motivo (ADR 0097). */
  off?: TimeOff;
  /** Vasca dell'atleta; senza, le distanze del nuoto restano libere. */
  pool?: PoolLength | null;
  reason: string;
  /** Sedute che restano nel periodo (svolte o mantenute dal coach). */
  fixed: PromptWorkout[];
  /** Sedute passate degli ultimi RECENT_DAYS giorni (`workoutsBeforePeriod`). */
  recent: PromptWorkout[];
  /** Sedute approvate ancora da svolgere prima della data di inizio. */
  upcoming?: PromptWorkout[];
  /** Minuti decisi dal coach (`minutesForPrompt`); null: li decide Claude. */
  minutes?: ReturnType<typeof minutesForPrompt> | null;
  /** Gara verso cui va il blocco (`seasonForPrompt`); null se non ce n'e' una. */
  season?: ReturnType<typeof seasonForPrompt>;
  /** Regole di «Minuti e carico»: da qui il riscaldamento minimo della qualita'. */
  rules?: LoadRules;
  /** Settimane di carico dopo settimane leggere o saltate, con il motivo (`cautiousWeeks`). */
  cautious?: ReturnType<typeof cautiousWeeks>;
  /** Ultime sedute di qualita' prima del periodo (`lastQuality`). */
  quality?: PromptWorkout[];
  /** Ultime settimane di allenamento per disciplina; null se non c'e' nessuna attivita'. */
  history?: TrainingHistory | null;
  /** Ultime analisi settimanali (REVIEW_WEEKS) prima della data di inizio. */
  reviews?: RecentReview[];
  /** Scale di passo dell'atleta, per i minuti delle sedute con step a distanza (ADR 0030). */
  pace?: PaceContext | null;
  /** Modelli di zone (Impostazioni), per le intensita' di ogni disciplina (ADR 0050). */
  zoneModels?: ZoneModels | null;
}

/** Versione delle istruzioni fisse e della forma del messaggio: salvata con ogni generazione. */
export const PLAN_PROMPT_VERSION = "3.4.0";

// Regole e formato fissi nel codice (ADR 0020, decisione del coach D-01): il coach modifica solo le
// preferenze metodologiche, che non possono togliere a Claude i dati dell'atleta, i vincoli o il formato.
// Due varianti (ADR 0077): con i minuti decisi dal coach escono sedute a settimana e percentuali di carico, che
// direbbero altro; con la tabella vuota restano le regole con cui Claude sceglie da solo il volume.
const FREE_VOLUME_RULES = `- Rispetta il numero di sedute a settimana dell'atleta (constraints.sessions_per_week_target), se indicato.
- Una settimana con date "assente": true ha meno sedute e meno minuti: non recuperarli negli altri giorni. Dopo sette o più di queste date di fila la prima settimana è più leggera e senza qualità.
- Rispetta la fase di ogni settimana e la variazione di carico indicate nel calendario ("fase", "variazione_carico"), in ogni disciplina: le percentuali sono quelle scelte dal coach per questo atleta.
- Le settimane con fase "tapering" o "gara" preparano la gara indicata nel calendario: rispetta la variazione di carico indicata.
- Per il volume di partenza conta ciò che l'atleta ha fatto davvero: guarda "storico_allenamento" (minuti, km e seduta più lunga di ogni settimana, attività fuori piano comprese), non i minuti previsti. Una settimana con "dati": "mancanti", o una disciplina senza minuti, vuol dire che non ci sono attività registrate, non che l'atleta non si sia allenato. Senza storico parti prudente e segui le indicazioni del coach.`;

const MINUTES_RULES = `- I minuti li ha già decisi il coach: in "Minuti decisi dal coach" ogni settimana ha, per disciplina, i minuti totali ("minuti", lungo compreso), la durata della seduta più lunga ("lungo_min") e il numero di sedute ("sedute"). Sono vincoli e valgono più di qualunque indicazione sul volume, anche nelle preferenze: scrivi quel numero di sedute e fai tornare la somma delle durate.
- La seduta più lunga di una disciplina va nel suo giorno, in "giorno_del_lungo", anche se "attivita_prevista" dice altro; nessun'altra seduta di quella disciplina è più lunga.
- Una disciplina che non compare fra i minuti non ha vincoli: decidi tu se e quanto usarla, guardando "storico_allenamento" e "attivita_prevista".
- Rispetta la fase di ogni settimana ("fase"): decide la qualità, non i minuti. Nel tapering tieni lo stesso numero di sedute e una qualità breve; nella settimana di una gara A una qualità breve, lontana dalla gara; i due giorni prima di una gara B sono facili.
- Una settimana, o uno sport di una settimana, con "senza_qualita": true ha solo lavoro in Z1-Z2: nessuna ripetuta, soglia o Sweet Spot.
- "storico_allenamento" dice com'è andata, non quanto fare. Una settimana con "dati": "mancanti" vuol dire che non ci sono attività registrate, non che l'atleta non si sia allenato.`;

// Come scegliere la qualita' (ADR 0080): valgono per il piano intero e per la sola qualita'.
const QUALITY_RULES = `- Ogni seduta di qualità serve all'obiettivo dell'atleta (goals.primary_objective, poi secondary_objective) e alla gara in "stagione", se c'è. In "objective" scrivi quale capacità allena e perché serve a quell'obiettivo.
- La distribuzione dell'intensità è quella spiegata in "distribuzione_intensita", scelta dal coach per l'atleta: decide quanto lavoro sta sotto, attorno e sopra la soglia nelle settimane di carico. Conta le zone come in "intensita_per_disciplina": è così che il feedback settimanale la misura.
- Si parte dal livello di oggi: "latest_thresholds" e "ultime_qualita", le ultime sedute di qualità come le ha volute il coach, con struttura, esito e RPE. Ogni settimana di carico chiede qualcosa in più dell'ultima qualità riuscita dello stesso tipo: più ripetute, o più lunghe, o più veloci, o con meno recupero, una cosa alla volta. Non riproporre una seduta già riuscita uguale o più facile. Se l'ultima è stata svolta in parte o con RPE da 9 in su, non salire.
- Nelle settimane elencate in "settimane_prudenti" (la prima di carico dopo quello che dice "dopo") sale una cosa sola per disciplina: se cresce la seduta di qualità, la seduta lunga resta tutta facile o con lo stesso lavoro dell'ultima riuscita, e viceversa. Se ne parli nelle note per l'atleta, il motivo è solo quello scritto in "dopo".
- Con una gara in "stagione" il lavoro sopra la soglia e quello a ritmo gara stanno prima di tutto nella disciplina della gara: la distribuzione deve tornare anche guardando solo quella. Metterli in un'altra disciplina non basta.
- Alterna i tipi di qualità fra le settimane, dentro la distribuzione scelta: una progressione fatta solo di soglia, o sempre della stessa seduta, allena una cosa sola.
- Il risultato obiettivo della gara ("passo_obiettivo") dà la direzione, non il ritmo da cui partire. Se è indicata, "zona_passo_obiettivo" è la sua zona di oggi: chiama «ritmo gara» solo un lavoro in quella zona. Avvicinandosi alla gara il lavoro le somiglia di più, per distanza e ritmo, fin dove il livello di oggi e le risposte dell'atleta lo permettono. "fasi_dopo_il_periodo" dice che cosa viene dopo: lascia spazio per crescere ancora.
- Se la gara ha "dislivello_m", conta insieme alla distanza. Quando la salita è una parte importante della gara, avvicinandosi una parte delle ripetute e della seduta lunga nella sua disciplina si fa in salita: scrivilo nelle note o nel "cue", senza indicare percorso o pendenza, che sceglie l'atleta.
- Una seduta di qualità di corsa o bici comincia con almeno i minuti facili indicati in "riscaldamento_minimo_min", prima di allunghi e ripetute. Se i minuti non bastano, togli ripetute o accorcia le sedute facili, non il riscaldamento.
- Minuti, giorni, scarico e gli altri vincoli valgono più di queste regole sulla qualità.`;

const planRules = (withMinutes: boolean) => `Sei un coach esperto di allenamento endurance (corsa, bici, nuoto, palestra). Ricevi i dati di un atleta e un calendario già calcolati da PCoach e prepari le sedute del periodo indicato.

Regole:
- Usa solo le date del calendario con "disponibile": true. Non pianificare nulla nelle altre.
- Se una data ha "evita", rispetta ciò che dice per quello sport: "tutto lo sport" vuol dire nessuna seduta di quello sport in quella data.
- La somma delle durate delle sedute di un giorno non deve superare "durata_massima_min" di quel giorno.
- "attivita_prevista" è l'attività prevista di norma quel giorno della settimana: usala come preferenza per disciplina e tipo di seduta, salvo indicazioni diverse del coach.
${withMinutes ? MINUTES_RULES : FREE_VOLUME_RULES}
- Un corso, una lezione o un'uscita di gruppo in "attivita_prevista" (ad esempio una lezione di nuoto o un running club) resta quella attività: stesso giorno e stessa disciplina, con il suo nome nel titolo, senza inventarne il programma.
${QUALITY_RULES}
- Usa in ogni disciplina solo le zone da Z1 al numero indicato in "zone_per_disciplina": è il sistema di zone impostato per l'atleta, lo stesso del suo account Intervals.icu.
- Sweet Spot: se "sweet_spot_bici" è indicato, uno step di bici in Sweet Spot ha "zone": "SS", senza zone_to, mai Z3, Z4 o Z3-Z4: è la fascia di potenza indicata, a cavallo di Z3 e Z4, e conta metà in ciascuna. Se è null, e in corsa e nuoto, non usare "SS" e non chiamare Sweet Spot una seduta o uno step.
- Se "bici_a_frequenza" è true, l'atleta segue le zone della bici con i battiti, che arrivano tardi: ogni ripetuta di lavoro in bici dura almeno ${MIN_HR_WORK_SECONDS / 60} minuti.
- Nuoto: se "vasca_m" è indicata, "distance_m" di ogni step di nuoto è un suo multiplo.
- Un giorno con il campo "gara" è il giorno di una gara: non pianificare altre sedute quel giorno. Una gara di priorità C è un allenamento: la settimana segue la sua fase e la gara vale come la seduta lunga della sua disciplina.
- Le sedute già fissate nel periodo non vanno ripetute né spostate: pianifica intorno a queste, tenendone conto nel carico.
- "recent_workouts" e "recent_reviews" descrivono com'è andato il periodo precedente, con dati calcolati da PCoach (esiti, minuti svolti, RPE, scostamenti di volume): usali per calibrare il carico, senza ricalcolarli. "nessuna attività registrata" non significa che l'atleta non si sia allenato.
- "sedute_in_programma" sono le sedute già approvate fra oggi e l'inizio del periodo, ancora da svolgere: non ripeterle, tienine conto nel carico.
- Uno step a distanza ha "distance_m" e "duration_sec": null, uno step a tempo il contrario. Il "cue" non ripete la durata o la distanza dello step: la dicono già "duration_sec" o "distance_m".

Restituisci SOLO un oggetto JSON valido (puoi racchiuderlo in un blocco di codice \`\`\`json, oppure scriverlo senza altro testo prima o dopo), con questa struttura esatta:
${TRAINING_PLAN_JSON_SHAPE}`;

/** Regole con la tabella dei minuti vuota, e con i minuti decisi dal coach. */
export const PLAN_RULES = planRules(false);
export const PLAN_RULES_WITH_MINUTES = planRules(true);

export interface PlanPrompt {
  system: string;
  user: string;
  version: string;
}

/** Regole fisse e, in fondo, le preferenze del coach: possono citare {{nome_atleta}}. */
function withPreferences(rules: string, profile: AthleteTrainingProfile, preferences: string): string {
  const prefs = preferences.replaceAll("{{nome_atleta}}", promptName(profile)).trim();
  return prefs
    ? `${rules}

Preferenze metodologiche del coach (non possono cambiare le regole e il formato sopra):
${prefs}`
    : rules;
}

/** Dati dell'atleta con cio' che serve a scegliere la qualita': metodologia spiegata, gara, ultime sedute (ADR 0080). */
function promptContext(profile: AthleteTrainingProfile, input: Omit<PlanPromptInput, "minutes" | "fixed">) {
  const rules = input.rules ?? DEFAULT_LOAD_RULES;
  return {
    ...buildAthleteContextForPrompt(profile, input.recent, input.reviews ?? [], input.pace, input.zoneModels, input.upcoming ?? [], input.history ?? null, input.pool ?? null),
    distribuzione_intensita: methodForPrompt(profile.methodology_preferences?.intensity_distribution_model),
    riscaldamento_minimo_min: { running: rules.warmup_min_running, cycling: rules.warmup_min_cycling },
    settimane_prudenti: input.cautious ?? [],
    stagione: input.season ?? "nessuna gara in programma",
    ultime_qualita: (input.quality ?? []).map((w) => qualityDetail(w, input.pace))
  };
}

/**
 * Prompt della generazione: istruzioni di sistema (regole fisse, formato, preferenze del coach) e
 * messaggio con i dati calcolati. Le preferenze possono citare {{nome_atleta}}; i dati dell'atleta
 * non vengono interpretati come segnaposto.
 */
export function buildPlanPrompt(profile: AthleteTrainingProfile, input: PlanPromptInput, preferences: string): PlanPrompt {
  const toDate = periodEnd(input.fromDate, input.weeks);
  const name = promptName(profile);
  const system = withPreferences(input.minutes ? PLAN_RULES_WITH_MINUTES : PLAN_RULES, profile, preferences);
  // Il giorno della settimana di ogni data e' calcolato qui: Claude lo sbaglia.
  const calendar = planningCalendar(profile.constraints, input.fromDate, toDate, input.planWeeks, input.minutes ? undefined : loadProgressionOf(profile.methodology_preferences), input.off);
  const context = promptContext(profile, input);
  // Con i minuti decisi il totale delle sedute della scheda direbbe altro: valgono quelle per disciplina.
  if (input.minutes && context.constraints) context.constraints = { ...context.constraints, sessions_per_week_target: undefined };
  const user = `Prepara le sedute di ${input.weeks} ${input.weeks === 1 ? "settimana" : "settimane"} per ${name}, dal ${input.fromDate} al ${toDate} compresi.

Dati dell'atleta (profilo, soglie, storico delle ultime settimane, carico recente, sedute approvate degli ultimi ${RECENT_DAYS} giorni con l'esito, sedute ancora in programma prima dell'inizio, riepilogo delle ultime quattro settimane, distribuzione dell'intensità, gara e ultime sedute di qualità):
${JSON.stringify(context, null, 2)}

Motivo della pianificazione indicato dal coach:
${input.reason.trim() || "Nessun motivo indicato."}

Calendario del periodo, già calcolato: per ogni data il giorno della settimana, se l'atleta è disponibile, la durata massima in minuti di quel giorno, l'attività prevista di norma e, se noti, il numero della settimana e la sua fase nel ciclo di carico e scarico${input.minutes ? "" : " e la variazione di carico attesa"}:
${JSON.stringify(calendar)}
${usualForPrompt(profile.constraints, input.planWeeks)}${input.minutes ? `
Minuti decisi dal coach, per settimana e disciplina. Comprendono le sedute già fissate qui sotto:
${JSON.stringify(input.minutes)}
` : ""}
Sedute già fissate nel periodo, da NON ripetere né spostare:
${JSON.stringify(input.fixed.map((w) => summarize(w, input.pace)), null, 2)}`;
  return { system, user, version: PLAN_PROMPT_VERSION };
}

// ---------- Solo la qualita' (ADR 0081) ----------

/** Istruzioni quando Claude riscrive solo le sedute di qualita' gia' in piano. */
export const QUALITY_ONLY_RULES = `Sei un coach esperto di allenamento endurance (corsa, bici, nuoto). Ricevi i dati di un atleta e un piano già scritto, e riscrivi solo le sedute di qualità indicate in "Sedute da riscrivere".

Regole:
- Giorno, disciplina e minuti di ogni seduta sono decisi e non cambiano: la durata totale degli step, recuperi compresi, deve fare i "minuti" indicati. Usa riscaldamento e defaticamento per pareggiare.
- Una seduta con "lunga": true resta la seduta lunga della settimana: la qualità sta dentro il lungo.
- "attuale" è il contenuto di oggi. Riscrivilo se così serve meglio all'obiettivo; se va già bene restituiscilo uguale.
- Le altre sedute del periodo restano come sono: tienine conto, non riscriverle.
- Rispetta la fase di ogni settimana ("fase"): nello scarico pochissimo lavoro intenso, nel tapering e nella settimana di gara una qualità breve.
- "recent_workouts" e "recent_reviews" descrivono com'è andato il periodo precedente. "nessuna attività registrata" non significa che l'atleta non si sia allenato.
${QUALITY_RULES}
- Usa in ogni disciplina solo le zone da Z1 al numero indicato in "zone_per_disciplina".
- Sweet Spot: solo in bici e solo se "sweet_spot_bici" è indicato, con "zone": "SS" senza zone_to.
- Se "bici_a_frequenza" è true, l'atleta segue le zone della bici con i battiti, che arrivano tardi: ogni ripetuta di lavoro in bici dura almeno ${MIN_HR_WORK_SECONDS / 60} minuti.
- Nuoto: se "vasca_m" è indicata, "distance_m" di ogni step di nuoto è un suo multiplo.
- Il "cue" non ripete la durata o la distanza dello step.

Restituisci SOLO un oggetto JSON valido, con questa struttura esatta:
{
  "workouts": [
    {
      "n": 1,
      "title": "nome tecnico breve della seduta",
      "objective": "obiettivo della seduta in una frase",
      "notes": "istruzioni per l'atleta",
      "steps": [
        { "kind": "step", "role": "warmup|work|recovery|steady|cooldown", "duration_sec": 900, "distance_m": null, "zone": "Z2", "zone_to": null, "cue": "" },
        { "kind": "repeat", "count": 4, "label": "Serie principale", "steps": [
          { "kind": "step", "role": "work", "duration_sec": null, "distance_m": 1000, "zone": "Z4", "zone_to": null, "cue": "" },
          { "kind": "step", "role": "recovery", "duration_sec": 150, "distance_m": null, "zone": "Z1", "zone_to": null, "cue": "" }
        ] }
      ]
    }
  ]
}
Regole del formato:
- Una voce per ogni seduta da riscrivere, con il suo "n". JSON compatto, una seduta per riga con la virgola fra una e l'altra, senza i campi null o vuoti.
- Ogni step ha duration_sec (secondi) oppure distance_m (metri), mai entrambi. Una ripetuta contiene solo step.
- Niente percentuali, watt o passi assoluti: solo le zone.`;

export interface QualityPromptInput extends Omit<PlanPromptInput, "minutes" | "fixed"> {
  /** Sedute da riscrivere: l'ordine da' il loro «n». */
  rewrite: PromptWorkout[];
  /** Le altre sedute del periodo, che restano. */
  others: PromptWorkout[];
}

/** Richiesta per la sola qualita': giorni, discipline e minuti sono quelli gia' in piano. */
export function buildQualityPrompt(profile: AthleteTrainingProfile, input: QualityPromptInput, preferences: string): PlanPrompt {
  const minutes = (w: PromptWorkout) => Math.round(workoutTotals(w, input.pace).seconds / 60);
  const all = [...input.rewrite, ...input.others];
  const calendar = planningCalendar(profile.constraints, input.fromDate, periodEnd(input.fromDate, input.weeks), input.planWeeks, undefined, input.off);
  const rewrite = input.rewrite.map((w, i) => {
    const day = calendar.find((d) => d.data === w.planned_date);
    const week = all.filter((x) => x.discipline === w.discipline && weekStartISO(x.planned_date) === weekStartISO(w.planned_date));
    return {
      n: i + 1, data: w.planned_date, giorno: dayName(w.planned_date), disciplina: w.discipline, minuti: minutes(w),
      ...(day?.fase ? { fase: day.fase } : {}), ...(day?.attivita_prevista ? { attivita_prevista: day.attivita_prevista } : {}),
      ...(week.length > 1 && w.discipline !== "swimming" && week.every((x) => x === w || minutes(x) < minutes(w)) ? { lunga: true } : {}),
      attuale: { titolo: w.title, struttura: structureText(w.structure) }
    };
  });
  const user = `Riscrivi ${rewrite.length === 1 ? "la seduta di qualità" : `le ${rewrite.length} sedute di qualità`} di ${promptName(profile)}, dal ${input.fromDate} al ${periodEnd(input.fromDate, input.weeks)}.

Dati dell'atleta:
${JSON.stringify(promptContext(profile, input), null, 2)}

Motivo indicato dal coach:
${input.reason.trim() || "Nessun motivo indicato."}

Sedute da riscrivere:
${JSON.stringify(rewrite)}

Altre sedute del periodo, che restano come sono:
${JSON.stringify(input.others.map((w) => summarize(w, input.pace)))}`;
  return { system: withPreferences(QUALITY_ONLY_RULES, profile, preferences), user, version: PLAN_PROMPT_VERSION };
}

/** Testo unico da incollare a mano in Claude quando la chiave non e' configurata. */
export function promptAsText(p: Pick<PlanPrompt, "system" | "user">): string {
  return `${p.system}

---

${p.user}`;
}
