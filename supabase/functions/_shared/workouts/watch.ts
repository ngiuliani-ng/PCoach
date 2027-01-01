// L'invio delle sedute all'orologio (ADR 0099): lo fa Intervals.icu, se l'atleta l'ha acceso. Qui si legge soltanto.
// La risposta di Intervals.icu contiene anche email e chiave dell'atleta: da qui esce solo lo stato.

export type WatchState = "on" | "off" | "unknown";
/** `service`: l'orologio che riceve, o quello collegato che non riceve. */
export interface Watch { state: WatchState; service: string | null }
export interface PushProblem { event_id: number; service: string; message: string }

const SERVICES: [key: string, name: string, upload: string, connected: string][] = [
  ["garmin", "Garmin", "icu_garmin_upload_workouts", "garmin_training_connected"], ["suunto", "Suunto", "suunto_upload_workouts", "suunto_connected"],
  ["coros", "Coros", "coros_upload_workouts", "coros_connected"], ["wahoo", "Wahoo", "wahoo_upload_workouts", "wahoo_connected"],
  ["zepp", "Amazfit", "zepp_upload_workouts", "zepp_connected"], ["huawei", "Huawei", "huawei_upload_workouts", "huawei_connected"], ["zwift", "Zwift", "zwift_upload_workouts", "zwift_connected"]
];
/** Collegati, ma Intervals.icu non dice se ricevono le sedute. */
const SILENT = ["polar_connected", "hammerhead_connected", "sigma_connected", "igpsport_connected"];

/** «Spento» solo quando e' certo: nessun servizio riceve, e non ce n'e' uno di cui non si sa. */
export function watchOf(athlete: unknown, connections: unknown): Watch {
  const a = (athlete && typeof athlete === "object" ? athlete : null) as Record<string, unknown> | null;
  const c = (connections && typeof connections === "object" ? connections : null) as Record<string, unknown> | null;
  if (!a || !c || !SERVICES.some(([, , upload]) => typeof a[upload] === "boolean")) return { state: "unknown", service: null };
  const on = SERVICES.find(([, , upload, connected]) => a[upload] === true && c[connected] === true);
  if (on) return { state: "on", service: on[1] };
  if (SILENT.some((k) => c[k] === true)) return { state: "unknown", service: null };
  return { state: "off", service: SERVICES.find(([, , , connected]) => c[connected] === true)?.[1] ?? null };
}

const nameOf = (service: string) => SERVICES.find(([key]) => service.toLowerCase().includes(key))?.[1] ?? (service.trim() || "orologio");
/** Sedute che Intervals.icu non e' riuscito a passare all'orologio. */
export function pushProblems(events: unknown): PushProblem[] {
  return (Array.isArray(events) ? events : []).flatMap((e: { id?: number; push_errors?: { service?: string; message?: string }[] | null }) => {
    const last = e?.push_errors?.at(-1);
    return last && typeof e.id === "number" ? [{ event_id: e.id, service: nameOf(String(last.service ?? "")), message: String(last.message ?? "").slice(0, 200) }] : [];
  });
}
