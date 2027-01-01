import { describe, expect, it } from "vitest";
import { buildSquad, isFix, lastWeekStart, nextAction, raceText, squadAction, weekSpan, type SquadInput, type SquadItem } from "./squad";

const TODAY = "2026-10-10"; // sabato
const profile = (nome: string, over: Record<string, unknown> = {}) => ({
  identity: { nome, email: "" }, integrations: { intervals_icu_api_key: "chiave" }, disciplines: [{ sport: "running" }],
  physiological_thresholds: { running: { thresholds_log: [{ date: "2026-09-01", threshold_pace_per_km: "4:46" }] } }, ...over
}) as never;
const athlete = (id: string, name: string, over: Record<string, unknown> = {}) => ({ id, name, profile: profile(name.split(" ")[0], over) });
const w = (id: string, athlete_id: string, planned_date: string, over: Record<string, unknown> = {}) => ({ id, athlete_id, planned_date, title: `Seduta ${id}`, status: "approved", needs_review: null, ...over });
const review = (id: string, athlete_id: string, period_start: string, status = "draft", over: Record<string, unknown> = {}) => ({ id, athlete_id, period_start, revision: 1, status, error: null, ...over });
const check = (athlete_id: string, over: Record<string, unknown> = {}) => ({ athlete_id, checked_at: "2026-10-10T08:20:00Z", key_status: "valid", zone_problems: [] as string[], threshold_problems: [] as string[], ...over });
/** Seduta approvata che usa il passo di soglia, o l'FTP. */
const zoned = (id: string, planned_date: string, discipline: "running" | "cycling" = "running", sweetSpot = false) => approved(id, "A", planned_date, {
  discipline, primary_target: discipline === "running" ? "pace" : "power",
  structure: { version: 2, steps: [{ kind: "step", role: "work", duration: { type: "time", seconds: 600 }, target: sweetSpot ? { zone: 3, zone_to: 4, sweet_spot: true } : { zone: 4 } }] }
});
const biker = () => [athlete("A", "Giulia Ferri", { disciplines: [{ sport: "running" }, { sport: "cycling" }], physiological_thresholds: { running: { thresholds_log: [{ date: "2026-09-01", threshold_pace_per_km: "4:46" }] }, cycling: { thresholds_log: [{ date: "2026-09-01", ftp_watts: 250 }] } } })];
const input = (over: Partial<SquadInput> = {}): SquadInput => ({ athletes: [athlete("A", "Giulia Ferri"), athlete("B", "Marco Testa")], workouts: [], syncErrors: new Set(), reviews: [], today: TODAY, lastWeek: null, ...over });
const approved = (id: string, athlete_id: string, planned_date: string, over: Record<string, unknown> = {}) => ({ ...w(id, athlete_id, planned_date), discipline: "running", objective: null, notes_for_athlete: null, duration_min: 45, structure: null, primary_target: "none", revision: 1, completed_at: null, superseded_by: null, ...over }) as never;
const absence = (id: string, start_date: string, end_date: string, over: Record<string, unknown> = {}) => ({ id, athlete_id: "A", kind: "away", start_date, end_date, max_minutes: null, remote_event_id: null, adopted: false, synced_hash: null, last_error: null, pending_delete: false, return_checked_at: null, ...over }) as never;
const itemsOf = (over: Partial<SquadInput>, id = "A") => buildSquad(input(over)).find((r) => r.id === id)!.items;
const shorts = (items: SquadItem[]) => items.map((i) => i.short);

