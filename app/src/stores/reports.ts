// Che cosa dicono gli atleti (ADR 0103), letto dal coach: segnalazioni, «Come stai?» e com'e' andata. Sono poche righe: si
// leggono insieme, come le assenze. L'unica cosa che il coach scrive qui e' la risposta.
import { defineStore } from "pinia";
import { type MoodDay, type ReportAnswer, REPORT_COLUMNS, type SessionBefore, type SessionSaid } from "@shared/access/reports.ts";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import { todayISO } from "../constants";
import { type CoachReport, fullAnswer, type Now } from "../domain/athleteReports";
import { supabase } from "../services/supabase";
import { useAbsencesStore } from "./absences";
import { useAthletesStore } from "./athletes";
import { useWorkoutsStore } from "./workouts";

/** Oltre, una segnalazione chiusa non serve piu' nella Settimana. */
const BACK_DAYS = 90;
/** Vale solo l'ultima lettura partita, anche se una prima arriva dopo. */
let reads = 0;
/** Una chiusura alla volta: ogni segnalazione si scrive una volta sola. */
let settling = false;

export const useReportsStore = defineStore("reports", {
  state: () => ({
    rows: [] as CoachReport[],
    moods: {} as Record<string, MoodDay[]>,
    /** Per seduta. */
    said: {} as Record<string, SessionSaid>,
    /** Quando questa pagina ha visto ogni segnalazione la prima volta: le sedute lette prima possono essere vecchie. */
    seenAt: {} as Record<string, number>,
    /** Ultima lettura riuscita. */
    readAt: 0,
    loaded: false
  }),
  getters: {
    /** Le sedute dell'atleta aperto, come stanno adesso. */
    now(): Now {
      const workouts = useWorkoutsStore();
      return { workouts: workouts.workouts, rows: workouts.syncRows, absences: useAbsencesStore().absences, today: todayISO(), pace: useAthletesStore().paceContexts[workouts.athleteId ?? ""] ?? null };
    },
    /** Le sedute in memoria sono state lette dopo la segnalazione: prima non si sa che cosa e' cambiato da allora. */
    isFresh(state): (r: CoachReport) => boolean {
      return (r) => useWorkoutsStore().readAt >= (state.seenAt[r.id] ?? Infinity);
    },
    /** Di questo atleta c'e' una segnalazione aperta piu' nuova delle sedute in memoria. */
    isStale(state): (athleteId: string | null | undefined) => boolean {
      return (id) => !!id && useWorkoutsStore().isLoadedFor(id) && state.rows.some((r) => r.athlete_id === id && r.state === "open" && !this.isFresh(r));
    },
    /** Le segnalazioni aperte che hanno gia' una risposta intera: le sedute cambiate sono partite, o c'e' l'assenza. */
    ready(state): (athleteId: string | null | undefined) => { report: CoachReport; answer: ReportAnswer }[] {
      return (id) => (!id || !useWorkoutsStore().isLoadedFor(id) || !useAbsencesStore().loaded ? [] : state.rows.filter((r) => r.athlete_id === id && r.state === "open" && this.isFresh(r))
        .flatMap((report) => { const answer = fullAnswer(report, this.now); return answer ? [{ report, answer }] : []; }));
    }
  },
  actions: {
    /** «Esci»: via i dati dalla memoria, anche quelli di una lettura gia' partita. */
    forget() {
      reads++;
      this.$reset();
    },
    async refresh(): Promise<void> {
      if (!supabase) return;
      const mine = ++reads;
      const from = addDaysISO(todayISO(), -BACK_DAYS);
      const [r, m, s] = await Promise.all([
        supabase.from("athlete_reports").select(`${REPORT_COLUMNS}, athlete_id, before`).neq("state", "withdrawn").gte("to_day", from),
        supabase.from("athlete_moods").select("athlete_id, day, mood").gte("day", from),
        supabase.from("session_reports").select("workout_id, said, minutes, rpe, words").gte("at", from)
      ]);
      if (mine !== reads || r.error || m.error || s.error) return;
      this.rows = (r.data ?? []) as unknown as CoachReport[];
      const moods: Record<string, MoodDay[]> = {};
      for (const { athlete_id, day, mood } of (m.data ?? []) as (MoodDay & { athlete_id: string })[]) (moods[athlete_id] ??= []).push({ day, mood });
      this.moods = moods;
      this.said = Object.fromEntries(((s.data ?? []) as (SessionSaid & { workout_id: string })[]).map((x) => [x.workout_id, x]));
      const now = performance.now();
      this.seenAt = Object.fromEntries(this.rows.map((x) => [x.id, this.seenAt[x.id] ?? now]));
      this.readAt = now;
      this.loaded = true;
    },
    async write(r: CoachReport, answer: ReportAnswer, closed: boolean): Promise<boolean> {
      if (!supabase) return false;
      const patch = { answer, ...(closed ? { state: "answered" as const, answered_at: new Date().toISOString() } : {}) };
      const { data, error } = await supabase.from("athlete_reports").update(patch).eq("id", r.id).eq("state", "open").select("id");
      if (error) return false;
      // Ritirata nel frattempo dall'atleta: non c'e' piu' niente a cui rispondere.
      if (!data?.length) { await this.refresh(); return true; }
      this.rows = this.rows.map((x) => (x.id === r.id ? { ...x, ...patch } : x));
      return true;
    },
    async settle(athleteId: string | null | undefined): Promise<void> {
      if (settling) return;
      settling = true;
      try { for (const { report, answer } of this.ready(athleteId)) await this.write(report, answer, true); } finally { settling = false; }
    },
    /** «Lascia la seduta»: resta com'e'. Chiude, se era l'ultima. */
    async leave(r: CoachReport, b: SessionBefore): Promise<boolean> {
      const answer: ReportAnswer = { absent: false, items: [...(r.answer?.items ?? []).filter((i) => i.id !== b.id), { id: b.id, title: b.title, day: b.planned_date, what: "kept" }] };
      const full = fullAnswer({ ...r, answer }, this.now);
      return this.write(r, full ?? answer, !!full);
    },
    /** «Segna come letta»: niente da cambiare. */
    async read(r: CoachReport): Promise<boolean> {
      return this.write(r, { absent: false, items: r.answer?.items ?? [] }, true);
    }
  }
});
