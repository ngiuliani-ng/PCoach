// Costruzione pura (testabile) del prompt della generazione (ADR 0020): regole fisse e formato nel
// codice, preferenze metodologiche del coach, dati dell'atleta e calendario calcolati da PCoach.
import { addDaysISO, todayISO, TRAINING_PLAN_JSON_SHAPE } from "../constants";
import { weekStartISO } from "@shared/workouts/calendar.ts";
import { hasFtp, zoneLimits, type ZoneDiscipline } from "../domain/athlete";
import type { AthleteTrainingProfile } from "../schema/types.generated";
import { defaultTargetMetric, workoutTotals, zoneLabel, flattenSteps } from "@shared/workouts/structure.ts";
import { domainsText, intensityBands, modelKeyForMetric } from "@shared/workouts/intensity.ts";
import { resolveZoneModels, sweetSpotText, type ZoneModels } from "@shared/workouts/zoneModels.ts";
import type { ZoneCount } from "@shared/workouts/zones.ts";
import type { WorkoutContent } from "@shared/workouts/structure.ts";
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { dayName, planningCalendar } from "../domain/availability";
import { periodEnd, type PlanWeek } from "../domain/planWeeks";
import type { minutesForPrompt } from "../domain/minutesPlan";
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

/** Analisi settimanale calcolata da PCoach (feedback_input), anche non ancora approvata (decisione D-09). */
export interface RecentReview {
  period_start: string;
  period_end: string;
  input: FeedbackInput;
}

type DisciplineVolume = { planned_min: number; matched_min: number; extra_min?: number; observed_min?: number; volume_ratio: number | null; deviation: { direction: string; level: string } | null };

/** Settimane di riepilogo inviate a Claude e mostrate al coach prima di generare (ADR 0067). */
export const REVIEW_WEEKS = 4;

/** Sedute svolte e minuti realmente svolti in una settimana, attivita' fuori piano comprese; null se il contratto e' incompleto. */
export function reviewFacts(r: RecentReview): { start: string; end: string; done: number; assigned: number; minutes: number } | null {
  const m = r.input?.metrics;
  if (!m?.sessions) return null;
  const volumes = Object.values((m.by_discipline ?? {}) as Record<string, DisciplineVolume>);
  return {
    start: r.period_start, end: r.period_end, done: m.sessions.completed + m.sessions.partial, assigned: m.sessions.assigned,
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
    weight_kg: weight_kg ?? null
  };
}

/** Intensita' bassa, media e alta di ogni disciplina con zone, dal modello della sua metrica (ADR 0050):
 * le stesse fasce con cui il feedback misura la distribuzione. */
