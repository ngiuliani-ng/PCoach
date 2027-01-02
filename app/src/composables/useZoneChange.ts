// Salvataggio della scheda con le sue conseguenze sulle sedute (ADR 0029, 0076, 0095): prima si controllano i valori
// cambiati, poi con un cambio del numero di zone si chiede conferma, e dopo il salvataggio le sedute che non vanno piu'
// bene (altre zone, giorni o durate) diventano «Da verificare». Ogni salvataggio della scheda passa da qui.
import { ref } from "vue";
import { useAbsencesStore } from "../stores/absences";
import { useAthletesStore } from "../stores/athletes";
import { useRacesStore } from "../stores/races";
import { useWorkoutsStore } from "../stores/workouts";
import { todayISO } from "@shared/workouts/calendar.ts";
import { confirmDialog } from "./useConfirmDialog";
import { profileErrors } from "../domain/profileErrors";
import { sameData } from "../domain/stableText";
import { type PoolLength, poolOf } from "@shared/workouts/pool.ts";
import { unfitPool, unfitWorkouts } from "../domain/profileWarnings";
import { zoneChangeReason, zoneChanges, zoneChangeWarning, type ZoneChange } from "../domain/zoneChange";
import type { AthleteTrainingProfile } from "../schema/types.generated";

export type SaveOutcome = { ok: boolean; message: string; cancelled?: boolean };
type Constraints = AthleteTrainingProfile["constraints"] | null;

/** Schede salvate con sedute non ancora segnate, per atleta: finche' non riesce, la pagina offre «Riprova». */
interface Unmarked { athleteId: string; changes: ZoneChange[]; before: Constraints; /** Vasca di prima. */ pool: PoolLength }
const unmarked = ref<Record<string, Unmarked>>({});
/** Ricaricando la pagina restano da segnare: fino a «Esci», o alla chiusura della finestra. */
const KEEP = "pcoach-da-segnare";
try { unmarked.value = JSON.parse(sessionStorage.getItem(KEEP) ?? "{}"); } catch { /* si riparte da capo */ }
function keep(next: Record<string, Unmarked>) {
  unmarked.value = next;
  try { if (Object.keys(next).length) sessionStorage.setItem(KEEP, JSON.stringify(next)); else sessionStorage.removeItem(KEEP); } catch { /* vale finche' la pagina resta aperta */ }
}
export const forgetUnmarked = () => keep({});
/** Cio' che restava da segnare, insieme al salvataggio nuovo: si riparte dalla scheda di prima del primo. */
function withPending(next: Unmarked): Unmarked {
  const old = unmarked.value[next.athleteId];
  if (!old) return next;
  const all = [...old.changes, ...next.changes];
  const changes = [...new Set(all.map((c) => c.discipline))].map((discipline) => {
    const mine = all.filter((c) => c.discipline === discipline);
    return { discipline, from: mine[0].from, to: mine.at(-1)!.to };
  }).filter((c) => c.from !== c.to);
  return { athleteId: next.athleteId, changes, before: old.before, pool: old.pool };
}

/**
 * Cio' che il salvataggio porta anche su Intervals.icu (useIcuAlignment.ts, ADR 0096): si decide prima di salvare, si scrive
 * dopo. Restituisce il testo da aggiungere al messaggio.
 */
export const alongside: { plan: (() => (() => Promise<string>) | null) | null } = { plan: null };

const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

