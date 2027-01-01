// Cosa richiede un'azione del coach, per tutti gli atleti (decisione del coach D-01): la pagina iniziale
// «Da fare» e il contatore della barra laterale. Chiave, zone e soglie rispetto a Intervals.icu vengono
// dall'ultimo controllo salvato in athlete_checks (ogni 30 minuti e all'apertura della scheda, ADR 0037).
// Funzione pura, testata in todo.test.ts.
import type { RouteLocationRaw } from "vue-router";
import { addDaysISO, weekdayName, weekStartISO } from "@shared/workouts/calendar.ts";
import type { StoredWeekMeta } from "@shared/workouts/planWeek.ts";
import { disciplineOfProblem, isHeartProblem, isWholeProblem, missingValues, usesZones } from "@shared/workouts/icuDiff.ts";
import { usesSweetSpot, type WorkoutContent } from "@shared/workouts/structure.ts";
import type { ProfileLike } from "@shared/workouts/thresholds.ts";
import { formatDate } from "../constants";
import { raceEvents } from "./planWeeks";
import { claudeErrorText } from "./claudeErrors";
import { raceChanges, raceChangesFrom } from "./raceChanges";
import { unsentOf, type Linked, type Rows, type SendableWorkout } from "./sendPlan";

export interface TodoWorkout extends Partial<Pick<WorkoutContent, "discipline" | "primary_target" | "structure">> {
  id: string;
  athlete_id: string;
  planned_date: string;
  title: string;
  status: string;
  needs_review: string | null;
}

export interface TodoReview {
  id: string;
  athlete_id: string;
  period_start: string;
  revision: number;
  status: string;
  error: string | null;
}

/** Ultimo controllo di un atleta su Intervals.icu (tabella athlete_checks). */
export interface TodoCheck {
  athlete_id: string;
  checked_at: string;
  key_status: string;
  zone_problems: string[];
  threshold_problems: string[];
}

/** Piano attivo di un atleta. */
export interface TodoPlan {
  athlete_id: string;
  end_date: string | null;
  weeks_meta: StoredWeekMeta[] | null;
}

/** Sedute dei prossimi giorni confrontate con cio' che e' su Intervals.icu (ADR 0082). */
export interface TodoSync {
  /** Approvate e non svolte, con il contenuto. */
  approved: (SendableWorkout & { athlete_id: string })[];
  /** Sostituite e annullate, per le rimozioni e per seguire chi le sostituisce. */
  closed: (Linked & { athlete_id: string })[];
  rows: Rows;
}

export interface TodoLink {
  text: string;
  to: RouteLocationRaw;
}

export interface TodoItem {
  key: string;
  /** "err": qualcosa e' fallito; "warn": va sistemato; "info": aspetta solo un'approvazione. */
  tone: "err" | "warn" | "info";
  title: string;
  detail?: string;
  links: TodoLink[];
}

export interface AthleteTodo {
  id: string;
  name: string;
  items: TodoItem[];
  /** Le sedute raggruppate contano una per una, come nella tab Anomalie. */
  count: number;
}

export interface TodoInput {
  athletes: { id: string; name: string; profile: ProfileLike & { goals?: { target_events?: Parameters<typeof raceEvents>[0] } | null; integrations?: { intervals_icu_api_key?: string | null } | null } }[];
  workouts: TodoWorkout[];
  /** Id delle sedute con l'ultimo invio a Intervals.icu non riuscito. */
  syncErrors: Set<string>;
  reviews: TodoReview[];
  checks?: TodoCheck[];
  /** Piani attivi; assente finche' non sono letti, per non dire «Nessun piano» a tutti. */
  plans?: TodoPlan[] | null;
  /** Assente finche' non e' letto. */
  sync?: TodoSync | null;
  today: string;
}

/** Settimane di feedback considerate: le stesse della tab Anomalie. */
export const TODO_FEEDBACK_WEEKS = 4;
/** Le bozze da approvare contano se cadono entro questi giorni. */
export const TODO_DRAFT_DAYS = 14;
/** Un piano da fare si segnala quando quello attivo finisce entro questi giorni (ADR 0076). */
export const TODO_PLAN_DAYS = 7;
/** Le sedute non inviate contano se cadono entro questi giorni (ADR 0082). */
export const TODO_SEND_DAYS = 14;

/** Il controllo salva lo Sweet Spot insieme alle zone; «SS» e' di un controllo di prima della 1.42.0. */
export const isSweetSpotProblem = (problem: string) => /, (SS|Sweet Spot):/.test(problem);

/** Il numero di zone e' diverso, non i loro limiti. */
export const isZoneCountProblem = (problem: string) => /: \d+ zone in PCoach/.test(problem);

