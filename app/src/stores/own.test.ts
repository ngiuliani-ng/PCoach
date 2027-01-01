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
const view = (x: object = {}) => ({ today: T, from: T, to: T, sessions: [], races: [], absences: [], messages: [], weeks: [], thresholds: {}, zone_models: {}, mood: null, better: false, reports: [], proposals: [], load: null, ...x });
const ok = (x: object = {}) => ({ ok: true, data: { view: view(x) } });
const no = (code: string, error = "No.") => ({ ok: false, code, error });
const mood = (m: string, key = `mood:${T}`) => ({ key, body: { action: "mood", day: T, mood: m } }) as never;
const report = (id: string) => ({ key: `report:${id}`, body: { action: "report", day: T, id, reason: "cannot", from_day: T, to_day: T } }) as never;
const waiting = () => { const all = JSON.parse(memory.get("pcoach-da-mandare") ?? "null") as Record<string, unknown[]> | null; return all && { user: Object.keys(all).join(), list: Object.values(all).flat() }; };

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
    s.forget("u1");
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
    expect(showToast.mock.calls).toEqual([["La tua segnalazione non è arrivata al coach. È di troppi giorni fa.", "error"]]);
  });
  it("di un altro accesso non parte, e uscendo non resta", async () => {
    const s = await start(); sayOwn.mockResolvedValue(no("network"));
    await s.say(mood("good"));
    session.user.id = "u2"; setActivePinia(createPinia());
    const other = await start();
    expect([other.queue.length, sayOwn.mock.calls.length]).toEqual([0, 1]);
    // Scrive anche lei, ed esce: se ne va solo cio' che e' suo.
    await other.say(mood("bad"));
    expect(waiting()?.list.length).toBe(2);
    other.forget("u2");
    expect(waiting()).toMatchObject({ user: "u1", list: [{ body: { mood: "good" } }] });
    session.user.id = "u1"; setActivePinia(createPinia());
    sayOwn.mockReset().mockResolvedValue(ok());
    expect([(await start()).queue.length, sayOwn.mock.calls.length, memory.size]).toEqual([0, 1, 0]);
  });
  it("ciò che aspettava dalla versione prima parte ancora", async () => {
    memory.set("pcoach-da-mandare", JSON.stringify({ user: "u1", list: [mood("good")] }));
    sayOwn.mockResolvedValue(ok());
    await start();
    expect([sayOwn.mock.calls.length, memory.size]).toEqual([1, 0]);
  });
  it("una che il server non riesce a salvare non ferma le altre, e l'ordine dell'umore resta", async () => {
    const s = await start(); sayOwn.mockResolvedValue(no("network"));
    await s.say({ key: "profile:weight", body: { action: "profile", day: T, weight_kg: 60 } } as never);
    await s.say(mood("bad", "mood:ieri")); await s.say(mood("good"));
    await s.say({ key: "proposal_seen:p", body: { action: "proposal_seen", day: T, id: "p" } } as never);
    sayOwn.mockReset().mockImplementation(async (b: { action: string; mood?: string }) => (b.action === "profile" || b.mood === "bad" ? no("server") : ok()));
    await s.send();
    expect([sayOwn.mock.calls.map(([b]) => b.mood ?? b.action), s.queue.map((q) => q.body.mood ?? q.body.action)]).toEqual([["profile", "bad", "proposal_seen"], ["profile", "bad", "good"]]);
    sayOwn.mockResolvedValue(ok()); await s.send();
    expect(s.queue).toEqual([]);
  });

  describe("i suoi dati e le proposte (ADR 0104)", () => {
    const me = { identity: { name: "Giulia", surname: "", email: "g@example.com", birth_year: 1991, sex: "female", weight_kg: 61 }, sports: [], days: [{ day: "lunedi", active: true, minutes: 60, usual: "" }, ...["martedi", "mercoledi", "giovedi", "venerdi", "sabato", "domenica"].map((day) => ({ day, active: false, minutes: null, usual: "" }))], about: { factors: [], note: "" }, races: [] };
    const propose = (id: string, note: string) => ({ key: "propose:about:", body: { action: "propose", day: T, id, kind: "about", race_id: null, value: { factors: [], note } } }) as never;
    it("senza rete si vedono subito, e che aspettano", async () => {
      readOwn.mockResolvedValue(ok({ me, proposals: [{ id: "old", kind: "about", race_id: null, value: { factors: [], note: "prima" }, was: me.about, state: "open" }] }));
      const s = await start(); sayOwn.mockResolvedValue(no("network"));
      await s.say({ key: "profile:weight", body: { action: "profile", day: T, weight_kg: 60.5 } } as never);
      await s.say(propose("p1", "uno")); await s.say(propose("p2", "due"));
      expect([s.view?.me.identity.weight_kg, s.view?.me.identity.name, s.isWaiting("profile")]).toEqual([60.5, "Giulia", true]);
      // Una sola per cosa: ne' quella di prima ne' la prima scritta senza rete.
      expect(s.view?.proposals.map((p) => [p.id, p.waiting])).toEqual([["p2", true]]);
      expect(s.queue.map((q) => q.key)).toEqual(["profile:weight", "propose:about:"]);
    });
    it("nome e poi cognome, senza rete: partono tutti e due, con ciò che aveva davanti la prima volta", async () => {
      readOwn.mockResolvedValue(ok({ me }));
      const s = await start(); sayOwn.mockResolvedValue(no("network"));
      const name = (x: object, day = T) => s.say({ key: `profile:${Object.keys(x)[0]}`, body: { action: "profile", day, ...x } } as never);
      await name({ name: "Giulia Maria", seen: { name: "Giulia" } }, "2026-10-09");
      await name({ surname: "Ferri", seen: { surname: "" } }, "2026-10-09");
      await name({ name: "Gigia", seen: { name: "Giulia Maria" } });
      expect([s.view?.me.identity.name, s.view?.me.identity.surname, s.queue.length]).toEqual(["Gigia", "Ferri", 2]);
      sayOwn.mockReset().mockResolvedValue(ok({ me }));
      await s.send();
      // Ognuna con il suo giorno, e con tutto cio' che aveva davanti.
      expect(sayOwn.mock.calls).toEqual([[{ action: "profile", day: "2026-10-09", surname: "Ferri", seen: { surname: [""] } }], [{ action: "profile", day: T, name: "Gigia", seen: { name: ["Giulia Maria", "Giulia", "Giulia Maria"] } }]]);
      // Il nome e' anche in testa alla pagina.
      expect(readRole).toHaveBeenCalledTimes(2);
    });
    it("il sesso aspetta la rete e l'anno viene rifiutato: il sesso non si perde", async () => {
      readOwn.mockResolvedValue(ok({ me }));
      const s = await start(); sayOwn.mockResolvedValue(no("network"));
      await s.say({ key: "profile:birth_year+sex", body: { action: "profile", day: T, birth_year: 1990, sex: "male", seen: { birth_year: 1991, sex: "female" } } } as never);
      sayOwn.mockReset().mockImplementation(async (b: { birth_year?: number }) => (b.birth_year ? no("invalid", "Serve un genitore.") : no("network")));
      await s.say({ key: "profile:birth_year", body: { action: "profile", day: T, birth_year: 2012, seen: { birth_year: 1990 } } } as never);
      expect(s.queue.map((q) => q.body)).toMatchObject([{ sex: "male", seen: { sex: ["female"] } }, { birth_year: 2012 }]);
      sayOwn.mockReset().mockImplementation(async (b: { birth_year?: number }) => (b.birth_year ? no("invalid", "Serve un genitore.") : ok({ me })));
      await s.send();
      expect([sayOwn.mock.calls.map(([b]) => b.sex ?? b.birth_year), s.queue.length]).toEqual([["male", 2012], 0]);
    });
    it("una ferma dal server non fa dire che anche questa aspetta la rete", async () => {
      readOwn.mockResolvedValue(ok({ me }));
      const s = await start(); sayOwn.mockResolvedValue(no("network"));
      await s.say({ key: "session:x", body: { action: "session", day: T, workout_id: "x" } } as never);
      sayOwn.mockReset().mockImplementation(async (b: { action: string }) => (b.action === "session" ? no("server") : ok({ me })));
      await s.say({ key: "profile:weight_kg", body: { action: "profile", day: T, weight_kg: 60 } } as never);
      expect([s.hasWaiting(), s.isQueued("profile:weight_kg"), s.isQueued("session:x")]).toEqual([true, false, true]);
    });
    it("ritirata quella che aspetta: se ne va anche quella già dal coach", async () => {
      readOwn.mockResolvedValue(ok({ me, proposals: [{ id: "old", kind: "about", race_id: null, value: { factors: [], note: "prima" }, was: me.about, state: "open" }, { id: "sì", kind: "about", race_id: null, value: me.about, was: me.about, state: "refused" }] }));
      const s = await start(); sayOwn.mockResolvedValue(no("network"));
      await s.say(propose("p1", "uno"));
      await s.say({ key: "unpropose:p1", body: { action: "unpropose", day: T, id: "p1" } } as never);
      expect([s.queue.map((q) => [q.body.action, q.body.id]), s.view?.proposals.map((p) => p.id)]).toEqual([[["unpropose", "old"], ["unpropose", "p1"]], ["sì"]]);
    });
    it("ritirata dopo la risposta: lo legge, e la pagina si aggiorna", async () => {
      readOwn.mockResolvedValue(ok({ me }));
      const s = await start(); const before = readOwn.mock.calls.length;
      sayOwn.mockResolvedValue(no("answered", "Il tuo coach ha già risposto."));
      expect(await s.say({ key: "unpropose:p1", body: { action: "unpropose", day: T, id: "p1" } } as never)).toBe("Il tuo coach ha già risposto.");
      await vi.waitFor(() => expect(readOwn.mock.calls.length).toBeGreaterThan(before));
    });
    it("rifiutata mentre aspettava: dice di che cosa si parla", async () => {
      readOwn.mockResolvedValue(ok({ me }));
      const s = await start(); sayOwn.mockResolvedValue(no("network"));
      await s.say({ key: "profile:email", body: { action: "profile", day: T, email: "b@example.com", seen: { email: "g@example.com" } } } as never);
      sayOwn.mockResolvedValue(no("invalid", "La usa già un altro."));
      await s.send();
      expect(showToast.mock.calls).toEqual([["La tua email non è cambiata. La usa già un altro.", "error"]]);
    });
    it("ritirata prima di partire, o uguale a com'è: non resta niente da chiedere", async () => {
      readOwn.mockResolvedValue(ok({ me }));
      const s = await start(); sayOwn.mockResolvedValue(no("network"));
      await s.say(propose("p1", "uno"));
      await s.say({ key: "unpropose:p1", body: { action: "unpropose", day: T, id: "p1" } } as never);
      expect([s.queue.map((q) => q.body.action), s.view?.proposals.length]).toEqual([["unpropose"], 0]);
      await s.say(propose("p2", ""));
      expect(s.view?.proposals).toEqual([]);
    });
  });
});
