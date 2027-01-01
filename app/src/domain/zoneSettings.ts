// Limiti delle zone, Sweet Spot e rulli cambiati nelle Impostazioni (ADR 0096): quali atleti e quante sedute toccano, prima di
// salvare. Funzioni pure.
import { usesZones, type DiffValue } from "@shared/workouts/icuDiff.ts";
import { usesSweetSpot, type WorkoutContent } from "@shared/workouts/structure.ts";
import { modelKeyForMetric } from "@shared/workouts/intensity.ts";
import { measuresOf } from "@shared/workouts/measures.ts";
import { currentThresholds, type ProfileLike } from "@shared/workouts/thresholds.ts";
import type { ZoneModels } from "@shared/workouts/zoneModels.ts";
import { zoneCountOf, type ZoneDiscipline } from "@shared/workouts/zones.ts";

export interface ZoneImpact {
  athleteId: string;
  /** Valori da portare su Intervals.icu, per sport. */
  values: { discipline: ZoneDiscipline; value: DiffValue }[];
  /** Sedute da oggi in poi che cambiano watt, passi o battiti. */
  sessions: number;
}
type Session = Partial<Pick<WorkoutContent, "discipline" | "primary_target" | "structure">> & { athlete_id: string; planned_date: string };

export function zoneImpact(before: ZoneModels, after: ZoneModels, athletes: { id: string; profile: ProfileLike | null | undefined }[], workouts: Session[], today: string): ZoneImpact[] {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return athletes.flatMap(({ id, profile }) => {
    const t = profile?.physiological_thresholds;
    const mine = workouts.filter((w) => w.athlete_id === id && w.planned_date >= today && usesZones(w));
    const values: ZoneImpact["values"] = [];
    const touched = new Set<Session>();
    for (const discipline of ["cycling", "running", "swimming"] as const) {
      if (!(profile?.disciplines ?? []).some((d) => d?.sport === discipline)) continue;
      const ftp = discipline === "cycling" && currentThresholds(t).cyclingFtp !== null;
      const zones = discipline === "swimming" ? 7 : zoneCountOf(t?.[discipline]?.zone_system);
      const usesOf = (metric: "power" | "pace" | "hr") => mine.filter((w) => w.discipline === discipline && w.primary_target === metric);
      const changed = (metric: "power" | "pace" | "hr") => { const key = modelKeyForMetric(discipline, metric); return !same(before[key]?.[zones]?.bounds, after[key]?.[zones]?.bounds); };
      // I battiti contano per chi li usa: gli altri non vedono cambiare niente.
      if (discipline !== "swimming" && changed("hr") && (measuresOf(t)[discipline] === "hr" || usesOf("hr").length)) { values.push({ discipline, value: "hr_bounds" }); usesOf("hr").forEach((w) => touched.add(w)); }
      if (discipline === "cycling" && !ftp) continue;
      const metric = discipline === "cycling" ? "power" : "pace";
      const uses = usesOf(metric);
      if (changed(metric)) { values.push({ discipline, value: "bounds" }); uses.forEach((w) => touched.add(w)); }
      if (!ftp) continue;
      if (!same(before.sweet_spot, after.sweet_spot)) { values.push({ discipline, value: "sweet_spot" }); uses.filter((w) => usesSweetSpot(w.structure ?? null)).forEach((w) => touched.add(w)); }
      if (before.indoor_pct !== after.indoor_pct && (t?.cycling?.indoor_pct ?? null) === null) values.push({ discipline, value: "indoor" });
    }
    return values.length ? [{ athleteId: id, values, sessions: touched.size }] : [];
  });
}
