// Accesso degli atleti (ADR 0101). PCoach non manda email: il coach copia un collegamento e lo manda lui. Tre chiamanti:
// - il coach, con il JWT di sessione: invita, toglie l'accesso, allinea l'email;
// - chi ha il collegamento, con il suo codice: guarda a chi e' intestato, e sceglie la password consumandolo;
// - l'atleta, con il suo JWT: accetta l'informativa, o ritira il consenso.
// Solo questa funzione scrive athlete_access e athlete_consents, e crea gli utenti. Codici e password non vanno nei log.
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { CONSENT_VERSION, INVITE_HOURS, inviteHash, isEmail, isInviteToken, mayBeMinor, newInviteToken, normalEmail, passwordProblem } from "../_shared/access/invite.ts";
import { PCOACH_VERSION } from "../_shared/version.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "x-pcoach-version",
  "x-pcoach-version": PCOACH_VERSION,
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
const refuse = (code: string, error: string) => json({ ok: false, code, error });

/** Cent'anni: l'utente resta, cosi' riaprendo ritrova i suoi dati, ma le sessioni aperte non si rinnovano. */
const CLOSED_FOR = "876000h";
const EXPIRED = () => refuse("expired", "Questo collegamento non vale più.");

// ---------- Coach ----------
interface Identity { nome?: string; email?: string; birth_year?: number }

async function invite(admin: SupabaseClient, athleteId: string, guardian: boolean, coachEmail: string): Promise<Response> {
  const [{ data: athlete, error: e1 }, { data: cfg, error: e2 }, { data: row, error: e3 }] = await Promise.all([
    admin.from("athletes").select("identity:data->identity").eq("id", athleteId).maybeSingle(),
    admin.from("app_settings").select("privacy_name, privacy_contact").eq("id", 1).maybeSingle(),
    admin.from("athlete_access").select("user_id, email, guardian_ok_at").eq("athlete_id", athleteId).maybeSingle(),
  ]);
  if (e1 || e2 || e3) return json({ error: "Non riesco a leggere l'accesso: riprova." }, 500);
  if (!athlete) return json({ error: "Atleta non trovato." }, 404);
  const identity = (athlete.identity ?? {}) as Identity;
  const email = normalEmail(identity.email);
  if (!isEmail(email)) return refuse("email", "Per invitare serve l'email: è il nome con cui entra.");
  if (!cfg?.privacy_name?.trim() || !cfg?.privacy_contact?.trim()) return refuse("privacy", "Prima scrivi chi sei e come contattarti, in Impostazioni.");
  const now = new Date();
  if (!identity.birth_year) return refuse("year", "Per invitare serve l'anno di nascita: chi ha meno di 18 anni ha bisogno di un genitore.");
  if (mayBeMinor(identity.birth_year, now.toISOString()) && !guardian && !row?.guardian_ok_at) return refuse("guardian", "Potrebbe essere minorenne: serve il consenso di un genitore.");
  if (email === normalEmail(coachEmail)) return refuse("taken", "È l'email con cui entri tu: all'atleta ne serve un'altra.");
  const { data: same, error: e4 } = await admin.from("athlete_access").select("athlete_id").ilike("email", email.replace(/[\\%_]/g, "\\$&")).neq("athlete_id", athleteId).limit(1);
  if (e4) return json({ error: "Non riesco a leggere l'accesso: riprova." }, 500);
  if (same?.length) return refuse("taken", "Con questa email entra già un altro atleta.");

  if (row?.user_id && row.email !== email) {
    const { error } = await admin.auth.admin.updateUserById(row.user_id, { email, email_confirm: true });
    if (error) return error.code === "email_exists" ? refuse("taken", "Questa email è già usata da un altro accesso.") : json({ error: "L'email per entrare non è stata aggiornata: riprova." }, 500);
  }
  const token = newInviteToken();
  const expires = new Date(now.getTime() + INVITE_HOURS * 3_600_000).toISOString();
  // Chi e' gia' entrato ha un utente: la sua email cambia anche li', o il collegamento direbbe quella sbagliata.
  const { error } = await admin.from("athlete_access").upsert({
    athlete_id: athleteId, invite_hash: await inviteHash(token), invite_expires_at: expires, invited_at: now.toISOString(),
    email, ...(guardian ? { guardian_ok_at: now.toISOString() } : {}),
  }, { onConflict: "athlete_id" });
  if (error) return json({ error: "L'invito non è stato creato: riprova." }, 500);
  return json({ ok: true, token, expires_at: expires });
}

