// Senza una sessione il database risponde «nessuna riga», non un errore (ADR 0107): la richiesta non deve partire.
import { describe, expect, it, vi } from "vitest";
import { needsSession } from "./supabase";

describe("richieste al database senza una sessione", () => {
  const sent = vi.fn(async () => new Response("[]"));
  const ask = needsSession("anon", sent as unknown as typeof fetch);
  const as = (token?: string) => ({ headers: new Headers(token ? { Authorization: `Bearer ${token}` } : {}) });

  it.each([["con la sola chiave pubblica", "anon"], ["senza niente", undefined]])("%s: non partono e non riescono", async (_name, token) => {
    sent.mockClear();
    const res = await ask("https://x/rest/v1/athletes?select=id", as(token));
    expect([res.ok, res.status, sent.mock.calls.length]).toEqual([false, 401, 0]);
  });
  it("con una sessione partono, e l'accesso passa sempre", async () => {
    sent.mockClear();
    expect((await ask("https://x/rest/v1/athletes", as("di-chi-e-entrato"))).ok).toBe(true);
    expect((await ask(new URL("https://x/auth/v1/token?grant_type=password"), as("anon"))).ok).toBe(true);
    expect(sent).toHaveBeenCalledTimes(2);
  });
});
