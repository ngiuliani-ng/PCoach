// Durata di una seduta con i pulsanti − e + (ADR 0092). Prima cambiano le parti facili, come in «Ripianifica»; se non
// basta si toglie una ripetuta alla volta. Nome, indicazioni, Sweet Spot e intervalli di zone restano. Funzioni pure.
import type { PaceContext } from "@shared/workouts/thresholds.ts";
import { blockSeconds, stepSeconds, workoutTotals, type WorkoutContent, type WorkoutRepeat, type WorkoutStep } from "@shared/workouts/structure.ts";
import { isLow } from "@shared/workouts/easy.ts";
import { fitMinutes, isEasy } from "./alignMinutes";
import type { LoadRules } from "./loadRules";

type Session = Pick<WorkoutContent, "planned_date" | "discipline" | "structure" | "duration_min" | "title">;

export const MINUTES_STEP = 5;
/** Meno di due ripetute non sono piu' una serie: da li' in giu' decide il coach in «Modifica». */
const MIN_REPS = 2;
const MAX_STEPS = 60;

const clone = <T>(w: T): T => JSON.parse(JSON.stringify(w)) as T;
export const sessionMinutes = (w: Session, pace?: PaceContext | null) => workoutTotals(w, pace).seconds / 60;

/** La serie principale: quella che dura di piu'. Gli allunghi di una seduta facile non si toccano. */
function mainRepeat(w: Session, pace?: PaceContext | null): WorkoutRepeat | null {
  if (isEasy(w)) return null;
  const repeats = (w.structure?.steps ?? []).filter((b): b is WorkoutRepeat => b.kind === "repeat");
  return repeats.sort((a, b) => blockSeconds(b, w.discipline, pace) - blockSeconds(a, w.discipline, pace))[0] ?? null;
}

/** Il nome segue la serie che cita: «VO2max 5 × 4'» diventa «VO2max 4 × 4'». */
export function retitle(title: string, before: number, after: number): string {
  return title.replace(/(\d+)(\s*[×x]\s*\d)/, (all, n: string, rest: string) => (Number(n) === before ? after + rest : all));
}

function withoutReps<T extends Session>(source: T, removed: number, pace?: PaceContext | null): T | null {
  const w = clone(source);
  const main = mainRepeat(w, pace);
  if (!main || main.count - removed < MIN_REPS) return null;
  w.title = retitle(w.title, main.count, main.count - removed);
  main.count -= removed;
  return w;
}

/** Oltre il riscaldamento massimo cresce il defaticamento, o l'ultima parte facile: qui il coach ha chiesto quei minuti. */
function growLast<T extends Session>(w: T, minutes: number, pace?: PaceContext | null): void {
  const easy = (w.structure?.steps ?? []).filter((b): b is WorkoutStep => b.kind === "step" && isLow(b));
  const step = easy.filter((s) => s.role === "cooldown").pop() ?? easy.pop();
  if (!step) return;
  if (step.duration.type === "time") { step.duration = { type: "time", seconds: step.duration.seconds + Math.round(minutes) * 60 }; return; }
  const perMeter = stepSeconds(step, w.discipline, pace) / step.duration.meters;
  if (perMeter > 0) step.duration = { type: "distance", meters: Math.round((step.duration.meters + (minutes * 60) / perMeter) / 100) * 100 };
}

/** La seduta portata il piu' vicino possibile a `minutes`. `base` non si tocca; ai suoi stessi minuti torna identica. */
export function withMinutes<T extends Session>(base: T, minutes: number, rules: LoadRules, pace?: PaceContext | null): T {
  const now = sessionMinutes(base, pace);
  if (Math.abs(minutes - now) < 0.5) return clone(base);
  if (!base.structure?.steps.length) return { ...clone(base), duration_min: Math.max(MINUTES_STEP, Math.round(minutes)) };
  let out = fitMinutes(clone(base), minutes, rules, pace).workout;
  for (let removed = 1; sessionMinutes(out, pace) - minutes >= MINUTES_STEP / 2; removed++) {
    const fewer = withoutReps(base, removed, pace);
    if (!fewer) break;
    out = fitMinutes(fewer, minutes, rules, pace).workout;
  }
  const short = minutes - sessionMinutes(out, pace);
  if (minutes > now && short >= MINUTES_STEP - 0.5) growLast(out, short, pace);
  return out;
}

/**
 * Il prossimo scatto di − (`direction` −1) o + (1): quanti passi da 5' dal valore di partenza, saltando quelli che non
 * cambiano nulla. Si riparte sempre da `base`, cosi' lo zero la restituisce com'era. null: il pulsante e' spento.
 */
export function nextMinutesStep(base: Session, at: number, direction: 1 | -1, rules: LoadRules, pace?: PaceContext | null): number | null {
  const start = sessionMinutes(base, pace);
  const minutesAt = (n: number) => sessionMinutes(withMinutes(base, start + n * MINUTES_STEP, rules, pace), pace);
  const here = minutesAt(at);
  for (let n = at + direction; Math.abs(n - at) <= MAX_STEPS && start + n * MINUTES_STEP > 0; n += direction) {
    if ((minutesAt(n) - here) * direction >= 0.5) return n;
  }
  return null;
}
