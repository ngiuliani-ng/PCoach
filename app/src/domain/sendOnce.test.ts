// Invii a Intervals.icu quando le risposte si perdono (ADR 0089): un calendario finto che esegue le scritture anche se
// la risposta non arriva. Nessuna rete.
import { describe, expect, it } from "vitest";
import { type IcuCall, icuRequest } from "@shared/workouts/icuClient.ts";
import { buildIntervalsEvent, remoteEventHash } from "@shared/workouts/intervals.ts";
import { manualActivityPayload } from "@shared/workouts/manualActivity.ts";
import { adoptEvents, createManualActivity, type IcuEvent, keepAthleteTime, sendEvent, type SendEventInput } from "@shared/workouts/sendOnce.ts";
import type { WorkoutContent } from "@shared/workouts/structure.ts";

const DAY = "2026-10-13";
const run = (over: Partial<WorkoutContent> = {}): WorkoutContent => ({
  planned_date: DAY, discipline: "running", title: "Corsa facile", objective: "", notes_for_athlete: "", duration_min: null, primary_target: "pace",
  structure: { version: 2, steps: [{ kind: "step", role: "steady", duration: { type: "time", seconds: 2700 }, target: { zone: 2 } }] }, ...over
});
const payload = buildIntervalsEvent("w1", run());

/** Calendario finto. `lose`: scritture eseguite di cui si perde la risposta; `down`: metodo che non risponde e non fa nulla. */
function calendar(events: Partial<IcuEvent>[] = [], opts: { lose?: string[]; down?: string[]; status?: number; keepsExternalId?: boolean } = {}) {
  const calls: string[] = [];
  const store = events as (IcuEvent & Record<string, unknown>)[];
  const lose = [...(opts.lose ?? [])];
  const fetchLike = async (url: string | URL | Request, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(String(url));
    const method = init?.method ?? "GET";
    calls.push(`${method} ${pathname.replace("/api/v1/athlete/0", "")}`);
    if (opts.down?.includes(method)) throw new TypeError("rete");
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    const id = Number(pathname.split("/").at(-1));
    let answer: Response;
    if (method === "GET" && Number.isFinite(id)) {
      const e = store.find((x) => x.id === id);
      answer = e ? json(e) : json({}, 404);
    } else if (method === "GET") {
      answer = json(store.filter((e) => e.start_date_local!.slice(0, 10) >= searchParams.get("oldest")! && e.start_date_local!.slice(0, 10) <= searchParams.get("newest")!));
    } else if (method === "POST") {
      const body = JSON.parse(String(init!.body));
      const e = { ...body, id: 900 + store.length, updated: "t2", ...(opts.keepsExternalId === false ? { external_id: null } : {}) };
      store.push(e);
      answer = json(e);
    } else {
      const e = store.find((x) => x.id === id)!;
      Object.assign(e, JSON.parse(String(init!.body)), { updated: "t3" });
      answer = json(e);
    }
    if (lose[0] === method) {
      lose.shift();
      if (opts.status) return json({}, opts.status);
      throw new DOMException("tempo scaduto", "AbortError");
    }
    return answer;
  };
  const icu: IcuCall = (method, path, body) => icuRequest("k", method, path, body, { fetch: fetchLike as typeof fetch, sleep: async () => {} });
  return { icu, calls, store, posts: () => calls.filter((c) => c.startsWith("POST")).length };
}
const send = (icu: IcuCall, over: Partial<SendEventInput> = {}) =>
  sendEvent(icu, { payload, targetId: null, uncertainBefore: false, sent: null, beforeCreate: async () => {}, sleep: async () => {}, ...over });

