// Dati della pagina «Da fare» per tutti gli atleti (D-01): sedute attive non svolte, piani attivi, invii non
// riusciti e feedback delle ultime settimane. Si rilegge a ogni cambio di pagina, cosi' quello che il
// coach sistema in una scheda sparisce dalla home e dal contatore nella barra laterale.
import { defineStore } from "pinia";
import { supabase } from "../services/supabase";
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import { readProblem } from "@shared/workouts/icuDiff.ts";
import { todayISO, fullName } from "../constants";
import type { SyncRow } from "@shared/workouts/sync.ts";
import type { SessionResult } from "@shared/feedback/types.ts";
import { buildSquad, lastWeekStart, type SquadInput, type SquadRow, type WeekWorkout } from "../domain/squad";
import type { Rows } from "../domain/sendPlan";
import { REMEMBER_MS, requestState, type RequestRow } from "../domain/planRequest";
import { nextUi } from "../composables/useNextUi";
import { buildTodo, type TodoInput, TODO_FEEDBACK_WEEKS, TODO_SEND_DAYS, type AthleteTodo, type TodoCheck, type TodoPlan, type TodoReview, type TodoSync, type TodoWorkout } from "../domain/todo";
import { useAbsencesStore } from "./absences";
import { useAccessStore } from "./access";
import { useRacesStore } from "./races";
import { useProposalsStore } from "./proposals";
import { useReportsStore } from "./reports";
import { useAthletesStore } from "./athletes";

const rowsOf = (data: unknown[] | null): Rows => Object.fromEntries((data ?? []).map((x) => [(x as SyncRow).workout_id, x as SyncRow]));
/** Letture partite: vale solo l'ultima, anche se una prima arriva dopo. */
let reads = 0;
/** Una proposta in preparazione arriva da sola: si rilegge finche' non c'e' (ADR 0094). */
const REQUEST_POLL_MS = 15_000;
let again: ReturnType<typeof setTimeout> | undefined;
const REQUEST_COLUMNS = "id, athlete_id, kind, from_date, weeks, status, model, error, created_at";