describe("Squadra: ordine (ADR 0091)", () => {
  it("chi è a posto resta in elenco, in fondo e in ordine alfabetico", () => {
    const rows = buildSquad(input({ athletes: [athlete("B", "Marco Testa"), athlete("A", "Giulia Ferri"), athlete("C", "Zoe Neri")], reviews: [review("r", "C", "2026-09-28")] }));
    expect(rows.map((r) => r.name)).toEqual(["Zoe Neri", "Giulia Ferri", "Marco Testa"]);
    expect(rows[1].items).toEqual([]);
  });

  it("prima ciò che è fermo per oggi o domani, poi i feedback, poi il resto per data", () => {
    const athletes = ["Anna", "Bruno", "Carla", "Dino", "Elio"].map((n) => athlete(n, n));
    const rows = buildSquad(input({
      athletes,
      syncErrors: new Set(["domani", "lunedi"]),
      workouts: [w("lunedi", "Anna", "2026-10-12"), w("domani", "Dino", "2026-10-11"), w("bozza", "Bruno", TODAY, { status: "draft" }), w("oggi", "Elio", TODAY, { needs_review: "Troppo lunga" })],
      reviews: [review("r", "Carla", "2026-09-28")]
    }));
    // La bozza di oggi non è ferma: aspetta come il resto, ma con la data più vicina.
    expect(rows.map((r) => r.name)).toEqual(["Elio", "Dino", "Carla", "Bruno", "Anna"]);
  });

  it("a pari data prima ciò che non funziona", () => {
    const items = itemsOf({ syncErrors: new Set(["x"]), workouts: [w("x", "A", "2026-10-13"), w("y", "A", "2026-10-13", { needs_review: "Zone cambiate" })] });
    expect(items.map((i) => [i.short, i.broken])).toEqual([["Invio fallito", true], ["Da verificare", false]]);
  });
});

