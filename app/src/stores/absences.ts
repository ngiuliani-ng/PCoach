// Assenze e limiti di tutti gli atleti (ADR 0097). Sono poche righe: si leggono insieme, cosi' Squadra, Settimana, Piano e
// controlli vedono le stesse. Un'assenza si salva con le sue sedute in un colpo solo, poi si manda a Intervals.icu.
import { defineStore } from "pinia";
import type { Absence, Limit, TimeOff } from "@shared/workouts/absences.ts";
import { NO_TIME_OFF, outOfCount } from "@shared/workouts/absences.ts";
import type { AbsenceRow, FoundAbsence } from "@shared/workouts/absenceEvent.ts";
import type { AbsenceItem } from "../domain/absenceChanges";
import { supabase } from "../services/supabase";
import { applyAbsence } from "../services/intervalsSync";
import { useWorkoutsStore, type Result, type WorkoutRecord } from "./workouts";

export interface LimitRow extends Limit { athlete_id: string }

export interface SaveAbsence {
  athleteId: string;
  /** Una delle due. `remote_event_id`: l'evento e' dell'atleta, e si tiene quello. */
  absence?: Absence & { remote_event_id?: number };
  limit?: Limit;
  /** E' nuova: altrimenti si cambia quella che c'e', e se intanto e' stata tolta non rinasce. */
  create?: boolean;
  remove?: boolean;
  items: AbsenceItem[];
  note: string;
}

/** Vale solo l'ultima lettura partita, anche se una prima arriva dopo. */
let reads = 0;

export const useAbsencesStore = defineStore("absences", {
  state: () => ({
    absences: [] as AbsenceRow[],
    limits: [] as LimitRow[],
    /** Assenze scritte dagli atleti su Intervals.icu, per atleta: le decide il coach. */
    found: {} as Record<string, FoundAbsence[]>,
    loaded: false,
    error: ""
  }),
  getters: {
    /** Cio' che vale oggi per un atleta; le assenze da togliere solo dal calendario non contano piu'. */
    offOf(state): (athleteId: string | null | undefined) => TimeOff {
      return (id) => (!id ? NO_TIME_OFF : { absences: state.absences.filter((a) => a.athlete_id === id && !a.pending_delete), limits: state.limits.filter((l) => l.athlete_id === id) });
    },
    /** In un giorno assente, e il coach non l'ha tenuta: senza un'attivita' resta fuori dai conti. */
    isOut(): (w: Pick<WorkoutRecord, "athlete_id" | "planned_date" | "discipline" | "absence_id">) => boolean {
      return (w) => outOfCount(this.offOf(w.athlete_id), w);
    }
  },
  actions: {
    /** «Esci»: via i dati dalla memoria, anche quelli di una lettura gia' partita. */
    forget() {
      reads++;
      this.$reset();
    },
    async refresh(): Promise<boolean> {
      if (!supabase) return false;
      const mine = ++reads;
      const [a, l, c] = await Promise.all([
        supabase.from("athlete_absences").select("*").order("start_date"),
        supabase.from("athlete_limits").select("*").order("start_date"),
        supabase.from("athlete_checks").select("athlete_id, absences_found")
      ]);
      if (mine !== reads) return this.loaded;
      if (a.error || l.error) {
        this.error = "Non riesco a leggere le assenze: controlla la connessione e riprova.";
        return false;
      }
      this.absences = (a.data ?? []) as AbsenceRow[];
      this.limits = (l.data ?? []) as LimitRow[];
      // Senza il controllo periodico mancano solo le assenze trovate sul calendario.
      if (!c.error) this.found = Object.fromEntries(((c.data ?? []) as { athlete_id: string; absences_found: FoundAbsence[] | null }[]).map((x) => [x.athlete_id, x.absences_found ?? []]));
      this.loaded = true;
      this.error = "";
      return true;
    },
    /** Assenza e sedute insieme: o tutto o niente. */
    async save(o: SaveAbsence): Promise<Result> {
      if (!supabase) return { ok: false, message: "Supabase non configurato." };
      const { error } = await supabase.rpc("save_absence", {
        p: { athlete_id: o.athleteId, note: o.note, create: !!o.create, remove: !!o.remove, absence: o.absence ?? null, limit: o.limit ?? null, items: o.items }
      });
      const workouts = useWorkoutsStore();
      await Promise.all([this.refresh(), workouts.athleteId === o.athleteId ? workouts.reload() : null]);
      if (!error) return { ok: true, value: undefined };
      const msg = error.message || "";
      if (msg.includes("stale_workouts")) return { ok: false, message: "Nel frattempo le sedute sono cambiate: ho ricaricato i dati, controlla di nuovo." };
      if (msg.includes("athlete_absences_once")) return { ok: false, message: "Questa assenza c'è già." };
      if (msg.includes("not_found")) return { ok: false, message: "Nel frattempo è stata tolta: ho ricaricato i dati." };
      return { ok: false, message: "Non sono riuscito a salvare: non è cambiato niente." };
    },
    /** Porta l'assenza sul calendario, o la toglie. In PCoach vale comunque. Il motivo se non e' riuscita. */
    async send(athleteId: string, absenceId: string, sendId?: string): Promise<string | null> {
      const res = await applyAbsence(athleteId, absenceId, sendId);
      await this.refresh();
      return !res.ok ? res.error : res.data.ok ? null : res.data.error ?? "L'assenza non è arrivata su Intervals.icu.";
    },
    /** Il coach ha confermato il rientro: la voce «Rientro» sparisce. */
    async confirmReturn(absenceId: string): Promise<boolean> {
      if (!supabase) return false;
      const { data, error } = await supabase.from("athlete_absences").update({ return_checked_at: new Date().toISOString() }).eq("id", absenceId).select("id");
      await this.refresh();
      return !error && !!data?.length;
    },
    /** Un'assenza dell'atleta che il coach non vuole in PCoach. */
    async ignore(athleteId: string, eventId: number): Promise<boolean> {
      if (!supabase) return false;
      const { data, error: unread } = await supabase.from("athlete_checks").select("absences_ignored").eq("athlete_id", athleteId).maybeSingle();
      if (unread) return false;
      const ids = [...new Set([...((data as { absences_ignored?: number[] } | null)?.absences_ignored ?? []), eventId])];
      const left = (this.found[athleteId] ?? []).filter((f) => f.id !== eventId);
      const { error } = await supabase.from("athlete_checks").update({ absences_ignored: ids, absences_found: left }).eq("athlete_id", athleteId);
      if (!error) this.found = { ...this.found, [athleteId]: left };
      return !error;
    }
  }
});
