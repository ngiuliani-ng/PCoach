import { describe, expect, it, vi } from "vitest";
import { effortOf, NO_THINKING, PLAN_EFFORT, PLAN_MAX_TOKENS, PLAN_THINKING, responseText } from "@shared/claude/request.ts";

vi.mock("./supabase", () => ({ supabase: null, supabaseUrl: "", supabaseAnonKey: "" }));
const { extractJsonBlock } = await import("./claude");

describe("ragionamento di Claude (ADR 0079)", () => {
  it("attivo per il piano, spento per il feedback", () => {
    expect(PLAN_THINKING.type).toBe("adaptive");
    expect(NO_THINKING.type).toBe("between_tools");
  });

  it("i token concessi al piano stanno nei 150 s di una Edge Function", () => {
    // Con il ragionamento acceso, misurati da 132 a 154 token al secondo (30/12/2026).
    expect(PLAN_MAX_TOKENS / 130).toBeLessThan(150);
  });

  it("effort: medio per il piano; senza indicazioni, o con un valore non ammesso, resta alto", () => {
    expect(effortOf(PLAN_EFFORT)).toBe("medium");
    expect([undefined, "max", 3, "high"].map(effortOf)).toEqual(["high", "high", "high", "high"]);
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

  it("virgole dimenticate fra le sedute: si leggono tutte, e i testi restano com'erano", () => {
    const text = '```json\n{"workouts":[\n{"n":1,"notes":"Plank 3x40\\", poi } {\\"dead bug\\"","steps":[]}\n{"n":2,"steps":[{"a":1} {"b":2}]}\n]"plan_name":"x"}\n```';
    expect(extractJsonBlock(text)).toEqual({ workouts: [{ n: 1, notes: 'Plank 3x40", poi } {"dead bug"', steps: [] }, { n: 2, steps: [{ a: 1 }, { b: 2 }] }], plan_name: "x" });
  });

  it("JSON troncato o assente: null", () => {
    expect(extractJsonBlock('{"workouts":[{"date":"2026-10-12"')).toBeNull();
    expect(extractJsonBlock("Non posso generare il piano.")).toBeNull();
  });
});
