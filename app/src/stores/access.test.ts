// Chi ha ritirato il consenso non si legge dal browser (ADR 0101); se non si sa, nemmeno.
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchActivities, refreshFromIntervalsIcu, setReadGuard } from "../services/intervals";

let answer: () => Promise<{ data: unknown; error: unknown }>;
const asked: string[] = [];
vi.mock("../services/supabase", () => ({
  configured: true, supabaseUrl: "", supabaseAnonKey: "",
  supabase: { rpc: async () => ({ data: ["A"], error: null }), from: () => ({ select: () => Object.assign(answer(), { eq: (_k: string, id: string) => { asked.push(id); return { maybeSingle: () => answer() }; } }) }) }
}));
import { useAccessStore } from "./access";

const fetched = vi.fn(async () => new Response("[]"));
const one = (withdrawn: string | null) => async () => ({ data: { consent_withdrawn_at: withdrawn }, error: null });
const readBoth = async (id: string) => [await refreshFromIntervalsIcu(id, "chiave", []), await fetchActivities(id, "chiave", "2026-10-01", "2026-10-10")];

describe("lettura di Intervals.icu dal browser", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useAccessStore().forget();
    vi.stubGlobal("fetch", fetched);
    fetched.mockClear();
    asked.length = 0;
    setReadGuard((id) => useAccessStore().mayRead(id));
  });

  it("consenso ritirato: non parte niente, con qualunque chiave; si chiede ogni volta al database", async () => {
    answer = one(null);
    expect(await readBoth("A")).toMatchObject([{ ok: true }, { ok: true }]);
    fetched.mockClear();
    answer = one("2026-10-09T08:00:00Z");
    expect(await readBoth("A")).toEqual([{ ok: false, reason: "stopped" }, { ok: false }]);
    expect(fetched).not.toHaveBeenCalled();
    expect(asked).toEqual(["A", "A", "A", "A"]);
  });

  it("chi non e' mai stato invitato si legge", async () => {
    answer = async () => ({ data: null, error: null });
    expect(await readBoth("B")).toMatchObject([{ ok: true }, { ok: true }]);
  });

  it("senza risposta non si legge, e si dice che e' il server di PCoach", async () => {
    answer = async () => ({ data: null, error: { message: "giù" } });
    expect(await readBoth("B")).toEqual([{ ok: false, reason: "unread" }, { ok: false }]);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("due letture insieme: vale l'ultima partita", async () => {
    const access = useAccessStore();
    let first!: (v: { data: unknown; error: null }) => void;
    answer = () => new Promise((r) => { first = r; });
    const old = access.refresh();
    answer = async () => ({ data: [{ athlete_id: "A", consent_withdrawn_at: "2026-10-09T08:00:00Z" }], error: null });
    await access.refresh();
    first({ data: [], error: null });
    expect(await old).toBe(true);
    expect(access.hasWithdrawn("A")).toBe(true);
  });
});