export function useZoneChange() {
  const athletes = useAthletesStore();
  const workouts = useWorkoutsStore();

  /** Avviso per i cambi indicati: quante sedute da oggi in poi tornano da verificare (vuoto se nessuna). */
  function warningFor(changes: ZoneChange[]): string {
    const today = todayISO();
    return zoneChangeWarning(changes.map((change) => ({ change, count: workouts.upcoming(change.discipline, today).length })));
  }

  /** Segna da verificare le sedute toccate. null se nessuna. */
  async function mark(next: Unmarked): Promise<SaveOutcome | null> {
    const { athleteId, changes, before, pool } = withPending(next);
    const today = todayISO();
    const fail = (): SaveOutcome => {
      keep({ ...unmarked.value, [athleteId]: { athleteId, changes, before, pool } });
      return { ok: false, message: "Scheda salvata, ma le sedute da verificare non sono state segnate: premi «Riprova» in cima alla scheda." };
    };
    let zones = 0;
    for (const c of changes) {
      const res = await workouts.markForReview(athleteId, c.discipline, today, zoneChangeReason(c, today));
      if (!res.ok) return fail();
      zones += res.value;
    }
    const limits = athletes.athletes[athleteId]?.constraints;
    // Giorni o durate cambiati e sedute non lette, o di un altro atleta aperto nel frattempo: resta da fare.
    const poolNow = poolOf(athletes.athletes[athleteId]?.physiological_thresholds);
    if (!workouts.isLoadedFor(athleteId) && (!sameData(before, limits) || pool !== poolNow)) return fail();
    const list = workouts.isLoadedFor(athleteId) ? unfitWorkouts(before, limits, workouts.workouts, today, athletes.paceContexts[athleteId], useAbsencesStore().offOf(athleteId), workouts.plans) : [];
    const swims = workouts.isLoadedFor(athleteId) ? unfitPool(pool, poolNow, workouts.workouts, today).filter((x) => !list.some((y) => y.id === x.id)) : [];
    const unfit = list.length ? await workouts.markUnfit(list) : null;
    const short = swims.length ? await workouts.markUnfit(swims) : null;
    if ((unfit && !unfit.ok) || (short && !short.ok)) return fail();
    const { [athleteId]: _done, ...rest } = unmarked.value;
    keep(rest);
    const parts = [
      zones ? `${count(zones, "Una seduta è", "sedute sono")} da verificare: adatta le zone al nuovo sistema.` : "",
      unfit?.ok && unfit.value ? count(unfit.value, "Una seduta non sta più nei giorni o nelle durate dell'atleta: è da verificare.", "sedute non stanno più nei giorni o nelle durate dell'atleta: sono da verificare.") : "",
      short?.ok && short.value ? count(short.value, "Una seduta di nuoto non va nella sua vasca: è da verificare.", "sedute di nuoto non vanno nella sua vasca: sono da verificare.") : ""
    ].filter(Boolean);
    return parts.length ? { ok: true, message: `Scheda salvata. ${parts.join(" ")}` } : null;
  }

  /** Riprova a segnare le sedute dopo un salvataggio riuscito a meta'. */
  async function retryMarks(athleteId: string): Promise<SaveOutcome | null> {
    const pending = unmarked.value[athleteId];
    if (!pending) return null;
    if (!workouts.isLoadedFor(athleteId)) await workouts.load(athleteId);
    return (await mark({ athleteId, changes: [], before: pending.before, pool: pending.pool })) ?? { ok: true, message: "Nessuna seduta da verificare." };
  }

  /**
   * Salva la scheda corrente. Se cambia il sistema di zone con sedute da svolgere, prima chiede
   * conferma (salvo `confirmed`, quando il chiamante l'ha gia' chiesta con lo stesso avviso).
   */
  async function saveProfile(confirmed = false): Promise<SaveOutcome> {
    const id = athletes.currentId;
    const profile = athletes.currentProfile;
    const saved = id ? athletes.athletes[id] : null;
    if (profile?.identity?.nome?.trim()) {
      const wrong = profileErrors(profile, saved, todayISO())[0];
      athletes.rejected = { path: wrong?.path ?? "", attempts: athletes.rejected.attempts + (wrong ? 1 : 0) };
      if (wrong) return { ok: false, message: `Scheda non salvata. ${wrong.message}` };
    }
    const changes = id ? zoneChanges(saved, profile) : [];
    const before = saved ? (JSON.parse(JSON.stringify(saved.constraints)) as Constraints) : null;
    // Con altre zone o altri giorni servono le sedute: senza, quelle che non vanno piu' bene partirebbero lo stesso.
    if (id && !workouts.isLoadedFor(id) && (changes.length || !sameData(before, profile?.constraints) || poolOf(saved?.physiological_thresholds) !== poolOf(profile?.physiological_thresholds))) {
      await workouts.load(id);
      if (!workouts.isLoadedFor(id)) return { ok: false, message: "Scheda non salvata: con queste modifiche alcune sedute vanno ricontrollate, e adesso non riesco a leggerle. Riprova." };
    }
    const warning = warningFor(changes);
    if (warning && !confirmed) {
      const ok = await confirmDialog(`Stai cambiando il sistema di zone. ${warning}`, { confirmLabel: "Salva e segna le sedute", cancelLabel: "Non salvare" });
      if (!ok) return { ok: false, message: "", cancelled: true };
    }
    const write = alongside.plan?.() ?? null;
    const { ok, message, saved: wrote } = await athletes.saveCurrent();
    // Le conseguenze si guardano su cio' che e' stato scritto davvero, non su cio' che si e' cambiato nel frattempo.
    const marks = ok && wrote?.before ? await mark({ athleteId: wrote.id, changes: zoneChanges(wrote.before, wrote.after), before: wrote.before.constraints, pool: poolOf(wrote.before.physiological_thresholds) }) : null;
    // Una gara presa dal calendario dell'atleta si segna da qualunque pagina si salvi: se no risulterebbe da inviare (ADR 0099).
    if (ok && wrote) await useRacesStore().register(wrote.id);
    const out = marks ?? { ok, message };
    return ok && write ? { ...out, message: `${out.message} ${await write()}` } : out;
  }

  return { warningFor, saveProfile, retryMarks, unmarked };
}
