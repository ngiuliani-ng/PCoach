// Com'e' andata ogni settimana dell'atleta aperto (ADR 0093): le stesse cifre per Feedback, Percorso e Storico.
import { computed } from "vue";
import { DEFAULT_FEEDBACK_PARAMS, resolveFeedbackParams } from "@shared/feedback/params.ts";
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import { minutesOf } from "../domain/sessionText";
import { weekResult, type WeekResult } from "../domain/weekResult";
import { useAthletesStore } from "../stores/athletes";
import { useReviewsStore, type ReviewRecord } from "../stores/reviews";
import { useSettingsStore } from "../stores/settings";
import { useWorkoutsStore, type WorkoutRecord } from "../stores/workouts";
import { useToday } from "./useToday";

export function useWeekResults() {
  const store = useWorkoutsStore();
  const athletes = useAthletesStore();
  const reviews = useReviewsStore();
  const settings = useSettingsStore();
  const today = useToday();
  const pace = computed(() => (athletes.currentId ? athletes.paceContexts[athletes.currentId] : null) ?? null);

  const reviewOf = computed(() => {
    const map = new Map<string, ReviewRecord>();
    if (reviews.athleteId === athletes.currentId) for (const r of reviews.current) if (!map.has(r.period_start)) map.set(r.period_start, r);
    return map;
  });
  /** Tutte le sedute, anche annullate e sostituite, per lunedi'. */
  const sessionsOf = computed(() => {
    const map = new Map<string, WorkoutRecord[]>();
    for (const w of store.workouts) {
      const start = weekStartISO(w.planned_date);
      const list = map.get(start);
      if (list) list.push(w); else map.set(start, [w]);
    }
    for (const list of map.values()) list.sort((a, b) => a.planned_date.localeCompare(b.planned_date) || a.slot - b.slot);
    return map;
  });
  const results = computed(() => {
    const params = resolveFeedbackParams(settings.settings.feedback_params ?? DEFAULT_FEEDBACK_PARAMS);
    const out = new Map<string, WeekResult>();
    for (const start of new Set([...sessionsOf.value.keys(), ...reviewOf.value.keys()])) {
      const input = reviewOf.value.get(start)?.input;
      out.set(start, weekResult({
        workouts: sessionsOf.value.get(start) ?? [], find: store.isLoadedFor(athletes.currentId) ? (id) => store.byId(id) : null, period: { start, end: addDaysISO(start, 6) }, today: today.value, params, minutesOf: (w) => minutesOf(w as WorkoutRecord, pace.value),
        neverSent: (w) => store.neverSent(w as WorkoutRecord), input: input?.metrics && input.sessions ? input : null
      }));
    }
    return out;
  });
  const resultOf = (start: string) => results.value.get(start) ?? null;
  /** Una seduta come conta adesso. */
  const nowOf = (w: Pick<WorkoutRecord, "id" | "planned_date">) => resultOf(weekStartISO(w.planned_date))?.sessions.find((s) => s.id === w.id) ?? null;
  return { today, pace, reviewOf, sessionsOf, results, resultOf, nowOf };
}
