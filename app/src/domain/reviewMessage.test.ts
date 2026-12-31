import { describe, expect, it } from "vitest";
import { approvedBefore, messageState, messageText, notSent, pendingFix, previousText, type MessageRow } from "./reviewMessage";

const row = (more: Partial<MessageRow> = {}): MessageRow => ({
  id: "r", athlete_id: "A", period_start: "2026-10-05", revision: 1, status: "draft", output_text: "Testo di Claude", coach_text: null, coach_text_at: null, approved_at: null, ...more
});
const approved = (more: Partial<MessageRow> = {}) => row({ status: "approved", output_text: "Approvato", approved_at: "2026-10-12T08:00:00Z", ...more });

describe("messaggio per l'atleta (ADR 0093)", () => {
  it("una bozza mostra le correzioni del coach", () => {
    expect(messageText(row({ coach_text: "Corretto" }))).toBe("Corretto");
    expect(messageState(row(), "qualunque")).toBe("draft");
  });

  it("approvato e poi corretto: da ricopiare finché non si approva di nuovo", () => {
    const r = approved({ coach_text: "Nuovo", coach_text_at: "2026-10-12T09:00:00Z" });
    expect([pendingFix(r), messageText(r), messageState(r, messageText(r))]).toEqual(["Nuovo", "Nuovo", "again"]);
    expect(messageState(approved(), " Approvato ")).toBe("approved");
  });

  it("il testo rimasto da prima dell'approvazione non è una correzione", () => {
    const r = approved({ coach_text: "Vecchia bozza", coach_text_at: "2026-10-12T07:59:00Z" });
    expect([pendingFix(r), messageText(r)]).toEqual([null, "Approvato"]);
  });

  it("dopo «Rigenera» si riprende il testo di prima, e si sa che cosa ha l'atleta", () => {
    const now = row({ id: "r3", revision: 3, output_text: "Terzo" });
    const rows = [now, approved({ id: "r1", status: "superseded" }), row({ id: "r2", revision: 2, status: "superseded", output_text: "Secondo", coach_text: "Secondo corretto", coach_text_at: "2026-10-12T10:00:00Z" })];
    expect(previousText(rows, now)).toBe("Secondo corretto");
    expect(approvedBefore(rows, now)).toBe("Approvato");
    expect(previousText([now], now)).toBeNull();
    expect(previousText([now, row({ id: "r2", revision: 2, status: "superseded", output_text: "Terzo" })], now)).toBeNull();
  });

  it("mai approvato quando arriva quello dopo: non mandato", () => {
    const old = row({ period_start: "2026-09-28" });
    expect(notSent([old, row()], old)).toBe(true);
    // Una settimana dopo non riuscita non ha un messaggio: quello di prima si puo' ancora mandare.
    expect(notSent([old, row({ status: "generation_failed" })], old)).toBe(false);
    expect(notSent([old, row()], row())).toBe(false);
  });
});
