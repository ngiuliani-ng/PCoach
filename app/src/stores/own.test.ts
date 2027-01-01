import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sayOwn = vi.fn();
const readOwn = vi.fn();
vi.mock("../services/own", () => ({ sayOwn: (b: unknown) => sayOwn(b), readOwn: (a: unknown) => readOwn(a) }));
const memory = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k) });
const readRole = vi.fn();
const session = { user: { id: "u1" } };
vi.mock("./auth", () => ({ useAuthStore: () => ({ session, readRole }) }));

const showToast = vi.fn();
vi.mock("../composables/useToast", () => ({ showToast: (...a: unknown[]) => showToast(...a) }));

import { useOwnStore } from "./own";

const T = "2026-10-10";
const view = (x: object = {}) => ({ today: T, from: T, to: T, sessions: [], races: [], absences: [], messages: [], weeks: [], thresholds: {}, zone_models: {}, mood: null, better: false, reports: [], ...x });
const ok = (x: object = {}) => ({ ok: true, data: { view: view(x) } });
const no = (code: string, error = "No.") => ({ ok: false, code, error });
const mood = (m: string, key = `mood:${T}`) => ({ key, body: { action: "mood", day: T, mood: m } }) as never;
const report = (id: string) => ({ key: `report:${id}`, body: { action: "report", day: T, id, reason: "cannot", from_day: T, to_day: T } }) as never;
const waiting = () => (JSON.parse(memory.get("pcoach-da-mandare") ?? "null") as { user: string; list: unknown[] } | null);

