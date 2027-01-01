// Chi puo' entrare in PCoach (ADR 0101): per ogni atleta l'invito, il primo ingresso e il consenso. Solo per il coach.
import { defineStore } from "pinia";
import { accessState, type AccessRow, type AccessState, CONSENT_VERSION } from "@shared/access/invite.ts";
import { alignEmail, closeAccess, createInvite } from "../services/access";
import type { ReadAnswer } from "../services/intervals";
import { supabase } from "../services/supabase";

export interface AccessOf extends AccessRow { athlete_id: string; guardian_ok_at: string | null; consent_version: string | null }
// Mai «*»: l'impronta dell'invito non si legge.
const COLUMNS = "athlete_id, email, invite_expires_at, invited_at, entered_at, closed_at, consent_at, consent_version, consent_withdrawn_at, guardian_ok_at";

/** Vale solo l'ultima lettura partita, anche se una prima arriva dopo. */
let reads = 0;
let reading: Promise<boolean> | null = null;

export const useAccessStore = defineStore("access", {
  state: () => ({ rows: {} as Record<string, AccessOf>, loaded: false, /** A chi arrivano le notifiche, su almeno un dispositivo (ADR 0104). null: non si e' potuto leggere. */ notified: null as string[] | null }),
  getters: {
    rowOf: (state) => (athleteId: string | null | undefined): AccessOf | null => state.rows[athleteId ?? ""] ?? null,
    stateOf: (state) => (athleteId: string | null | undefined): AccessState => accessState(state.rows[athleteId ?? ""], new Date().toISOString()),
    hasWithdrawn: (state) => (athleteId: string | null | undefined): boolean => !!state.rows[athleteId ?? ""]?.consent_withdrawn_at
  },
  actions: {
    /** «Esci»: via i dati dalla memoria, anche quelli di una lettura gia' partita. */
    forget() {
      reads++;
      reading = null;
      this.$reset();
    },
    refresh(): Promise<boolean> {
      const mine = ++reads;
      const run = (async () => {
        if (!supabase) return false;
        const [{ data, error }, notified] = await Promise.all([supabase.from("athlete_access").select(COLUMNS), supabase.rpc("notified_athletes")]);
        if (mine !== reads) return reading ?? this.loaded;
        if (error) return false;
        this.rows = Object.fromEntries(((data ?? []) as AccessOf[]).map((r) => [r.athlete_id, r]));
        // Con un consenso a un testo vecchio il server non gliele manda.
        this.notified = notified.error ? null : ((notified.data ?? []) as string[]).filter((id) => this.rows[id]?.consent_version === CONSENT_VERSION);
        this.loaded = true;
        return true;
      })();
      reading = run;
      return run;
    },
    /**
     * Prima di leggere Intervals.icu dal browser: chi ha ritirato il consenso no, e se non si sa nemmeno. Si chiede ogni
     * volta al database, perche' con PCoach aperto l'atleta puo' averlo ritirato un minuto fa.
     */
    async mayRead(athleteId: string): Promise<ReadAnswer> {
      if (!supabase) return "unread";
      const { data, error } = await supabase.from("athlete_access").select("consent_withdrawn_at").eq("athlete_id", athleteId).maybeSingle();
      return error ? "unread" : data?.consent_withdrawn_at ? "stopped" : "yes";
    },
    async invite(athleteId: string, guardian: boolean) {
      const res = await createInvite(athleteId, guardian);
      await this.refresh();
      return res;
    },
    /** Il motivo se non e' riuscita, altrimenti null. */
    async close(athleteId: string): Promise<string | null> {
      const res = await closeAccess(athleteId);
      await this.refresh();
      return res.ok ? null : res.error;
    },
    async useCardEmail(athleteId: string): Promise<string | null> {
      const res = await alignEmail(athleteId);
      await this.refresh();
      return res.ok ? null : res.error;
    }
  }
});