async function close(admin: SupabaseClient, athleteId: string): Promise<Response> {
  // Prima la riga: da qui in poi l'atleta non legge piu' niente, anche se il resto non riesce.
  const { data: row, error } = await admin.from("athlete_access").update({ closed_at: new Date().toISOString(), invite_hash: null, invite_expires_at: null })
    .eq("athlete_id", athleteId).select("user_id").maybeSingle();
  if (error) return json({ error: "L'accesso non è stato tolto: riprova." }, 500);
  if (row?.user_id) {
    const { error: e } = await admin.auth.admin.updateUserById(row.user_id, { ban_duration: CLOSED_FOR });
    if (e) console.error("athlete-access: blocco dell'utente non riuscito");
  }
  return json({ ok: true });
}

/** Cambiata l'email nella scheda cambia anche quella per entrare: il cambio normale di Supabase manderebbe una email. */
async function changeEmail(admin: SupabaseClient, athleteId: string): Promise<Response> {
  const [{ data: athlete }, { data: row }] = await Promise.all([
    admin.from("athletes").select("identity:data->identity").eq("id", athleteId).maybeSingle(),
    admin.from("athlete_access").select("user_id, email").eq("athlete_id", athleteId).maybeSingle(),
  ]);
  const email = normalEmail((athlete?.identity as Identity | undefined)?.email);
  if (!row || !athlete) return json({ error: "Accesso non trovato." }, 404);
  if (!isEmail(email)) return refuse("email", "Nella scheda manca l'email: entra ancora con quella di prima.");
  if (row.email === email) return json({ ok: true });
  if (row.user_id) {
    const { error } = await admin.auth.admin.updateUserById(row.user_id, { email, email_confirm: true });
    if (error) return error.code === "email_exists" ? refuse("taken", "Questa email è già usata da un altro accesso: entra ancora con quella di prima.") : json({ error: "L'email per entrare non è stata aggiornata: riprova." }, 500);
  }
  const { error } = await admin.from("athlete_access").update({ email }).eq("athlete_id", athleteId);
  return error ? json({ error: "L'email per entrare non è stata aggiornata: riprova." }, 500) : json({ ok: true });
}

// ---------- Chi ha il collegamento ----------
async function look(admin: SupabaseClient, token: string): Promise<Response> {
  const { data: row, error } = await admin.from("athlete_access").select("email, entered_at, athletes(identity:data->identity)")
    .eq("invite_hash", await inviteHash(token)).gt("invite_expires_at", new Date().toISOString()).maybeSingle();
  if (error) return json({ error: "Non riesco a leggere l'invito: riprova." }, 500);
  if (!row) return EXPIRED();
  const identity = ((row.athletes as unknown as { identity?: Identity } | null)?.identity ?? {}) as Identity;
  return json({ ok: true, name: identity.nome ?? "", email: row.email, again: !!row.entered_at });
}

/** Un utente nato da un ingresso interrotto a meta', che nessun atleta usa: altrimenti la sua email resterebbe occupata. */
async function orphan(admin: SupabaseClient, email: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const user = error ? null : data.users.find((u) => u.email === email && u.app_metadata?.pcoach === "athlete");
  if (!user) return null;
  const { data: used, error: e } = await admin.from("athlete_access").select("athlete_id").eq("user_id", user.id).limit(1);
  return e || used.length ? null : user.id;
}

async function enter(admin: SupabaseClient, token: string, password: unknown): Promise<Response> {
  const wrong = passwordProblem(password);
  if (wrong) return refuse("password", wrong);
  const hash = await inviteHash(token);
  const now = new Date().toISOString();
  const { data: before, error: e1 } = await admin.from("athlete_access").select("invite_expires_at").eq("invite_hash", hash).maybeSingle();
  if (e1) return json({ error: "Non riesco a leggere l'invito: riprova." }, 500);
  // Si consuma per primo, in un colpo solo: due tocchi insieme non creano due utenti.
  const { data: row, error: e2 } = await admin.from("athlete_access").update({ invite_hash: null, invite_expires_at: null })
    .eq("invite_hash", hash).gt("invite_expires_at", now).select("athlete_id, user_id, email, entered_at, closed_at").maybeSingle();
  if (e2) return json({ error: "Non riesco a usare l'invito: riprova." }, 500);
  if (!row || !before) return EXPIRED();
  /** Scrive solo se intanto il coach non ha tolto l'accesso: il suo «Togli» vale sempre. */
  const write = (patch: Record<string, unknown>) => {
    const q = admin.from("athlete_access").update(patch).eq("athlete_id", row.athlete_id);
    return row.closed_at ? q.eq("closed_at", row.closed_at) : q.is("closed_at", null);
  };
  const giveBack = async () => { await write({ invite_hash: hash, invite_expires_at: before.invite_expires_at }).is("invite_hash", null); };

  let userId = row.user_id as string | null;
  const open = (id: string) => admin.auth.admin.updateUserById(id, { password: password as string, ban_duration: "none" });
  let answer = userId ? await open(userId) : await admin.auth.admin.createUser({ email: row.email!, password: password as string, email_confirm: true, app_metadata: { pcoach: "athlete" } });
  if (!userId && answer.error?.code === "email_exists") {
    const left = await orphan(admin, row.email!);
    if (left) answer = await open(left);
  }
  const { data: saved, error } = answer;
  if (error || !saved.user) {
    await giveBack();
    if (error?.code === "weak_password") return refuse("password", "Troppo facile da indovinare: scegline un'altra.");
    if (error?.code === "email_exists") return refuse("taken", "Questa email è già usata: dillo al tuo coach.");
    return json({ error: "La password non è stata salvata: riprova." }, 500);
  }
  userId = saved.user.id;
  // Un utente nuovo vale solo con l'email dell'invito: se il coach l'ha cambiata intanto, si riparte da un altro.
  const patch = write({ user_id: userId, entered_at: row.entered_at ?? now, closed_at: null });
  const { data: done, error: e3 } = await (row.user_id ? patch : patch.eq("email", row.email)).select("athlete_id");
  if (e3 || !done.length) {
    // Un utente senza la sua riga non vedrebbe niente, e la sua email resterebbe occupata. Chi era chiuso resta chiuso.
    if (!row.user_id) await admin.auth.admin.deleteUser(userId);
    else if (row.closed_at || !e3) await admin.auth.admin.updateUserById(userId, { ban_duration: CLOSED_FOR });
    if (!e3) return EXPIRED();
    await giveBack();
    return json({ error: "L'accesso non è stato aperto: riprova." }, 500);
  }
  return json({ ok: true, email: row.email });
}

