import { describe, expect, it } from "vitest";
import { type AboutAsk, type DayAsk, DAYS, isInCard, isStale, ownCard, ownProposals, type Proposal, type RaceAsk, readIdentity, readProposal, type StoredProposal, withAsked } from "@shared/access/proposals.ts";
import { blankProfile } from "../constants";
import type { AthleteTrainingProfile } from "../schema/types.generated";
import { applyProposal, asksNow, daysText, isAlready, minutesText, proposalAnswer, proposalDetail, proposalPart, proposalRows, proposalTitle } from "./proposals";

const T = "2026-10-10";
function card(): AthleteTrainingProfile {
  const p = blankProfile();
  p.identity = { ...p.identity, nome: "Giulia", email: "g@example.com", birth_year: 1991, weight_kg: 61 } as never;
  p.disciplines = [{ sport: "running", level: "intermedio" }] as never;
  p.constraints.days_available = DAYS.map((day) => ({ day, active: day !== "lunedi", max_duration_minutes: day === "sabato" || day === "domenica" ? 180 : 60, fixed_activity: day === "martedi" ? "nuoto" : "" })) as never;
  p.goals.target_events = [{ id: "g1", name: "Dieci miglia", date: "2027-04-11", discipline: "running", distance_or_duration: "16 km", priority: "B", target_result: "", taper_weeks: 1 }] as never;
  p.training_status.lifestyle_factors = ["viaggia_spesso"] as never;
  p.training_status.lifestyle_factors_note = "Turni.";
  p.notes_free_text = "nota del coach";
  return p;
}
const days = (p: AthleteTrainingProfile, change: Partial<Record<string, Partial<DayAsk>>> = {}): DayAsk[] => ownCard(p).days.map(({ day, active, minutes }) => ({ day, active, minutes, ...change[day] }));
/** Come la scrive il server. */
function ask(p: AthleteTrainingProfile, body: Record<string, unknown>): Proposal {
  const r = readProposal(body, ownCard(p), T);
  if (!r.ok) throw new Error(r.error);
  const { same: _s, ...v } = r.value;
  return { id: "x", state: "open", ...v };
}
const race = (x: Partial<RaceAsk> = {}): RaceAsk => ({ name: "Dieci miglia", date: "2027-04-11", discipline: "running", distance: "16 km", priority: "B", goal: "", ...x });

