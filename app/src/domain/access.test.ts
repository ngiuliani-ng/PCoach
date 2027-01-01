// Accesso degli atleti (ADR 0101): codice, password, a che punto e' l'ingresso e messaggio da mandare.
import { describe, expect, it } from "vitest";
import { accessState, type AccessRow, inviteHash, isEmail, isInviteToken, mayBeMinor, newInviteToken, normalEmail, passwordProblem } from "@shared/access/invite.ts";
import { accessLine, inviteLink, inviteMessage, localDate, untilText } from "./access";

const NOW = "2026-10-10T08:00:00Z";
const row = (over: Partial<AccessRow> = {}): AccessRow => ({ email: "giulia@example.com", invite_expires_at: null, invited_at: null, entered_at: null, closed_at: null, consent_at: null, consent_withdrawn_at: null, ...over });
const VALID = { invited_at: "2026-10-10T07:00:00Z", invite_expires_at: "2026-10-11T07:00:00Z" };
const OLD = { invited_at: "2026-10-08T07:00:00Z", invite_expires_at: "2026-10-09T07:00:00Z" };

describe("codice dell'invito", () => {
  it("sempre diverso, adatto a un indirizzo, e nel database va solo l'impronta", async () => {
    const all = new Set(Array.from({ length: 200 }, newInviteToken));
    expect(all.size).toBe(200);
    for (const t of all) expect(isInviteToken(t)).toBe(true);
    const [token] = all;
    const hash = await inviteHash(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(await inviteHash(token));
    for (const x of ["", "corto", `${token}x`, token.slice(1) + "/", null, 3]) expect(isInviteToken(x)).toBe(false);
  });
});

it("password: almeno 8 caratteri, e non più di quanti ne conta il server", () => {
  expect(passwordProblem("1234567")).toContain("8");
  expect(passwordProblem(undefined)).toBeTruthy();
  expect(passwordProblem("12345678")).toBeNull();
  expect(passwordProblem("è".repeat(36))).toBeNull();
  expect(passwordProblem("è".repeat(37))).toContain("lunga");
});

it("email e minorenni", () => {
  expect(normalEmail("  Giulia@Example.COM ")).toBe("giulia@example.com");
  expect([isEmail("giulia@example.com"), isEmail("giulia"), isEmail("")]).toEqual([true, false, false]);
  // Si sa solo l'anno: nell'anno dei 18 si chiede ancora.
  expect([2007, 2008, 2009, undefined].map((y) => mayBeMinor(y, "2026-10-10"))).toEqual([false, true, true, false]);
});

describe("a che punto è l'ingresso", () => {
  const cases: [string, Partial<AccessRow> | null, string, string][] = [
    ["mai invitato", null, "never", "nessun invito"],
    ["invitato oggi", VALID, "invited", "invito di oggi, non ancora usato"],
    ["scaduto", OLD, "expired", "invito scaduto"],
    ["entrato, non ha ancora accettato", { ...OLD, entered_at: "2026-10-08T09:00:00Z" }, "waiting", "entra dall'8 ott, deve ancora accettare"],
    ["entrato e accettato", { ...OLD, entered_at: "2026-10-08T09:00:00Z", consent_at: "2026-10-08T09:05:00Z" }, "open", "entra dall'8 ott"],
    ["nuovo collegamento a chi entra già", { ...VALID, entered_at: "2026-10-08T09:00:00Z", consent_at: "2026-10-08T09:05:00Z" }, "open", "entra dall'8 ott"],
    ["consenso ritirato", { ...OLD, entered_at: "2026-10-08T09:00:00Z", consent_withdrawn_at: "2026-10-09T09:05:00Z" }, "withdrawn", "consenso ritirato"],
    ["tolto", { ...OLD, entered_at: "2025-10-08T09:00:00Z", closed_at: "2025-12-09T09:00:00Z" }, "closed", "accesso tolto il 9 dic 2025"],
    ["tolto e invitato di nuovo", { ...VALID, entered_at: "2026-10-08T09:00:00Z", closed_at: "2026-10-09T09:00:00Z" }, "invited", "invito di oggi, non ancora usato"],
    ["invito annullato prima di entrare", { ...OLD, closed_at: "2026-10-09T09:00:00Z" }, "never", "nessun invito"]
  ];
  it.each(cases)("%s", (_name, over, state, text) => {
    const r = over && row(over);
    expect(accessState(r, NOW)).toBe(state);
    expect(accessLine(r, NOW).text).toBe(text);
    expect(accessLine(r, NOW).strong).toBe(state === "withdrawn");
  });
});

it("collegamento e messaggio: il codice sta dopo il cancelletto", () => {
  expect(inviteLink("https://esempio.it/PCoach/#/atleta/A?parte=accesso", "abc")).toBe("https://esempio.it/PCoach/#/invito/abc");
  expect(inviteMessage("Giulia", "L", false)).toBe("Ciao Giulia, da qui entri in PCoach: L\nVale una volta sola, per 24 ore.");
  expect(inviteMessage("", "L", true)).toContain("Ciao, da qui scegli una password nuova");
  expect(untilText("2026-10-11T08:05:00", "2026-10-10T08:05:00")).toBe("domani alle 8:05");
  expect(untilText("2026-10-10T18:30:00", "2026-10-10T08:05:00")).toBe("oggi alle 18:30");
  expect(localDate("2026-10-10T08:05:00")).toBe("2026-10-10");
});