describe("Squadra: voci", () => {
  it("chi ha ritirato il consenso sta davanti a tutti, e si apre il suo accesso (ADR 0101)", () => {
    expect(itemsOf({ withdrawn: new Set(["A"]), reviews: [review("r", "A", "2026-09-28")] })[0]).toMatchObject({ key: "consent", broken: true, short: "Consenso ritirato", act: { params: { id: "A", tab: "profilo" }, query: { parte: "accesso" } } });
  });
  it("una bozza mai approvata non è più da fare quando arriva il feedback della settimana dopo (ADR 0093)", () => {
    const old = review("r1", "A", "2026-09-21");
    expect(shorts(itemsOf({ reviews: [old] }))).toEqual(["Feedback"]);
    expect(itemsOf({ reviews: [old, review("r2", "A", "2026-09-28", "approved")] })).toEqual([]);
    // Se quello nuovo non ha ancora un messaggio, il vecchio serve ancora.
    expect(shorts(itemsOf({ reviews: [old, review("r2", "A", "2026-09-28", "pending")] }))).toEqual(["Feedback"]);
    // La bozza di un altro atleta non c'entra.
    expect(shorts(itemsOf({ reviews: [old, review("r2", "B", "2026-09-28", "approved")] }))).toEqual(["Feedback"]);
  });

  it("la gara in una frase, per la riga «come sta»", () => {
    const text = (events: unknown[]) => raceText(buildSquad(input({ athletes: [athlete("A", "Giulia Ferri", { goals: { target_events: events } })] }))[0].race);
    expect(text([{ date: "2026-11-27", name: "Maratona", priority: "A" }])).toBe("gara A fra 48 giorni");
    expect(text([{ date: "2026-10-11", name: "Mezza", priority: "A" }])).toBe("gara A domani");
    expect(text([{ date: "2026-10-11", name: "Dieci km", priority: "B" }, { date: "2026-11-27", name: "Maratona", priority: "A" }])).toBe("gara B domani");
    expect(text([])).toBe("");
  });

  it("la chiave copre invii falliti, sedute da inviare e feedback non preparato, e dice quante ne ferma", () => {
    const over = {
      syncErrors: new Set(["x"]), workouts: [w("x", "A", "2026-10-11")], reviews: [review("r", "A", "2026-09-28", "analysis_failed")],
      sync: { approved: [approved("y", "A", "2026-10-13")], closed: [], rows: {} }
    };
    const [key, ...rest] = itemsOf({ ...over, checks: [check("A", { key_status: "invalid" })] });
    expect(rest).toEqual([]);
    expect([key.short, key.verb, key.date, key.rank]).toEqual(["Chiave non valida", "Cambia la chiave", "2026-10-11", 1]);
    expect(key.detail).toContain("Ferma 2 sedute da inviare.");
    const [missing] = itemsOf({ athletes: [athlete("A", "Giulia Ferri", { integrations: { intervals_icu_api_key: " " } })] });
    expect([missing.short, missing.verb, missing.rank]).toEqual(["Manca la chiave", "Aggiungi la chiave", 3]);
  });

  it("un valore diverso ferma solo le sedute che lo usano, e le altre restano da inviare (ADR 0096)", () => {
    const list = [zoned("corsa", "2026-10-13"), zoned("bici", "2026-10-14", "cycling"), zoned("ss", "2026-10-15", "cycling", true)];
    const over = { athletes: biker(), workouts: list as never, sync: { approved: list, closed: [], rows: {} } };
    const of = (problems: Record<string, unknown>) => itemsOf({ ...over, checks: [check("A", problems)] });
    const zones = of({ zone_problems: ["Corsa (passo): 5 zone in PCoach, 7 su Intervals.icu"] });
    expect(shorts(zones).sort()).toEqual(["2 da inviare", "Zone diverse"]);
    expect(zones.find((i) => i.short === "Zone diverse")).toMatchObject({ date: "2026-10-13", detail: expect.stringContaining("Ferma una seduta da inviare.") });
    expect(shorts(of({ threshold_problems: ["Bici, FTP: 230 W, 244 W"] })).sort()).toEqual(["1 da inviare", "Soglia diversa"]);
    expect(shorts(of({ zone_problems: ["Bici, Sweet Spot: 84-97% in PCoach, 88-94% su Intervals.icu"] })).sort()).toEqual(["2 da inviare", "Sweet Spot diverso"]);
    // Nessuna seduta la usa: non è una cosa da fare.
    expect(shorts(itemsOf({ ...over, workouts: [], sync: null, checks: [check("A", { threshold_problems: ["Bici, FTP: 230 W, 244 W"] })] }))).toEqual([]);
  });

  it("dopo un passaggio fra 5 e 7 zone si aspettano le sedute da verificare, non un confronto", () => {
    const changed = { ...(zoned("da-verificare", "2026-10-15") as Record<string, unknown>), needs_review: "Il sistema di zone della corsa è passato da 7 a 5 zone il 10/10/2026: adatta le zone della seduta." };
    const over = { athletes: biker(), workouts: [zoned("corsa", "2026-10-13"), changed] as never };
    const of = (zone_problems: string[]) => shorts(itemsOf({ ...over, checks: [check("A", { zone_problems })] }));
    expect(of(["Corsa, zone: 5 zone in PCoach, 7 zone su Intervals.icu"])).not.toContain("Zone diverse");
    expect(of(["Corsa, limite Z3: 94,3% in PCoach, 90% su Intervals.icu"])).toContain("Zone diverse");
  });

  it("un invio fallito per un valore diverso si sistema da lì, non riprovando", () => {
    const list = [zoned("bici", "2026-10-14", "cycling")];
    const over = { athletes: biker(), workouts: list as never, syncErrors: new Set(["bici"]) };
    expect(shorts(itemsOf(over))).toEqual(["Invio fallito"]);
    expect(shorts(itemsOf({ ...over, checks: [check("A", { threshold_problems: ["Bici, FTP: 230 W, 244 W"] })] }))).toEqual(["Soglia diversa"]);
  });

  it("zone e soglie non fermano ciò che va tolto dal calendario; la chiave sì", () => {
    const row = { workout_id: "x", state: "synced", synced_revision: 1, synced_date: "2026-10-12", remote_event_id: 5, pending_delete: true, create_uncertain: false } as never;
    const ride = zoned("y", "2026-10-13", "cycling");
    const sync = { approved: [ride], closed: [{ id: "x", athlete_id: "A", status: "cancelled", superseded_by: null }] as never, rows: { x: row } };
    const items = itemsOf({ athletes: biker(), workouts: [ride], sync, checks: [check("A", { threshold_problems: ["Bici, FTP: 230 W, 244 W"] })] });
    expect(items.map((i) => [i.short, i.verb])).toEqual([["1 da togliere", "Togli la seduta"], ["Soglia diversa", "Confronta la soglia"]]);
    expect(items[1].detail).toContain("Ferma una seduta da inviare.");
    expect(shorts(itemsOf({ sync }))).toEqual(["2 da inviare"]);
    expect(itemsOf({ sync, checks: [check("A", { key_status: "invalid" })] }).map((i) => i.detail)).toEqual(["PCoach non legge carico, zone e attività. Ferma 2 sedute da inviare."]);
  });

  it("in cima alle pagine dell'atleta: ciò che va sistemato, non ciò che ha già il suo pulsante (ADR 0109)", () => {
    const item = (key: string, over: Partial<SquadItem> = {}) => ({ key, text: key, short: key, verb: "", ...over }) as SquadItem;
    expect(["icu-zones", "needs-review", "sync-error", "plan", "races", "missing-running"].map((k) => isFix(item(k), "piano"))).toEqual([true, true, true, true, true, true]);
    expect(["drafts", "unsent"].map((k) => isFix(item(k), "profilo"))).toEqual([false, false]);
    expect(isFix(item("review-1", { kind: "feedback" }), "profilo")).toBe(false);
    // Il rientro lo chiede gia' la Settimana.
    expect([isFix(item("return-1"), "piano"), isFix(item("return-1"), "profilo")]).toEqual([false, true]);
  });

  it("la CSS mancante apre le soglie del nuoto", () => {
    const [item] = itemsOf({ athletes: [athlete("A", "Giulia Ferri", { disciplines: [{ sport: "swimming" }], physiological_thresholds: {} })] });
    expect(item.short).toBe("Soglia mancante");
    expect(item.to).toMatchObject({ params: { tab: "profilo" }, query: { parte: "soglia-swimming" } });
  });

  it("sedute passate: né bozze, né invii, né verifiche; le bozze oltre due settimane aspettano", () => {
    expect(itemsOf({
      syncErrors: new Set(["a"]),
      workouts: [w("a", "A", "2026-10-09"), w("b", "A", "2026-10-09", { status: "draft" }), w("c", "A", "2026-10-09", { needs_review: "x" }), w("d", "A", "2026-10-25", { status: "draft" })]
    })).toEqual([]);
  });

  it("più sedute in una voce si elencano una per una; il pulsante apre il riepilogo dell'invio", () => {
    const [failed, review] = itemsOf({ syncErrors: new Set(["a", "b"]), workouts: [w("b", "A", "2026-10-14"), w("a", "A", "2026-10-13"), w("c", "A", "2026-10-15", { needs_review: "Troppo lunga" })] });
    expect(failed.short).toBe("2 invii falliti");
    expect(failed.links!.map((l) => l.text)).toEqual(["Seduta a, mar 13 ott", "Seduta b, mer 14 ott"]);
    expect(failed.act).toMatchObject({ query: { settimana: "2026-10-12", dialogo: "sincronizza" } });
    expect(failed.to).toMatchObject({ query: { seduta: "a" } });
    expect(review.links).toBeUndefined();
    expect(review.detail).toBe("Seduta c, gio 15 ott: Troppo lunga");
  });

  it("piano: da fare, finito, che finisce; preposizione giusta davanti a 8 e 11", () => {
    const plan = (end_date: string | null) => ({ plans: [{ athlete_id: "A", end_date, weeks_meta: [] as never }] });
    const only = (end: string | null) => itemsOf({ athletes: [athlete("A", "Giulia Ferri")], ...plan(end) }).map((i) => [i.short, i.verb]);
    expect(only("2026-10-16")).toEqual([["Piano finisce il 16", "Prosegui il piano"]]);
    expect(only("2026-10-11")).toEqual([["Piano finisce l'11", "Prosegui il piano"]]);
    expect(only(TODAY)).toEqual([["Piano finisce oggi", "Prosegui il piano"]]);
    expect(only("2026-10-09")).toEqual([["Piano da fare", "Prosegui il piano"]]);
    expect(only("2026-10-18")).toEqual([]);
    expect(itemsOf({ athletes: [athlete("A", "Giulia Ferri")], plans: [] }).map((i) => [i.short, i.verb])).toEqual([["Piano da fare", "Genera il piano"]]);
    expect(itemsOf({ plans: null })).toEqual([]);
  });

  it("feedback: vale l'ultima versione di ogni settimana", () => {
    expect(itemsOf({ reviews: [review("r1", "A", "2026-09-28", "draft"), review("r2", "A", "2026-09-28", "approved", { revision: 2 })] })).toEqual([]);
    expect(itemsOf({ reviews: [review("r1", "A", "2026-09-21"), review("r2", "A", "2026-09-28", "generation_failed")] }).map((i) => i.text))
      .toEqual(["Feedback 28 settembre–4 ottobre non preparato", "Feedback 21–27 settembre da approvare"]);
  });
});