describe("che cosa può proporre un atleta", () => {
  it("dalla scheda legge solo ciò che è suo", () => {
    const text = JSON.stringify(ownCard(card()));
    expect(text).not.toMatch(/nota del coach|intermedio|taper/);
    expect(ownCard(card())).toMatchObject({ identity: { name: "Giulia", birth_year: 1991, sex: "unspecified" }, sports: ["running"], about: { note: "Turni." } });
  });
  it("controlla ogni campo e dice quale", () => {
    const c = ownCard(card());
    const no = (value: unknown, kind = "race") => { const r = readProposal({ kind, race_id: kind === "race" ? "g1" : undefined, value }, c, T); return r.ok ? null : [r.error, r.field]; };
    expect(no(race({ name: " " }))).toEqual(["Serve il nome.", "name"]);
    expect(no(race({ date: "" }))).toEqual(["Serve la data.", "date"]);
    expect(no(race({ date: "2026-10-09" }))).toEqual(["È già passata.", "date"]);
    expect(no(race({ date: "2126-04-11" }))?.[1]).toBe("date");
    expect(no(race({ discipline: "golf" }))?.[1]).toBe("discipline");
    expect(no(race({ priority: "" }))).toEqual(["Scegli quanto conta.", "priority"]);
    expect(no(race({ date: T }))).toBeNull();
    expect(no(days(card()).map((d) => ({ ...d, active: false })), "days")?.[0]).toBe("Lascia almeno un giorno.");
    expect(no(days(card(), { sabato: { minutes: 5 } }), "days")?.[0]).toBe("Scegli quanto tempo hai.");
    expect(no([], "days")).not.toBeNull();
    expect(readProposal({ kind: "livello", value: {} }, c, T).ok).toBe(false);
    expect(readProposal({ kind: "race", value: race() }, c, T).ok).toBe(false);
  });
  it("ciò che il coach ha cambiato intanto non si tocca: conta che cosa l'atleta aveva davanti", () => {
    const before = card(), now = card();
    now.constraints.days_available[1].max_duration_minutes = 90;
    const p = ask(now, { kind: "days", seen: days(before), value: days(before, { venerdi: { minutes: 45 } }) });
    expect(proposalRows(p)).toEqual([{ name: "Venerdì", before: "fino a 1 h", after: "fino a 45 min" }]);
    now.goals.target_events![0].date = "2027-04-18";
    expect(ask(now, { kind: "race", race_id: "g1", seen: race(), value: race({ goal: "1:10" }) }).value).toMatchObject({ date: "2027-04-18", goal: "1:10" });
    now.training_status.lifestyle_factors = ["viaggia_spesso", "stress_lavorativo_elevato"] as never;
    expect(ask(now, { kind: "about", seen: { factors: ["viaggia_spesso"], note: "Turni." }, value: { factors: [], note: "Turni." } }).value).toEqual({ factors: ["stress_lavorativo_elevato"], note: "Turni." });
    // L'unico giorno che resterebbe l'ha tolto il coach.
    const only = (day: string) => days(before).map((d) => ({ ...d, active: d.day === day }));
    now.constraints.days_available.forEach((d) => { d.active = d.day === "martedi"; });
    expect(readProposal({ kind: "days", seen: [...only("martedi"), ...only("sabato")].slice(0, 7).map((d) => ({ ...d, active: d.day === "martedi" || d.day === "sabato" })), value: only("sabato") }, ownCard(now), T)).toMatchObject({ ok: false, error: "Lascia almeno un giorno." });
  });
  it("un testo lungo del coach, lasciato com'era, resta intero nella scheda", () => {
    const p = card(), long = "obiettivo ".repeat(9).trim();
    p.goals.target_events![0].target_result = long;
    const seen = race({ goal: long });
    applyProposal(p, ask(p, { kind: "race", race_id: "g1", seen, value: { ...seen, date: "2027-04-18" } }));
    expect(p.goals.target_events![0]).toMatchObject({ date: "2027-04-18", target_result: long, taper_weeks: 1 });
  });
  it("gara nuova corretta mentre il coach la aggiungeva: diventa una gara da cambiare", () => {
    const p = card(), first = race({ name: "Mezza", date: "2027-03-01" });
    applyProposal(p, ask(card(), { kind: "race", race_id: "g9", seen: null, value: first }));
    const x = ask(p, { kind: "race", race_id: "g9", seen: null, value: { ...first, date: "2027-03-08" } });
    expect([isAlready(x, p), proposalTitle(x), proposalRows(x).map((r) => r.name)]).toEqual([false, "Gara cambiata da confermare", ["Data"]]);
  });
  it("di un altro giorno vale solo se la scheda è ancora quella che l'atleta aveva davanti", () => {
    const now = { name: "Giulia", surname: "", email: "nuova@x.it", birth_year: 1991, sex: "female", weight_kg: 60.3 } as never;
    const stale = (body: Record<string, unknown>, day = "2026-10-09") => { const r = readIdentity(body, T); return r.ok && isStale({ day, ...body }, r.value, now, T); };
    expect(stale({ weight_kg: 59, seen: { weight_kg: 61 } })).toBe(true);
    expect(stale({ weight_kg: 59, seen: { weight_kg: 61 } }, T)).toBe(false);
    expect(stale({ weight_kg: 59, seen: { weight_kg: [61, 60.3] } })).toBe(false);
    // Gia' salvata ieri, senza che la risposta tornasse.
    expect(stale({ weight_kg: 60.25, seen: { weight_kg: 61 } })).toBe(false);
    expect(stale({ email: "Nuova@x.it", seen: { email: "g@example.com" } })).toBe(false);
  });
  it("una gara che il coach ha già scritto a mano non si chiede", () => {
    const r = readProposal({ kind: "race", race_id: "nuova", seen: null, value: race({ name: "dieci MIGLIA", goal: "1:10" }) }, ownCard(card()), T);
    expect(r.ok && r.value.same).toBe(true);
  });
  it("sa quando la scheda è già così", () => {
    const c = ownCard(card()), same = (body: Record<string, unknown>) => { const r = readProposal(body, c, T); return r.ok && r.value.same; };
    expect(same({ kind: "days", value: days(card()) })).toBe(true);
    // In un giorno di riposo il tempo non conta.
    expect(same({ kind: "days", value: days(card(), { lunedi: { minutes: 90 } }) })).toBe(true);
    expect(same({ kind: "about", value: { factors: ["viaggia_spesso"], note: " Turni. " } })).toBe(true);
    expect(same({ kind: "race", race_id: "g1", value: race() })).toBe(true);
    expect(same({ kind: "race", race_id: "g1", value: null })).toBe(false);
    expect(same({ kind: "race", race_id: "sparita", value: null })).toBe(true);
  });
  it("dei suoi dati prende solo i campi mandati, con i nomi della scheda", () => {
    expect(readIdentity({ name: " Anna  Maria ", weight_kg: 61.26 }, T)).toEqual({ ok: true, value: { nome: "Anna Maria", weight_kg: 61.3 } });
    expect(readIdentity({ email: " G@Example.com " }, T)).toEqual({ ok: true, value: { email: "g@example.com" } });
    for (const bad of [{ name: "" }, { email: "" }, { email: "boh" }, { birth_year: null }, { birth_year: 1900 }, { weight_kg: 10 }, { weight_kg: null }, { sex: "x" }, { level: "elite" }]) expect(readIdentity(bad, T).ok).toBe(false);
  });
  it("rilegge l'ultima per cosa, e le risposte finché non le ha lette", () => {
    const row = (id: string, state: string, at: string, over: object = {}) => ({ id, kind: "days", race_id: null, value: [], was: [], state, created_at: at, answered_at: null, seen_at: null, ...over }) as unknown as StoredProposal;
    expect(ownProposals([row("1", "open", "2026-10-01"), row("2", "open", "2026-10-02"), row("3", "refused", "2026-09-01"), row("4", "accepted", "2026-09-02", { seen_at: "x" }), row("5", "withdrawn", "2026-09-03")]).map((p) => p.id)).toEqual(["2", "3"]);
  });
});

