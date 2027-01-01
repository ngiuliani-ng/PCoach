import { describe, expect, it } from "vitest";
import { buildTodo, type TodoInput } from "./todo";

/** Una seduta che usa il passo di soglia. */
const PACE: Pick<TodoInput["workouts"][number], "discipline" | "primary_target" | "structure"> = { discipline: "running", primary_target: "pace", structure: { version: 2, steps: [{ kind: "step", role: "work", duration: { type: "time", seconds: 600 }, target: { zone: 4 } }] } };
const base = (over: Partial<TodoInput> = {}): TodoInput => ({
  athletes: [
    { id: "A", name: "Giulia Ferri", profile: { identity: { email: "" }, disciplines: [{ sport: "running" }], physiological_thresholds: { running: { thresholds_log: [{ date: "2026-09-01", threshold_pace_per_km: "4:46" }] } } } as never },
    { id: "B", name: "Marco Bianchi", profile: { identity: { email: "m@example.test" }, disciplines: [] } as never }
  ],
  workouts: [],
  syncErrors: new Set(),
  reviews: [],
  today: "2026-10-10",
  ...over
});

describe("pagina «Da fare» (D-01)", () => {
  it("un atleta senza nulla da fare non compare", () => {
    expect(buildTodo(base())).toEqual([]);
  });

  it("feedback da approvare, errori prima, sedute da verificare contate una per una", () => {
    const todo = buildTodo(base({
      reviews: [
        { id: "r1", athlete_id: "A", period_start: "2026-10-05", revision: 1, status: "superseded", error: null },
        { id: "r2", athlete_id: "A", period_start: "2026-10-05", revision: 2, status: "draft", error: null },
        { id: "r0", athlete_id: "A", period_start: "2026-09-28", revision: 1, status: "approved", error: null }
      ],
      workouts: [
        { id: "w1", athlete_id: "A", planned_date: "2026-10-12", title: "Lungo", status: "approved", needs_review: "Troppo lunga" },
        { id: "w2", athlete_id: "A", planned_date: "2026-10-13", title: "Tempo", status: "approved", needs_review: "Zone cambiate" },
        { id: "w3", athlete_id: "A", planned_date: "2026-10-14", title: "Bozza", status: "draft", needs_review: null },
        { id: "w4", athlete_id: "A", planned_date: "2026-11-30", title: "Lontana", status: "draft", needs_review: null }
      ]
    }));
    expect(todo).toHaveLength(1);
    const a = todo[0];
    expect(a.items.map((i) => i.key)).toEqual(["needs-review", "review-r2", "drafts"]);
    expect(a.items.find((i) => i.key === "drafts")!.title).toBe("Una seduta in bozza da approvare");
    expect(a.count).toBe(4);
    expect(a.items.find((i) => i.key === "review-r2")!.links[0].to).toEqual({ name: "athlete", params: { id: "A", tab: "feedback" }, query: { feedback: "r2" } });
  });

  it("chiave non valida, zone e soglie diverse dall'ultimo controllo su Intervals.icu (ADR 0037)", () => {
    const checks = [
      { athlete_id: "A", checked_at: "2026-10-10T08:20:00Z", key_status: "valid", zone_problems: ["Corsa (passo): 5 zone in PCoach, 7 su Intervals.icu"], threshold_problems: [] },
      { athlete_id: "B", checked_at: "2026-10-10T08:20:00Z", key_status: "invalid", zone_problems: [], threshold_problems: [] }
    ];
    const run = { id: "w1", athlete_id: "A", planned_date: "2026-10-12", title: "Soglia", status: "approved", needs_review: null, ...PACE };
    const todo = buildTodo(base({ checks, workouts: [run] }));
    // La chiave non valida (errore) viene prima delle zone (da sistemare), anche se B segue A nell'alfabeto.
    expect(todo.map((a) => [a.id, a.items.map((i) => [i.key, i.tone])])).toEqual([
      ["B", [["icu-key", "err"]]],
      ["A", [["icu-zones", "warn"]]]
    ]);
    expect(todo[1].items[0].detail).toBe("Corsa (passo): 5 zone in PCoach, 7 su Intervals.icu");
    expect(todo[1].items[0].links[0].to).toEqual({ name: "athlete", params: { id: "A", tab: "anomalie" }, query: undefined });
    // Intervals.icu non raggiungibile: nessuna anomalia aggiunta.
    expect(buildTodo(base({ checks: [{ ...checks[0], key_status: "unreachable" }], workouts: [run] }))).toEqual([]);
    // Nessuna seduta da oggi usa quel valore: niente da sistemare adesso (ADR 0096).
    expect(buildTodo(base({ checks: [checks[0]], workouts: [{ ...run, planned_date: "2026-10-09" }] }))).toEqual([]);
    // A battiti quel valore non serve: serve la FC di soglia, che nella scheda non c'e' (ADR 0105).
    expect(buildTodo(base({ checks: [checks[0]], workouts: [{ ...run, primary_target: "hr" }] }))[0].items.map((i) => i.title)).toEqual(["Manca la FC di soglia della corsa"]);
  });

  it("soglia mancante per uno sport praticato; l'email dell'atleta non conta", () => {
    const noPace = base();
    (noPace.athletes[0].profile as { physiological_thresholds: unknown }).physiological_thresholds = {};
    expect(buildTodo(noPace)[0].items[0].title).toBe("Manca il passo di soglia della corsa");
  });
});

