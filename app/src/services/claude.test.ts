import { describe, expect, it, vi } from "vitest";
import { NO_THINKING, PLAN_MAX_TOKENS, PLAN_THINKING, responseText } from "@shared/claude/request.ts";

vi.mock("./supabase", () => ({ supabase: null, supabaseUrl: "", supabaseAnonKey: "" }));
const { extractJsonBlock } = await import("./claude");

describe("ragionamento di Claude (ADR 0079)", () => {
  it("attivo per il piano, spento per il feedback", () => {
    expect(PLAN_THINKING.type).toBe("adaptive");
    expect(NO_THINKING.type).toBe("between_tools");
  });

  it("i token concessi al piano stanno nei 150 s di una Edge Function, anche un po' piu' lenta", () => {
    // Misurati circa 180 token al secondo.
    expect(PLAN_MAX_TOKENS / 160).toBeLessThan(150);
  });

  it("il ragionamento non finisce nel testo del piano", () => {
    expect(responseText([{ type: "thinking", thinking: "{ prova }" }, { type: "text", text: "{}" }])).toBe("{}");
  });
});

describe("lettura del JSON nella risposta di Claude", () => {
  const plan = { workouts: [{ date: "2026-10-12" }] };

  it("JSON puro, in un blocco ```json o in un blocco senza linguaggio", () => {
    expect(extractJsonBlock(JSON.stringify(plan))).toEqual(plan);
    expect(extractJsonBlock("Ecco:\n```json\n" + JSON.stringify(plan) + "\n```")).toEqual(plan);
    expect(extractJsonBlock("```\n" + JSON.stringify(plan) + "\n```")).toEqual(plan);
  });

  it("testo prima e dopo il JSON senza blocco di codice", () => {
    expect(extractJsonBlock("Ecco il piano:\n" + JSON.stringify(plan) + "\nBuon allenamento!")).toEqual(plan);
  });

  it("JSON troncato o assente: null", () => {
    expect(extractJsonBlock('{"workouts":[{"date":"2026-10-12"')).toBeNull();
    expect(extractJsonBlock("Non posso generare il piano.")).toBeNull();
  });
});