describe("creare un evento una volta sola", () => {
  it("creazione normale", async () => {
    const c = calendar();
    expect(await send(c.icu)).toMatchObject({ ok: true, created: true, id: 900 });
    expect(c.store).toHaveLength(1);
  });

  it.each([["tempo scaduto", undefined], ["errore 504 dopo aver creato", 504]])("%s: si ritrova l'evento, non se ne crea un secondo", async (_name, status) => {
    const c = calendar([], { lose: ["POST"], status });
    expect(await send(c.icu)).toMatchObject({ ok: true, created: true, id: 900 });
    expect(c.store).toHaveLength(1);
    expect(c.posts()).toBe(1);
  });

  it("Intervals.icu non risponde: un solo tentativo, esito sconosciuto; quello dopo cerca e poi crea", async () => {
    const c = calendar([], { down: ["POST"] });
    const first = await send(c.icu);
    expect(first).toMatchObject({ ok: false, reason: "uncertain" });
    expect((first as { error: string }).error).toContain("non verrà creata due volte");
    expect(c.posts()).toBe(1);
    const back = calendar(c.store);
    expect(await send(back.icu, { uncertainBefore: true })).toMatchObject({ ok: true, created: true });
    expect(back.store).toHaveLength(1);
  });

  it("se il calendario non si legge non si crea nulla", async () => {
    const c = calendar([], { down: ["GET"] });
    expect(await send(c.icu, { uncertainBefore: true })).toMatchObject({ ok: false, reason: "uncertain" });
    expect(await send(c.icu)).toMatchObject({ ok: false, reason: "failed" });
    expect(c.posts()).toBe(0);
  });

  it("esito incerto e seduta intanto spostata: si ritrova nel giorno di prima e si sposta", async () => {
    const c = calendar([{ ...payload, id: 7, start_date_local: "2026-10-11T00:00:00" }]);
    expect(await send(c.icu, { uncertainBefore: true })).toMatchObject({ ok: true, created: false, id: 7 });
    expect(c.store.map((e) => e.start_date_local)).toEqual([`${DAY}T00:00:00`]);
  });

  it("senza identificativo si riconosce per nome, sport e giorno; mai quello di un'altra seduta", async () => {
    const lost = calendar([], { lose: ["POST"], keepsExternalId: false });
    expect(await send(lost.icu)).toMatchObject({ ok: true, id: 900 });
    expect(lost.store).toHaveLength(1);
    const twin = calendar([{ ...payload, id: 8, external_id: "pcoach:altra" }]);
    expect(await send(twin.icu, { uncertainBefore: true })).toMatchObject({ ok: true, created: true });
    expect(twin.store).toHaveLength(2);
  });

  it("un allenamento scritto dall'atleta con lo stesso nome non è mai quello di PCoach", async () => {
    const own = { id: 9, name: payload.name, type: payload.type, start_date_local: payload.start_date_local, description: "Con Anna al parco" };
    // La creazione non arriva: l'esito resta sconosciuto, l'evento dell'atleta non passa per il nostro.
    const down = calendar([{ ...own }], { down: ["POST"] });
    expect(await send(down.icu)).toMatchObject({ ok: false, reason: "uncertain" });
    // Anche al tentativo dopo resta com'e', e se ne crea uno nuovo.
    const back = calendar(down.store);
    expect(await send(back.icu, { uncertainBefore: true })).toMatchObject({ ok: true, created: true });
    expect(back.store.find((e) => e.id === 9)).toEqual(own);
    expect(back.store).toHaveLength(2);
    // Nemmeno se ha anche lo stesso testo, quando c'era gia' prima di creare.
    const twin = calendar([{ ...own, description: payload.description }], { down: ["POST"] });
    expect(await send(twin.icu)).toMatchObject({ ok: false, reason: "uncertain" });
  });

  it("creazione senza risposta e poi seduta sostituita: leggendo la settimana si ritrova l'evento da rimuovere", () => {
    const row = { workout_id: "w1", external_id: "pcoach:w1", remote_event_id: null, create_uncertain: true };
    const event = { id: 7, external_id: "pcoach:w1" };
    expect(adoptEvents([row], [{ id: 1 }, event])).toEqual([{ row, event }]);
    expect(adoptEvents([row], [{ id: 1, external_id: "pcoach:w2" }])).toEqual([]);
    expect(adoptEvents([{ ...row, create_uncertain: false }, { ...row, remote_event_id: 5 as never }], [event])).toEqual([]);
  });

  it("429: la richiesta è stata rifiutata, quindi si ripete", async () => {
    let n = 0;
    const res = await icuRequest("k", "POST", "/events", {}, { fetch: (async () => new Response("{}", { status: n++ ? 200 : 429 })) as typeof fetch, sleep: async () => {} });
    expect(res.ok).toBe(true);
    expect(n).toBe(2);
  });

  it("una seduta segnata a mano: con la risposta persa si ritrova l'attività creata", async () => {
    const w = { ...run(), id: "w1" };
    const c = calendar([], { lose: ["POST"] });
    expect(await createManualActivity(c.icu, manualActivityPayload(w, 5, null), async () => {})).toMatchObject({ ok: true, item: { id: 900 } });
    expect(c.store).toHaveLength(1);
    expect(await createManualActivity(c.icu, manualActivityPayload(w, 5, null), async () => {})).toMatchObject({ ok: true, item: { id: 900 }, existing: true });
    expect(c.store).toHaveLength(1);
  });
});

