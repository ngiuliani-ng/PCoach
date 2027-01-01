// L'email con cui entra un atleta. La cambia il coach dalla Scheda o da un invito (athlete-access), o l'atleta da solo
// (athlete-app), dal lato server: il cambio normale di Supabase manderebbe una email. Solo per le Edge Function.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** Un altro atleta entra gia' con questa email, o ha un invito per entrarci. Sono scritte tutte minuscole. null: non si e' potuto leggere. */
export async function isEmailTaken(admin: SupabaseClient, athleteId: string, email: string): Promise<boolean | null> {
  const { data, error } = await admin.from("athlete_access").select("athlete_id").eq("email", email).neq("athlete_id", athleteId).limit(1);
  return error ? null : data.length > 0;
}

/**
 * Porta l'email per entrare a `email`. `taken`: la usa gia' un altro; `missing`: l'atleta non ha un accesso; `invalid`: il
 * servizio di accesso non la accetta. Si guarda l'email vera dell'utente, non la copia in athlete_access: se un cambio si e'
 * fermato a meta' il successivo lo rimette a posto.
 */
export async function loginEmail(admin: SupabaseClient, athleteId: string, email: string): Promise<"ok" | "taken" | "missing" | "invalid" | "failed"> {
  const { data: row, error: e0 } = await admin.from("athlete_access").select("user_id, email").eq("athlete_id", athleteId).maybeSingle();
  if (e0) return "failed";
  if (!row) return "missing";
  const taken = await isEmailTaken(admin, athleteId, email);
  if (taken !== false) return taken ? "taken" : "failed";
  let before = "";
  const set = (to: string) => admin.auth.admin.updateUserById(row.user_id, { email: to, email_confirm: true });
  if (row.user_id) {
    const { data, error } = await admin.auth.admin.getUserById(row.user_id);
    if (error || !data.user) return "failed";
    before = data.user.email ?? "";
    if (before !== email) {
      const { error: e1 } = await set(email);
      if (e1?.code === "email_exists") return "taken";
      if (e1 && (e1.status === 400 || e1.status === 422)) return "invalid";
      // Puo' averla cambiata senza che la risposta tornasse: si torna a quella di prima.
      if (e1) { if (before) await set(before); return "failed"; }
    }
  }
  if (row.email === email) return "ok";
  const { error } = await admin.from("athlete_access").update({ email }).eq("athlete_id", athleteId);
  if (!error) return "ok";
  // A meta' l'atleta entrerebbe con un'email che PCoach non conosce.
  if (before && before !== email) await set(before);
  return "failed";
}
