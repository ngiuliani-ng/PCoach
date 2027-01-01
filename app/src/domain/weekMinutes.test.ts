import { describe, expect, it } from "vitest";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import { DEFAULT_LOAD_RULES, resolveLoadRules, validateLoadRules } from "./loadRules";
import { planWeeks, type CycleAnchor, type LoadPattern, type RaceEvent } from "./planWeeks";
import { buildMinutes, kindOf, lightWeeksIssue, nextLevel, reachable, followsRaceA, weekName, type MinutesOptions, type MinutesValue, type PastMinutes } from "./weekMinutes";

const progression = { increase_min_pct: 5, increase_max_pct: 10, deload_decrease_pct: 33 };
const P3 = { load: 3, deload: 1 };
const race = (date: string, priority = "A", taperWeeks = priority === "A" ? 1 : 0, discipline = "running"): RaceEvent => ({ date, name: "g", priority, taperWeeks, taperDecreasePct: null, discipline });
const L: MinutesOptions["level"] = { running: { total: 200, long: 80 } };
const M: MinutesOptions["level"] = { running: { total: 200, long: 80 }, cycling: { total: 160, long: 100 }, swimming: { total: 60, long: null }, strength: { total: 90, long: null } };
type Over = Partial<MinutesOptions> & { p?: LoadPattern; anchor?: CycleAnchor };
/** Una riga: totale/lungo di ogni settimana, «r» davanti a quelle di rientro. */
function row(from: string, n: number, { p, anchor, ...o }: Over = {}): string {
  const weeks = planWeeks(from, n, p ?? P3, anchor ?? null, o.races ?? []);
  return buildMinutes({ weeks, level: L, progression, rules: DEFAULT_LOAD_RULES, ...o })
    .map((w) => Object.values(w.cells).map((c) => `${c.kind === "rientro" ? "r" : ""}${c.total}/${c.long ?? "-"}`).join(" ")).join(" | ");
}
const at = (weekStart: string, cycleWeek: number): CycleAnchor => ({ weekStart, cycleWeek });