function intensityByDiscipline(profile: AthleteTrainingProfile, models: ZoneModels): Record<ZoneDiscipline, string> {
  const limits = zoneLimits(profile);
  const ftp = hasFtp(profile);
  const out = {} as Record<ZoneDiscipline, string>;
  for (const d of ["running", "cycling", "swimming"] as ZoneDiscipline[]) {
    out[d] = domainsText(intensityBands(models, modelKeyForMetric(d, defaultTargetMetric(d, ftp)), limits[d] as ZoneCount));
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

export function buildAthleteContextForPrompt(profile: AthleteTrainingProfile, recent: PromptWorkout[] = [], reviews: RecentReview[] = [], pace?: PaceContext | null, models?: ZoneModels | null, upcoming: PromptWorkout[] = [], history: TrainingHistory | null = null) {
  const latestThreshold = <T extends { date: string }>(log: T[] | undefined): T | undefined =>
    log && log.length ? [...log].sort((a, b) => a.date.localeCompare(b.date)).at(-1) : undefined;
  const { vo2max_estimated: _vo2max, ...running } = latestThreshold(profile.physiological_thresholds?.running?.thresholds_log) ?? {};
  // La periodizzazione deriva dall'obiettivo: a Claude bastano obiettivo, gare e fasi del calendario.
  const { periodization_model: _model, ...goals } = profile.goals ?? {};

  return {
    identity: promptIdentity(profile),
    // Volume, picco e calo non si scrivono piu' a mano: li dice lo storico (ADR 0074).
    disciplines: (profile.disciplines ?? []).map(({ sport, level, years_practice }) => ({ sport, level, years_practice })),
    storico_allenamento: historyForPrompt(history),
    // Sistema di zone dell'atleta (D-UX-3): le sedute restano entro queste zone.
    zone_per_disciplina: zoneLimits(profile),
    // Intensita' di ogni zona, come la misura il feedback (ADR 0050).
    intensita_per_disciplina: intensityByDiscipline(profile, models ?? resolveZoneModels(null)),
    // Sweet Spot (ADR 0063): solo con la bici in potenza, altrimenti null e Claude non lo usa.
    sweet_spot_bici: hasFtp(profile) ? `${sweetSpotText((models ?? resolveZoneModels(null)).sweet_spot)} dell'FTP` : null,
    latest_thresholds: {
      running: Object.keys(running).length ? running : undefined,
      cycling: latestThreshold(profile.physiological_thresholds?.cycling?.thresholds_log),
      swimming: latestThreshold(profile.physiological_thresholds?.swimming?.thresholds_log)
    },
    training_status: {
      lifestyle_factors: profile.training_status?.lifestyle_factors,
      lifestyle_factors_note: profile.training_status?.lifestyle_factors_note,
      carico_settimanale: weeklyLoad(profile.training_status?.load_metrics_log)
    },
    goals: { ...goals, target_events: goals.target_events?.map(withoutEmptyPct) },
    constraints: profile.constraints,
    methodology_preferences: withoutEmptyPct(profile.methodology_preferences),
    notes_free_text: profile.notes_free_text,
    recent_workouts: recent.map((w) => summarize(w, pace)),
    sedute_in_programma: upcoming.map((w) => summarize(w, pace)),
    recent_reviews: reviews.map(reviewSummaryForPrompt).filter((x) => x !== null)
  };
}

export interface PlanPromptInput {
  weeks: number;
  fromDate: string;
  /** Settimane del piano con la fase del ciclo, riportate nel calendario. */
  planWeeks?: PlanWeek[];
  reason: string;
  /** Sedute che restano nel periodo (svolte o mantenute dal coach). */
  fixed: PromptWorkout[];
  /** Sedute passate degli ultimi RECENT_DAYS giorni (`workoutsBeforePeriod`). */
  recent: PromptWorkout[];
  /** Sedute approvate ancora da svolgere prima della data di inizio. */
  upcoming?: PromptWorkout[];
  /** Minuti decisi dal coach (`minutesForPrompt`); null: li decide Claude. */
  minutes?: ReturnType<typeof minutesForPrompt> | null;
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
export const PLAN_PROMPT_VERSION = "2.11.0";

// Regole e formato fissi nel codice (ADR 0020, decisione del coach D-01): il coach modifica solo le
// preferenze metodologiche, che non possono togliere a Claude i dati dell'atleta, i vincoli o il formato.
// Due varianti (ADR 0077): con i minuti decisi dal coach escono sedute a settimana e percentuali di carico, che
// direbbero altro; con la tabella vuota restano le regole con cui Claude sceglie da solo il volume.
const FREE_VOLUME_RULES = `- Rispetta il numero di sedute a settimana dell'atleta (constraints.sessions_per_week_target), se indicato.
- Rispetta la fase di ogni settimana e la variazione di carico indicate nel calendario ("fase", "variazione_carico"), in ogni disciplina: le percentuali sono quelle scelte dal coach per questo atleta.
- Le settimane con fase "tapering" o "gara" preparano la gara indicata nel calendario: rispetta la variazione di carico indicata.
- Per il volume di partenza conta ciò che l'atleta ha fatto davvero: guarda "storico_allenamento" (minuti, km e seduta più lunga di ogni settimana, attività fuori piano comprese), non i minuti previsti. Una settimana con "dati": "mancanti", o una disciplina senza minuti, vuol dire che non ci sono attività registrate, non che l'atleta non si sia allenato. Senza storico parti prudente e segui le indicazioni del coach.`;

const MINUTES_RULES = `- I minuti li ha già decisi il coach: in "Minuti decisi dal coach" ogni settimana ha, per disciplina, i minuti totali ("minuti", lungo compreso), la durata della seduta più lunga ("lungo_min") e il numero di sedute ("sedute"). Sono vincoli e valgono più di qualunque indicazione sul volume, anche nelle preferenze: scrivi quel numero di sedute e fai tornare la somma delle durate.
- La seduta più lunga di una disciplina va nel suo giorno, in "giorno_del_lungo", anche se "attivita_prevista" dice altro; nessun'altra seduta di quella disciplina è più lunga.
- Una disciplina che non compare fra i minuti non ha vincoli: decidi tu se e quanto usarla, guardando "storico_allenamento" e "attivita_prevista".
- Rispetta la fase di ogni settimana ("fase"): decide la qualità, non i minuti. Nel tapering tieni lo stesso numero di sedute e una qualità breve; nella settimana di una gara A una qualità breve, lontana dalla gara; i due giorni prima di una gara B sono facili.
- Una settimana con "senza_qualita": true ha solo lavoro in Z1-Z2: nessuna ripetuta, soglia o Sweet Spot.
- "storico_allenamento" dice com'è andata, non quanto fare. Una settimana con "dati": "mancanti" vuol dire che non ci sono attività registrate, non che l'atleta non si sia allenato.`;

const planRules = (withMinutes: boolean) => `Sei un coach esperto di allenamento endurance (corsa, bici, nuoto, palestra). Ricevi i dati di un atleta e un calendario già calcolati da PCoach e prepari le sedute del periodo indicato.

Regole:
- Usa solo le date del calendario con "disponibile": true. Non pianificare nulla nelle altre.
- La somma delle durate delle sedute di un giorno non deve superare "durata_massima_min" di quel giorno.
- "attivita_prevista" è l'attività prevista di norma quel giorno della settimana: usala come preferenza per disciplina e tipo di seduta, salvo indicazioni diverse del coach.
${withMinutes ? MINUTES_RULES : FREE_VOLUME_RULES}
- Rispetta la distribuzione dell'intensità scelta per l'atleta (methodology_preferences.intensity_distribution_model), contando le zone come in "intensita_per_disciplina": è così che il feedback settimanale la misura. "piramidale" vuol dire minuti in intensità bassa > media > alta nella settimana.
- Usa in ogni disciplina solo le zone da Z1 al numero indicato in "zone_per_disciplina": è il sistema di zone impostato per l'atleta, lo stesso del suo account Intervals.icu.
- Sweet Spot: se "sweet_spot_bici" è indicato, uno step di bici in Sweet Spot ha "zone": "SS", senza zone_to, mai Z3, Z4 o Z3-Z4: è la fascia di potenza indicata, a cavallo di Z3 e Z4, e conta metà in ciascuna. Se è null, e in corsa e nuoto, non usare "SS" e non chiamare Sweet Spot una seduta o uno step.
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

/**
 * Prompt della generazione: istruzioni di sistema (regole fisse, formato, preferenze del coach) e
 * messaggio con i dati calcolati. Le preferenze possono citare {{nome_atleta}}; i dati dell'atleta
 * non vengono interpretati come segnaposto.
 */
export function buildPlanPrompt(profile: AthleteTrainingProfile, input: PlanPromptInput, preferences: string): PlanPrompt {
  const toDate = periodEnd(input.fromDate, input.weeks);
  const name = promptName(profile);
  const prefs = preferences.replaceAll("{{nome_atleta}}", name).trim();
  const rules = input.minutes ? PLAN_RULES_WITH_MINUTES : PLAN_RULES;
  const system = prefs
    ? `${rules}

Preferenze metodologiche del coach (non possono cambiare le regole e il formato sopra):
${prefs}`
    : rules;
  // Il giorno della settimana di ogni data e' calcolato qui: Claude lo sbaglia.
  const calendar = planningCalendar(profile.constraints, input.fromDate, toDate, input.planWeeks, input.minutes ? undefined : loadProgressionOf(profile.methodology_preferences));
  const context = buildAthleteContextForPrompt(profile, input.recent, input.reviews ?? [], input.pace, input.zoneModels, input.upcoming ?? [], input.history ?? null);
  // Con i minuti decisi il totale delle sedute della scheda direbbe altro: valgono quelle per disciplina.
  if (input.minutes && context.constraints) context.constraints = { ...context.constraints, sessions_per_week_target: undefined };
  const user = `Prepara le sedute di ${input.weeks} ${input.weeks === 1 ? "settimana" : "settimane"} per ${name}, dal ${input.fromDate} al ${toDate} compresi.

Dati dell'atleta (profilo, soglie, storico delle ultime settimane, carico recente, sedute approvate degli ultimi ${RECENT_DAYS} giorni con l'esito, sedute ancora in programma prima dell'inizio, riepilogo delle ultime quattro settimane):
${JSON.stringify(context, null, 2)}

Motivo della pianificazione indicato dal coach:
${input.reason.trim() || "Nessun motivo indicato."}

Calendario del periodo, già calcolato: per ogni data il giorno della settimana, se l'atleta è disponibile, la durata massima in minuti di quel giorno, l'attività prevista di norma e, se noti, il numero della settimana e la sua fase nel ciclo di carico e scarico${input.minutes ? "" : " e la variazione di carico attesa"}:
${JSON.stringify(calendar)}
${input.minutes ? `
Minuti decisi dal coach, per settimana e disciplina. Comprendono le sedute già fissate qui sotto:
${JSON.stringify(input.minutes)}
` : ""}
Sedute già fissate nel periodo, da NON ripetere né spostare:
${JSON.stringify(input.fixed.map((w) => summarize(w, input.pace)), null, 2)}`;
  return { system, user, version: PLAN_PROMPT_VERSION };
}

/** Testo unico da incollare a mano in Claude quando la chiave non e' configurata. */
export function promptAsText(p: PlanPrompt): string {
  return `${p.system}

---

${p.user}`;
}
