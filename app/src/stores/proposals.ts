// Che cosa gli atleti chiedono di cambiare nella loro scheda (ADR 0104), letto dal coach. Qui si scrive solo la risposta: la
// scheda la cambia il coach, e quando la salva con dentro la richiesta la risposta e' gia' data.
import { defineStore } from "pinia";
import { PROPOSAL_COLUMNS, sameThing } from "@shared/access/proposals.ts";
import { type CoachProposal, applyProposal, isAlready, isTouched } from "../domain/proposals";
import type { AthleteTrainingProfile } from "../schema/types.generated";
import { supabase } from "../services/supabase";

/** Vale solo l'ultima lettura partita, anche se una prima arriva dopo. */
let reads = 0;
/** Un giro alla volta: ogni richiesta si chiude una volta sola, e il giro di un «Salva» non si salta. */
let settling: Promise<unknown> = Promise.resolve();

export const useProposalsStore = defineStore("proposals", {
  state: () => ({
    /** Quelle aperte, e quelle chiuse da questa pagina. */
    rows: [] as CoachProposal[],
    /** Messe nella scheda e non ancora salvate: com'era la scheda salvata in quel momento. Salvandola sono accettate, anche ritoccate. */
    applied: {} as Record<string, AthleteTrainingProfile>,
    readAt: 0
  }),
  getters: {
    openOf: (state) => (athleteId: string | null | undefined): CoachProposal[] => state.rows.filter((p) => p.athlete_id === athleteId && p.state === "open")
  },
  actions: {
    /** «Esci»: via i dati dalla memoria, anche quelli di una lettura gia' partita. */
    forget() {
      reads++;
      this.$reset();
    },
    async refresh(): Promise<void> {
      if (!supabase) return;
      const mine = ++reads;
      const { data, error } = await supabase.from("athlete_proposals").select(`${PROPOSAL_COLUMNS}, athlete_id`).eq("state", "open").order("created_at");
      if (mine !== reads || error) return;
      const open = (data ?? []) as unknown as CoachProposal[];
      this.rows = [...open, ...this.rows.filter((p) => p.state !== "open" && !open.some((x) => x.id === p.id))];
      this.readAt = performance.now();
    },
    /** Nel frattempo l'atleta puo' averla ritirata (`withdrawn`), o riscritta (`replaced`): quella nuova e' gia' fra le aperte. */
    async answer(p: CoachProposal, state: "accepted" | "refused"): Promise<"done" | "withdrawn" | "replaced" | "failed"> {
      if (!supabase) return "failed";
      const patch = { state, answered_at: new Date().toISOString() };
      const { data, error } = await supabase.from("athlete_proposals").update(patch).eq("id", p.id).eq("state", "open").select("id");
      if (error) return "failed";
      delete this.applied[p.id];
      if (!data?.length) {
        const [{ data: now }] = await Promise.all([supabase.from("athlete_proposals").select("state").eq("id", p.id).maybeSingle(), this.refresh()]);
        return now?.state !== "withdrawn" ? "done" : this.openOf(p.athlete_id).some((x) => sameThing(x, p)) ? "replaced" : "withdrawn";
      }
      // Una lettura partita prima la riporterebbe aperta.
      reads++;
      this.rows = this.rows.map((x) => (x.id === p.id ? { ...x, ...patch } : x));
      return "done";
    },
    /** «Metti nella scheda»: nella scheda aperta, da salvare. */
    apply(p: CoachProposal, card: AthleteTrainingProfile, saved: AthleteTrainingProfile) {
      applyProposal(card, p);
      this.applied[p.id] = JSON.parse(JSON.stringify(saved));
    },
    /**
     * Dopo un salvataggio, o una lettura: accettate quelle che la scheda salvata contiene. `here`: l'ha salvata questa pagina, e
     * allora valgono anche ritoccate. `dirty`: ci sono modifiche ancora da salvare. Torna che fine hanno fatto quelle messe nella
     * scheda e salvate, se intanto l'atleta le ha ritirate o riscritte.
     */
    async settle(athleteId: string | null | undefined, saved: AthleteTrainingProfile | undefined, dirty: boolean, here: boolean): Promise<("withdrawn" | "replaced")[]> {
      if (!saved) return [];
      const applied = { ...this.applied };
      const run = settling.then(async () => {
        const late: ("withdrawn" | "replaced")[] = [];
        for (const p of this.openOf(athleteId)) {
          const before = applied[p.id];
          if (isAlready(p, saved) || (before && here && isTouched(p, before, saved))) {
            const done = await this.answer(p, "accepted");
            if (before && (done === "withdrawn" || done === "replaced")) late.push(done);
          }
          // Messa e poi annullata: resta da decidere.
          else if (!dirty && this.applied[p.id] === before) delete this.applied[p.id];
        }
        return late;
      });
      settling = run.catch(() => {});
      return run;
    }
  }
});