export const useTodoStore = defineStore("todo", {
  state: () => ({
    workouts: [] as TodoWorkout[],
    syncErrors: new Set<string>(),
    reviews: [] as TodoReview[],
    checks: [] as TodoCheck[],
    /** null finche' non sono letti. */
    plans: null as TodoPlan[] | null,
    sync: null as TodoSync | null,
    /** Settimana conclusa, per Squadra (ADR 0091); null finche' non e' letta o con l'interfaccia di prima. */
    lastWeek: null as ({ start: string } & NonNullable<SquadInput["lastWeek"]>) | null,
    /** Piani chiesti a Claude, aperti o andati male nell'ultimo giorno (ADR 0094). */
    requests: [] as RequestRow[],
    loaded: false,
    error: ""
  }),
  getters: {
    input(state): TodoInput {
      const athletes = useAthletesStore();
      return {
        athletes: athletes.sortedList.map((a) => ({ id: a.id, name: fullName(athletes.athletes[a.id]?.identity) || a.name, profile: athletes.athletes[a.id] as never })),
        workouts: state.workouts,
        syncErrors: state.syncErrors,
        reviews: state.reviews,
        checks: state.checks,
        plans: state.plans,
        sync: state.sync,
        today: todayISO()
      };
    },
    list(): AthleteTodo[] {
      return buildTodo(this.input);
    },
    /** Righe di Squadra, nell'ordine in cui si guardano. */
    squad(): SquadRow[] {
      const { absences, found, limits } = useAbsencesStore();
      const races = useRacesStore();
      const access = useAccessStore();
      const withdrawn = new Set(Object.keys(access.rows).filter((id) => access.hasWithdrawn(id)));
      return buildSquad({ ...this.input, withdrawn, reports: useReportsStore().rows, proposals: useProposalsStore().rows, off: { absences, found, limits }, races: races.loaded ? { rows: races.rows, found: Object.fromEntries(Object.entries(races.checks).map(([id, c]) => [id, c.races_found ?? []])) } : undefined, lastWeek: this.lastWeek, requests: this.requests, now: Date.now() });
    }
  },
  actions: {
    /** «Esci»: via i dati dalla memoria, anche quelli di una lettura già partita. */
    forget() {
      reads++;
      clearTimeout(again);
      this.$reset();
    },
    async refresh() {
      if (!supabase) return;
      const since = addDaysISO(weekStartISO(todayISO()), -7 * (TODO_FEEDBACK_WEEKS + 1));
      const today = todayISO();
      const mine = ++reads;
      void useAbsencesStore().refresh();
      void useRacesStore().refresh();
      void useAccessStore().refresh();
      if (nextUi.value) { void useReportsStore().refresh(); void useProposalsStore().refresh(); }
      const start = lastWeekStart(today);
      const end = addDaysISO(start, 6);
      const none = Promise.resolve({ data: null, error: null });
      const [w, s, r, c, p, approved, closed, rows, week, weekRows, judged, answered, asked] = await Promise.all([
        supabase.from("workouts").select("id, athlete_id, planned_date, title, status, needs_review, discipline, primary_target, structure").in("status", ["draft", "approved"]).is("completed_at", null),
        supabase.from("workout_sync").select("workout_id").eq("state", "error"),
        supabase.from("weekly_reviews").select("id, athlete_id, period_start, revision, status, error").gte("period_start", since),
        supabase.from("athlete_checks").select("athlete_id, checked_at, key_status, zone_problems, threshold_problems"),
        supabase.from("training_plans").select("athlete_id, end_date, weeks_meta").eq("status", "active"),
        // Sedute approvate non inviate (ADR 0082): il contenuto serve a riconoscere quelle da aggiornare.
        supabase.from("workouts").select("id, athlete_id, planned_date, discipline, title, objective, notes_for_athlete, duration_min, structure, primary_target, status, revision, completed_at, needs_review, superseded_by")
          .eq("status", "approved").is("completed_at", null).gte("planned_date", today).lte("planned_date", addDaysISO(today, TODO_SEND_DAYS)),
        supabase.from("workouts").select("id, athlete_id, status, superseded_by").in("status", ["superseded", "cancelled"]).gte("planned_date", today),
        supabase.from("workout_sync").select("*, workouts!inner(planned_date)").gte("workouts.planned_date", today),
        nextUi.value ? supabase.from("workouts").select("id, athlete_id, planned_date, discipline, absence_id, status, completed_at, completion_outcome").in("status", ["draft", "approved"]).gte("planned_date", start).lte("planned_date", end) : none,
        nextUi.value ? supabase.from("workout_sync").select("*, workouts!inner(planned_date)").gte("workouts.planned_date", start).lte("workouts.planned_date", end) : none,
        nextUi.value ? supabase.from("weekly_reviews").select("sessions:input->sessions").eq("period_start", start).neq("status", "superseded") : none,
        // Risposta arrivata, o richiesta dell'ultimo giorno. Il testo di Claude non serve: basta sapere che c'e'.
        nextUi.value ? supabase.from("plan_generations").select(REQUEST_COLUMNS).eq("status", "proposed").not("raw_response", "is", null).gte("from_date", today) : none,
        nextUi.value ? supabase.from("plan_generations").select(REQUEST_COLUMNS).gte("created_at", new Date(Date.now() - REMEMBER_MS).toISOString()) : none
      ]);
      if (mine !== reads) return;
      clearTimeout(again);
      // Anche dopo una lettura non riuscita: la proposta in preparazione si aspetta ancora.
      const waitMore = () => { if (this.requests.some((x) => requestState(x, today, Date.now()) === "waiting")) again = setTimeout(() => void this.refresh(), REQUEST_POLL_MS); };
      if ([w, s, r, c, p, approved, closed, rows, week, weekRows, judged, answered, asked].some((x) => x.error)) {
        this.error = "Non riesco a leggere cosa c'è da fare: controlla la connessione e riprova.";
        return waitMore();
      }
      this.error = "";
      this.workouts = (w.data ?? []) as TodoWorkout[];
      this.syncErrors = new Set((s.data ?? []).map((x) => (x as { workout_id: string }).workout_id));
      this.reviews = (r.data ?? []) as TodoReview[];
      this.checks = ((c.data ?? []) as TodoCheck[]).map((x) => ({ ...x, zone_problems: (x.zone_problems ?? []).map(readProblem), threshold_problems: (x.threshold_problems ?? []).map(readProblem) }));
      this.plans = (p.data ?? []) as TodoPlan[];
      this.sync = {
        approved: (approved.data ?? []).map((x) => ({ ...x, duration_min: x.duration_min == null ? null : Number(x.duration_min) })) as TodoSync["approved"],
        closed: (closed.data ?? []) as TodoSync["closed"],
        rows: rowsOf(rows.data)
      };
      if (nextUi.value) this.lastWeek = {
        start, workouts: (week.data ?? []) as WeekWorkout[], rows: rowsOf(weekRows.data),
        judged: Object.fromEntries(((judged.data ?? []) as unknown as { sessions: SessionResult[] | null }[]).flatMap((r) => r.sessions ?? []).map((s) => [s.workout_id, s]))
      };
      const read = (data: unknown[] | null) => (data ?? []) as Omit<RequestRow, "answered">[];
      const written = new Set(read(answered.data).map((x) => x.id));
      this.requests = [...new Map([...read(asked.data), ...read(answered.data)].map((x) => [x.id, { ...x, answered: written.has(x.id) }])).values()];
      waitMore();
      this.loaded = true;
    }
  }
});
