// Che cosa non torna in una seduta mentre il coach la cambia (ADR 0092). Il tempo del giorno si dice e basta: decide il
// coach. Una zona che l'atleta non ha ferma l'invio.
import { computed, type Ref } from "vue";
import { validateWorkout, type WorkoutContent } from "@shared/workouts/structure.ts";
import { isPoolIssue, poolIssue, poolOf } from "@shared/workouts/pool.ts";
import { availabilityIssues, isDayIssue } from "../domain/availability";
import { isZoneIssue, zoneIssue, zoneLimits } from "../domain/athlete";
import { isActiveStatus } from "../domain/regeneration";
import { usualFinder } from "../domain/usualWeeks";
import { useAbsencesStore } from "../stores/absences";
import { useAthletesStore } from "../stores/athletes";
import { useWorkoutsStore } from "../stores/workouts";

export function useSessionChecks(workoutId: Ref<string>) {
  const store = useWorkoutsStore();
  const athletes = useAthletesStore();
  const athleteId = computed(() => store.byId(workoutId.value)?.athlete_id ?? "");
  const profile = computed(() => athletes.athletes[athleteId.value]);
  const pace = computed(() => athletes.paceContexts[athleteId.value] ?? null);
  const limits = computed(() => zoneLimits(profile.value));

  /** Piu' minuti di quanti l'atleta ne ha quel giorno, contando le altre sedute. */
  function dayIssue(content: WorkoutContent): string | null {
    const others = store.workouts.filter((x) => x.athlete_id === athleteId.value && x.id !== workoutId.value && x.planned_date === content.planned_date && isActiveStatus(x.status));
    return availabilityIssues([...others, content], profile.value?.constraints, pace.value, useAbsencesStore().offOf(athleteId.value), usualFinder(profile.value?.constraints, store.plans, store.workouts)).get(others.length) ?? null;
  }
  /** Distanze che non finiscono a bordo: a mano si dicono e basta (ADR 0099). */
  const poolProblem = (content: WorkoutContent) => poolIssue(content, poolOf(profile.value?.physiological_thresholds));
  const zoneProblem = (content: WorkoutContent) => zoneIssue(content, limits.value);
  /**
   * `needs_review` da salvare insieme al contenuto. Un motivo che riguarda il giorno, le zone o la struttura incompleta
   * segue la seduta; gli altri (per esempio il sistema di zone cambiato) li chiude solo il coach.
   */
  function reviewPatch(content: WorkoutContent): { needs_review?: string | null } {
    const zone = zoneProblem(content);
    if (zone) return { needs_review: zone };
    const reason = store.byId(workoutId.value)?.needs_review;
    if (!reason) return {};
    const incomplete = reason.startsWith("Struttura da completare") && !Object.keys(validateWorkout(content)).length;
    const inPool = isPoolIssue(reason) && !poolProblem(content);
    return incomplete || inPool || isDayIssue(reason) || isZoneIssue(reason) ? { needs_review: dayIssue(content) } : {};
  }
  return { profile, pace, limits, dayIssue, poolProblem, zoneProblem, reviewPatch };
}
