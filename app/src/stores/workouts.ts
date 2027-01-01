// Store delle sedute dell'atleta aperto (ADR 0017): sedute, piani, stato di sincronizzazione.
// Ogni modifica e' condizionata alla revisione nota (update ... eq("revision", r)): se la seduta
// e' cambiata altrove, l'update non trova righe e il coach viene avvisato invece di sovrascrivere.
// Revisione e cronologia le gestisce il database (trigger in 0004_workouts.sql).
import { defineStore } from "pinia";
import { supabase } from "../services/supabase";
import { REDUCED_NOTE, type ReduceEvent } from "../domain/reduceWeek";
import { contentChanged, neverHad, type SyncRow, type SyncableWorkout } from "@shared/workouts/sync.ts";
import { contentOf, type WorkoutContent } from "@shared/workouts/structure.ts";
import { CHANGE_TYPES, type ApplyPayload, type WeekMeta, type WorkoutChange } from "../domain/regeneration";
import { readAssigned, VERSION_COLUMNS, VERSION_EVENTS, type VersionEvent } from "@shared/feedback/assigned.ts";
import { chosenCompletion, completionColumns, completionsIn, matchedIn, NO_COMPLETION, recentWindow, snapshotRefreshes, STILL_OPEN, type ActivitySnapshot, type CompletionOutcome } from "@shared/feedback/completion.ts";
import type { FeedbackParams } from "@shared/feedback/params.ts";
import type { ActivityChoice, PlannedWorkout, RawActivity } from "@shared/feedback/types.ts";
import { addDaysISO, todayISO } from "@shared/workouts/calendar.ts";
import type { SavedTargets, UpdatePayload } from "../domain/replanScope";
import { fetchActivities } from "../services/intervals";
import { addActivityRpe, manualActivity } from "../services/intervalsSync";
import { useIntervalsSync } from "../composables/useIntervalsSync";
import { useAthletesStore } from "./athletes";

