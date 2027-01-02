// Controlli della scheda prima di salvare (ADR 0095). Solo sui valori cambiati: un dato vecchio scritto male non ferma il
// salvataggio di altro. Ogni errore ha il percorso del campo, cosi' la pagina lo mostra sotto il campo giusto. Funzioni pure.
import { indoorPctError, parsePace } from "@shared/workouts/thresholds.ts";
import { hasOwnMethodology, METHODOLOGY_RANGES } from "@shared/workouts/methodology.ts";
import { stableText } from "./stableText";
import type { AthleteTrainingProfile } from "../schema/types.generated";

type Profile = AthleteTrainingProfile;
export type ThresholdSport = "running" | "cycling" | "swimming";
export interface ProfileError {
  /** «identity.birth_year», «thresholds.running.2.date», «races.0.date», «days.3.max_duration_minutes»… */
  path: string;
  /** Sotto il campo. */
  text: string;
  /** Con il nome del campo, per chi non lo vede. */
  message: string;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** Campo con il valore principale di ogni sport. */
export const MAIN_THRESHOLD = { running: "threshold_pace_per_km", cycling: "ftp_watts", swimming: "css_pace_per_100m" } as const;
const SPORT_NAME = { running: "Corsa", cycling: "Bici", swimming: "Nuoto" } as const;
const PACE_EXAMPLE = { running: "4:05", swimming: "1:32" } as const;

/** L'identificativo lo mette PCoach: una gara vecchia che l'ha appena avuto non e' cambiata. */
const raceText = ({ id: _id, ...race }: { id?: string }) => stableText(race);
const empty = (v: unknown) => v === undefined || v === null || v === "";
const same = (a: unknown, b: unknown) => (empty(a) && empty(b)) || a === b;
function inRange(v: unknown, min: number, max: number): string | null {
  if (empty(v)) return null;
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? null : `Da ${min} a ${max}.`;
}

/** Errori della scheda in modifica rispetto a quella salvata (null per un atleta nuovo), nell'ordine della pagina. */
export function profileErrors(now: Profile, saved: Profile | null | undefined, today: string): ProfileError[] {
  const out: ProfileError[] = [];
  const add = (path: string, label: string, text: string | null) => { if (text) out.push({ path, text, message: `${label}: ${text.charAt(0).toLowerCase()}${text.slice(1)}` }); };
  const year = Number(today.slice(0, 4));

  const id = now.identity, was = saved?.identity;
  if (!same(id.email, was?.email) && id.email?.trim() && !/^\S+@\S+\.\S+$/.test(id.email.trim())) add("identity.email", "Email", "Non sembra un'email.");
  if (!same(id.birth_year, was?.birth_year)) add("identity.birth_year", "Anno di nascita", inRange(id.birth_year, 1920, year));
  if (!same(id.weight_kg, was?.weight_kg)) add("identity.weight_kg", "Peso", inRange(id.weight_kg, 25, 200));

  for (const sport of ["running", "cycling", "swimming"] as const) {
    const key = MAIN_THRESHOLD[sport];
    const old = new Set((saved?.physiological_thresholds?.[sport]?.thresholds_log ?? []).map(stableText));
    ((now.physiological_thresholds?.[sport]?.thresholds_log ?? []) as Record<string, unknown>[]).forEach((r, i) => {
      if (old.has(stableText(r))) return;
      const p = `thresholds.${sport}.${i}.`, label = SPORT_NAME[sport];
      const value = r[key];
      // Una rilevazione puo' avere solo i battiti (ADR 0105): il passo o l'FTP restano quelli di prima.
      if (sport !== "swimming" && empty(value) && !(empty(r.lthr_bpm) && empty(r.max_hr_bpm))) { /* niente da dire */ }
      else if (sport === "cycling") {
        if (!(typeof value === "number" && value >= 50 && value <= 600)) add(p + key, label, "Scrivi i watt, per esempio 250.");
      } else if (parsePace(String(value ?? "")) === null) {
        add(p + key, label, `Scrivi minuti e secondi, per esempio ${PACE_EXAMPLE[sport]}.`);
      }
      const date = String(r.date ?? "");
      if (!ISO.test(date)) add(p + "date", label, "Manca la data della rilevazione.");
      else if (date > today) add(p + "date", label, "La rilevazione non può essere nel futuro.");
      if (sport === "swimming") return;
      const beats = (v: unknown, min: number, max: number) => inRange(v, min, max) ?? (typeof v === "number" && !Number.isInteger(v) ? "Un numero intero." : null);
      add(p + "lthr_bpm", label, beats(r.lthr_bpm, 80, 230));
      add(p + "max_hr_bpm", label, beats(r.max_hr_bpm, 100, 250) ?? (typeof r.max_hr_bpm === "number" && typeof r.lthr_bpm === "number" && r.max_hr_bpm <= r.lthr_bpm ? "Più alta della FC di soglia." : null));
    });
  }

  const indoor = now.physiological_thresholds?.cycling?.indoor_pct;
  if (!empty(indoor) && !same(indoor, saved?.physiological_thresholds?.cycling?.indoor_pct)) add("thresholds.cycling.indoor_pct", "Rulli", indoorPctError(indoor));

  const races = new Set((saved?.goals.target_events ?? []).map(raceText));
  (now.goals.target_events ?? []).forEach((r, i) => {
    if (races.has(raceText(r))) return;
    const name = r.name?.trim() || "Gara";
    add(`races.${i}.elevation_m`, name, inRange(r.elevation_m, 0, 20000) ?? (typeof r.elevation_m === "number" && !Number.isInteger(r.elevation_m) ? "Un numero intero." : null));
    add(`races.${i}.taper_weeks`, name, inRange(r.taper_weeks, 0, 4));
    add(`races.${i}.taper_volume_decrease_pct`, name, inRange(r.taper_volume_decrease_pct, 0, 80));
  });

  // La seconda settimana tipo (ADR 0110) si controlla come la prima.
  for (const [group, days, was] of [["days", now.constraints.days_available, saved?.constraints.days_available], ["days2", now.constraints.second_week?.days_available ?? [], saved?.constraints.second_week?.days_available]] as const) days.forEach((d, i) => {
    // In un giorno spento il tempo non conta, e il campo non si puo' scrivere.
    if (!d.active) return;
    const before = was?.find((x) => x.day === d.day);
    // Zero vale come vuoto: nessun limite. Cio' che era rimasto in un giorno spento si controlla quando il giorno torna.
    if (d.max_duration_minutes !== 0 && (before?.active === false || !same(d.max_duration_minutes, before?.max_duration_minutes))) add(`${group}.${i}.max_duration_minutes`, "Disponibilità", inRange(d.max_duration_minutes, 10, 720));
  });
  if (!same(now.constraints.sessions_per_week_target, saved?.constraints.sessions_per_week_target)) add("sessions", "Sedute a settimana", inRange(now.constraints.sessions_per_week_target, 0, 21));

  now.disciplines.forEach((d, i) => {
    const before = saved?.disciplines.find((x) => x.sport === d.sport);
    if (!same(d.practicing_since, before?.practicing_since)) add(`disciplines.${i}.practicing_since`, "Discipline", inRange(d.practicing_since, 1950, year));
    if (!same(d.years_practice, before?.years_practice)) add(`disciplines.${i}.years_practice`, "Anni di pratica", inRange(d.years_practice, 0, 80));
  });

  const m = now.methodology_preferences, old = saved?.methodology_preferences;
  if (hasOwnMethodology(m)) {
    for (const key of ["load_increase_min_pct", "load_increase_max_pct", "deload_decrease_pct"] as const) {
      if (!same(m[key], old?.[key])) add(`method.${key}`, "Metodologia", inRange(m[key], METHODOLOGY_RANGES[key][0], METHODOLOGY_RANGES[key][1]));
    }
    const [lo, hi] = [m.load_increase_min_pct ?? 5, m.load_increase_max_pct ?? 10];
    if (typeof lo === "number" && typeof hi === "number" && lo > hi && !(same(lo, old?.load_increase_min_pct) && same(hi, old?.load_increase_max_pct))) add("method.load_increase_min_pct", "Metodologia", "Il minimo supera il massimo.");
  }
  return out;
}
