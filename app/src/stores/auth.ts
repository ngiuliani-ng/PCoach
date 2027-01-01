// Store Pinia per l'autenticazione: nessuna registrazione pubblica. Il coach ha un utente creato dalla dashboard, un atleta
// lo ottiene usando l'invito (ADR 0101). Chi e' entrato lo dice il database (`my_role`): qui decide solo quali pagine
// mostrare, i dati li proteggono le regole del database.
import { defineStore } from "pinia";
import type { Session } from "@supabase/supabase-js";
import { supabase, configured } from "../services/supabase";

export type Role = "coach" | "athlete" | "none";
/** Cio' che l'atleta sa di se' appena entra. */
export interface Me { name: string | null; email: string | null; consent_at: string | null; consent_version: string | null; consent_withdrawn_at: string | null; privacy_name: string | null; privacy_contact: string | null }

/** Su questo dispositivo e' gia' entrato il coach: l'app parte subito, e la risposta del database arriva dopo. */
const COACH_KEY = "pcoach-coach";
const remembered = (id: string): boolean => { try { return localStorage.getItem(COACH_KEY) === id; } catch { return false; } };
const remember = (id: string | null) => { try { if (id) localStorage.setItem(COACH_KEY, id); else localStorage.removeItem(COACH_KEY); } catch { /* memoria del browser non disponibile */ } };

/** Una rete che non risponde e non fallisce lascerebbe la pagina su «Caricamento». */
const ROLE_WAIT_MS = 12_000;
async function askRole() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<{ data: null; error: unknown }>((resolve) => { timer = setTimeout(() => resolve({ data: null, error: "tempo scaduto" }), ROLE_WAIT_MS); });
  try { return await Promise.race([supabase!.rpc("my_role"), late]); } finally { clearTimeout(timer); }
}

/** Di chi sono i dati in memoria: se entra un altro, la pagina riparte da zero. */
let owner: string | null = null;
let asked = 0;

export const useAuthStore = defineStore("auth", {
  state: () => ({
    session: null as Session | null,
    role: null as Role | null,
    me: null as Me | null,
    /** Non si sa chi e' entrato: il server non ha risposto. */
    roleError: false,
    loading: true,
    error: null as string | null
  }),
  getters: {
    isAuthenticated(state): boolean {
      return state.session !== null;
    },
    isCoach(state): boolean {
      return state.session !== null && state.role === "coach";
    }
  },
  actions: {
    async init() {
      if (!configured || !supabase) {
        this.loading = false;
        return;
      }
      const { data } = await supabase.auth.getSession();
      this.adopt(data.session);
      this.loading = false;
      supabase.auth.onAuthStateChange((_event, session) => this.adopt(session));
    },
    /** Una sessione scaduta da sola non cancella chi era entrato: le modifiche in corso restano. */
    adopt(session: Session | null) {
      const id = session?.user?.id ?? null;
      if (id && owner && id !== owner) {
        window.location.reload();
        return;
      }
      this.session = session;
      if (!id || id === owner) return;
      owner = id;
      if (remembered(id)) this.role = "coach";
      // Fuori da qui: dentro l'avviso di Supabase una sua chiamata resterebbe ferma ad aspettarlo.
      setTimeout(() => void this.readRole());
    },
    async readRole(): Promise<boolean> {
      if (!supabase || !owner) return false;
      const mine = ++asked, id = owner;
      this.roleError = false;
      const { data, error } = await askRole();
      if (mine !== asked) return this.role !== null;
      const answer = data as ({ role?: Role } & Partial<Me>) | null;
      if (error || !answer?.role) {
        this.roleError = this.role === null;
        return false;
      }
      const { role, ...me } = answer;
      remember(role === "coach" ? id : null);
      this.me = role === "athlete" ? me as Me : null;
      this.role = role;
      return true;
    },
    async signIn(email: string, password: string): Promise<{ ok: boolean; message: string }> {
      if (!configured || !supabase) {
        this.error = "Impossibile accedere: Supabase non configurato.";
        return { ok: false, message: this.error };
      }
      this.error = null;
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data.session) {
        // Rete assente o server irraggiungibile non sono credenziali sbagliate (audit A-15).
        const message = error?.name === "AuthRetryableFetchError"
          ? "Server di accesso non raggiungibile: controlla la connessione e riprova."
          : error?.code === "user_banned" ? "Il tuo accesso non è più attivo: chiedi un nuovo collegamento al tuo coach."
          : "Credenziali non valide.";
        this.error = message;
        return { ok: false, message };
      }
      this.adopt(data.session);
      return { ok: true, message: "Accesso effettuato." };
    },
    async signOut() {
      if (!supabase) return;
      // Solo da questo dispositivo: uscendo dal telefono il computer resta dentro (ADR 0107).
      await supabase.auth.signOut({ scope: "local" });
      owner = null;
      asked++;
      remember(null);
      Object.assign(this, { session: null, role: null, me: null, roleError: false });
    }
  }
});