describe("una proposta nella scheda del coach", () => {
  it("giorni: cambiano solo quelli che ha cambiato l'atleta", () => {
    const p = card(), x = ask(p, { kind: "days", value: days(p, { venerdi: { active: false }, martedi: { minutes: 90 } }) });
    // Intanto il coach ha cambiato il mercoledi'.
    Object.assign(p.constraints.days_available.find((d) => d.day === "mercoledi")!, { active: false });
    expect(proposalRows(asksNow(x, p))).toEqual([{ name: "Martedì", before: "fino a 1 h", after: "fino a 1 h 30" }, { name: "Venerdì", before: "fino a 1 h", after: "riposo" }]);
    expect(isAlready(x, p)).toBe(false);
    applyProposal(p, x);
    expect(p.constraints.days_available.map((d) => [d.active, d.max_duration_minutes])).toEqual([[false, 60], [true, 90], [false, 60], [true, 60], [false, 60], [true, 180], [true, 180]]);
    expect(p.constraints.days_available[1].fixed_activity).toBe("nuoto");
    expect(isAlready(x, p)).toBe(true);
  });
  it("«Da sapere»: fattori uno per uno, la nota intera, le note del coach mai", () => {
    const p = card(), x = ask(p, { kind: "about", value: { factors: ["viaggia_spesso", "stress_lavorativo_elevato"], note: "Turni fino a Natale." } });
    p.training_status.lifestyle_factors = [] as never;
    applyProposal(p, x);
    expect([p.training_status.lifestyle_factors, p.training_status.lifestyle_factors_note, p.notes_free_text]).toEqual([["stress_lavorativo_elevato"], "Turni fino a Natale.", "nota del coach"]);
    expect(withAsked({ kind: "about", value: { factors: [], note: "a" }, was: { factors: [], note: "a" } }, { factors: ["viaggia_spesso"], note: "b" }) as AboutAsk).toEqual({ factors: ["viaggia_spesso"], note: "b" });
  });
  it("gara cambiata: il tapering e ciò che ha cambiato il coach restano", () => {
    const p = card(), x = ask(p, { kind: "race", race_id: "g1", value: race({ date: "2027-04-18" }) });
    Object.assign(p.goals.target_events![0], { priority: "A" });
    expect(proposalRows(asksNow(x, p)).map((r) => r.name)).toEqual(["Data"]);
    applyProposal(p, x);
    expect(p.goals.target_events).toMatchObject([{ id: "g1", date: "2027-04-18", priority: "A", taper_weeks: 1 }]);
    expect(proposalTitle(x)).toBe("Gara cambiata da confermare");
  });
  it("gara nuova: entra con il suo identificativo, e ritoccata resta quella del coach", () => {
    const p = card(), x = ask(p, { kind: "race", race_id: "g9", value: race({ name: "Mezza", goal: "sotto 1:45" }) });
    expect([proposalTitle(x), proposalDetail(x), proposalPart(x)]).toEqual(["Gara nuova da confermare", "Mezza, 11 apr 2027", "proposta-x"]);
    applyProposal(p, x);
    expect(p.goals.target_events![1]).toMatchObject({ id: "g9", name: "Mezza", target_result: "sotto 1:45" });
    expect(isAlready(x, p)).toBe(true);
    // Ritoccata resta quella del coach, e si vede che cosa e' diverso.
    (p.goals.target_events![1] as { priority: string }).priority = "C";
    expect([isAlready(x, p), proposalRows(asksNow(x, p)).map((r) => r.name)]).toEqual([false, ["Quanto conta"]]);
  });
  it("gara che non fa più: si toglie; se il coach l'ha già tolta è fatta", () => {
    const p = card(), x = ask(p, { kind: "race", race_id: "g1", value: null });
    expect([proposalTitle(x), proposalRows(x), isAlready(x, p)]).toEqual(["Gara che non fa più", [], false]);
    applyProposal(p, x);
    expect([p.goals.target_events, isInCard(x, ownCard(p))]).toEqual([[], true]);
  });
  it("gara cambiata dall'atleta e tolta dal coach: resta da decidere, come una nuova", () => {
    const p = card(), x = ask(p, { kind: "race", race_id: "g1", value: race({ date: "2027-04-18" }) });
    p.goals.target_events = [];
    expect([isAlready(x, p), proposalTitle(asksNow(x, p))]).toEqual([false, "Gara nuova da confermare"]);
  });
});