describe("Squadra: numeri della riga", () => {
  const one = (over: Record<string, unknown>, more: Partial<SquadInput> = {}) => buildSquad(input({ athletes: [athlete("A", "Giulia Ferri", over)], ...more }))[0];

  it("forma: con la data solo se non è recente", () => {
    const log = (date: string) => ({ training_status: { load_metrics_log: [{ date, ctl: 40, atl: 45, tsb: -5 }] } });
    expect(one(log("2026-10-08")).form).toEqual({ value: -5, since: null });
    expect(one(log("2026-10-07")).form).toEqual({ value: -5, since: "2026-10-07" });
    expect(one({}).form).toBeNull();
  });

  it("gara: i giorni alla A; la B solo nella settimana che la precede", () => {
    const goals = (...e: [string, string][]) => ({ goals: { target_events: e.map(([date, priority]) => ({ date, priority, name: "Gara", discipline: "running" })) } });
    expect(one(goals(["2026-11-27", "A"])).race).toEqual({ label: "48", long: "48 g" });
    expect(one(goals(["2026-10-11", "A"])).race!.label).toBe("domani");
    expect(one(goals([TODAY, "A"])).race!.label).toBe("oggi");
    expect(one(goals(["2026-10-17", "B"], ["2026-11-27", "A"])).race!.label).toBe("B sab");
    expect(one(goals(["2026-10-18", "B"], ["2026-11-27", "A"])).race!.label).toBe("48");
    expect(one(goals(["2026-10-15", "B"], ["2026-10-11", "A"])).race!.label).toBe("domani");
    expect(one(goals(["2026-10-09", "A"], ["2026-10-20", "C"])).race).toEqual({ label: "C 10", long: "C 10 g" });
    expect(one(goals(["2026-10-09", "A"])).race).toBeNull();
  });

  it("settimana conclusa: una seduta mai arrivata sul calendario non conta come saltata (ADR 0090)", () => {
    const done = (id: string, completion_outcome: string | null, status = "approved") => ({ id, athlete_id: "A", discipline: "running" as const, planned_date: "2026-09-29", status: status as never, completed_at: completion_outcome ? "2026-09-29T18:00:00Z" : null, completion_outcome });
    const synced = { workout_id: "c", state: "synced", synced_revision: 1, synced_date: "2026-09-29", remote_event_id: 5 } as never;
    const workouts = [done("a", "completed"), done("b", "partial"), done("c", null), done("d", null)];
    expect(one({}, { lastWeek: { workouts, rows: { c: synced } } }).week).toEqual({ done: 1, partial: 1, missing: 1 });
    expect(one({ integrations: {} }, { lastWeek: { workouts, rows: {} } }).week).toEqual({ done: 1, partial: 1, missing: 2 });
    // Il feedback ha riconosciuto l'attivita' senza certezza, o dice che i dati non si leggono: gli stessi numeri del Feedback (ADR 0093).
    const judged = { c: { outcome: "completed", confidence: "medium" }, d: { outcome: "data_unavailable", confidence: null } } as never;
    expect(one({ integrations: {} }, { lastWeek: { workouts, rows: {}, judged } }).week).toEqual({ done: 2, partial: 1, missing: 0 });
    expect(one({}).week).toBeNull();
  });

  it("le sedute di un giorno assente non contano, quella tenuta dal coach sì", () => {
    const day = (id: string, planned_date: string, absence_id: string | null = null) => ({ id, athlete_id: "A", planned_date, discipline: "running", absence_id, status: "approved", completed_at: null, completion_outcome: null }) as never;
    const workouts = [day("a", "2026-09-29"), day("b", "2026-10-01"), day("c", "2026-10-02", "x")];
    const off = { found: {}, absences: [absence("x", "2026-10-01", "2026-10-02")] };
    expect(one({ integrations: {} }, { lastWeek: { workouts, rows: {} }, off }).week).toEqual({ done: 0, partial: 0, missing: 2 });
  });

  it("nomi delle settimane", () => {
    expect(weekSpan("2026-10-05")).toBe("5–11 ottobre");
    expect(weekSpan("2026-09-28")).toBe("28 settembre–4 ottobre");
    expect(weekSpan("2026-09-28", true)).toBe("28 set–4 ott");
    expect(lastWeekStart(TODAY)).toBe("2026-09-28");
    expect(lastWeekStart("2026-10-12")).toBe("2026-10-05");
  });
});

