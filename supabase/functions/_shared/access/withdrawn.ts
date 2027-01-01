// Chi ha ritirato il consenso (ADR 0101): i suoi dati non si leggono piu' da Intervals.icu e non vanno piu' a Claude,
// neanche se lo chiede il coach. Solo per le Edge Function.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** Perche' non si puo' andare avanti, o null. Se non si sa, non si va avanti. */
export async function consentStop(db: SupabaseClient, athleteId: string): Promise<{ error: string; code: string; status: number } | null> {
  const { data, error } = await db.from("athlete_access").select("consent_withdrawn_at").eq("athlete_id", athleteId).maybeSingle();
  if (error) return { error: "Non riesco a leggere il consenso dell'atleta: riprova.", code: "unread", status: 500 };
  return (data as { consent_withdrawn_at: string | null } | null)?.consent_withdrawn_at
    ? { error: "L'atleta ha ritirato il consenso: PCoach non legge più Intervals.icu e non manda più niente a Claude.", code: "withdrawn", status: 403 }
    : null;
}
