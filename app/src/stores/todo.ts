// Dati della pagina «Da fare» per tutti gli atleti (D-01): sedute attive non svolte, piani attivi, invii non
// riusciti e feedback delle ultime settimane. Si rilegge a ogni cambio di pagina, cosi' quello che il
// coach sistema in una scheda sparisce dalla home e dal contatore nella barra laterale.
import { defineStore } from "pinia";
import { supabase } from "../services/supabase";
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import { todayISO, fullName } from "../constants";
import type { SyncRow } from "@shared/workouts/sync.ts";
import { buildTodo, TODO_FEEDBACK_WEEKS, TODO_SEND_DAYS, type AthleteTodo, type TodoCheck, type TodoPlan, type TodoReview, type TodoSync, type TodoWorkout } from "../domain/todo";
import { useAthletesStore } from "./athletes";

export const useTodoStore = defineStore("todo", {
  state: () => ({
    workouts: [] as TodoWorkout[],
    syncErrors: new Set<string>(),
    reviews: [] as TodoReview[],
    checks: [] as TodoCheck[],
    /** null finche' non sono letti. */
    plans: null as TodoPlan[] | null,
    sync: null as TodoSync | null,
    loaded: false,
    error: ""
  }),
  getters: {
    list(state): AthleteTodo[] {
      const athletes = useAthletesStore();
      return buildTodo({
        athletes: athletes.sortedList.map((a) => ({ id: a.id, name: fullName(athletes.athletes[a.id]?.identity) || a.name, profile: athletes.athletes[a.id] as never })),
        workouts: state.workouts,
        syncErrors: state.syncErrors,
        reviews: state.reviews,
        checks: state.checks,
        plans: state.plans,
        sync: state.sync,
        today: todayISO()
      });
    }
  },
  actions: {
    async refresh() {
      if (!supabase) return;
      const since = addDaysISO(weekStartISO(todayISO()), -7 * (TODO_FEEDBACK_WEEKS + 1));
      const today = todayISO();
      const [w, s, r, c, p, approved, closed, rows] = await Promise.all([
        supabase.from("workouts").select("id, athlete_id, planned_date, title, status, needs_review").in("status", ["draft", "approved"]).is("completed_at", null),
        supabase.from("workout_sync").select("workout_id").eq("state", "error"),
        supabase.from("weekly_reviews").select("id, athlete_id, period_start, revision, status, error").gte("period_start", since),
        supabase.from("athlete_checks").select("athlete_id, checked_at, key_status, zone_problems, threshold_problems"),
        supabase.from("training_plans").select("athlete_id, end_date, weeks_meta").eq("status", "active"),
        // Sedute approvate non inviate (ADR 0082): il contenuto serve a riconoscere quelle da aggiornare.
        supabase.from("workouts").select("id, athlete_id, planned_date, discipline, title, objective, notes_for_athlete, duration_min, structure, primary_target, status, revision, completed_at, needs_review, superseded_by")
          .eq("status", "approved").is("completed_at", null).gte("planned_date", today).lte("planned_date", addDaysISO(today, TODO_SEND_DAYS)),
        supabase.from("workouts").select("id, athlete_id, status, superseded_by").in("status", ["superseded", "cancelled"]).gte("planned_date", today),
        supabase.from("workout_sync").select("*, workouts!inner(planned_date)").gte("workouts.planned_date", today)
      ]);
      if ([w, s, r, c, p, approved, closed, rows].some((x) => x.error)) {
        this.error = "Non riesco a leggere cosa c'è da fare: controlla la connessione e riprova.";
        return;
      }
      this.error = "";
      this.workouts = (w.data ?? []) as TodoWorkout[];
      this.syncErrors = new Set((s.data ?? []).map((x) => (x as { workout_id: string }).workout_id));
      this.reviews = (r.data ?? []) as TodoReview[];
      this.checks = (c.data ?? []) as TodoCheck[];
      this.plans = (p.data ?? []) as TodoPlan[];
      this.sync = {
        approved: (approved.data ?? []).map((x) => ({ ...x, duration_min: x.duration_min == null ? null : Number(x.duration_min) })) as TodoSync["approved"],
        closed: (closed.data ?? []) as TodoSync["closed"],
        rows: Object.fromEntries((rows.data ?? []).map((x) => [(x as unknown as SyncRow).workout_id, x as unknown as SyncRow]))
      };
      this.loaded = true;
    }
  }
});
