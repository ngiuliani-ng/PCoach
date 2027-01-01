import { describe, expect, it } from "vitest";
import { execState, executionTally, tallyDetail } from "./workoutState";

describe("esito delle sedute (ADR 0056)", () => {
  const today = "2026-10-10";
  const w = (over: Record<string, unknown> = {}) => ({ status: "approved", planned_date: "2026-10-07", completed_at: null as string | null, ...over });
  const done = (over: Record<string, unknown> = {}) => w({ completed_at: "2026-10-07T18:00:00Z", ...over });

  it("svolte, in parte e senza attività contate a parte; oggi non è una mancanza, futuro e annullate non contano (ADR 0088)", () => {
    const list = [done(), done({ planned_date: today }), done({ completion_outcome: "partial" }), done({ completion_outcome: "short" }), w(), w({ planned_date: today }), w({ planned_date: "2026-10-12" }), w({ status: "cancelled" })];
    const t = executionTally(list, today);
    expect(t).toEqual({ done: 2, partial: 2, missing: 1, due: 5, today: 1, unsent: 0 });
    expect(tallyDetail(t)).toBe("2 in parte, 1 senza attività, oggi: 1 in programma");
    expect(tallyDetail(executionTally([done()], today))).toBe("");
    // Una bozza passata non è mai arrivata all'atleta: non è una seduta mancata.
    expect(executionTally([done(), w({ status: "draft" })], today)).toMatchObject({ done: 1, missing: 0, due: 1 });
    expect(executionTally([], today)).toEqual({ done: 0, partial: 0, missing: 0, due: 0, today: 0, unsent: 0 });
  });
  it("mai inviata: fuori dal totale, ma detta (ADR 0090)", () => {
    const t = executionTally([done(), w({ id: "mai" }), w({ id: "saltata" })], today, (x) => (x as { id?: string }).id === "mai");
    expect(t).toMatchObject({ done: 1, missing: 1, due: 2, unsent: 1 });
    expect(tallyDetail(t)).toBe("1 senza attività, 1 mai inviata");
    expect(execState(w(), today, true)).toBe("unsent");
    expect(execState(w(), today)).toBe("unrecorded");
    expect(execState(w({ planned_date: "2026-10-12" }), today)).toBe("planned");
    // Una seduta svolta resta svolta.
    expect(execState(done(), today, true)).toBe("done");
  });
});