describe("voci corrette con la nuova interfaccia (ADR 0091)", () => {
  it("una bozza di un giorno passato non è più da approvare", () => {
    const draft = (planned_date: string) => ({ id: planned_date, athlete_id: "A", planned_date, title: "Corsa", status: "draft", needs_review: null });
    expect(buildTodo(base({ workouts: [draft("2026-10-09")] }))).toEqual([]);
    expect(buildTodo(base({ workouts: [draft("2026-10-10")] }))[0].items[0].key).toBe("drafts");
  });

  it("il solo Sweet Spot diverso ha il suo titolo; la CSS mancante apre il nuoto", () => {
    const check = (zone_problems: string[]) => [{ athlete_id: "A", checked_at: "2026-10-10T08:20:00Z", key_status: "valid", zone_problems, threshold_problems: [] }];
    const ss = "Bici, SS: 84-97% in PCoach, 88-94% su Intervals.icu";
    const withFtp = base();
    Object.assign((withFtp.athletes[0].profile as { physiological_thresholds: object }).physiological_thresholds, { cycling: { thresholds_log: [{ date: "2026-09-01", ftp_watts: 250 }] } });
    const ahead = [
      { id: "run", athlete_id: "A", planned_date: "2026-10-12", title: "Soglia", status: "approved", needs_review: null, ...PACE },
      { id: "ss", athlete_id: "A", planned_date: "2026-10-13", title: "SS", status: "approved", needs_review: null, discipline: "cycling", primary_target: "power",
        structure: { version: 2, steps: [{ kind: "step", role: "work", duration: { type: "time", seconds: 600 }, target: { zone: 3, zone_to: 4, sweet_spot: true } }] } }
    ] as TodoInput["workouts"];
    const to = { athletes: withFtp.athletes, workouts: ahead };
    expect(buildTodo(base({ ...to, checks: check([ss]) }))[0].items[0].title).toBe("Sweet Spot diverso da Intervals.icu");
    expect(buildTodo(base({ ...to, checks: check(["Bici, Sweet Spot: 84-97% in PCoach, 88-94% su Intervals.icu"]) }))[0].items[0].title).toBe("Sweet Spot diverso da Intervals.icu");
    expect(buildTodo(base({ ...to, checks: check([ss, "Corsa (passo): 5 zone in PCoach, 7 su Intervals.icu"]) }))[0].items[0].title).toBe("Zone diverse da Intervals.icu");
    const swim = base();
    Object.assign(swim.athletes[0].profile as object, { disciplines: [{ sport: "swimming" }], physiological_thresholds: {} });
    expect(buildTodo(swim)[0].items[0].links[0].to).toMatchObject({ query: { sezione: "sec-soglie", disciplina: "swimming" } });
  });
});