// ---------- Atleta ----------
async function consent(admin: SupabaseClient, userId: string, given: boolean, version: unknown): Promise<Response> {
  if (given && version !== CONSENT_VERSION) return refuse("version", "Il testo è cambiato: ricarica la pagina e rileggilo.");
  const { data: row, error } = await admin.from("athlete_access").select("athlete_id, consent_version").eq("user_id", userId).is("closed_at", null).maybeSingle();
  if (error) return json({ error: "Non riesco a leggere l'accesso: riprova." }, 500);
  if (!row) return json({ error: "Non autorizzato." }, 403);
  const now = new Date().toISOString();
  // Prima lo storico: un consenso senza la sua prova non vale.
  const { error: e1 } = await admin.from("athlete_consents").insert({ athlete_id: row.athlete_id, kind: given ? "given" : "withdrawn", version: given ? CONSENT_VERSION : row.consent_version ?? CONSENT_VERSION, at: now });
  const { error: e2 } = e1 ? { error: e1 } : await admin.from("athlete_access")
    .update(given ? { consent_at: now, consent_version: CONSENT_VERSION, consent_withdrawn_at: null } : { consent_at: null, consent_withdrawn_at: now }).eq("athlete_id", row.athlete_id);
  return e2 ? json({ error: "Non è stato salvato: riprova." }, 500) : json({ ok: true });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "Metodo non supportato." }, 405);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !serviceRoleKey || !anonKey) return json({ error: "Configurazione Supabase mancante nella Edge Function." }, 500);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Corpo della richiesta non è JSON valido." }, 400);
  }
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

  try {
    // Il codice basta da solo: chi lo usa non e' ancora entrato.
    if (body.action === "look" || body.action === "enter") {
      if (!isInviteToken(body.token)) return EXPIRED();
      return body.action === "look" ? await look(admin, body.token) : await enter(admin, body.token, body.password);
    }

    const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const db = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${bearer}` } }, auth: { persistSession: false } });
    const { data: userData, error: userError } = await db.auth.getUser(bearer);
    if (userError || !userData.user) return json({ error: "Non autenticato." }, 401);
    if (body.action === "consent" || body.action === "withdraw") return await consent(admin, userData.user.id, body.action === "consent", body.version);

    // Solo il coach legge app_settings (RLS): un atleta non ottiene la riga.
    const { data: own } = await db.from("app_settings").select("id").eq("id", 1).maybeSingle();
    if (!own) return json({ error: "Non autorizzato." }, 403);
    const athleteId = typeof body.athlete_id === "string" ? body.athlete_id : "";
    if (!athleteId) return json({ error: "Atleta mancante." }, 400);
    if (body.action === "invite") return await invite(admin, athleteId, body.guardian === true, userData.user.email ?? "");
    if (body.action === "close") return await close(admin, athleteId);
    if (body.action === "email") return await changeEmail(admin, athleteId);
    return json({ error: "Azione non valida." }, 400);
  } catch (err) {
    console.error("athlete-access", err instanceof Error ? err.name : "errore");
    return json({ error: "Errore inatteso nell'accesso." }, 500);
  }
});