describe("assenze in Squadra (ADR 0097)", () => {
  const off = (over: object) => ({ absences: [], found: {}, ...over }) as NonNullable<SquadInput["off"]>;
  const row = (o: NonNullable<SquadInput["off"]>, over: Partial<SquadInput> = {}) => buildSquad(input({ off: o, ...over })).find((r) => r.id === "A")!;

  it("accanto al nome: quando torna, o quanto tempo ha", () => {
    expect(row(off({ absences: [absence("x", "2026-10-09", "2026-10-11"), absence("y", "2026-10-12", "2026-10-13")] })).away).toBe("torna mer 14");
    expect(row(off({ absences: [absence("x", TODAY, TODAY, { max_minutes: 45 })] })).away).toBe("al massimo 45 min");
    expect(row(off({ absences: [absence("x", "2026-10-11", "2026-10-12")] })).away).toBeNull();
  });

  it("da inviare, da decidere, rientro da confermare", () => {
    const sent = { remote_event_id: 9, synced_hash: "h" };
    expect(row(off({ absences: [absence("x", "2026-10-12", "2026-10-13")] })).items).toMatchObject([{ key: "absence-unsent", short: "Assenza da inviare" }]);
    expect(row(off({ absences: [absence("x", "2026-10-12", "2026-10-13", { last_error: "503" })] })).items[0]).toMatchObject({ short: "Assenza non partita", broken: true });
    const found = { A: [{ id: 7, kind: "away" as const, start_date: "2026-10-12", end_date: "2026-10-13" }] };
    expect(row(off({ found })).items).toEqual([]);
    expect(row(off({ found }), { workouts: [w("s", "A", "2026-10-12", { status: "draft" })] }).items.map((i) => i.key)).toContain("absence-found-7");
    const back = row(off({ absences: [absence("x", "2026-10-01", "2026-10-11", { kind: "illness", ...sent })] })).items.find((i) => i.key === "return-x");
    expect(back).toMatchObject({ short: "Rientro lun 12", verb: "Conferma il rientro" });
  });
});

