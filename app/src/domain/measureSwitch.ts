// Cambiare la misura di uno sport non tocca le sedute in piano (ADR 0105): PCoach dice quante sono ancora nell'altra, e il
// coach le passa con un tocco. Quelle con lo Sweet Spot, che vale solo in potenza, restano com'erano e sono da verificare, finche'
// la bici non torna in potenza.
// Una seduta bloccata non si tocca. Funzioni pure.
import { usesZones } from "@shared/workouts/icuDiff.ts";
import { isAllLow, type Measures } from "@shared/workouts/measures.ts";
import { contentOf, usesSweetSpot, type TargetMetric } from "@shared/workouts/structure.ts";
import type { HeartSport } from "@shared/workouts/thresholds.ts";
import { canEdit, type EditableWorkout, type UpdatePayload } from "./replanScope";

type Session = EditableWorkout & { status: string };
export const MEASURE_NAME: Record<Exclude<TargetMetric, "none">, string> = { power: "potenza", pace: "passo", hr: "frequenza" };
export const SWEET_SPOT_REASON = "Lo Sweet Spot vale solo in potenza, e la bici va a frequenza: scegli una zona.";

export interface MeasureSwitch { to: "power" | "pace" | "hr"; from: "power" | "pace" | "hr"; move: Session[]; /** Da segnare «da verificare», e da liberare tornando in potenza. */ sweet: Session[]; freed: Session[] }

/** Le sedute da `today` in poi scritte nell'altra misura. Per la corsa contano solo quelle tutte in Z1 e Z2. */
export function measureSwitch(sport: HeartSport, measures: Measures, workouts: Session[], today: string): MeasureSwitch {
  const to = measures[sport];
  const from = to !== "hr" ? "hr" : sport === "cycling" ? "power" : "pace";
  const ahead = workouts.filter((w) => w.discipline === sport && w.planned_date >= today && (w.status === "draft" || w.status === "approved") && canEdit(w) && usesZones(w));
  const list = ahead.filter((w) => w.primary_target === from && (sport === "cycling" || isAllLow(w)));
  const sweet = (w: Session) => to === "hr" && usesSweetSpot(w.structure);
  return {
    to, from, move: list.filter((w) => !sweet(w)),
    // Una gia' da verificare per un altro motivo resta con il suo.
    sweet: list.filter((w) => sweet(w) && !w.needs_review),
    freed: to === "power" ? ahead.filter((w) => w.primary_target === "power" && w.needs_review === SWEET_SPOT_REASON) : []
  };
}

const payload = (athleteId: string, note: string, items: { w: Session; primary_target: TargetMetric; needs_review: string | null }[]): UpdatePayload => ({
  athlete_id: athleteId, generation_id: null, note, weeks: [],
  items: items.map(({ w, primary_target, needs_review }) => {
    const { planned_date: _date, discipline: _discipline, ...content } = contentOf(w);
    return { id: w.id, revision: w.revision, ...content, primary_target, needs_review };
  })
});

const changes = (s: MeasureSwitch) => [
  ...s.move.map((w) => ({ w, primary_target: s.to, needs_review: w.needs_review })),
  ...s.sweet.map((w) => ({ w, primary_target: w.primary_target, needs_review: SWEET_SPOT_REASON })),
  ...s.freed.map((w) => ({ w, primary_target: w.primary_target, needs_review: null }))
];
export const switchPayload = (athleteId: string, s: MeasureSwitch): UpdatePayload => payload(athleteId, `Passata a ${MEASURE_NAME[s.to]}`, changes(s));

/**
 * «Rimettile com'erano»: le stesse sedute, tranne quelle toccate nel frattempo. `after`: le revisioni dopo il passaggio. Un «da
 * verificare» messo o tolto dopo resta com'e': segnarlo non cambia la revisione. Una gia' com'era non c'e'.
 */
export function backPayload(athleteId: string, s: MeasureSwitch, now: Session[], after: Map<string, number>): UpdatePayload {
  const items = changes(s).flatMap(({ w: old, needs_review: wrote }) => {
    const w = now.find((x) => x.id === old.id);
    if (!w || !canEdit(w) || w.revision !== after.get(w.id)) return [];
    const item = { w, primary_target: old.primary_target, needs_review: w.needs_review === wrote ? old.needs_review : w.needs_review };
    return item.primary_target === w.primary_target && item.needs_review === w.needs_review ? [] : [item];
  });
  return payload(athleteId, `Riportata a ${MEASURE_NAME[s.from]}`, items);
}
