import { describe, expect, it } from "vitest";
import { loadFrom, loadLevel, ownLoad } from "@shared/access/ownLoad.ts";
import type { OwnPhase, OwnSession, OwnView } from "@shared/access/ownView.ts";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import { loadWhy } from "./ownLoad";

const T = "2026-10-14"; // mercoledi'
const MONDAY = "2026-10-12";
const session = (planned_date: string, minutes: number | null, planned = 60): OwnSession => ({
  id: planned_date, slot: 0, planned_date, discipline: "strength", title: "Forza", notes_for_athlete: "", duration_min: planned, structure: null, primary_target: "none", said: null,
  done: minutes === null ? null : { minutes, rpe: null, partial: false, mine: false }
});
const log = (atl: number, ctl = 50, date = "2026-10-13") => [{ date, atl, ctl }];
/** Una seduta a settimana, dalla piu' vecchia. */
const weeks = (n: number) => Array.from({ length: n }, (_, i) => session(addDaysISO(MONDAY, -7 * (n - i)), 50));

describe("il carico dell'atleta confrontato con se stesso", () => {
  it("più, come, meno del solito: 1,30 e 0,70", () => {
    expect([66, 65, 35, 34].map((atl) => loadLevel(log(atl), T))).toEqual(["more", "usual", "usual", "less"]);
  });
  it("senza dati freschi non si dice niente", () => {
    expect(loadLevel(log(60, 50, "2026-10-11"), T)).toBe("usual");
    expect(loadLevel(log(60, 50, "2026-10-10"), T)).toBeNull();
    expect(loadLevel([...log(60, 50), { date: "2026-10-20", atl: 1, ctl: 50 }], T)).toBe("usual");
    for (const bad of [null, [], log(60, 0), [{ date: "2026-10-13", ctl: 50 }]]) expect(loadLevel(bad, T)).toBeNull();
  });
  it("servono sei settimane di allenamenti; quella in corso non conta", () => {
    expect(ownLoad(log(70), [...weeks(5), session(T, 60)], null, T)).toBeNull();
    const load = ownLoad(log(70), [...weeks(6), session(T, null, 90)], null, T)!;
    expect([load.level, load.weeks.length, load.weeks[0], load.weeks.at(-1)]).toEqual(["more", 7, { week: "2026-08-31", planned: 60, done: 50 }, { week: MONDAY, planned: 90, done: 0 }]);
    expect(loadFrom(T)).toBe("2026-08-24");
  });
});

describe("perché, preso dal piano", () => {
  const view = (phases: (OwnPhase | null)[], x: Partial<OwnView> = {}): Pick<OwnView, "today" | "weeks" | "races" | "sessions"> => ({
    today: T, races: [], weeks: phases.map((phase, i) => ({ week: addDaysISO(MONDAY, 7 * i), phase }) as never), sessions: [session(MONDAY, 60), session("2026-10-20", null)], ...x
  });
  const race = (date: string, priority = "A") => ({ name: "Gara", date, priority, distance: "", goal: "", discipline: "running" }) as never;
  it("carico e scarico", () => {
    expect(loadWhy(view(["load", "easy"]), "more", null)).toBe("È una settimana di carico, è previsto. La prossima si recupera.");
    expect(loadWhy(view(["load", "load"]), "usual", null)).toBe("È una settimana di carico.");
    expect(loadWhy(view(["easy"]), "less", null)).toBe("È una settimana di recupero, è previsto.");
  });
  it("la settimana prossima non ancora mandata non si racconta", () => expect(loadWhy(view(["load", "easy"], { sessions: [session(MONDAY, 60)] }), "more", null)).toBe("È una settimana di carico, è previsto."));
  it("la gara", () => {
    expect(loadWhy(view(["taper"], { races: [race("2026-10-24")] }), "less", null)).toBe("La gara è vicina: è previsto.");
    expect(loadWhy(view(["race"], { races: [race("2026-10-18", "B")] }), "less", null)).toBe("Domenica c'è una gara: è previsto.");
    expect(loadWhy(view(["race"], { races: [race(T)] }), "less", null)).toBe("Oggi c'è la gara: è previsto.");
  });
  it("se il livello non torna con il piano dice solo il fatto", () => {
    const week = (done: number) => ["2026-10-08", "2026-10-10", MONDAY].map((d) => session(d, done));
    expect(loadWhy(view(["easy"], { sessions: week(90) }), "more", null)).toBe("Hai fatto più di quanto previsto.");
    expect(loadWhy(view(["load"], { sessions: week(30) }), "less", null)).toBe("Dall'orologio è arrivato meno di quanto previsto.");
    expect(loadWhy(view(["easy"], { sessions: week(60) }), "more", null)).toBe("È una settimana di recupero.");
  });
  it("senza un piano non dice niente", () => expect(loadWhy(view([null]), "more", null)).toBe(""));
});