describe("piani e gare in «Da fare» (ADR 0076)", () => {
  const plan = (end_date: string | null, weeks_meta: unknown[] = []) => [{ athlete_id: "A", end_date, weeks_meta: weeks_meta as never }];
  const only = (over: Partial<TodoInput>) => buildTodo(base({ athletes: [base().athletes[0]], ...over }))[0]?.items ?? [];

  it("piano finito, che finisce entro 7 giorni o che manca: il link apre il dialogo giusto", () => {
    expect(only({ plans: plan("2026-10-18") })).toEqual([]);
    expect(only({ plans: plan(null) })).toEqual([]);
    expect(only({ plans: null })).toEqual([]); // non ancora letti
    const [soon] = only({ plans: plan("2026-10-17") });
    expect(soon).toMatchObject({ key: "plan", tone: "info", detail: "Il piano finisce sabato 17 ott." });
    expect(soon.links[0]).toEqual({ text: "Prosegui il piano", to: { name: "athlete", params: { id: "A", tab: "piano" }, query: { dialogo: "prosegui" } } });
    expect(only({ plans: plan("2026-10-04") })[0]).toMatchObject({ tone: "warn", detail: "Il piano è finito domenica 4 ott." });
    expect(only({ plans: [] })[0]).toMatchObject({ tone: "warn", detail: "Non c'è un piano.", links: [{ to: { query: { dialogo: "genera" } } }] });
  });

  it("gare cambiate: compare solo se le settimane future di tapering e gara non sono quelle del piano", () => {
    const week = (week_start: string, phase?: string, race_date?: string) => ({ week_start, label: "", is_deload: false, ...(phase === undefined ? {} : { phase }), ...(race_date ? { race_date } : {}) });
    const weeks = [week("2026-10-05", "gara", "2026-10-11"), week("2026-10-12", "carico 1 di 3"), week("2026-10-19", "tapering"), week("2026-10-26", "gara", "2026-11-01"), week("2026-11-02", "carico 1 di 3")];
    const withRaces = (races: { name: string; date: string; priority: string }[], meta = weeks) => {
      const a = base().athletes[0];
      return only({ athletes: [{ ...a, profile: { ...a.profile, goals: { target_events: races } } as never }], plans: plan("2026-11-08", meta) });
    };
    const mezza = { name: "Mezza", date: "2026-11-01", priority: "A" };
    expect(withRaces([mezza])).toEqual([]);
    const moved = withRaces([{ ...mezza, date: "2026-11-08" }]);
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatchObject({ key: "races", tone: "warn", title: "Gare cambiate", links: [{ text: "Ripianifica", to: { query: { dialogo: "ripianifica", da: "2026-10-19" } } }] });
    expect(moved[0].detail).toBe("«Mezza», 8 nov: la settimana del 19 ott non è più tapering, la settimana del 26 ott diventa tapering, la settimana del 2 nov diventa di gara.");
    expect(withRaces([])[0].detail).toBe("La settimana del 19 ott non è più tapering, la settimana del 26 ott non è più di gara.");
    expect(withRaces([{ ...mezza, date: "2026-10-31" }])[0].detail).toBe("«Mezza», 31 ott: nella settimana del 26 ott la gara cambia giorno.");
    expect(withRaces([mezza, { name: "Cross", date: "2026-10-18", priority: "C" }])[0].detail).toBe("«Cross», 18 ott: nella settimana del 12 ott c'è una gara.");
    // Piani generati prima della 1.26.0: senza fase non si confronta nulla.
    expect(withRaces([], weeks.map(({ week_start }) => week(week_start)))).toEqual([]);
  });
});

describe("ordine degli atleti in «Da fare» (ADR 0057)", () => {
  const athlete = (id: string, name: string) => ({ id, name, profile: { identity: { email: "" }, disciplines: [] } as never });
  const draft = (id: string, athlete_id: string) => ({ id, athlete_id, planned_date: "2026-10-12", title: "Bozza", status: "draft", needs_review: null });

  it("prima chi ha un errore, poi chi ha cose da sistemare, poi chi ha solo approvazioni; a parità per nome", () => {
    const todo = buildTodo(base({
      athletes: [athlete("A", "Anna Rossi"), athlete("B", "Bruno Verdi"), athlete("C", "Carla Neri"), athlete("D", "Dario Bassi")],
      workouts: [
        draft("w1", "A"),
        draft("w2", "B"),
        { id: "w3", athlete_id: "C", planned_date: "2026-10-12", title: "Tempo", status: "approved", needs_review: "Zone cambiate" },
        draft("w4", "D")
      ],
      syncErrors: new Set(["w4"])
    }));
    expect(todo.map((a) => a.name)).toEqual(["Dario Bassi", "Carla Neri", "Anna Rossi", "Bruno Verdi"]);
  });
});

describe("«Sedute approvate non inviate» (ADR 0082)", () => {
  const workout = (id: string, planned_date: string, over = {}) => ({
    id, athlete_id: "A", planned_date, discipline: "running", title: id, objective: "", notes_for_athlete: "", duration_min: null, structure: null,
    primary_target: "pace", status: "approved", revision: 1, completed_at: null, needs_review: null, superseded_by: null, ...over
  }) as never;
  const input = (key: string, over: Partial<TodoInput> = {}) => {
    const b = base(over);
    (b.athletes[0].profile as { integrations?: unknown }).integrations = { intervals_icu_api_key: key };
    return { ...b, sync: { approved: [workout("w1", "2026-10-13"), workout("w2", "2026-10-20"), workout("w3", "2026-11-20")], closed: [], rows: {} } };
  };
  it("una voce sola, entro 14 giorni, con un link per settimana", () => {
    const [a] = buildTodo(input("chiave"));
    expect(a.items).toEqual([expect.objectContaining({ key: "unsent", tone: "warn", title: "Sedute approvate non inviate", detail: "Su Intervals.icu: 2 mai inviate." })]);
    expect(a.items[0].links.map((l) => l.to)).toEqual(["2026-10-12", "2026-10-19"].map((settimana) => ({ name: "athlete", params: { id: "A", tab: "piano" }, query: { settimana, dialogo: "sincronizza" } })));
    expect(a.count).toBe(1);
  });
  it("senza chiave, o con una chiave non valida, non compare", () => {
    expect(buildTodo(input(""))).toEqual([]);
    const [a] = buildTodo(input("chiave", { checks: [{ athlete_id: "A", checked_at: "", key_status: "invalid", zone_problems: [], threshold_problems: [] }] }));
    expect(a.items.map((i) => i.key)).toEqual(["icu-key"]);
  });
});