/** Le sedute, fra quelle date, che usano il valore di una differenza: solo loro si fermano (ADR 0096). */
export function usingProblem<T extends TodoWorkout>(problem: string, workouts: T[]): T[] {
  const sport = disciplineOfProblem(problem);
  const metric = isHeartProblem(problem) ? "hr" : sport === "cycling" ? "power" : "pace";
  return workouts.filter((w) => w.discipline === sport && (w.primary_target === metric || isWholeProblem(problem)) && (isSweetSpotProblem(problem) ? usesSweetSpot(w.structure ?? null) : usesZones(w)));
}

const athleteRoute = (id: string, tab: string, query?: Record<string, string>): RouteLocationRaw => ({ name: "athlete", params: { id, tab }, query });
const workoutText = (w: TodoWorkout) => `${formatDate(w.planned_date, false)}, ${w.title || "Seduta senza nome"}`;
const ORDER = { err: 0, warn: 1, info: 2 } as const;

export function buildTodo(input: TodoInput): AthleteTodo[] {
  const { today } = input;
  const out: AthleteTodo[] = [];
  for (const a of input.athletes) {
    const items: TodoItem[] = [];

    // Feedback: l'ultima revisione di ogni settimana recente.
    const latest = new Map<string, TodoReview>();
    for (const r of input.reviews.filter((x) => x.athlete_id === a.id && x.status !== "superseded")) {
      const prev = latest.get(r.period_start);
      if (!prev || r.revision > prev.revision) latest.set(r.period_start, r);
    }
    const weeks = [...latest.keys()].sort().reverse().slice(0, TODO_FEEDBACK_WEEKS);
    for (const week of weeks) {
      const r = latest.get(week)!;
      const label = `settimana del ${formatDate(week, false)}`;
      const to = athleteRoute(a.id, "feedback", { feedback: r.id });
      if (r.status === "draft") items.push({ key: `review-${r.id}`, tone: "info", title: `Feedback della ${label} da approvare`, links: [{ text: "Apri il feedback", to }] });
      else if (r.status === "analysis_failed" || r.status === "generation_failed") {
        items.push({ key: `review-${r.id}`, tone: "err", title: `Feedback della ${label} non preparato`, detail: r.error ? claudeErrorText(r.error) : undefined, links: [{ text: "Apri il feedback", to }] });
      }
    }

    // Intervals.icu: chiave, zone e soglie dall'ultimo controllo (ADR 0037).
    const check = input.checks?.find((c) => c.athlete_id === a.id);
    if (check?.key_status === "invalid") {
      items.push({ key: "icu-key", tone: "err", title: "Chiave Intervals.icu non valida", detail: "PCoach non invia le sedute e non legge carico, zone e attività.",
        links: [{ text: "Cambia la chiave nella scheda", to: athleteRoute(a.id, "profilo", { sezione: "sec-intervals" }) }] });
    } else if (check?.key_status === "valid") {
      // Solo cio' che tocca almeno una seduta da oggi in poi.
      const ahead = input.workouts.filter((w) => w.athlete_id === a.id && w.planned_date >= today);
      const touching = (list: string[]) => list.filter((p) => usingProblem(p, ahead).length);
      const zones = touching(check.zone_problems);
      const thresholds = touching(check.threshold_problems);
      if (zones.length) {
        items.push({ key: "icu-zones", tone: "warn", title: zones.every(isSweetSpotProblem) ? "Sweet Spot diverso da Intervals.icu" : "Zone diverse da Intervals.icu", detail: zones.join("; "),
          links: [{ text: "Sistemale nelle Anomalie", to: athleteRoute(a.id, "anomalie") }] });
      }
      if (thresholds.length) {
        items.push({ key: "icu-thresholds", tone: "warn", title: "Soglie diverse da Intervals.icu", detail: thresholds.join("; "),
          links: [{ text: "Sistemale nelle Anomalie", to: athleteRoute(a.id, "anomalie") }] });
      }
    }

    // Scheda: soglie mancanti.
    for (const { sport, metric, name } of missingValues(a.profile, input.workouts.filter((w) => w.athlete_id === a.id && w.planned_date >= today))) {
      items.push({ key: metric === "hr" ? `missing-${sport}-hr` : `missing-${sport}`, tone: "warn", title: `Manca ${name}`, links: [{ text: "Aggiungila nella scheda", to: athleteRoute(a.id, "profilo", { sezione: "sec-soglie", disciplina: sport }) }] });
    }

    // Piano da fare e gare cambiate (ADR 0076): aprono il dialogo giusto, non generano nulla.
    if (input.plans) {
      const plan = input.plans.find((p) => p.athlete_id === a.id);
      const end = plan?.end_date ?? null;
      if (!plan) {
        items.push({ key: "plan", tone: "warn", title: "Piano da fare", detail: "Non c'è un piano.", links: [{ text: "Genera il piano", to: athleteRoute(a.id, "piano", { dialogo: "genera" }) }] });
      } else if (end && end <= addDaysISO(today, TODO_PLAN_DAYS)) {
        const over = end < today;
        items.push({ key: "plan", tone: over ? "warn" : "info", title: "Piano da fare", detail: `Il piano ${over ? "è finito" : "finisce"} ${weekdayName(end)} ${formatDate(end, false)}.`,
          links: [{ text: "Prosegui il piano", to: athleteRoute(a.id, "piano", { dialogo: "prosegui" }) }] });
      }
      const races = raceEvents(a.profile?.goals?.target_events);
      const changes = raceChanges(plan?.weeks_meta ?? [], races, today);
      if (changes) items.push({ key: "races", tone: "warn", title: "Gare cambiate", detail: changes, links: [{ text: "Ripianifica", to: athleteRoute(a.id, "piano", { dialogo: "ripianifica", da: raceChangesFrom(plan?.weeks_meta ?? [], races, today)! }) }] });
    }

    // Sedute.
    const mine = input.workouts.filter((w) => w.athlete_id === a.id);
    const failed = mine.filter((w) => input.syncErrors.has(w.id));
    if (failed.length) {
      items.push({
        key: "sync-error", tone: "err",
        title: failed.length === 1 ? "Un invio a Intervals.icu non riuscito" : `${failed.length} invii a Intervals.icu non riusciti`,
        links: failed.map((w) => ({ text: workoutText(w), to: athleteRoute(a.id, "piano", { seduta: w.id }) }))
      });
    }
    // Senza chiave, o con una chiave non valida, non si puo' inviare: lo dicono gia' il Piano e la voce sulla chiave.
    if (input.sync && a.profile?.integrations?.intervals_icu_api_key?.trim() && check?.key_status !== "invalid") {
      const of = <T extends { athlete_id: string }>(list: T[]) => list.filter((w) => w.athlete_id === a.id);
      const { create, update, remove } = unsentOf(of(input.sync.approved), of(input.sync.closed), input.sync.rows, today, addDaysISO(today, TODO_SEND_DAYS));
      if (create.length || update.length || remove.length) {
        const dates = [...[...create, ...update].map((w) => w.planned_date), ...remove.map((id) => input.sync!.rows[id]!.synced_date!)];
        const starts = [...new Set(dates.map(weekStartISO))].sort();
        items.push({
          key: "unsent", tone: "warn", title: "Sedute approvate non inviate",
          detail: `Su Intervals.icu: ${[
            ...(create.length ? [`${create.length} mai ${create.length === 1 ? "inviata" : "inviate"}`] : []),
            ...(update.length ? [`${update.length} da aggiornare`] : []),
            ...(remove.length ? [`${remove.length} da rimuovere`] : [])
          ].join(", ")}.`,
          links: starts.map((w) => ({ text: `Sincronizza la settimana del ${formatDate(w, false)}`, to: athleteRoute(a.id, "piano", { settimana: w, dialogo: "sincronizza" }) }))
        });
      }
    }
    const toVerify = mine.filter((w) => w.needs_review);
    if (toVerify.length) {
      items.push({
        key: "needs-review", tone: "warn",
        title: toVerify.length === 1 ? "Una seduta da verificare" : `${toVerify.length} sedute da verificare`,
        links: toVerify.map((w) => ({ text: workoutText(w), to: athleteRoute(a.id, "piano", { seduta: w.id }) }))
      });
    }
    // Una bozza di un giorno passato non si può più approvare per tempo: non è una cosa da fare.
    const drafts = mine.filter((w) => w.status === "draft" && !w.needs_review && w.planned_date >= today && w.planned_date <= addDaysISO(today, TODO_DRAFT_DAYS)).sort((x, y) => x.planned_date.localeCompare(y.planned_date));
    if (drafts.length) {
      items.push({
        key: "drafts", tone: "info",
        title: drafts.length === 1 ? "Una seduta in bozza da approvare" : `${drafts.length} sedute in bozza da approvare`,
        detail: `Dal ${formatDate(drafts[0].planned_date, false)}: finché non ${drafts.length === 1 ? "la approvi non va" : "le approvi non vanno"} su Intervals.icu.`,
        links: [{ text: "Apri il piano", to: athleteRoute(a.id, "piano", { settimana: drafts[0].planned_date }) }]
      });
    }

    if (!items.length) continue;
    items.sort((x, y) => ORDER[x.tone] - ORDER[y.tone]);
    const count = items.reduce((n, i) => n + (i.key === "sync-error" || i.key === "needs-review" ? i.links.length : 1), 0);
    out.push({ id: a.id, name: a.name, items, count });
  }
  // Prima gli atleti con la voce piu' grave (errore, poi da sistemare, poi da approvare), poi per nome
  // (ADR 0057): un invio fallito non resta in fondo sotto atleti che hanno solo cose da approvare.
  return out.sort((x, y) => ORDER[x.items[0].tone] - ORDER[y.items[0].tone] || x.name.localeCompare(y.name, "it"));
}