describe("pulsante principale", () => {
  const failed = { syncErrors: new Set(["x"]), workouts: [w("x", "B", TODAY)] };

  it("Squadra: prima i feedback, poi la prima cosa con il nome, infine niente", () => {
    const reviews = [review("r1", "A", "2026-09-28"), review("r2", "B", "2026-09-28")];
    expect(squadAction(buildSquad(input({ ...failed, reviews })))!.text).toBe("Leggi i 2 feedback");
    expect(squadAction(buildSquad(input({ ...failed, reviews: reviews.slice(0, 1) })))).toMatchObject({ text: "Leggi il feedback", to: { query: { feedback: "r1" } } });
    expect(squadAction(buildSquad(input(failed)))!.text).toBe("Marco: riprova l'invio");
    expect(squadAction(buildSquad(input()))).toBeNull();
  });

  it("«gli 8», «gli 11»", () => {
    const athletes = Array.from({ length: 11 }, (_, i) => athlete(`X${i}`, `Atleta ${i}`));
    const many = (n: number) => squadAction(buildSquad(input({ athletes, reviews: athletes.slice(0, n).map((a) => review(`r${a.id}`, a.id, "2026-09-28")) })))!.text;
    expect([many(7), many(8), many(11)]).toEqual(["Leggi i 7 feedback", "Leggi gli 8 feedback", "Leggi gli 11 feedback"]);
  });

  it("la chiave si propone solo se non c'è altro; due atleti con lo stesso nome hanno il cognome", () => {
    const athletes = [athlete("A", "Marco Ferri"), athlete("B", "Marco Testa")];
    const checks = [check("A", { key_status: "invalid" })];
    expect(squadAction(buildSquad(input({ athletes, checks, workouts: [w("y", "B", "2026-10-13", { status: "draft" })] })))!.text).toBe("Marco Testa: approva la bozza");
    expect(squadAction(buildSquad(input({ athletes, checks })))!.text).toBe("Marco Ferri: cambia la chiave");
  });

  it("su un atleta: la sua prima cosa non già aperta, poi i feedback degli altri, poi il resto", () => {
    const rows = buildSquad(input({ athletes: [athlete("A", "Giulia Ferri"), athlete("B", "Marco Testa"), athlete("C", "Sara Neri")], ...failed, reviews: [review("r1", "A", "2026-09-28"), review("r2", "C", "2026-09-28")] }));
    expect(nextAction(rows, "A", () => false)!.text).toBe("Leggi il feedback");
    expect(nextAction(rows, "A", () => true)).toMatchObject({ text: "Prossimo: Sara", to: { query: { feedback: "r2" } } });
    expect(nextAction(rows.filter((r) => r.id !== "C"), "A", () => true)!.text).toBe("Prossimo: Marco");
    expect(nextAction(buildSquad(input()), "A", () => false)).toBeNull();
  });
});

