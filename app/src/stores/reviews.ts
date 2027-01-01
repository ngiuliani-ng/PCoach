// Store delle valutazioni settimanali dell'atleta aperto (ADR 0019). Le righe si leggono da
// weekly_reviews (RLS del coach); le azioni passano dalla Edge Function weekly-feedback, che
// esegue analisi e testo; «Approva» fissa il messaggio definitivo per l'atleta.
import { defineStore } from "pinia";
import { supabase } from "../services/supabase";
import * as api from "../services/feedback";
import { showToast } from "../composables/useToast";
import { keptReason } from "../domain/claudeErrors";
import { messageText } from "../domain/reviewMessage";
import type { FeedbackInput } from "@shared/feedback/contract.ts";
import type { FeedbackOutput } from "@shared/feedback/output.ts";
import type { ReviewStatus } from "@shared/feedback/pipeline.ts";

export interface ReviewRecord {
  id: string;
  athlete_id: string;
  period_start: string;
  period_end: string;
  revision: number;
  status: ReviewStatus;
  skip_reason: string | null;
  input: FeedbackInput | null;
  output: FeedbackOutput | null;
  output_text: string | null;
  /** Testo corretto dal coach, salvato in automatico (ADR 0038): di una bozza, o di un messaggio approvato e non ancora approvato di nuovo (ADR 0093). */
  coach_text: string | null;
  coach_text_at: string | null;
  model: string | null;
  error: string | null;
  attempts: number;
  approved_at: string | null;
  generated_at: string | null;
  created_at: string;
}

const COLUMNS =
  "id, athlete_id, period_start, period_end, revision, status, skip_reason, input, output, output_text, coach_text, coach_text_at, model, error, attempts, approved_at, generated_at, created_at";

export type ActionResult = { ok: boolean; message: string };

/** Stato del testo di una bozza non ancora salvato: in attesa del salvataggio automatico, in corso, fallito. */
export type TextState = "pending" | "saving" | "failed";
/** Attesa dopo l'ultima battuta prima di salvare il testo (ADR 0038). */
export const TEXT_SAVE_DELAY_MS = 1000;
const NOT_READ = "Non riesco a leggere i feedback: controlla la connessione e riprova.";
const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** Salvataggi del testo partiti e non ancora finiti: l'approvazione li aspetta. */
const writing = new Map<string, Promise<unknown>>();
/** Letture partite e scritture finite: una risposta in ritardo non rimette cio' che c'era prima. */
let reads = 0, writes = 0;
/** Bozze per cui l'errore di salvataggio e' gia' stato mostrato: non si ripete a ogni nuovo tentativo. */
const notified = new Set<string>();

