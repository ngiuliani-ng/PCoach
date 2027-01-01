// Testo del feedback e riletture (ADR 0107): una correzione non si perde, una risposta in ritardo non la copre.
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, fakeSupabase } from "./fakeDb";

vi.mock("../services/supabase", () => fakeSupabase);
vi.mock("../composables/useToast", () => ({ showToast: vi.fn() }));
vi.mock("../services/feedback", () => ({}));
const { useReviewsStore } = await import("./reviews");

const review = { id: "r1", athlete_id: "A", period_start: "2026-10-05", period_end: "2026-10-11", revision: 1, status: "draft", output_text: "Di Claude", coach_text: null, coach_text_at: null };
describe("feedback", () => {
  beforeEach(async () => {
    setActivePinia(createPinia());
    db.reset();
    db.rows.weekly_reviews = [{ ...review }];
    await useReviewsStore().load("A");
  });

  it("accesso scaduto: la correzione resta da salvare, e l'elenco non si svuota", async () => {
    const s = useReviewsStore();
    db.signedIn = false;
    s.editText("r1", "Del coach");
    expect(await s.flushText("r1", true)).toBe(false);
    expect([await s.refresh(), s.reviews.length, s.texts.r1, s.hasUnsavedText]).toEqual([false, 1, "Del coach", true]);
    db.signedIn = true;
    expect(await s.flushText("r1")).toBe(true);
    await s.refresh();
    expect([db.rows.weekly_reviews[0].coach_text, s.texts.r1]).toEqual(["Del coach", "Del coach"]);
  });

  it("una lettura partita prima di una correzione non rimette il testo di prima", async () => {
    const s = useReviewsStore();
    let free = () => {};
    const late = new Promise<void>((r) => { free = r; });
    db.readGate = late;
    const reading = s.refresh();
    await Promise.resolve().then(() => {}); // la lettura parte, e vede i dati di adesso
    db.readGate = null;
    s.editText("r1", "Del coach");
    await s.flushText("r1");
    free();
    expect(await reading).toBe(true);
    expect([s.texts.r1, s.reviews[0].coach_text]).toEqual(["Del coach", "Del coach"]);
  });
});
