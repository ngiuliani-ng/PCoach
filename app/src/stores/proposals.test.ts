import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
vi.mock("../services/supabase", async () => (await import("./fakeDb")).fakeSupabase);
const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock("../composables/useToast", () => ({ showToast }));
vi.mock("../composables/useNextUi", () => ({ nextUi: { value: true } }));
import { ownCard } from "@shared/access/proposals.ts";
import { db } from "./fakeDb";
import { useSettleProposals } from "../composables/useSettleProposals";
import { blankProfile } from "../constants";
import { useAthletesStore } from "./athletes";
import { useProposalsStore } from "./proposals";

const settled = async () => { for (let i = 0; i < 6; i++) { await nextTick(); await new Promise((r) => setTimeout(r)); } };
const state = () => db.rows.athlete_proposals[0].state;
describe("le richieste degli atleti, dal coach", () => {
  beforeEach(async () => {
    db.reset();
    showToast.mockReset();
    const p = blankProfile();
    Object.assign(p.meta, { athlete_id: "A" }); p.identity.nome = "Anna";
    const was = ownCard(p as never).days.map(({ day, active, minutes }) => ({ day, active, minutes }));
    db.rows.athletes = [{ id: "A", data: p, updated_at: "2027-01-01T08:00:00Z" }];
    db.rows.athlete_proposals = [{ id: "1", athlete_id: "A", kind: "days", race_id: null, was, value: was.map((d) => ({ ...d, active: d.day !== "venerdi" })), state: "open", created_at: "2027-01-01T07:00:00Z", answered_at: null, seen_at: null }];
    setActivePinia(createPinia());
    const s = useAthletesStore();
    await s.loadAthletesFromSupabase();
    s.dbAvailable = true;
    s.openAthlete("A");
    useSettleProposals();
    await useProposalsStore().refresh();
  });
  const put = () => { const [s, q] = [useAthletesStore(), useProposalsStore()]; q.apply(q.openOf("A")[0], s.currentProfile!, s.athletes.A); return s; };

  it("messa nella scheda e salvata, è accettata", async () => {
    const s = put();
    await settled();
    expect([state(), s.isDirty]).toEqual(["open", true]);
    await s.saveCurrent(); await settled();
    expect([state(), useProposalsStore().openOf("A").length]).toEqual(["accepted", 0]);
  });
  it("ritoccata prima di salvare vale lo stesso", async () => {
    const s = put();
    s.currentProfile!.constraints.days_available[4] = { ...s.currentProfile!.constraints.days_available[4], active: true, max_duration_minutes: 30 } as never;
    await s.saveCurrent(); await settled();
    expect(state()).toBe("accepted");
  });
  it("messa e poi annullata resta da decidere, anche se dopo si salva altro", async () => {
    const s = put();
    await settled();
    s.discardChanges(); await settled();
    s.currentProfile!.notes_free_text = "altro"; s.currentProfile!.constraints.days_available[0].max_duration_minutes = 45 as never;
    await s.saveCurrent(); await settled();
    expect(state()).toBe("open");
  });
  it("cambiata a mano senza toccare la richiesta, si chiude da sé", async () => {
    const s = useAthletesStore();
    s.currentProfile!.constraints.days_available.find((d) => d.day === "venerdi")!.active = false;
    await s.saveCurrent(); await settled();
    expect(state()).toBe("accepted");
  });
  it("«Lascia com'è» la chiude; ritirata nel frattempo non si risponde; senza rete resta", async () => {
    const q = useProposalsStore(), p = q.openOf("A")[0];
    db.down.add("athlete_proposals");
    expect(await q.answer(p, "refused")).toBe("failed");
    expect(q.openOf("A")).toHaveLength(1);
    db.down.clear();
    db.rows.athlete_proposals[0].state = "withdrawn";
    expect([await q.answer(p, "refused"), state()]).toEqual(["withdrawn", "withdrawn"]);
    db.rows.athlete_proposals[0].state = "open"; await q.refresh();
    expect([await q.answer(q.openOf("A")[0], "refused"), state(), q.openOf("A").length]).toEqual(["done", "refused", 0]);
  });
  it("messa, poi cambiato solo un altro giorno: resta da decidere", async () => {
    const s = put();
    Object.assign(s.currentProfile!.constraints.days_available.find((d) => d.day === "venerdi")!, { active: true });
    s.currentProfile!.constraints.days_available[0].max_duration_minutes = 45 as never;
    await s.saveCurrent(); await settled();
    expect(state()).toBe("open");
  });
  it("messa e non salvata, e intanto un altro dispositivo cambia quei giorni: resta da decidere", async () => {
    const s = put(), r = db.rows.athletes[0], card = r.data as ReturnType<typeof blankProfile>;
    await settled();
    card.constraints.days_available.find((d) => d.day === "venerdi")!.max_duration_minutes = 30 as never; r.updated_at = "2027-01-01T11:00:00Z";
    await s.loadAthletesFromSupabase(); await useProposalsStore().refresh(); await settled();
    expect(state()).toBe("open");
  });
  it("«Annulla», «Rimetti» e poi ritoccata: vale ancora come risposta", async () => {
    const s = put(), q = useProposalsStore();
    await settled();
    const [kept, applied] = [JSON.parse(JSON.stringify(s.currentProfile)), { ...q.applied }];
    s.discardChanges(); await settled();
    expect(q.applied).toEqual({});
    s.currentProfile = kept; Object.assign(q.applied, applied); await settled();
    Object.assign(s.currentProfile!.constraints.days_available.find((d) => d.day === "venerdi")!, { active: true, max_duration_minutes: 30 });
    await s.saveCurrent(); await settled();
    expect(state()).toBe("accepted");
  });
  it("intanto l'atleta l'ha riscritta: resta da decidere quella nuova, e il coach lo sa", async () => {
    const q = useProposalsStore(), rewrite = () => {
      const old = db.rows.athlete_proposals[0] as { value: { day: string }[]; was: object[] };
      Object.assign(old, { state: "withdrawn" });
      db.rows.athlete_proposals.push({ ...old, id: "2", state: "open", value: old.was.map((d) => ({ ...d, active: (d as { day: string }).day !== "sabato" })) });
    };
    const s = put(); await settled();
    rewrite();
    await s.saveCurrent(); await settled();
    expect([db.rows.athlete_proposals.map((p) => p.state), q.openOf("A").map((p) => p.id)]).toEqual([["withdrawn", "open"], ["2"]]);
    expect(showToast.mock.calls.map(([t]) => t)).toEqual([expect.stringMatching(/^Anna intanto ha cambiato la richiesta/)]);
    Object.assign(db.rows.athlete_proposals[0], { state: "open" }); const p = { ...q.openOf("A")[0], id: "1" };
    db.rows.athlete_proposals[0].state = "withdrawn";
    expect(await q.answer(p, "refused")).toBe("replaced");
  });
  it("messa e salvata, ma intanto l'atleta l'ha ritirata: il coach lo sa", async () => {
    const s = put(); await settled();
    db.rows.athlete_proposals[0].state = "withdrawn";
    await s.saveCurrent(); await settled();
    expect([state(), showToast.mock.calls.length]).toEqual(["withdrawn", 1]);
    expect(showToast.mock.calls[0][0]).toMatch(/^Anna intanto ha ritirato la richiesta/);
  });
});