describe("Squadra: piani chiesti a Claude (ADR 0094)", () => {
  const NOW = Date.parse("2026-10-10T08:30:00Z");
  const request = (athlete_id: string, over: Record<string, unknown> = {}) => ({ id: `g${athlete_id}`, athlete_id, kind: "continue", from_date: "2026-10-12", weeks: 4, status: "proposed", model: "m", error: null, created_at: "2026-10-10T08:29:00Z", answered: false, ...over }) as never;
  const plans = [{ athlete_id: "B", end_date: "2026-12-20", weeks_meta: [] }] as never;

  it("in preparazione: si dice al posto di «Piano da fare», ma non è una cosa da fare", () => {
    const rows = buildSquad(input({ plans, requests: [request("A")], now: NOW }));
    expect(rows.find((r) => r.id === "A")!.items).toMatchObject([{ short: "Proposta in arrivo", waiting: true, detail: "4 settimane dal 12 ott." }]);
    expect(squadAction(rows)).toBeNull();
    expect(nextAction(rows, "A", () => false)).toBeNull();
    expect(nextAction(rows, "B", () => false)).toBeNull();
  });

  it("da leggere: porta alla proposta, dopo i feedback", () => {
    const rows = buildSquad(input({ plans, requests: [request("A", { answered: true })], now: NOW, reviews: [review("r", "B", "2026-09-28")] }));
    expect(rows.map((r) => r.items[0].short)).toEqual(["Feedback", "Proposta da leggere"]);
    expect(rows[1].items[0]).toMatchObject({ rank: 3, act: { params: { id: "A", tab: "piano" }, query: { dialogo: "prosegui" } } });
    expect(squadAction([rows[1]])!.text).toBe("Giulia: leggi la proposta");
  });

  it("non riuscita: rossa, con il motivo; quella a mano aspetta la risposta", () => {
    const [failed] = itemsOf({ plans, requests: [request("A", { status: "failed", error: "Claude non ha risposto in tempo." })], now: NOW });
    expect(failed).toMatchObject({ short: "Proposta non riuscita", broken: true, detail: "Claude non ha risposto in tempo." });
    expect(shorts(itemsOf({ plans, requests: [request("A", { model: null })], now: NOW }))).toEqual(["Risposta da incollare"]);
  });

  it("«Ripianifica» non nasconde un piano che finisce", () => {
    const ending = [{ athlete_id: "A", end_date: "2026-10-11", weeks_meta: [] }] as never;
    expect(shorts(itemsOf({ plans: ending, requests: [request("A", { kind: "regenerate", answered: true })], now: NOW }))).toEqual(["Proposta da leggere", "Piano finisce l'11"]);
  });
});

