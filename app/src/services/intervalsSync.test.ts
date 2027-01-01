// Una risposta persa per la rete (ADR 0107): il server puo' essere ancora al lavoro, e un secondo invio farebbe un doppione.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) } }, supabaseUrl: "http://x", supabaseAnonKey: "k" }));
const { applyOperation, finishSend, SETTLE_MS, settleSend } = await import("./intervalsSync");

describe("invio senza risposta", () => {
  let answers: (() => Response)[] = [];
  const actions: string[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    answers = [];
    actions.length = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => { actions.push(JSON.parse(init.body).action); return (answers.shift() ?? (() => new Response('{"ok":true}')))(); }));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const offline = () => { throw new TypeError("rete"); };
  const send = (id: string) => applyOperation("A", "w", "create", 1, id);

  it("con la risposta l'atleta si libera subito", async () => {
    await send("s1");
    await finishSend("A", "s1");
    expect(actions).toEqual(["apply", "send_done"]);
    await settleSend("s1"); // non aspetta
  });

  it.each([["la rete cade", offline], ["il server taglia la risposta", () => new Response("<html>", { status: 504 })], ["risponde chi sta in mezzo", () => new Response('{"code":"IDLE_TIMEOUT","message":"tempo scaduto"}', { status: 504 })]])("%s: resta suo finche' il server puo' essere al lavoro", async (_name, answer) => {
    answers = [answer];
    expect((await send("s2")).ok).toBe(false);
    await finishSend("A", "s2");
    expect(actions).toEqual(["apply"]);
    await vi.advanceTimersByTimeAsync(SETTLE_MS + 1);
    expect(actions).toEqual(["apply", "send_done"]);
  });

  it("un rifiuto del server non e' una risposta persa", async () => {
    answers = [() => new Response('{"error":"Seduta non trovata."}', { status: 404 })];
    await send("s4");
    await finishSend("A", "s4");
    expect(actions).toEqual(["apply", "send_done"]);
  });

  it("«Riprova» aspetta, e poi l'atleta è libero anche se non c'è più niente da mandare", async () => {
    answers = [offline];
    await send("s3");
    await finishSend("A", "s3");
    let ready = false;
    void settleSend("s3").then(() => { ready = true; });
    await vi.advanceTimersByTimeAsync(SETTLE_MS - 1000);
    expect(ready).toBe(false);
    await vi.advanceTimersByTimeAsync(1001);
    expect([ready, actions]).toEqual([true, ["apply", "send_done"]]);
    await send("s3");
    await finishSend("A", "s3");
    expect(actions).toEqual(["apply", "send_done", "apply", "send_done"]);
  });
});
