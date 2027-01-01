// Le gare sul calendario di Intervals.icu (ADR 0099): che cosa c'e' per ogni gara della scheda, che cosa ha scritto l'atleta,
// e se le sedute passano all'orologio. Le gare stanno nella scheda: qui si sa solo che cosa manca.
import { defineStore } from "pinia";
import { changedRaces, type FoundRace, raceHash, raceId, type Race, type RaceRow, type RaceTask, raceTasks, undecided } from "@shared/workouts/raceEvent.ts";
import type { PushProblem, Watch } from "@shared/workouts/watch.ts";
import { supabase } from "../services/supabase";
import { applyRace } from "../services/intervalsSync";
import { useAthletesStore } from "./athletes";

interface CheckRow { athlete_id: string; races_found: FoundRace[] | null; watch: Watch | null; watch_ok: boolean; push_problems: PushProblem[] | null }

/** Vale solo l'ultima lettura partita, anche se una prima arriva dopo. */
let reads = 0;

export const useRacesStore = defineStore("races", {
  state: () => ({
    rows: [] as RaceRow[],
    checks: {} as Record<string, CheckRow>,
    loaded: false
  }),
  getters: {
    /** Cio' che manca sul calendario di un atleta, secondo la scheda salvata. Finche' non si e' letto non si dice nulla. */
    tasksOf(state): (athleteId: string | null | undefined, today: string) => RaceTask[] {
      const athletes = useAthletesStore();
      return (id, today) => {
        const races = id ? athletes.athletes[id]?.goals?.target_events as Race[] | undefined : undefined;
        return !id || !state.loaded ? [] : raceTasks(races, state.rows.filter((r) => r.athlete_id === id), today);
      };
    },
    /** Gare da decidere: solo sul calendario dell'atleta, spostate o tolte li'. `races`: quelle della scheda aperta, anche non salvate. */
    foundOf(state): (athleteId: string | null | undefined, races?: Race[] | null) => FoundRace[] {
      return (id, races) => undecided(state.checks[id ?? ""]?.races_found, races, state.rows.filter((r) => r.athlete_id === id));
    },
    watchOf: (state) => (athleteId: string | null | undefined): Watch | null => state.checks[athleteId ?? ""]?.watch ?? null,
    /** Da dire nel riepilogo: l'invio e' spento, e il coach non ha detto che va bene cosi'. */
    watchOff: (state) => (athleteId: string): boolean => state.checks[athleteId]?.watch?.state === "off" && !state.checks[athleteId].watch_ok,
    problemOf: (state) => (athleteId: string, eventId: number | null | undefined): PushProblem | null =>
      (eventId == null ? null : (state.checks[athleteId]?.push_problems ?? []).find((p) => p.event_id === eventId) ?? null)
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
      const [r, c] = await Promise.all([
        supabase.from("race_events").select("*"),
        supabase.from("athlete_checks").select("athlete_id, races_found, watch, watch_ok, push_problems")
      ]);
      if (mine !== reads) return this.loaded;
      if (r.error) return false;
      this.rows = (r.data ?? []) as RaceRow[];
      // Senza il controllo periodico mancano solo le gare trovate e lo stato dell'orologio.
      if (!c.error) this.checks = Object.fromEntries(((c.data ?? []) as CheckRow[]).map((x) => [x.athlete_id, x]));
      this.loaded = true;
      return true;
    },
    /** Porta la gara sul calendario, o la toglie. Il motivo se non e' riuscita. */
    async send(athleteId: string, id: string, sendId?: string): Promise<string | null> {
      const res = await applyRace(athleteId, id, sendId);
      await this.refresh();
      return !res.ok ? res.error : res.data.ok ? null : res.data.error ?? "La gara non è arrivata su Intervals.icu.";
    },
    /**
     * A ogni salvataggio della scheda: segna a quale evento dell'atleta e' legata una gara, e il giorno nuovo di una che ha
     * spostato. Sul suo calendario non si scrive niente; cio' che e' gia' uguale risulta a posto, il resto da inviare.
     */
    async register(athleteId: string): Promise<void> {
      if (!supabase || (!this.loaded && !(await this.refresh()))) return;
      const races = (useAthletesStore().athletes[athleteId]?.goals?.target_events ?? []) as Race[];
      const found = this.checks[athleteId]?.races_found ?? [];
      const rows = races.flatMap((r) => {
        const id = raceId(r);
        const row = this.rows.find((x) => x.athlete_id === athleteId && x.race_id === id);
        const base = { athlete_id: athleteId, race_id: id, sync_state: "synced", last_error: null };
        const link = row?.remote_event_id == null ? found.find((x) => !x.race && x.id === r.intervals_event_id) : undefined;
        if (link) return [{ ...base, name: link.name, race_date: link.date, remote_event_id: link.id, remote_hash: link.date === r.date && link.priority === (r.priority ?? "C") ? raceHash(r, true) : null, adopted: true }];
        const moved = row && found.find((x) => x.race === id && !x.gone && x.id === row.remote_event_id && x.date === r.date && x.date !== row.race_date);
        return row && moved ? [{ ...base, name: row.name, race_date: moved.date, remote_event_id: moved.id, remote_hash: raceHash({ ...r, date: row.race_date }, row.adopted) === row.remote_hash ? raceHash(r, row.adopted) : null, adopted: row.adopted }] : [];
      });
      if (!rows.length) return;
      await supabase.from("race_events").upsert(rows, { onConflict: "athlete_id,race_id" });
      await this.refresh();
    },
    /** Dopo «Salva» nella Scheda: le gare appena cambiate che mancano sul calendario. */
    async afterSave(athleteId: string, before: Race[] | null | undefined, today: string): Promise<string[]> {
      if (!this.loaded && !(await this.refresh())) return [];
      const changed = changedRaces(before, useAthletesStore().athletes[athleteId]?.goals?.target_events as Race[] | undefined);
      return this.tasksOf(athleteId, today).filter((t) => changed.has(t.id)).map((t) => t.id);
    },
    /** L'atleta l'ha spostata o tolta, e il coach la vuole com'e' nella scheda: diventa da inviare. */
    async putBack(athleteId: string, f: FoundRace): Promise<boolean> {
      if (!supabase) return false;
      const patch = f.gone ? { remote_event_id: null, remote_hash: null, sync_state: null, last_error: null, adopted: false } : { race_date: f.date, remote_hash: null };
      const { error } = await supabase.from("race_events").update(patch).eq("athlete_id", athleteId).eq("race_id", f.race!);
      const done = !error && await this.forgetFound(athleteId, f.id);
      await this.refresh();
      return done;
    },
    /** L'atleta l'ha tolta, e si toglie anche dalla scheda: sul calendario non c'e' piu' niente da togliere. */
    async dropRow(athleteId: string, f: FoundRace): Promise<boolean> {
      if (!supabase) return false;
      const { error } = await supabase.from("race_events").delete().eq("athlete_id", athleteId).eq("race_id", f.race!);
      const done = !error && await this.forgetFound(athleteId, f.id);
      await this.refresh();
      return done;
    },
    async forgetFound(athleteId: string, eventId: number, hidden: Record<string, unknown> = {}): Promise<boolean> {
      return this.patchCheck(athleteId, { races_found: (this.checks[athleteId]?.races_found ?? []).filter((f) => f.id !== eventId) }, hidden);
    },
    /** Una gara dell'atleta che il coach non vuole in PCoach. */
    async ignore(athleteId: string, eventId: number): Promise<boolean> {
      if (!supabase) return false;
      const { data, error: unread } = await supabase.from("athlete_checks").select("races_ignored").eq("athlete_id", athleteId).maybeSingle();
      if (unread) return false;
      const ids = [...new Set([...((data as { races_ignored?: number[] } | null)?.races_ignored ?? []), eventId])];
      return this.forgetFound(athleteId, eventId, { races_ignored: ids });
    },
    /** «Va bene così»: il coach sa che l'invio all'orologio e' spento. */
    async acceptWatch(athleteId: string): Promise<boolean> {
      return this.patchCheck(athleteId, { watch_ok: true });
    },
    async patchCheck(athleteId: string, shown: Partial<CheckRow>, hidden: Record<string, unknown> = {}): Promise<boolean> {
      if (!supabase) return false;
      const { error } = await supabase.from("athlete_checks").update({ ...shown, ...hidden }).eq("athlete_id", athleteId);
      if (!error && this.checks[athleteId]) this.checks = { ...this.checks, [athleteId]: { ...this.checks[athleteId], ...shown } };
      return !error;
    }
  }
});