describe("aggiornare un evento senza cancellare ciò che ha messo l'atleta", () => {
  const at18 = { ...payload, id: 5, updated: "t1", start_date_local: `${DAY}T18:00:00` };
  const sent = { remote_updated: "t1", remote_hash: remoteEventHash(at18) };

  it("stesso giorno: resta l'ora dell'atleta", async () => {
    const c = calendar([{ ...at18 }]);
    const longer = buildIntervalsEvent("w1", run({ title: "Corsa facile lunga" }));
    expect(await send(c.icu, { payload: longer, targetId: 5, sent })).toMatchObject({ ok: true, created: false });
    expect(c.store[0]).toMatchObject({ name: "Corsa facile lunga", start_date_local: `${DAY}T18:00:00` });
  });

  it("spostata dal coach in un altro giorno: senza ora", async () => {
    const c = calendar([{ ...at18 }]);
    await send(c.icu, { payload: buildIntervalsEvent("w1", run({ planned_date: "2026-10-15" })), targetId: 5, sent });
    expect(c.store[0].start_date_local).toBe("2026-10-15T00:00:00");
    expect(keepAthleteTime(payload, null)).toBe(payload);
  });

  it("cambiata dall'atleta dopo l'anteprima: ci si ferma; se il coach sceglie di sovrascrivere, no", async () => {
    const edited = { ...at18, name: "Riposo", updated: "t9" };
    const c = calendar([{ ...edited }]);
    expect(await send(c.icu, { targetId: 5, sent })).toMatchObject({ ok: false, reason: "changed" });
    expect(c.store[0].name).toBe("Riposo");
    expect(await send(c.icu, { targetId: 5, sent: null })).toMatchObject({ ok: true });
    expect(c.store[0]).toMatchObject({ name: "Corsa facile", start_date_local: `${DAY}T18:00:00` });
  });

  it("aggiornamento già arrivato ma senza risposta: riprovando non sembra una modifica dell'atleta", async () => {
    const longer = buildIntervalsEvent("w1", run({ title: "Corsa facile lunga" }));
    const c = calendar([{ ...at18, name: longer.name, updated: "t5" }]);
    expect(await send(c.icu, { payload: longer, targetId: 5, sent })).toMatchObject({ ok: true });
  });

  it("evento tolto da Intervals.icu: lo dice, senza ricrearlo", async () => {
    const c = calendar();
    expect(await send(c.icu, { targetId: 5, sent })).toMatchObject({ ok: false, reason: "missing" });
    expect(c.posts()).toBe(0);
  });
});
