import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
const onAuthStateChange = vi.fn();
const signInWithPassword = vi.fn();
const signOut = vi.fn();
const rpc = vi.fn();

vi.mock("../services/supabase", () => ({
  configured: true,
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    auth: {
      getSession: (...args: unknown[]) => getSession(...args),
      onAuthStateChange: (...args: unknown[]) => onAuthStateChange(...args),
      signInWithPassword: (...args: unknown[]) => signInWithPassword(...args),
      signOut: (...args: unknown[]) => signOut(...args)
    }
  }
}));

import { useAuthStore } from "./auth";

const memory = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k) });
const reload = vi.fn();
vi.stubGlobal("window", { location: { reload } });
const sessionOf = (id: string) => ({ access_token: "t", user: { id } });

describe("useAuthStore", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    getSession.mockReset().mockResolvedValue({ data: { session: null } });
    onAuthStateChange.mockReset();
    signInWithPassword.mockReset();
    signOut.mockReset().mockResolvedValue({});
  });

  it("init() recupera la sessione esistente e smette di caricare", async () => {
    const session = { access_token: "t" };
    getSession.mockResolvedValue({ data: { session } });
    const store = useAuthStore();
    await store.init();
    expect(store.session).toEqual(session);
    expect(store.loading).toBe(false);
    expect(store.isAuthenticated).toBe(true);
  });

  it("init() senza sessione lascia isAuthenticated false", async () => {
    const store = useAuthStore();
    await store.init();
    expect(store.isAuthenticated).toBe(false);
    expect(store.loading).toBe(false);
  });

  it("signIn() con credenziali valide imposta la sessione", async () => {
    const session = { access_token: "t" };
    signInWithPassword.mockResolvedValue({ data: { session }, error: null });
    const store = useAuthStore();
    const result = await store.signIn("coach@example.com", "password");
    expect(result.ok).toBe(true);
    expect(store.session).toEqual(session);
  });

  it("signIn() con credenziali non valide restituisce un messaggio generico", async () => {
    signInWithPassword.mockResolvedValue({ data: { session: null }, error: { message: "Invalid login credentials" } });
    const store = useAuthStore();
    const result = await store.signIn("coach@example.com", "wrong");
    expect(result.ok).toBe(false);
    expect(result.message).toBe("Credenziali non valide.");
    expect(store.isAuthenticated).toBe(false);
  });

  it("signOut() azzera la sessione", async () => {
    const store = useAuthStore();
    store.session = { access_token: "t" } as never;
    await store.signOut();
    expect(store.session).toBeNull();
    expect(signOut).toHaveBeenCalled();
  });

  // ---------- Chi e' entrato (ADR 0101) ----------
  const enter = async (id: string) => {
    const store = useAuthStore();
    await store.signOut();
    signInWithPassword.mockResolvedValue({ data: { session: sessionOf(id) }, error: null });
    await store.signIn("x@example.com", "password");
    return store;
  };

  it("il database dice chi è entrato: finché non risponde non è nessuno", async () => {
    rpc.mockResolvedValue({ data: { role: "athlete", name: "Giulia", consent_at: null }, error: null });
    const store = await enter("u1");
    expect([store.isAuthenticated, store.role, store.isCoach]).toEqual([true, null, false]);
    await vi.waitFor(() => expect(store.role).toBe("athlete"));
    expect(store.me).toMatchObject({ name: "Giulia" });
    expect(store.isCoach).toBe(false);
  });

  it("nessuna risposta: si dice, e riprovando si entra", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "giù" } });
    const store = await enter("u2");
    await vi.waitFor(() => expect(store.roleError).toBe(true));
    rpc.mockResolvedValue({ data: { role: "coach" }, error: null });
    expect(await store.readRole()).toBe(true);
    expect([store.isCoach, store.roleError]).toEqual([true, false]);
  });

  it("il coach su un dispositivo già suo entra subito; dopo «Esci» no", async () => {
    rpc.mockResolvedValue({ data: { role: "coach" }, error: null });
    await vi.waitFor(async () => expect((await enter("u3")).role).toBe(null));
    const store = useAuthStore();
    await vi.waitFor(() => expect(store.role).toBe("coach"));
    expect([...memory.values()]).toEqual(["u3"]);
    await store.signOut();
    expect([store.role, memory.size]).toEqual([null, 0]);
  });

  it("entra un altro al posto suo: la pagina riparte da zero, e i dati di prima non restano", async () => {
    rpc.mockResolvedValue({ data: { role: "coach" }, error: null });
    const store = await enter("u4");
    await vi.waitFor(() => expect(store.role).toBe("coach"));
    store.adopt(sessionOf("u5") as never);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(store.session?.user.id).toBe("u4");
    // La stessa persona dopo una sessione scaduta: niente si perde.
    store.adopt(null);
    expect([store.isCoach, store.role]).toEqual([false, "coach"]);
    store.adopt(sessionOf("u4") as never);
    expect(store.isCoach).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
