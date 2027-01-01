import { describe, expect, it } from "vitest";
import type { OwnSession } from "@shared/access/ownView.ts";
import { type AthleteFacts, athleteNotice, isQuiet, tellsToday, knownOf } from "@shared/push/athleteNotices.ts";

const T = "2026-10-10", TOMORROW = "2026-10-11";
const session = (id: string, planned_date: string, x: Partial<OwnSession> = {}): OwnSession => ({ id, slot: 0, planned_date, discipline: "running", title: "Corsa", notes_for_athlete: "", duration_min: null, structure: null, primary_target: "pace", done: null, said: null, ...x });
const facts = (sessions: OwnSession[], x: Partial<AthleteFacts> = {}): AthleteFacts => ({ today: T, sessions, messages: [], answers: [], ...x });
const from = (before: AthleteFacts, after: AthleteFacts) => athleteNotice(after, knownOf(before));
const base = facts([session("a", T), session("b", TOMORROW), session("c", "2026-10-13")]);

describe("notifiche all'atleta", () => {
  it("senza novità non arriva niente, nemmeno il giorno dopo", () => {
    expect(from(base, base)).toBeNull();
    expect(from(base, { ...base, today: TOMORROW })).toBeNull();
    expect(from(base, facts([session("a", T, { done: { minutes: 40, rpe: 4, partial: false, mine: false } }), ...base.sessions.slice(1)]))).toBeNull();
  });
  it("una seduta di oggi o domani cambiata, spostata, tolta o nuova", () => {
    const [a, b, c] = base.sessions;
    const title = (list: OwnSession[]) => from(base, facts(list))?.title;
    expect(title([a, { ...b, title: "Ripetute" }, c])).toBe("La seduta di domani è cambiata");
    expect(title([a, { ...b, planned_date: "2026-10-14" }, c])).toBe("La seduta di domani è stata spostata");
    expect(title([a, c])).toBe("La seduta di domani è stata tolta");
    expect(title([a, b, c, session("d", T)])).toBe("Una seduta nuova per oggi");
    expect(title([a, { ...b, planned_date: T }, c])).toBe("Il programma di oggi e domani è cambiato");
    expect(title([{ ...a, title: "x" }, b, c, session("d", T)])).toBe("Il programma di oggi è cambiato");
  });
  it("ciò che cambia più in là si legge in PCoach", () => expect(from(base, facts([...base.sessions.slice(0, 2), session("c", "2026-10-14")]))).toBeNull());
  it("un piano nuovo è una notifica sola", () => {
    const plan = ["1", "2", "3", "4"].map((id) => session(id, TOMORROW));
    expect(from(facts([]), facts(plan))).toMatchObject({ title: "Il tuo coach ha mandato gli allenamenti nuovi", body: "", url: "#/settimana" });
  });
  it("più cose insieme: la prima è il titolo, mai il motivo né le parole", () => {
    const n = from(base, facts([base.sessions[0]], { answers: ["r1"], messages: [{ week: "2026-09-28", at: "x", text: "Ciao, riposa: sei malata" } as never] }))!;
    expect([n.title, n.body]).toEqual(["Il tuo coach ti ha risposto", "La seduta di domani è stata tolta\nUn messaggio dal tuo coach"]);
    expect(JSON.stringify(n)).not.toMatch(/malata|riposa/);
  });
  it("un messaggio corretto dopo non suona di nuovo", () => {
    const said = (text: string, at: string) => facts([], { messages: [{ week: "2026-09-28", at, text } as never] });
    expect(from(said("a", "1"), said("b", "2"))).toBeNull();
  });
  it("di notte aspetta", () => expect([6, 7, 20, 21].map(isQuiet)).toEqual([true, false, false, true]));
  it("la seduta di oggi cambiata adesso: la legge al prossimo giro, alle 7, o mai", () => {
    expect([[6, 59], [7, 0], [20, 29], [20, 30], [23, 0]].map(([h, m]) => tellsToday(h, m))).toEqual(["at7", "soon", "soon", "never", "never"]);
  });
});