export interface WorkoutRecord extends SyncableWorkout, Partial<ActivitySnapshot> {
  athlete_id: string;
  plan_id: string | null;
  generation_id: string | null;
  slot: number;
  superseded_by: string | null;
  locked: boolean;
  completed_activity_id: string | null;
  completion_source: "intervals" | "manual" | null;
  /** Svolta a mano, ma l'ha detto l'atleta (ADR 0103): con la durata e lo sforzo che ha scritto. */
  completed_by_athlete: boolean;
  /** Sforzo scritto dall'atleta in PCoach. */
  athlete_rpe: number | null;
  /** Esito rispetto al prescritto, per le sedute svolte riconosciute da Intervals.icu (ADR 0021). */
  completion_outcome: CompletionOutcome | null;
  completion_ratio: number | null;
  /** Attivita' scelte dal coach (ADR 0066); null: abbinamento automatico. */
  activity_choice: ActivityChoice | null;
  /** Assenza o limite che l'ha tolta o accorciata (ADR 0097): serve a rimetterla. */
  absence_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlanRecord {
  id: string;
  athlete_id: string;
  name: string;
  status: "active" | "ended" | "archived";
  start_date: string;
  end_date: string | null;
  ended_at: string | null;
  end_reason: string | null;
  weeks_meta: WeekMeta[];
  created_at: string;
}

/** Contenuto della seduta oppure, per la scelta delle attivita' (ADR 0069), attivita' e minuti svolti. */
export type WorkoutEventSnapshot = Partial<WorkoutContent> & { activity_ids?: string[]; minutes?: number | null };
export interface WorkoutEventRecord {
  id: number;
  workout_id: string;
  at: string;
  type: string;
  revision: number;
  before: WorkoutEventSnapshot | null;
  after: WorkoutEventSnapshot | null;
  note: string | null;
}

/** initial: primo piano; continue: prosegue dopo il piano attivo; regenerate: sostituisce da una data. */
export type GenerationKind = "initial" | "continue" | "regenerate";

export interface GenerationRecord {
  id: string;
  athlete_id: string;
  kind: GenerationKind;
  from_date: string;
  weeks: number;
  reason: string;
  kept_workout_ids: string[];
  /** Il coach ha fatto ripartire il ciclo da «carico 1» (ADR 0067). */
  cycle_restart: boolean;
  /** Minuti decisi dal coach (ADR 0077); null: li ha decisi Claude. */
  targets: SavedTargets | null;
  proposal: unknown;
  /** La risposta di Claude com'e' arrivata: la scrive il server, anche a pagina chiusa (ADR 0094). */
  raw_response: string | null;
  stop_reason: string | null;
  /** null: la richiesta la porta a Claude il coach, a mano. */
  model: string | null;
  error: string | null;
  system_prompt: string | null;
  user_prompt: string | null;
  status: "proposed" | "applied" | "discarded" | "failed";
  created_at: string;
}
/** Le ultime richieste di un atleta, senza i testi: per sapere com'e' andata. */
export type GenerationSummary = Omit<GenerationRecord, "proposal" | "raw_response" | "system_prompt" | "user_prompt">;

/** `conflict`: la riga e' cambiata altrove (revisione superata), i dati sono stati ricaricati. */
export type Result<T = undefined> = { ok: true; value: T; message?: string } | { ok: false; message: string; conflict?: boolean };

const WORKOUT_COLUMNS =
  "id, athlete_id, plan_id, generation_id, planned_date, slot, discipline, title, objective, notes_for_athlete, duration_min, structure, primary_target, status, superseded_by, locked, needs_review, completed_at, completed_activity_id, completion_source, completed_by_athlete, athlete_rpe, completion_outcome, completion_ratio, activity_minutes, activity_meters, activity_load, activity_rpe, activity_choice, absence_id, revision, created_at, updated_at";

/** Oltre questo tempo una generazione senza proposta non ricevera' piu' risposta (proxy: 150 s). */
const ORPHAN_MINUTES = 30;
/** Colonne dell'esecuzione azzerate quando una seduta e' segnata a mano o torna non svolta. */
const NO_ACTIVITY = { completed_activity_id: null, completed_by_athlete: false, completion_outcome: null, completion_ratio: null, activity_minutes: null, activity_meters: null, activity_load: null, activity_rpe: null };
/** Giorni letti prima e dopo la seduta per scegliere le attivita': un evento abbinato su Intervals.icu puo' essere svolto in un altro giorno. */
const CHOICE_DAYS = 7;
/** Esito della registrazione su Intervals.icu di una seduta segnata a mano (ADR 0054). */
export type ManualIcuOutcome = "created" | "no_key" | "failed";

const CONFLICT_MESSAGE ="La seduta è stata modificata altrove: ricarico i dati, riapri la seduta e riapplica le modifiche.";

const numOrNull = (v: unknown) => (v == null ? null : Number(v));

function normalize(row: Record<string, unknown>): WorkoutRecord {
  return {
    ...(row as unknown as WorkoutRecord),
    duration_min: numOrNull(row.duration_min),
    completion_ratio: numOrNull(row.completion_ratio),
    activity_minutes: numOrNull(row.activity_minutes),
    activity_meters: numOrNull(row.activity_meters),
    activity_load: numOrNull(row.activity_load),
    activity_rpe: numOrNull(row.activity_rpe)
  };
}

export const useWorkoutsStore = defineStore("workouts", {
  state: () => ({
    athleteId: null as string | null,
    workouts: [] as WorkoutRecord[],
    plans: [] as PlanRecord[],
    syncRows: {} as Record<string, SyncRow>,
    loading: false,
    loadError: "",
    /** Atleta le cui sedute sono state lette con successo almeno una volta (null: mai, o altro atleta). */
    loadedFor: null as string | null,
    /** Quando e' partita l'ultima lettura riuscita, in `performance.now()`: l'ora del dispositivo puo' tornare indietro. */
    readAt: 0
  }),
  getters: {
    /**
     * Sedute e piani dell'atleta completi: letti senza errori. Chi calcola valori iniziali da questi dati
     * (dialogo di generazione) aspetta questo stato, non la sola assenza di caricamento in corso.
     */
    isLoadedFor(state): (athleteId: string | null) => boolean {
      return (athleteId) => !!athleteId && state.loadedFor === athleteId && !state.loadError;
    },
    activePlan(state): PlanRecord | null {
      return state.plans.find((p) => p.status === "active") ?? null;
    },
    byId(state): (id: string) => WorkoutRecord | undefined {
      return (id) => state.workouts.find((w) => w.id === id);
    },
    /**
     * Seduta di un giorno passato che l'atleta non ha mai avuto sul calendario (ADR 0090): non e' mancata e resta fuori
     * dai conti. Senza chiave Intervals.icu il piano arriva all'atleta per altre vie, e la seduta conta.
     */
    neverSent(state): (w: Pick<WorkoutRecord, "id" | "status" | "planned_date" | "completed_at">) => boolean {
      const hasKey = !!useAthletesStore().athletes[state.athleteId ?? ""]?.integrations?.intervals_icu_api_key?.trim();
      return (w) => hasKey && neverHad(w, state.syncRows[w.id], todayISO());
    }
  },
  actions: {
    async load(athleteId: string | null) {
      if (this.athleteId !== athleteId) {
        this.workouts = [];
        this.plans = [];
        this.syncRows = {};
        this.loadedFor = null;
      }
      this.athleteId = athleteId;
      if (!athleteId || !supabase) return;
      this.loading = true;
      this.loadError = "";
      const ok = await this.readAll(athleteId);
      this.loading = false;
      if (!ok && this.athleteId === athleteId) this.loadError = "Non riesco a leggere le sedute: controlla la connessione e riprova.";
    },

    /** Le legge e le mette al posto di quelle in memoria. `quiet`: non se nel frattempo il coach ne ha cambiata una, perche' la lettura e' di prima. */
    async readAll(athleteId: string, quiet = false): Promise<boolean> {
      if (!supabase) return false;
      const before = [this.workouts, this.syncRows];
      const asked = performance.now();
      const [w, p, s] = await Promise.all([
        supabase.from("workouts").select(WORKOUT_COLUMNS).eq("athlete_id", athleteId).order("planned_date").order("slot"),
        supabase.from("training_plans").select("*").eq("athlete_id", athleteId).order("start_date", { ascending: false }),
        supabase.from("workout_sync").select("*, workouts!inner(athlete_id)").eq("workouts.athlete_id", athleteId)
      ]);
      if (this.athleteId !== athleteId) return false; // nel frattempo e' stato aperto un altro atleta
      if (w.error || p.error || s.error || (quiet && (before[0] !== this.workouts || before[1] !== this.syncRows))) return false;
      this.workouts = (w.data ?? []).map((r) => normalize(r as Record<string, unknown>));
      this.plans = (p.data ?? []) as PlanRecord[];
      const rows: Record<string, SyncRow> = {};
      (s.data ?? []).forEach((r) => {
        const { workouts: _join, ...row } = r as SyncRow & { workouts: unknown };
        rows[row.workout_id] = row;
      });
      this.syncRows = rows;
      this.loadedFor = athleteId;
      this.readAt = asked;
      return true;
    },

    async reload() {
      await this.load(this.athleteId);
    },
    /** Rilettura in secondo piano: se non riesce la pagina resta com'e'. */
    async refreshQuietly() {
      if (this.athleteId && !this.loading) await this.readAll(this.athleteId, true);
    },

    /**
     * Sedute approvate come le aveva l'atleta sul calendario (ADR 0090). null: la versione inviata di una seduta
     * modificata non si e' potuta leggere, e abbinare quella di adesso sarebbe sbagliato.
     */
    async assignedWorkouts(window: { start: string; end: string }): Promise<(WorkoutRecord & PlannedWorkout)[] | null> {
      const approved = this.workouts.filter((w) => w.status === "approved");
      return readAssigned(approved, (id) => this.syncRows[id], async (outdated) => {
        if (!supabase) return null;
        const { data, error } = await supabase.from("workout_events").select(VERSION_COLUMNS).in("workout_id", outdated).in("type", VERSION_EVENTS);
        return error ? null : (data ?? []) as unknown as VersionEvent[];
      }, window, todayISO());
    },

    /**
     * Le sedute com'erano all'ultimo invio, dalla cronologia (ADR 0092): il «prima» del riepilogo. Manca chi non e' mai
     * partito o la cui versione non si trova. null: la cronologia non si e' potuta leggere.
     */
    async sentVersions(ids: string[]): Promise<Record<string, WorkoutContent> | null> {
      const sent = ids.filter((id) => (this.syncRows[id]?.synced_revision ?? 0) > 0);
      if (!sent.length) return {};
      if (!supabase) return null;
      const { data, error } = await supabase.from("workout_events").select(VERSION_COLUMNS).in("workout_id", sent).in("type", VERSION_EVENTS);
      if (error) return null;
      const out: Record<string, WorkoutContent> = {};
      for (const v of (data ?? []) as unknown as VersionEvent[]) {
        if (v.after && v.revision === this.syncRows[v.workout_id]?.synced_revision) out[v.workout_id] = v.after as WorkoutContent;
      }
      return out;
    },

    /**
     * Registra come svolte le sedute approvate degli ultimi giorni abbinate con certezza a
     * un'attivita' di Intervals.icu (stessa regola dell'analisi del feedback, ADR 0019), e corregge quelle
     * riconosciute da sole se poi e' arrivata l'attivita' giusta (ADR 0090). Solo lettura su Intervals.icu; in
     * caso di errore non cambia nulla. Restituisce quante ne ha segnate.
     */
    async recordCompletions(apiKey: string | null | undefined, params?: FeedbackParams): Promise<number> {
      const athleteId = this.athleteId;
      if (!athleteId || !apiKey?.trim() || !supabase) return 0;
      const today = todayISO();
      const window = recentWindow(today);
      const res = await fetchActivities(athleteId, apiKey.trim(), window.start, today);
      if (!res.ok || this.athleteId !== athleteId) return 0;
      const approved = await this.assignedWorkouts(window);
      if (!approved || this.athleteId !== athleteId) return 0;
      let marked = 0;
      const replaceRow = (row: unknown) => {
        const updated = normalize(row as Record<string, unknown>);
        const i = this.workouts.findIndex((w) => w.id === updated.id);
        if (i >= 0) this.workouts = this.workouts.map((x, j) => (j === i ? updated : x));
      };
      const pace = useAthletesStore().paceContexts[athleteId] ?? null;
      const { completions, corrections } = matchedIn(approved, res.activities, window, today, params, pace);
      for (const c of completions) {
        const { data } = await supabase.from("workouts").update(completionColumns(c))
          .eq("id", c.workout_id).or(STILL_OPEN).select(WORKOUT_COLUMNS);
        const row = data?.[0];
        if (!row || this.athleteId !== athleteId) continue;
        replaceRow(row);
        marked++;
      }
      // Si corregge solo se e' ancora com'era e il coach non ha scelto nel frattempo.
      for (const c of corrections) {
        const { data } = await supabase.from("workouts").update(c.completion ? completionColumns(c.completion) : NO_COMPLETION)
          .eq("id", c.workout_id).eq("completion_source", "intervals").eq("completed_activity_id", c.from).is("activity_choice->included->0", null).select(WORKOUT_COLUMNS);
        if (data?.[0] && this.athleteId === athleteId) replaceRow(data[0]);
      }
      // Dati dell'attivita' cambiati dopo il riconoscimento (ad esempio l'RPE inserito piu' tardi).
      const recorded = this.workouts.filter((w) => w.completed_at && w.planned_date >= window.start);
      for (const r of snapshotRefreshes(recorded, res.activities)) {
        const { data } = await supabase.from("workouts").update(r.snapshot)
          .eq("id", r.workout_id).eq("completion_source", "intervals").select(WORKOUT_COLUMNS);
        if (data?.[0] && this.athleteId === athleteId) replaceRow(data[0]);
      }
      return marked;
    },

    /**
     * Aggiorna una seduta solo se e' ancora alla revisione nota. `revision`: quella da cui e' partita la modifica, se la
     * seduta puo' essere stata riletta nel frattempo.
     */
    async update(id: string, patch: Partial<WorkoutRecord>, note: string | null = null, revision?: number): Promise<Result<WorkoutRecord>> {
      const current = this.byId(id);
      if (!current || !supabase) return { ok: false, message: "Seduta non trovata." };
      const { data, error } = await supabase
        .from("workouts")
        .update({ ...patch, change_note: note })
        .eq("id", id)
        .eq("revision", revision ?? current.revision)
        .select(WORKOUT_COLUMNS);
      if (error) {
        const duplicate = error.code === "23505";
        return { ok: false, message: duplicate ? "Quel giorno ha già una seduta in quella posizione: riprova." : "Salvataggio non riuscito: controlla la connessione e riprova." };
      }
      if (!data || !data.length) {
        await this.reload();
        return { ok: false, message: CONFLICT_MESSAGE, conflict: true };
      }
      const updated = normalize(data[0] as Record<string, unknown>);
      this.workouts = this.workouts.map((w) => (w.id === id ? updated : w));
      await this.refreshSyncRow(id);
      await this.settleSync(updated);
      return { ok: true, value: updated };
    },
    /**
     * Cambiata e riportata com'era: l'atleta ha gia' questa seduta, quindi non c'e' nulla da inviare (ADR 0092). Lo dice
     * l'impronta di cio' che e' stato inviato; se la riga cambia nel frattempo non si tocca.
     */
    async settleSync(w: WorkoutRecord) {
      const row = this.syncRows[w.id];
      if (!supabase || !row?.synced_hash || row.state !== "synced" || row.pending_delete || row.remote_event_id == null) return;
      if (w.status !== "approved" || w.completed_at || w.revision <= row.synced_revision || row.synced_date !== w.planned_date || contentChanged(w, row)) return;
      const { data, error } = await supabase.from("workout_sync").update({ synced_revision: w.revision })
        .eq("workout_id", w.id).eq("synced_revision", row.synced_revision).eq("synced_hash", row.synced_hash).select("workout_id");
      if (!error && data?.length) this.syncRows = { ...this.syncRows, [w.id]: { ...row, synced_revision: w.revision } };
    },
    /** «Torna a quella inviata»: la seduta com'e' adesso sul calendario dell'atleta. */
    async backToSent(id: string): Promise<Result<WorkoutRecord>> {
      const sent = (await this.sentVersions([id]))?.[id];
      if (!sent) return { ok: false, message: "Non riesco a leggere la versione inviata: riprova." };
      const slot = sent.planned_date === this.byId(id)?.planned_date ? {} : { slot: this.freeSlot(sent.planned_date, id) };
      return this.update(id, { ...contentOf(sent), ...slot, needs_review: null }, "Tornata alla versione inviata");
    },

    async refreshSyncRow(id: string) {
      if (!supabase) return;
      const { data, error } = await supabase.from("workout_sync").select("*").eq("workout_id", id).maybeSingle();
      if (error) return; // non letta: resta cio' che si sapeva
      const rows = { ...this.syncRows };
      if (data) rows[id] = data as SyncRow;
      else delete rows[id];
      this.syncRows = rows;
    },

    /** Primo slot libero nel giorno, escludendo la seduta stessa. */
    freeSlot(date: string, excludeId?: string, given?: ReadonlySet<number>): number {
      const used = new Set(
        this.workouts
          .filter((w) => w.id !== excludeId && w.planned_date === date && (w.status === "draft" || w.status === "approved"))
          .map((w) => w.slot)
      );
      let slot = 0;
      while (used.has(slot) || given?.has(slot)) slot++;
      return slot;
    },

    /** Sedute ancora da svolgere di una disciplina, da una data compresa in poi (bozze e approvate). */
    upcoming(discipline: string, from: string): WorkoutRecord[] {
      return this.workouts.filter((w) => w.discipline === discipline && w.planned_date >= from && !w.completed_at && (w.status === "draft" || w.status === "approved"));
    },

    /**
     * Dopo un cambio del sistema di zone (ADR 0029) le sedute da svolgere della disciplina tornano
     * «Da verificare»: le loro zone vanno adattate a mano al nuovo sistema. Il motivo non e'
     * contenuto della seduta: revisione e copia su Intervals.icu non cambiano.
     */
    async markForReview(athleteId: string, discipline: string, from: string, reason: string): Promise<Result<number>> {
      if (!supabase) return { ok: false, message: "Supabase non configurato." };
      const { data, error } = await supabase
        .from("workouts")
        .update({ needs_review: reason })
        .eq("athlete_id", athleteId).eq("discipline", discipline).gte("planned_date", from)
        .in("status", ["draft", "approved"]).is("completed_at", null)
        .select(WORKOUT_COLUMNS);
      if (error) return { ok: false, message: "Le sedute non sono state segnate da verificare: riprova dalla Settimana." };
      const updated = new Map((data ?? []).map((r) => { const w = normalize(r as Record<string, unknown>); return [w.id, w]; }));
      this.workouts = this.workouts.map((w) => updated.get(w.id) ?? w);
      return { ok: true, value: updated.size };
    },

    /** Segna da verificare singole sedute, ognuna con il suo motivo (giorni o durate dell'atleta cambiati, ADR 0076). */
    async markUnfit(items: { id: string; reason: string }[]): Promise<Result<number>> {
      if (!supabase) return { ok: false, message: "Supabase non configurato." };
      let marked = 0;
      for (const reason of new Set(items.map((i) => i.reason))) {
        const { data, error } = await supabase.from("workouts").update({ needs_review: reason })
          .in("id", items.filter((i) => i.reason === reason).map((i) => i.id))
          .in("status", ["draft", "approved"]).is("completed_at", null).select(WORKOUT_COLUMNS);
        if (error) return { ok: false, message: "Le sedute non sono state segnate da verificare: riprova dalla Settimana." };
        const updated = new Map((data ?? []).map((r) => { const w = normalize(r as Record<string, unknown>); return [w.id, w]; }));
        this.workouts = this.workouts.map((w) => updated.get(w.id) ?? w);
        marked += updated.size;
      }
      return { ok: true, value: marked };
    },

    async approve(ids: string[]): Promise<Result<number>> {
      let done = 0;
      for (const id of ids) {
        const r = await this.update(id, { status: "approved" });
        if (!r.ok) return { ok: false, message: done ? `${done} approvate, poi: ${r.message}` : r.message };
        done++;
      }
      return { ok: true, value: done };
    },

    /** Una segnata a mano porta via anche l'attivita' che PCoach aveva registrato: il carico non la conta piu' (ADR 0107). */
    async cancel(id: string, reason: string): Promise<Result<WorkoutRecord & { left?: boolean }>> {
      const gone = await this.removeManual(id);
      if (!gone.ok) return gone;
      const r = await this.update(id, { status: "cancelled" }, reason.trim() || "Annullata dal coach");
      return r.ok && gone.value.left ? { ok: true, value: { ...r.value, left: true } } : r;
    },

    /** Toglie da Intervals.icu l'attivita' creata da PCoach per una seduta segnata a mano. `left`: senza chiave e' rimasta la'. */
    async removeManual(id: string): Promise<Result<{ left: boolean }>> {
      const w = this.byId(id);
      if (!w) return { ok: false, message: "Seduta non trovata." };
      if (w.completion_source !== "manual" || !w.completed_activity_id) return { ok: true, value: { left: false } };
      const res = await manualActivity(w.athlete_id, id, "delete");
      if (!res.ok && res.code !== "no_key") return { ok: false, message: res.error };
      await this.reloadOne(id);
      if (res.ok) void this.refreshLoad(w.athlete_id);
      return { ok: true, value: { left: !res.ok } };
    },

    async restore(id: string) {
      const w = this.byId(id);
      if (!w) return { ok: false as const, message: "Seduta non trovata." };
      return this.update(id, { status: "draft", slot: this.freeSlot(w.planned_date, id) }, "Ripristinata come bozza");
    },

    /** Elimina una bozza mai approvata e mai inviata: e' l'unica cancellazione fisica. */
    async deleteDraft(id: string): Promise<Result> {
      const w = this.byId(id);
      if (!w || !supabase) return { ok: false, message: "Seduta non trovata." };
      if (w.status !== "draft" || this.syncRows[id]) return { ok: false, message: "Si eliminano solo le bozze mai inviate: annulla la seduta invece." };
      const { data, error } = await supabase.from("workouts").delete().eq("id", id).eq("revision", w.revision).eq("status", "draft").select("id");
      if (error || !data?.length) {
        await this.reload();
        return { ok: false, message: error ? "Eliminazione non riuscita." : CONFLICT_MESSAGE };
      }
      this.workouts = this.workouts.filter((x) => x.id !== id);
      return { ok: true, value: undefined };
    },

    /**
     * Svolta a mano con l'RPE indicato dal coach (ADR 0049), poi registrata su Intervals.icu perche'
     * il carico la conti (ADR 0054). Su una seduta gia' segnata a mano aggiorna l'RPE e riprova la
     * registrazione. La seduta resta svolta anche se Intervals.icu non risponde: `icu` dice com'e' andata.
     */
    async markDone(id: string, rpe: number): Promise<Result<{ icu: ManualIcuOutcome; icuMessage?: string }>> {
      const w = this.byId(id);
      if (!w) return { ok: false, message: "Seduta non trovata." };
      if (!(w.completed_at && w.completion_source === "manual") || w.activity_rpe !== rpe) {
        const patch = w.completed_at && w.completion_source === "manual"
          ? { activity_rpe: rpe }
          : { ...NO_ACTIVITY, activity_rpe: rpe, completed_at: new Date().toISOString(), completion_source: "manual" as const };
        const r = await this.update(id, patch);
        if (!r.ok) return r;
      }
      return { ok: true, value: await this.registerManualActivity(id) };
    },

    /** RPE chiesto all'atleta per una seduta riconosciuta: va sull'attivita' in Intervals.icu, poi sulla seduta (ADR 0086). */
    async addRpe(id: string, rpe: number): Promise<Result<{ rpe: number; kept: boolean }>> {
      const w = this.byId(id);
      if (!w) return { ok: false, message: "Seduta non trovata." };
      const res = await addActivityRpe(w.athlete_id, id, rpe);
      if (!res.ok) return { ok: false, message: res.error };
      await this.reloadOne(id);
      void this.refreshLoad(w.athlete_id);
      return { ok: true, value: { rpe: res.data.rpe ?? rpe, kept: !!res.data.kept } };
    },

    /** Crea su Intervals.icu l'attivita' della seduta segnata a mano e aggiorna il carico (ADR 0054). */
    async registerManualActivity(id: string): Promise<{ icu: ManualIcuOutcome; icuMessage?: string }> {
      const w = this.byId(id);
      if (!w || !supabase) return { icu: "failed", icuMessage: "Seduta non trovata." };
      const res = await manualActivity(w.athlete_id, id, "create");
      if (!res.ok) return res.code === "no_key" ? { icu: "no_key" } : { icu: "failed", icuMessage: res.error };
      await this.reloadOne(id);
      void this.refreshLoad(w.athlete_id);
      return { icu: "created" };
    },

    /** Non svolta: prima toglie da Intervals.icu l'attivita' creata da PCoach, poi i dati dell'esecuzione. `left` come in `removeManual`. */
    async markUndone(id: string): Promise<Result<WorkoutRecord & { left?: boolean }>> {
      const gone = await this.removeManual(id);
      if (!gone.ok) return gone;
      const r = await this.update(id, { ...NO_ACTIVITY, completed_at: null, completion_source: null });
      return r.ok && gone.value.left ? { ok: true, value: { ...r.value, left: true } } : r;
    },

    // ---------- Attivita' scelte dal coach (ADR 0066) ----------
    /** Attivita' di Intervals.icu intorno al giorno della seduta, fra cui scegliere. */
    async activitiesAround(id: string): Promise<Result<RawActivity[]>> {
      const w = this.byId(id);
      const apiKey = w && useAthletesStore().athletes[w.athlete_id]?.integrations?.intervals_icu_api_key?.trim();
      if (!w || !apiKey) return { ok: false, message: "Questo atleta non ha una chiave Intervals.icu." };
      const today = todayISO();
      const last = addDaysISO(w.planned_date, CHOICE_DAYS);
      const res = await fetchActivities(w.athlete_id, apiKey, addDaysISO(w.planned_date, -CHOICE_DAYS), last < today ? last : today);
      return res.ok ? { ok: true, value: res.activities } : { ok: false, message: "Non riesco a leggere le attività da Intervals.icu: riprova." };
    },

    /** La seduta e' fatta delle attivita' in `included`; senza nessuna torna non svolta e quelle in `excluded` non si riabbinano. */
    async chooseActivities(id: string, choice: ActivityChoice, activities: RawActivity[], params?: FeedbackParams): Promise<Result<WorkoutRecord>> {
      const w = this.byId(id);
      if (!w) return { ok: false, message: "Seduta non trovata." };
      if (!choice.included.length) {
        return this.update(id, { ...NO_ACTIVITY, completed_at: null, completion_source: null, activity_choice: choice.excluded.length ? choice : null });
      }
      const pace = useAthletesStore().paceContexts[w.athlete_id] ?? null;
      const c = chosenCompletion({ ...w, remote_event_id: null }, choice.included, activities, todayISO(), params, pace);
      if (!c) return { ok: false, message: "Le attività scelte non hanno dati utilizzabili." };
      return this.update(id, { ...(completionColumns(c) as Partial<WorkoutRecord>), activity_choice: choice });
    },

    /** Toglie la scelta del coach e riapplica subito la regola automatica. */
    async automaticActivities(id: string, activities: RawActivity[], params?: FeedbackParams): Promise<Result<WorkoutRecord>> {
      const w = this.byId(id);
      if (!w) return { ok: false, message: "Seduta non trovata." };
      const window = { start: addDaysISO(w.planned_date, -CHOICE_DAYS), end: addDaysISO(w.planned_date, CHOICE_DAYS) };
      const pace = useAthletesStore().paceContexts[w.athlete_id] ?? null;
      const assigned = await this.assignedWorkouts(window);
      if (!assigned) return { ok: false, message: "Non riesco a leggere la versione inviata della seduta: controlla la connessione e riprova." };
      const approved = assigned.map((x) => (x.id === id ? { ...x, completed_at: null, activity_choice: null } : x));
      const c = completionsIn(approved, activities, window, todayISO(), params, pace).find((x) => x.workout_id === id);
      const execution = c ? (completionColumns(c) as Partial<WorkoutRecord>) : { ...NO_ACTIVITY, completed_at: null, completion_source: null };
      return this.update(id, { ...execution, activity_choice: null });
    },

    async reloadOne(id: string) {
      if (!supabase) return;
      const { data } = await supabase.from("workouts").select(WORKOUT_COLUMNS).eq("id", id).maybeSingle();
      if (!data) return;
      const updated = normalize(data as Record<string, unknown>);
      this.workouts = this.workouts.map((w) => (w.id === id ? updated : w));
    },

    /** Rilegge il carico da Intervals.icu dopo aver aggiunto o tolto un'attivita'. */
    async refreshLoad(athleteId: string) {
      const apiKey = useAthletesStore().athletes[athleteId]?.integrations?.intervals_icu_api_key;
      await useIntervalsSync().syncNow(athleteId, apiKey);
    },

    /** null se non si e' potuta leggere: non e' «nessun evento». */
    /** Com'erano le sedute prima di «Riduci», dalla loro cronologia; null se non si e' potuto leggere. */
    async reductions(ids: string[]): Promise<ReduceEvent[] | null> {
      if (!supabase || !ids.length) return [];
      const { data, error } = await supabase.from("workout_events").select("workout_id, revision, before").in("workout_id", ids).eq("note", REDUCED_NOTE);
      return error ? null : ((data ?? []) as ReduceEvent[]);
    },

    async events(id: string): Promise<WorkoutEventRecord[] | null> {
      if (!supabase) return null;
      const { data, error } = await supabase.from("workout_events").select("*").eq("workout_id", id).order("at", { ascending: false }).order("id", { ascending: false });
      return error ? null : ((data ?? []) as WorkoutEventRecord[]);
    },

    // ---------- Generazioni ----------
    /** Registra la richiesta prima di chiamare Claude, con il prompt esatto che verra' inviato (ADR 0020). */
    async createGeneration(g: {
      athleteId: string; kind: GenerationKind; fromDate: string; weeks: number; reason: string; keptIds: string[]; cycleRestart: boolean; targets: SavedTargets | null; model: string | null;
      prompt: { system: string; user: string; version: string }; preferencesDefault: boolean; maxTokens: number;
    }): Promise<Result<string>> {
      if (!supabase) return { ok: false, message: "Supabase non configurato." };
      // Le richieste rimaste senza risposta (pagina chiusa durante l'attesa, risposta mai incollata)
      // si chiudono: oltre ORPHAN_MINUTES nessuna risposta puo' piu' arrivare dal proxy.
      await supabase.from("plan_generations").update({ status: "failed", error: "Nessuna risposta registrata." })
        .eq("athlete_id", g.athleteId).eq("status", "proposed").is("proposal", null)
        .lt("created_at", new Date(Date.now() - ORPHAN_MINUTES * 60_000).toISOString());
      const { data, error } = await supabase.from("plan_generations").insert({
        athlete_id: g.athleteId, kind: g.kind, from_date: g.fromDate, weeks: g.weeks, reason: g.reason,
        kept_workout_ids: g.keptIds, cycle_restart: g.cycleRestart, targets: g.targets, model: g.model, status: "proposed",
        prompt_version: g.prompt.version, system_prompt: g.prompt.system, user_prompt: g.prompt.user,
        preferences_default: g.preferencesDefault, max_tokens: g.maxTokens
      }).select("id").single();
      if (error || !data) return { ok: false, message: "Non riesco a registrare la generazione: riprova." };
      return { ok: true, value: (data as { id: string }).id };
    },

    async saveGenerationResult(id: string, patch: {
      raw_response?: string; proposal?: unknown; targets?: SavedTargets | null; reason?: string; status?: GenerationRecord["status"]; error?: string;
      response_model?: string | null; response_id?: string | null; stop_reason?: string | null; usage?: unknown;
    }): Promise<boolean> {
      if (!supabase) return false;
      // Una richiesta gia' chiusa (applicata, scartata, annullata) non si riapre e non cambia.
      const { error } = await supabase.from("plan_generations").update(patch).eq("id", id).eq("status", "proposed");
      return !error;
    },

    /**
     * Le richieste ancora aperte, dalla piu' nuova, e com'e' andata alle ultime. null se la lettura non riesce: l'errore
     * va in `loadError`, perche' una proposta non vista sembrerebbe persa.
     */
    async generations(athleteId: string): Promise<{ open: GenerationRecord[]; recent: GenerationSummary[] } | null> {
      if (!supabase) return { open: [], recent: [] };
      const [open, recent] = await Promise.all([
        supabase.from("plan_generations").select("*").eq("athlete_id", athleteId).eq("status", "proposed").order("created_at", { ascending: false }).limit(5),
        supabase.from("plan_generations").select("id, athlete_id, kind, from_date, weeks, reason, kept_workout_ids, cycle_restart, targets, status, stop_reason, model, error, created_at")
          .eq("athlete_id", athleteId).order("created_at", { ascending: false }).limit(10)
      ]);
      if (open.error || recent.error) {
        this.loadError = "Non riesco a leggere la proposta: controlla la connessione e riprova.";
        return null;
      }
      const newest = <T extends { created_at: string }>(rows: T[]) => rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
      return { open: newest((open.data ?? []) as GenerationRecord[]), recent: newest((recent.data ?? []) as unknown as GenerationSummary[]) };
    },

    /** A che punto e' una richiesta; null se non si e' potuta leggere. */
    async generationAnswer(id: string): Promise<Pick<GenerationRecord, "status" | "raw_response" | "stop_reason" | "error"> | null> {
      if (!supabase) return null;
      const { data, error } = await supabase.from("plan_generations").select("status, raw_response, stop_reason, error").eq("id", id).limit(1);
      return error ? null : ((data ?? [])[0] as GenerationRecord | undefined) ?? null;
    },

    /** Una proposta nuova prende il posto di quelle aperte prima: non devono tornare quando questa si chiude. */
    async closeOlderGenerations(athleteId: string, keepId: string): Promise<boolean> {
      if (!supabase) return true;
      const { data, error } = await supabase.from("plan_generations").select("created_at").eq("id", keepId).limit(1);
      const since = (data?.[0] as { created_at: string } | undefined)?.created_at;
      // Una richiesta piu' nuova, fatta da un altro dispositivo, resta aperta.
      if (error || !since) return !error;
      const closed = await supabase.from("plan_generations").update({ status: "discarded" }).eq("athlete_id", athleteId).eq("status", "proposed").neq("id", keepId).lt("created_at", since);
      return !closed.error;
    },

    /**
     * Modifiche alle sedute dell'atleta da un istante in poi, per riprendere una proposta. null se la lettura non
     * riesce: l'errore va in `loadError`, perche' senza queste modifiche la proposta cancellerebbe il lavoro del coach.
     */
    async changesSince(athleteId: string, since: string): Promise<WorkoutChange[] | null> {
      if (!supabase) return [];
      const { data, error } = await supabase.from("workout_events").select("workout_id, type, before, after")
        .eq("athlete_id", athleteId).in("type", CHANGE_TYPES).gte("at", since);
      if (error) {
        this.loadError = "Non riesco a leggere le modifiche alle sedute: controlla la connessione e riprova.";
        return null;
      }
      return (data ?? []) as WorkoutChange[];
    },

    async applyGeneration(payload: ApplyPayload): Promise<Result<string>> {
      if (!supabase) return { ok: false, message: "Supabase non configurato." };
      const { data, error } = await supabase.rpc("apply_plan_generation", { p: payload });
      if (error) {
        const msg = error.message || "";
        await this.reload();
        if (msg.includes("stale_workouts") || msg.includes("unclassified_workouts")) {
          return { ok: false, message: "Nel frattempo le sedute sono cambiate: ho ricaricato i dati, ricalcola la proposta." };
        }
        if (msg.includes("generation_not_proposed")) return { ok: false, message: "Questa proposta è già stata applicata o scartata." };
        if (msg.includes("from_date_past")) return { ok: false, message: "La proposta parte da una data già passata: genera una nuova proposta." };
        return { ok: false, message: "Non sono riuscito ad applicare la proposta: nessuna seduta è stata modificata." };
      }
      await this.reload();
      return { ok: true, value: data as string };
    },

    /** Cambia le stesse sedute, tutte o nessuna, con le settimane del piano che le contengono (ADR 0081). */
    async applyUpdates(payload: UpdatePayload): Promise<Result<number>> {
      if (!supabase) return { ok: false, message: "Supabase non configurato." };
      const { data, error } = await supabase.rpc("update_workouts", { p: payload });
      await this.reload();
      if (!error) {
        // Riportate com'erano: l'atleta le ha gia', e non c'e' niente da inviare.
        const ids = new Set(payload.items.map((x) => x.id));
        await Promise.all(this.workouts.filter((w) => ids.has(w.id)).map((w) => this.settleSync(w)));
        return { ok: true, value: Number(data) };
      }
      const msg = error.message || "";
      if (msg.includes("stale_workouts") || msg.includes("week_not_found")) return { ok: false, message: "Nel frattempo le sedute sono cambiate: ho ricaricato i dati, controlla di nuovo le modifiche." };
      if (msg.includes("generation_not_proposed")) return { ok: false, message: "Questa proposta è già stata applicata o scartata." };
      return { ok: false, message: "Non sono riuscito ad applicare le modifiche: nessuna seduta è cambiata." };
    },

    /** `reason`: che cosa non andava, se il coach l'ha detto (ADR 0094). */
    async discardGeneration(id: string, reason?: string | null): Promise<boolean> {
      return this.saveGenerationResult(id, { status: "discarded", ...(reason ? { error: reason } : {}) });
    }
  }
});