describe("tabella dei minuti (ADR 0077)", () => {
  it("carichi crescenti, scarico, ciclo nuovo un gradino sopra", () => {
    expect(row("2027-01-04", 4)).toBe("200/80 | 215/85 | 230/90 | 155/60");
    expect(row("2027-01-04", 4, { anchor: at("2027-01-04", 3) })).toBe("200/80 | 135/55 | 185/75 | 200/80");
    expect(row("2027-01-04", 4, { anchor: at("2027-01-04", 4) })).toBe("135/55 | 200/80 | 215/85 | 230/90");
    expect(row("2027-01-04", 4, { p: { load: 1, deload: 1 } })).toBe("200/80 | 135/55 | 215/85 | 145/60");
    expect(row("2027-01-04", 4, { level: M })).toBe("200/80 160/100 60/- 90/- | 215/85 170/110 60/- 90/- | 230/90 185/115 60/- 90/- | 155/60 125/75 40/- 60/-");
  });

  it("gara A: tapering, gara senza lungo, settimana ridotta, poi mai sopra l'ultimo carico", () => {
    expect(row("2027-01-04", 8, { races: [race("2027-02-07")] })).toBe("200/80 | 215/85 | 230/90 | 125/50 | 105/- | 160/65 | 215/85 | 230/90");
    expect(row("2027-01-04", 4, { races: [race("2027-01-03")] })).toBe("150/60 | 200/80 | 215/85 | 145/60");
    // La percentuale scritta nella gara prevale; le regole delle Impostazioni cambiano il resto.
    expect(row("2027-01-04", 3, { races: [{ ...race("2027-01-24"), taperDecreasePct: 30 }] })).toBe("200/80 | 140/55 | 90/-");
    expect(row("2027-01-04", 4, { races: [race("2027-01-24")], rules: { ...DEFAULT_LOAD_RULES, taper_pct: 40, race_pct: 50, light_pct: 20 } })).toBe("200/80 | 120/50 | 100/- | 160/65");
  });

  it("gara B: il lungo lo sostituisce la gara, solo nella sua disciplina; gara C: lo stesso, dentro la fase della settimana", () => {
    expect(row("2027-01-04", 4, { races: [race("2027-01-24", "B")] })).toBe("200/80 | 215/85 | 130/- | 230/90");
    expect(row("2027-01-04", 2, { level: M, races: [race("2027-01-17", "B", 0, "triathlon")] })).toBe("200/80 160/100 60/- 90/- | 120/- 60/- 60/- 90/-");
    expect(row("2027-01-04", 2, { level: M, races: [race("2027-01-17", "B", 0, "other")] })).toBe("200/80 160/100 60/- 90/- | 200/80 160/100 60/- 90/-");
    expect(row("2027-01-04", 3, { level: { running: { total: 95, long: 80 } }, races: [race("2027-01-17", "B")] })).toBe("95/80 | 0/- | 100/85");
    // La C non ferma la crescita: il carico dopo parte da quello intero (lungo entro il 110% di 80').
    expect(row("2027-01-04", 4, { races: [race("2027-01-17", "C")] })).toBe("200/80 | 130/- | 230/88 | 155/60");
    expect(row("2027-01-04", 4, { races: [race("2027-01-31", "C")] })).toBe("200/80 | 215/85 | 230/90 | 95/-");
  });

  it("se valgono piu' regole vince la piu' leggera", () => {
    expect(row("2027-01-04", 8, { races: [race("2027-02-07"), race("2027-02-14", "B")] })).toBe("200/80 | 215/85 | 230/90 | 125/50 | 105/- | 140/- | 215/85 | 230/90");
    expect(row("2027-01-04", 5, { level: M, races: [race("2027-01-31"), race("2027-01-24", "B")] })).toBe("200/80 160/100 60/- 90/- | 215/85 170/110 60/- 90/- | 120/- 95/60 35/- 50/- | 95/- 75/- 25/- 40/- | 160/65 130/80 45/- 70/-");
  });

  it("rientro prudente: riparte ridotto e senza qualita', poi cresce per gradi; la palestra resta", () => {
    expect(row("2027-01-04", 8, { comeback: true })).toBe("r150/60 | r165/65 | r180/71 | 120/50 | 200/78 | 215/85 | 230/90 | 155/60");
    expect(row("2027-01-04", 4, { level: M, comeback: true })).toContain("r150/60 r120/75 r45/- 90/-");
    expect(row("2027-01-06", 4, { comeback: true })).toBe("105/- | r150/60 | r165/65 | 110/45");
    const weeks = buildMinutes({ weeks: planWeeks("2027-01-04", 3, P3), level: L, progression, rules: DEFAULT_LOAD_RULES, comeback: true });
    expect(weeks.map((w) => w.noQuality)).toEqual([true, false, false]);
  });

  it("celle cambiate: restano fisse, fanno da base per i carichi dopo, non per gli altri", () => {
    const own = (o: Record<string, { total?: number | null; long?: number | null }>) => ({ own: { running: o } });
    expect(row("2027-01-04", 4, own({ "2027-01-11": { total: 180 } }))).toBe("200/80 | 180/85 | 195/90 | 130/60");
    expect(row("2027-01-04", 5, own({ "2027-01-25": { total: 100 } }))).toBe("200/80 | 215/85 | 230/90 | 100/60 | 215/85");
    expect(row("2027-01-04", 4, own({ "2027-01-11": { total: 0, long: 0 } }))).toBe("200/80 | 0/0 | 230/88 | 155/60");
    // Vuota: nessun vincolo per quella settimana, le altre come se fosse piena.
    expect(row("2027-01-04", 4, own({ "2027-01-11": { total: null } }))).toBe("200/80 |  | 230/90 | 155/60");
  });

  it("settimana iniziata: le sedute in programma, o in proporzione ai giorni disponibili", () => {
    expect(row("2027-01-06", 3)).toBe("145/- | 200/80 | 215/85");
    expect(row("2027-01-08", 3)).toBe("55/- | 200/80 | 215/85");
    expect(row("2027-01-06", 3, { left: { running: { total: 165, long: 80 } } })).toBe("165/80 | 200/80 | 215/85");
    expect(row("2027-01-06", 2, { level: M, left: { running: { total: 165, long: 80 } } })).toBe("165/80 0/- 0/- 0/- | 200/80 160/100 60/- 90/-");
    expect(row("2027-01-06", 2, { activeDays: [0, 1] })).toBe("0/- | 200/80");
  });

  it("tetto della corsa piu' lunga: riduce i lunghi calcolati, avvisa soltanto su quelli scelti dal coach", () => {
    const runs = (minutes: number, date = "2026-12-27") => ({ runs: [{ date, minutes }] });
    expect(row("2027-01-04", 4, { races: [race("2027-01-03")], ...runs(50, "2026-12-20") })).toBe("150/55 | 200/60 | 215/66 | 145/45");
    expect(row("2027-01-04", 4, { anchor: at("2027-01-04", 4), ...runs(85) })).toBe("135/55 | 200/80 | 215/85 | 230/90");
    expect(row("2027-01-04", 4, runs(60))).toBe("200/80 | 215/85 | 230/90 | 155/60");
    const [first] = buildMinutes({ weeks: planWeeks("2027-01-04", 1, P3), level: L, progression, rules: DEFAULT_LOAD_RULES, ...runs(60) });
    expect(first.cells.running).toMatchObject({ long: 80, aboveCap: true });
    // La bici non ha un tetto; la durata massima del giorno del lungo vale per tutte.
    expect(row("2027-01-04", 2, { level: { cycling: { total: 160, long: 100 } }, ...runs(30) })).toBe("160/100 | 170/110");
    expect(row("2027-01-04", 2, { longestDay: { running: 70 } })).toBe("200/70 | 215/70");
  });

  it("senza uno schema di carico non c'e' una tabella", () => {
    expect(buildMinutes({ weeks: planWeeks("2027-01-04", 2, null), level: L, progression, rules: DEFAULT_LOAD_RULES }).every((w) => !Object.keys(w.cells).length)).toBe(true);
  });

  it("«Prosegui» ripetuto da' gli stessi minuti di un piano solo", () => {
    const cases: [LoadPattern, RaceEvent[]][] = [[P3, []], [P3, [race("2027-03-27")]], [P3, [race("2027-02-21"), race("2027-04-18")]], [P3, [race("2027-02-14", "B")]], [P3, [race("2027-02-14", "C")]], [{ load: 2, deload: 1 }, []], [{ load: 1, deload: 1 }, []]];
    for (const [p, races] of cases) {
      const base = { progression, rules: DEFAULT_LOAD_RULES, races };
      const whole = buildMinutes({ ...base, weeks: planWeeks("2027-01-04", 20, p, null, races), level: L }).map((w) => w.cells.running!.total);
      const past: PastMinutes[] = [];
      const pieces: number[] = [];
      let anchor: CycleAnchor | null = null;
      let level: MinutesValue = L.running!;
      for (let k = 0; k < 5; k++) {
        const weeks = planWeeks(addDaysISO("2027-01-04", k * 28), 4, p, anchor, races);
        const kinds = weeks.map((w, i) => kindOf(w, weeks[i - 1], followsRaceA(weeks, races)));
        const first = kinds.indexOf("carico");
        if (past.length && first >= 0) level = nextLevel([...past, ...weeks.slice(0, first).map((w, i) => ({ kind: kinds[i], cycleWeek: w.cycleWeek, value: level }))], weeks[first].cycleWeek!, progression)!;
        const lastLoad = past.filter((x) => x.kind === "carico").at(-1)?.value;
        buildMinutes({ ...base, weeks, level: { running: level }, ...(lastLoad ? { lastLoad: { running: lastLoad } } : {}) }).forEach((w, i) => {
          const c = w.cells.running!;
          pieces.push(c.total);
          past.push({ kind: c.kind, cycleWeek: weeks[i].cycleWeek, value: c.full ?? c });
        });
        const last = weeks.filter((w) => w.cycleWeek).at(-1);
        if (last) anchor = { weekStart: last.weekStart, cycleWeek: last.cycleWeek! };
      }
      expect(Math.max(...whole.map((x, i) => Math.abs(x - pieces[i]))), JSON.stringify([p, races.map((r) => r.date)])).toBeLessThanOrEqual(5);
    }
  });

  it("minuti raggiungibili con le sedute e il lungo decisi", () => {
    expect(reachable({ total: 200, long: 80 }, 2)).toBe(160);
    expect(reachable({ total: 200, long: 80 }, 3, [60, 45])).toBe(185);
    expect(reachable({ total: 60, long: null }, 2)).toBe(Infinity);
  });

  it("troppe settimane leggere: avvisa finche' lo scarico si puo' cambiare", () => {
    const A = race("2027-02-21");
    const weeks = (from: string, anchor: CycleAnchor, r = A) => planWeeks(from, 12, P3, anchor, [r]);
    expect(lightWeeksIssue(weeks("2027-01-04", at("2027-01-04", 1)), "2027-01-31")).toBe("2027-01-25");
    expect(lightWeeksIssue(weeks("2027-01-04", at("2027-01-04", 1)), "2027-01-24")).toBeNull();
    expect(lightWeeksIssue(weeks("2027-02-01", at("2027-02-01", 1)), "2027-02-28")).toBeNull();
    expect(lightWeeksIssue(weeks("2027-01-04", at("2027-01-04", 1), race("2027-03-28")), "2027-01-31")).toBeNull();
  });
});