describe("le parole", () => {
  it("giorni e tempo, prima quello di quasi tutti", () => {
    const p = card();
    expect([daysText(ownCard(p).days), minutesText(ownCard(p).days)]).toEqual(["tutti tranne lunedì", "fino a 1 h, sabato e domenica 3 h"]);
    expect(daysText(days(p, { lunedi: { active: true } }))).toBe("tutti");
    expect(daysText(days(p, Object.fromEntries(["martedi", "mercoledi", "giovedi", "venerdi"].map((d) => [d, { active: false }]))))).toBe("sabato e domenica");
    expect(minutesText(days(p, Object.fromEntries(DAYS.map((d) => [d, { minutes: null }]))))).toBe("senza limite");
  });
  it("la risposta del coach in una riga", () => {
    const p = card(), of = (body: Record<string, unknown>, state: Proposal["state"]) => proposalAnswer({ ...ask(p, body), state });
    const d = { kind: "days", value: days(p, { venerdi: { active: false } }) };
    expect([of(d, "accepted"), of(d, "refused")]).toEqual(["I tuoi giorni sono aggiornati", "I tuoi giorni restano com'erano"]);
    expect([of({ kind: "race", race_id: "g1", value: null }, "refused"), of({ kind: "race", race_id: "g9", value: race({ name: "Mezza" }) }, "accepted"), of({ kind: "race", race_id: "g1", value: race({ name: "Altro" }) }, "accepted")])
      .toEqual(["Dieci miglia: resta in programma", "Mezza: aggiunta", "Dieci miglia: aggiornata"]);
  });
});
