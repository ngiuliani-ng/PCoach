import { describe, expect, it } from "vitest";
import { claudeErrorText, keptReason } from "./claudeErrors";

describe("errori di Claude in italiano (ADR 0088)", () => {
  it("traduce i casi noti, anche con il prefisso del feedback del lunedì", () => {
    expect(claudeErrorText("Overloaded")).toBe("Claude è sovraccarico: riprova fra qualche minuto.");
    expect(claudeErrorText("Claude: Overloaded")).toBe("Claude è sovraccarico: riprova fra qualche minuto.");
    expect(claudeErrorText("Your credit balance is too low to access the Anthropic API.")).toContain("credito di Claude è finito");
    expect(claudeErrorText("invalid x-api-key")).toContain("chiave Claude non è valida");
    expect(claudeErrorText("Claude API key non configurata in Impostazioni.")).toBe("Manca la chiave Claude: aggiungila in Impostazioni.");
  });
  it("un messaggio già in italiano o sconosciuto resta com'è", () => {
    expect(claudeErrorText("Claude non ha risposto in tempo: riprova con «Rigenera».")).toBe("Claude non ha risposto in tempo: riprova con «Rigenera».");
  });
  it("accanto al messaggio rimasto il motivo parla di «Rigenera» e finisce con il punto (ADR 0089)", () => {
    expect(keptReason("Zone non allineate. Allineale, poi premi «Riprova».")).toBe("Zone non allineate. Allineale, poi premi «Rigenera».");
    expect(keptReason("Intervals.icu (zone): nessuna risposta entro 15 s")).toBe("Intervals.icu (zone): nessuna risposta entro 15 s.");
  });
});
