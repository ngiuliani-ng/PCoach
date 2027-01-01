import { describe, expect, it } from "vitest";
import { answerPatch, failurePatch, generationIdOf, PLAN_ANSWER_MS } from "@shared/claude/planAnswer.ts";
import { currentRequest, discardText, lastDiscard, noteAfterDiscard, requestState, type RequestRow } from "./planRequest";

const NOW = Date.parse("2026-10-12T08:30:00Z");
const TODAY = "2026-10-12";
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const row = (over: Partial<RequestRow> = {}): RequestRow => ({
  id: "g1", athlete_id: "A", kind: "regenerate", from_date: "2026-10-19", weeks: 4, status: "proposed", model: "claude", error: null, created_at: ago(1), answered: false, ...over
});
const state = (over: Partial<RequestRow>) => requestState(row(over), TODAY, NOW);

describe("a che punto è una richiesta (ADR 0094)", () => {
  it("in preparazione finché Claude può rispondere, poi non riuscita, poi dimenticata", () => {
    expect(state({})).toBe("waiting");
    expect(state({ created_at: new Date(NOW - PLAN_ANSWER_MS).toISOString() })).toBe("failed");
    expect(state({ created_at: ago(25 * 60) })).toBe("closed");
  });

  it("una risposta da leggere non scade, finché il suo primo giorno non è passato", () => {
    expect(state({ answered: true, created_at: ago(6 * 24 * 60) })).toBe("ready");
    expect(state({ answered: true, from_date: "2026-10-11" })).toBe("closed");
  });

  it("senza modello la richiesta la porta a Claude il coach", () => {
    expect(state({ model: null })).toBe("manual");
    expect(state({ model: null, answered: true })).toBe("ready");
  });

  it("applicata o scartata è chiusa", () => {
    expect([state({ status: "applied", answered: true }), state({ status: "discarded" })]).toEqual(["closed", "closed"]);
  });

  it("se la nuova non riesce si rilegge la proposta di prima; dopo un'altra applicata l'errore non conta più", () => {
    const failed = row({ id: "nuova", status: "failed", error: "overloaded" });
    const before = row({ id: "prima", answered: true, created_at: ago(60) });
    expect(currentRequest([before, failed], TODAY, NOW)).toMatchObject({ row: { id: "prima" }, state: "ready", failed: { id: "nuova" } });
    expect(currentRequest([failed], TODAY, NOW)).toMatchObject({ row: { id: "nuova" }, state: "failed" });
    expect(currentRequest([failed, row({ id: "dopo", status: "applied", created_at: ago(0) })], TODAY, NOW)).toBeNull();
    expect(currentRequest([], TODAY, NOW)).toBeNull();
  });
});

describe("motivo dello scarto (ADR 0094)", () => {
  it("va in testa alla nota della richiesta dopo, una volta sola", () => {
    const note = noteAfterDiscard("Meno bici.", discardText("carico"));
    expect(note).toBe("Proposta di prima scartata: troppo carico. Meno bici.");
    expect(noteAfterDiscard(note, discardText("giorni"))).toBe("Proposta di prima scartata: giorni sbagliati. Meno bici.");
  });

  it("«Era una prova» e nessun motivo non dicono nulla a Claude", () => {
    expect([noteAfterDiscard("Meno bici.", discardText("prova")), noteAfterDiscard("Meno bici.", null)]).toEqual(["Meno bici.", "Meno bici."]);
  });

  it("si riprende solo dall'ultima proposta chiusa, se è recente e il testo è uno dei motivi", () => {
    const closed = (over: Partial<RequestRow>) => row({ status: "discarded", error: "troppo carico", ...over });
    expect(lastDiscard([closed({})], NOW)).toBe("troppo carico");
    expect(lastDiscard([closed({ created_at: ago(60) }), row({ status: "applied" })], NOW)).toBeNull();
    expect(lastDiscard([closed({ created_at: ago(31 * 24 * 60) })], NOW)).toBeNull();
    expect(lastDiscard([closed({ error: "Testo qualunque" })], NOW)).toBeNull();
  });
});

describe("risposta scritta dal server (ADR 0094)", () => {
  const answer = { text: "{}", stop_reason: "end_turn", model: "m", usage: { output_tokens: 1 }, id: "msg" };
  it("la risposta si salva com'è; un rifiuto e un errore chiudono la richiesta", () => {
    expect(answerPatch(answer)).toEqual({ raw_response: "{}", stop_reason: "end_turn", response_model: "m", response_id: "msg", usage: { output_tokens: 1 } });
    expect(answerPatch({ ...answer, stop_reason: "refusal" })).toMatchObject({ status: "failed" });
    expect(answerPatch({ ...answer, stop_reason: "refusal" })).not.toHaveProperty("raw_response");
    expect(failurePatch("")).toEqual({ status: "failed", error: "Errore dall'API Claude." });
  });

  it("si scrive solo in una riga indicata con un id valido", () => {
    expect(generationIdOf("0000000b-0000-4000-8000-000000000001")).toBe("0000000b-0000-4000-8000-000000000001");
    expect([generationIdOf("x"), generationIdOf(3), generationIdOf(undefined)]).toEqual([null, null, null]);
  });
});
