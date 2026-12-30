import { describe, expect, it } from "vitest";
import { claudeErrorText } from "./claudeErrors";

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
});