describe("Squadra: gare sul calendario (ADR 0099)", () => {
  const race = { id: "g1", name: "Dieci", date: "2026-11-15", discipline: "running", priority: "B" };
  const row = (over: Record<string, unknown> = {}) => ({ athlete_id: "A", race_id: "g1", name: "Dieci", race_date: "2026-11-15", remote_event_id: 9, remote_hash: "vecchia", sync_state: "synced", last_error: null, adopted: false, ...over }) as never;
  const found = { id: 77, name: "Cross", date: "2026-11-01", priority: "C", discipline: "running", distance: "" } as const;
  const of = (rows: never[], over: Record<string, unknown> = {}, list: object[] = [race], f: object[] = []) =>
    itemsOf({ athletes: [athlete("A", "Giulia Ferri", { goals: { target_events: list }, ...over })], races: { rows, found: { A: f as never } }, plans: [{ athlete_id: "A", end_date: "2026-11-08", weeks_meta: [] } as never] }).filter((i) => i.key.startsWith("race"));
  it("una gara mai inviata non si dice: aspetta la sua settimana", () => expect(of([])).toEqual([]));
  it("non partita, cambiata dopo l'invio, o da togliere", () => {
    expect(of([row({ remote_event_id: null, sync_state: "error", last_error: "no" })])).toMatchObject([{ short: "Gara non partita", broken: true, detail: "Dieci, dom 15 nov" }]);
    expect(of([row()])).toMatchObject([{ short: "Gara da aggiornare", broken: false, to: { query: { dialogo: "gara", gara: "g1" } } }]);
    expect(of([row()], {}, [])).toMatchObject([{ short: "Gara da togliere", verb: "Togli la gara" }]);
    expect(of([row()], { integrations: {} })).toEqual([]);
  });
  it("una gara dell'atleta è da decidere solo se cade nel piano", () => {
    expect(of([], {}, [], [found, { ...found, id: 78, date: "2026-12-20" }])).toMatchObject([{ short: "Gara da decidere", detail: "Cross", to: { query: { parte: "calendario" } } }]);
    expect(of([], {}, [{ ...race, intervals_event_id: 77 }], [found])).toEqual([]);
    // Gia' in PCoach, e l'atleta l'ha spostata o tolta: si dice anche oltre la fine del piano.
    const ok = row({ remote_hash: null, sync_state: "synced" });
    for (const [over, short] of [[{}, "Gara spostata"], [{ gone: true }, "Gara tolta"]] as const) expect(of([ok], {}, undefined, [{ ...found, id: 9, race: "g1", date: "2026-12-20", ...over }]).map((i) => i.short)).toContain(short);
  });
});

describe("Squadra: che cosa chiede un atleta (ADR 0104)", () => {
  const ask = (id: string, over: Record<string, unknown> = {}) => ({ id, athlete_id: "A", kind: "about", race_id: null, value: { factors: [], note: "Turni." }, was: { factors: [], note: "" }, state: "open", created_at: "", answered_at: null, seen_at: null, ...over }) as never;
  it("aspetta come il resto, e porta alla sua parte della Scheda", () => {
    const gone = ask("2", { kind: "race", race_id: "g1", value: null, was: { name: "Dieci", date: "2026-11-15", discipline: "running", distance: "", priority: "B", goal: "" } });
    const items = itemsOf({ proposals: [ask("1"), gone], reviews: [review("r", "A", "2026-09-28")], athletes: [athlete("A", "Giulia Ferri", { goals: { target_events: [{ id: "g1", name: "Dieci", date: "2026-11-15", discipline: "running", priority: "B" }] } })] }).filter((i) => i.kind === "feedback" || i.key.startsWith("proposal"));
    expect(items).toMatchObject([{ kind: "feedback" }, { short: "«Da sapere» da confermare", detail: "Nota: Turni.", to: { query: { parte: "sapere" } } }, { short: "Gara che non fa più", detail: "Dieci, 15 nov 2026", to: { query: { parte: "proposta-2" } } }]);
  });
  it("chiusa, o già nella scheda, non si dice", () => {
    expect(itemsOf({ proposals: [ask("1", { state: "accepted" }), ask("2", { value: { factors: [], note: "" } }), ask("3", { kind: "race", race_id: "g1", value: null })] }).filter((i) => i.key.startsWith("proposal"))).toEqual([]);
  });
});
