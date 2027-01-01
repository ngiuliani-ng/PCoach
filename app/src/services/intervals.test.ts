import { afterEach, describe, expect, it, vi } from "vitest";
import { refreshFromIntervalsIcu, RESYNC_DAYS, syncWindowStart } from "./intervals";

describe("finestra di sincronizzazione del carico", () => {
  it("rilegge sempre gli ultimi giorni, anche se gia' nel log (attivita' caricate in ritardo)", () => {
    const log = [{ date: "2026-10-10", source: "intervals_icu_sync" as const, ctl: 50, atl: 60 }];
    expect(syncWindowStart(log, "2026-10-11")).toBe("2026-09-28");
    expect(RESYNC_DAYS).toBe(14);
  });

  it("riparte dal giorno dopo l'ultima voce se il log e' piu' vecchio", () => {
    expect(syncWindowStart([{ date: "2026-09-01", source: "manual" as const }], "2026-10-11")).toBe("2026-09-02");
  });

  it("senza log legge gli ultimi 30 giorni", () => {
    expect(syncWindowStart([], "2026-10-11")).toBe("2026-09-11");
  });
});

describe("perche' il carico non si legge (ADR 0095)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (status: number) => vi.stubGlobal("fetch", vi.fn(async () => new Response("[]", { status })));

  it("una chiave rifiutata non e' un servizio fermo", async () => {
    answer(401);
    expect(await refreshFromIntervalsIcu("A", "x", [])).toEqual({ ok: false, reason: "invalid" });
    answer(403);
    expect(await refreshFromIntervalsIcu("A", "x", [])).toEqual({ ok: false, reason: "invalid" });
    answer(503);
    expect(await refreshFromIntervalsIcu("A", "x", [])).toEqual({ ok: false, reason: "busy" });
  });
  it("una chiave copiata con i puntini non e' una rete che manca", async () => {
    answer(200);
    expect(await refreshFromIntervalsIcu("A", "abc…", [])).toEqual({ ok: false, reason: "invalid" });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("senza rete", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("rete"); }));
    expect(await refreshFromIntervalsIcu("A", "x", [])).toEqual({ ok: false, reason: "offline" });
  });
});
