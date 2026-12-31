// Client della Edge Function "weekly-feedback" per le azioni del coach (ADR 0019): rigenera la
// valutazione di una settimana, la riprova dopo un errore, la approva. La crea solo il server,
// ogni lunedi'. Stesso schema di autenticazione di intervalsSync.ts (token di sessione).
import { supabase, supabaseUrl, supabaseAnonKey } from "./supabase";

/** `code: "kept"`: «Rigenera» non e' riuscito e il messaggio di prima e' rimasto (ADR 0089). */
type Response<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };
type Outcome = { id: string; status: string };

async function call(body: Record<string, unknown>): Promise<Response<Outcome>> {
  const sessionToken = (await supabase?.auth.getSession())?.data.session?.access_token;
  if (!sessionToken) return { ok: false, error: "Sessione non valida: effettua di nuovo l'accesso." };
  try {
    const res = await fetch(supabaseUrl.replace(/\/$/, "") + "/functions/v1/weekly-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + sessionToken, apikey: supabaseAnonKey },
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.error) return { ok: false, error: (data && data.error) || `Il server non ha risposto come previsto (errore ${res.status}). Riprova fra qualche minuto.`, code: data?.code };
    return { ok: true, data: data as Outcome };
  } catch {
    return { ok: false, error: "Non riesco a raggiungere il server: controlla la connessione e riprova." };
  }
}

/** `note`: che cosa correggere, per Claude (ADR 0093); vale per questa richiesta e non si salva. */
export const regenerateReview = (reviewId: string, note = "") => call({ action: "regenerate", review_id: reviewId, ...(note.trim() ? { note: note.trim() } : {}) });
export const retryReview = (reviewId: string) => call({ action: "retry", review_id: reviewId });
/** `approvedAt`: quando era stato approvato il messaggio che il coach sta correggendo; il server rifiuta se nel frattempo e' cambiato. */
export const approveReview = (reviewId: string, text: string, approvedAt: string | null) => call({ action: "approve", review_id: reviewId, text, ...(approvedAt ? { approved_at: approvedAt } : {}) });