describe("ciò che l'atleta scrive", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    memory.clear();
    session.user.id = "u1";
    for (const f of [sayOwn, readOwn, readRole, showToast]) f.mockReset();
    readOwn.mockResolvedValue(ok());
  });
  const start = async () => { const s = useOwnStore(); await s.load(); return s; };

  it("con la rete parte, e vale la risposta del server", async () => {
    const s = await start(); sayOwn.mockResolvedValue(ok({ mood: "good" }));
    expect(await s.say(mood("good"))).toBe("");
    expect([s.view?.mood, s.queue.length, waiting()]).toEqual(["good", 0, null]);
  });
  it("senza rete resta sul dispositivo, si vede, e parte dopo", async () => {
    const s = await start(); sayOwn.mockResolvedValue(no("network"));
    expect(await s.say(mood("so_so"))).toBe("");
    expect([s.view?.mood, s.queue.length, waiting()?.user]).toEqual(["so_so", 1, "u1"]);
    // PCoach chiuso e riaperto.
    setActivePinia(createPinia());
    sayOwn.mockResolvedValue(ok({ mood: "so_so" })); readOwn.mockResolvedValue(ok({ mood: "so_so" }));
    const again = await start();
    expect([sayOwn.mock.calls.length, again.queue.length, waiting()]).toEqual([2, 0, null]);
  });
  it("cambiata senza rete: parte solo l'ultima", async () => {
    const s = await start(); sayOwn.mockResolvedValue(no("network"));
    await s.say(mood("so_so")); await s.say(mood("good"));
    expect(s.queue.map((q) => q.body.mood)).toEqual(["good"]);
  });
  it("ritirata prima di partire: parte solo il ritiro, che vale anche se la segnalazione era già arrivata", async () => {
    const s = await start(); sayOwn.mockResolvedValue(no("network"));
    await s.say(report("x"));
    await s.say({ key: "withdraw:x", body: { action: "withdraw", day: T, id: "x" } } as never);
    expect([s.queue.map((q) => q.body.action), s.view?.reports.length]).toEqual([["withdraw"], 0]);
  });
  it("rifiutata: chi l'ha scritta legge il motivo, e non resta in coda", async () => {
    const s = await start(); sayOwn.mockResolvedValue(no("invalid", "È già passato."));
    expect(await s.say(report("x"))).toBe("È già passato.");
    expect(s.queue).toEqual([]);
  });
  it("il server non ce la fa: chi l'ha scritta lo sa subito, e la scrive di nuovo", async () => {
    const s = await start(); sayOwn.mockResolvedValue(no("server", "Riprova."));
    expect(await s.say(mood("good"))).toBe("Riprova.");
    expect(s.queue).toEqual([]);
  });
  it("sessione scaduta, consenso da ridare o errore del server: ciò che aspettava resta", async () => {
    const s = await start(); sayOwn.mockResolvedValue(no("network"));
    await s.say(mood("good"));
    for (const code of ["session", "server", "", "consent"]) {
      sayOwn.mockResolvedValue(no(code));
      await s.send();
      expect([code, s.queue.length, waiting()?.list.length]).toEqual([code, 1, 1]);
    }
    expect([showToast.mock.calls.length, readRole.mock.calls.length, s.hasWaiting()]).toEqual([0, 1, true]);
  });
  it("sessione scaduta mentre scrive: aspetta, non si perde", async () => {
    const s = await start(); sayOwn.mockResolvedValue(no("session"));
    expect([await s.say(mood("good")), s.queue.length]).toEqual(["", 1]);
  });
  it("scritta mentre ne parte un'altra: il rifiuto lo legge chi l'ha scritta", async () => {
    const s = await start(); let free = (_: unknown) => {};
    sayOwn.mockReturnValueOnce(new Promise((r) => { free = r; })).mockResolvedValueOnce(no("invalid", "È già passato."));
    const first = s.say(mood("good")), second = s.say(report("x"));
    free(ok({ mood: "good" }));
    expect([await first, await second, s.queue.length, showToast.mock.calls.length]).toEqual(["", "È già passato.", 0, 0]);
  });
  it("prima di aprire le pagine si sa già che qualcosa aspetta", async () => {
    const s = await start(); sayOwn.mockResolvedValue(no("network"));
    await s.say(mood("good"));
    setActivePinia(createPinia());
    expect([useOwnStore().queue.length, useOwnStore().hasWaiting()]).toEqual([0, true]);
  });
  it("la sessione finisce da sola, o il coach chiude l'accesso: ciò che aspettava resta sul dispositivo", async () => {
    const s = await start(); sayOwn.mockResolvedValue(no("network"));
    await s.say(mood("good"));
    sayOwn.mockResolvedValue(no("closed"));
    await s.send();
    s.forget();
    expect([waiting()?.list.length, s.hasWaiting(), showToast.mock.calls.length]).toEqual([1, true, 0]);
    s.forget(true);
    expect(waiting()).toBeNull();
  });
  it("PCoach aperto in due finestre: nessuna cancella o rimanda ciò che è dell'altra", async () => {
    sayOwn.mockResolvedValue(no("network"));
    const one = await start(); setActivePinia(createPinia()); const two = await start();
    await one.say(mood("so_so")); await two.say(report("x"));
    expect(waiting()?.list.length).toBe(2);
    sayOwn.mockReset().mockResolvedValue(ok());
    await one.load();
    expect([sayOwn.mock.calls.map(([b]) => b.action), waiting()]).toEqual([["mood", "report"], null]);
    await two.load();
    expect([sayOwn.mock.calls.length, two.queue.length]).toEqual([2, 0]);
  });
  it("in ordine, e una rifiutata non ferma le altre", async () => {
    const s = await start(); sayOwn.mockResolvedValue(no("network"));
    await s.say(report("vecchia")); await s.say(mood("good"));
    sayOwn.mockReset().mockResolvedValueOnce(no("old", "È di troppi giorni fa.")).mockResolvedValueOnce(ok({ mood: "good" }));
    await s.send();
    expect([sayOwn.mock.calls.map(([b]) => b.action), s.queue.length]).toEqual([["report", "mood"], 0]);
    expect(showToast.mock.calls).toEqual([["Una cosa che avevi scritto al coach non è partita. È di troppi giorni fa.", "error"]]);
  });
  it("di un altro accesso non parte, e uscendo non resta", async () => {
    const s = await start(); sayOwn.mockResolvedValue(no("network"));
    await s.say(mood("good"));
    session.user.id = "u2"; setActivePinia(createPinia());
    const other = await start();
    expect([other.queue.length, sayOwn.mock.calls.length]).toEqual([0, 1]);
    other.forget(true);
    expect(memory.size).toBe(0);
  });
});