describe("regole di «Minuti e carico» (ADR 0078)", () => {
  it("valori salvati validi, altrimenti i predefiniti, uno per uno", () => {
    expect(resolveLoadRules(null)).toEqual(DEFAULT_LOAD_RULES);
    expect(resolveLoadRules({ taper_pct: 40, race_pct: 500, light_pct: "25" })).toEqual({ ...DEFAULT_LOAD_RULES, taper_pct: 40 });
    expect(validateLoadRules(DEFAULT_LOAD_RULES)).toEqual({});
    expect(validateLoadRules({ ...DEFAULT_LOAD_RULES, light_pct: 90 })).toEqual({ light_pct: "Valore tra 5 e 60." });
  });
});

describe("nome di una settimana (ADR 0094)", () => {
  const week = { weekStart: "2027-01-04", phase: "carico 2 di 3" };
  const table = (kind: string) => [{ weekStart: "2027-01-04", cells: { running: { kind } } }] as never;
  it("la fase, o che cosa ha di speciale", () => {
    expect([weekName(week, []), weekName(week, table("carico")), weekName(week, table("recupero")), weekName(week, table("rientro")), weekName({ ...week, phase: "" }, [])])
      .toEqual(["Carico 2", "Carico 2", "Settimana ridotta", "Rientro", ""]);
  });
});