export const useReviewsStore = defineStore("reviews", {
  state: () => ({
    athleteId: null as string | null,
    reviews: [] as ReviewRecord[],
    loading: false,
    /** Lettura non riuscita: non vuol dire «nessun feedback» (ADR 0088). */
    loadError: "",
    /** La pagina aperta mostra gli ultimi letti: la rilettura non e' riuscita. */
    stale: false,
    /** Id della valutazione su cui e' in corso un'azione. */
    busy: null as string | null,
    /** Testo mostrato nel campo di ogni bozza: quello del coach se l'ha corretto, altrimenti quello di Claude. */
    texts: {} as Record<string, string>,
    /** Bozze con il testo non ancora salvato (ADR 0038): la nuvola diventa rossa e l'uscita chiede conferma. */
    unsavedText: {} as Record<string, TextState>
  }),
  getters: {
    /** Valutazioni correnti (non sostituite), dalla settimana piu' recente. */
    current: (s) => s.reviews.filter((r) => r.status !== "superseded"),
    toReview: (s) => s.reviews.filter((r) => r.status === "draft").length,
    hasUnsavedText: (s) => Object.keys(s.unsavedText).length > 0
  },
  actions: {
    async load(athleteId: string | null) {
      this.athleteId = athleteId;
      this.reviews = [];
      this.loadError = "";
      if (!athleteId || !supabase) return;
      this.loading = true;
      reads++;
      const { data, error } = await supabase.from("weekly_reviews").select(COLUMNS).eq("athlete_id", athleteId)
        .order("period_start", { ascending: false }).order("revision", { ascending: false }).limit(60);
      if (this.athleteId !== athleteId) return; // nel frattempo e' stato aperto un altro atleta
      this.loading = false;
      this.loadError = error ? NOT_READ : "";
      if (!error) this.setRows((data ?? []) as ReviewRecord[]);
    },
    /** Rilegge le valutazioni senza svuotare l'elenco (aggiornamento in background). */
    /** Righe lette dal database; il testo di una bozza non ancora salvato resta quello del campo. */
    setRows(rows: ReviewRecord[]) {
      this.reviews = rows;
      for (const r of rows) {
        if ((r.status === "draft" || r.status === "approved") && !this.unsavedText[r.id]) this.texts[r.id] = messageText(r);
      }
    },
    /** Il coach scrive nel campo: si salva un secondo dopo l'ultima battuta. */
    editText(id: string, text: string) {
      this.texts[id] = text;
      if (this.unsavedText[id] !== "saving") this.unsavedText[id] = "pending";
      clearTimeout(timers.get(id));
      timers.set(id, setTimeout(() => void this.saveText(id), TEXT_SAVE_DELAY_MS));
    },
    /** Salva subito (uscita dal campo, uscita dalla scheda). true se il testo e' salvato. */
    async flushText(id: string, quiet = false): Promise<boolean> {
      clearTimeout(timers.get(id));
      timers.delete(id);
      if (!this.unsavedText[id]) return true;
      return this.saveText(id, quiet);
    },
    /** Uscita dalla scheda: senza messaggio d'errore, perche' lo dice la domanda che segue. */
    async flushAllTexts(): Promise<boolean> {
      const results = await Promise.all(Object.keys(this.unsavedText).map((id) => this.flushText(id, true)));
      return results.every(Boolean);
    },
    /**
     * Scrive il testo del coach (RLS del coach) sulla bozza, o su un messaggio approvato che sta correggendo: li' vale
     * dopo «Salva e copia» (ADR 0093). Uguale a quello di partenza: coach_text torna null, cioe' «non corretto». Una
     * versione nel frattempo rigenerata non e' un errore: il testo non serve piu'.
     */
    async saveText(id: string, quiet = false): Promise<boolean> {
      clearTimeout(timers.get(id));
      timers.delete(id);
      const row = this.reviews.find((r) => r.id === id);
      if (!supabase || !row) { delete this.unsavedText[id]; return true; }
      const text = this.texts[id] ?? "";
      this.unsavedText[id] = "saving";
      const coachText = text === (row.output_text ?? "") ? null : text;
      // L'orologio di questo dispositivo puo' essere indietro: una correzione viene sempre dopo l'approvazione.
      const at = Math.max(Date.now(), row.status === "approved" && row.approved_at ? Date.parse(row.approved_at) + 1000 : 0);
      const sent = Promise.resolve(supabase.from("weekly_reviews")
        .update({ coach_text: coachText, coach_text_at: coachText === null ? null : new Date(at).toISOString() })
        .eq("id", id).eq("status", row.status === "approved" ? "approved" : "draft").select("id, coach_text, coach_text_at"));
      writing.set(id, sent);
      const { data, error } = await sent;
      writes++;
      if (writing.get(id) === sent) writing.delete(id);
      // Approvato o riscritto mentre si salvava: il campo non c'e' piu', e un testo vuoto non va salvato.
      if (this.texts[id] === undefined) return true;
      if (error) {
        this.unsavedText[id] = "failed";
        // Il dettaglio tecnico va in console, non nel messaggio (audit A-19).
        console.warn("Salvataggio del testo del feedback non riuscito:", error.message);
        if (!quiet && !notified.has(id)) showToast("Testo del feedback non salvato: riprovo alla prossima modifica. Se il problema resta, controlla la connessione.", "error");
        notified.add(id);
        return false;
      }
      const saved = (data ?? [])[0] as Pick<ReviewRecord, "coach_text" | "coach_text_at"> | undefined;
      // Nel frattempo l'elenco puo' essere stato riletto: si aggiorna la riga di adesso.
      if (saved) Object.assign(this.reviews.find((r) => r.id === id) ?? row, saved);
      // Nuove battute durante il salvataggio: si risalva.
      if ((this.texts[id] ?? "") !== text) {
        this.unsavedText[id] = "pending";
        return this.saveText(id, quiet);
      }
      delete this.unsavedText[id];
      notified.delete(id);
      // Nessuna riga: la bozza e' stata approvata o riscritta. Se non l'ha approvata il coach, il testo non e' salvato: lo si dice.
      if (!saved && !this.busy) {
        await this.refresh();
        const now = this.reviews.find((r) => r.id === id);
        if (now && now.status !== "approved" && !quiet) showToast("Questo feedback è stato riscritto nel frattempo: l'ultima modifica al testo non è salvata.", "error");
      }
      return true;
    },
    /** Uscita senza salvare: si torna al testo salvato sul server. */
    discardTexts() {
      for (const id of Object.keys(this.unsavedText)) {
        clearTimeout(timers.get(id));
        timers.delete(id);
        const row = this.reviews.find((r) => r.id === id);
        if (row) this.texts[id] = messageText(row);
      }
      this.unsavedText = {};
      notified.clear();
    },
    /** Il testo della bozza e' diverso da quello di Claude (correzioni del coach). */
    isEdited(id: string): boolean {
      const row = this.reviews.find((r) => r.id === id);
      return !!row && (this.texts[id] ?? "") !== (row.output_text ?? "");
    },
    forgetText(id: string) {
      clearTimeout(timers.get(id));
      timers.delete(id);
      notified.delete(id);
      delete this.unsavedText[id];
      delete this.texts[id];
    },
    async refresh(): Promise<boolean> {
      if (!this.athleteId || !supabase) return true;
      const id = this.athleteId, mine = ++reads, wrote = writes;
      const { data, error } = await supabase.from("weekly_reviews").select(COLUMNS).eq("athlete_id", id)
        .order("period_start", { ascending: false }).order("revision", { ascending: false }).limit(60);
      if (this.athleteId !== id || mine !== reads) return !error; // ne e' partita un'altra dopo
      if (!error && wrote !== writes) return this.refresh();
      if (!error) {
        this.loadError = "";
        this.setRows((data ?? []) as ReviewRecord[]);
      }
      return !error;
    },
    async run(key: string, action: () => ReturnType<typeof api.regenerateReview>,success: (status: string) => string): Promise<ActionResult> {
      this.busy = key;
      try {
        const res = await action();
        writes++;
        // Senza svuotare l'elenco: la pagina resta dov'e' e l'esito si vede dove si e' premuto (ADR 0088).
        if (!(await this.refresh())) this.loadError = NOT_READ;
        return res.ok ? { ok: true, message: success(res.data.status) } : { ok: false, message: res.code === "kept" ? keptMessage(res.error) : res.error };
      } finally {
        this.busy = null;
      }
    },
    /**
     * Ultime analisi settimanali concluse prima di una data, anche non approvate: i dati sono calcolati
     * da PCoach e servono alla generazione successiva (decisione D-09). Solo il contratto, non il testo.
     */
    async analysesBefore(athleteId: string, date: string, limit: number): Promise<{ period_start: string; period_end: string; input: FeedbackInput }[]> {
      if (!supabase) return [];
      const { data } = await supabase.from("weekly_reviews").select("period_start, period_end, input")
        .eq("athlete_id", athleteId).neq("status", "superseded").not("input", "is", null).lt("period_end", date)
        .order("period_start", { ascending: false }).limit(limit);
      return (data ?? []) as { period_start: string; period_end: string; input: FeedbackInput }[];
    },
    /** Il testo corretto dal coach si scarta solo se la rigenerazione riesce (audit FB-01). */
    async regenerate(reviewId: string, note = "") {
      // Il testo di adesso resta nella versione di prima, e si puo' riprendere (ADR 0093): prima si salva.
      if (!(await this.flushText(reviewId, true))) return { ok: false, message: "Il testo di adesso non è salvato: controlla la connessione e riprova." };
      const res = await this.run(reviewId, () => api.regenerateReview(reviewId, note), statusMessage);
      if (res.ok) this.forgetText(reviewId);
      else if (this.unsavedText[reviewId] === "pending") void this.saveText(reviewId);
      return res;
    },
    retry(reviewId: string) {
      return this.run(reviewId, () => api.retryReview(reviewId), statusMessage);
    },
    async approve(reviewId: string, text: string) {
      clearTimeout(timers.get(reviewId));
      const row = this.reviews.find((r) => r.id === reviewId);
      const seen = row?.status === "approved" ? row.approved_at : null;
      const res = await this.run(reviewId, async () => { await writing.get(reviewId); return api.approveReview(reviewId, text, seen); }, () => "Feedback approvato.");
      if (res.ok) this.forgetText(reviewId);
      return res;
    }
  }
});

/** «Rigenera» non riuscito: perche', e che il messaggio c'e' ancora (ADR 0089). */
const keptMessage = (reason: string) => `Messaggio non riscritto. ${keptReason(reason)} Resta quello di prima.`;

function statusMessage(status: string): string {
  if (status === "draft") return "Feedback pronto da approvare.";
  if (status === "approved") return "Questa settimana ha già un feedback approvato: per rifarlo usa «Rigenera».";
  if (status === "skipped") return "Niente da valutare: in quella settimana nessuna seduta è arrivata all'atleta, oppure era assente.";
  if (status === "analysis_failed" || status === "generation_failed") return "Valutazione non riuscita: vedi il dettaglio.";
  return "Feedback in preparazione: compare qui appena è pronto.";
}
