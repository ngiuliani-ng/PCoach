// Guida di ogni gruppo di dati (decisione del coach D-04, ADR 0035): come in Garmin Connect, le
// spiegazioni non stanno sotto i campi ma in un pannello aperto dall'icona Info della sezione. Ogni voce
// prende il testo da FIELD_HELP, l'unica fonte dei testi d'aiuto.
import type { FieldHelpKey } from "./fieldHelp";

export interface GuideEntry {
  /** Nome del campo o del gruppo di campi, come compare nella pagina. */
  label: string;
  help: FieldHelpKey;
}

export interface Guide {
  title: string;
  entries: GuideEntry[];
}

export const GUIDES = {
  "profilo-identita": { title: "Identità", entries: [
    { label: "Dati inviati a Claude", help: "identity" },
    { label: "Email", help: "identity.email" }
  ] },
  "profilo-intervals": { title: "Intervals.icu", entries: [
    { label: "Chiave API di Intervals.icu", help: "integrations.intervals_icu_api_key" }
  ] },
  "profilo-discipline": { title: "Discipline", entries: [
    { label: "Livello, anni di pratica e volume", help: "disciplines" }
  ] },
  "profilo-soglie": { title: "Soglie e zone", entries: [
    { label: "Sistema di zone", help: "physiological_thresholds.running.zone_system" },
    { label: "Rilevazioni", help: "physiological_thresholds" }
  ] },
  "profilo-stato": { title: "Fattori di vita", entries: [
    { label: "Fattori di vita e nota", help: "training_status.lifestyle_factors" }
  ] },
  "profilo-obiettivi": { title: "Obiettivi", entries: [
    { label: "Periodizzazione", help: "goals.periodization_model" },
    { label: "Eventi target e tapering", help: "goals.target_events" }
  ] },
  "profilo-vincoli": { title: "Vincoli e disponibilità", entries: [
    { label: "Giorni, durata massima e attività prevista", help: "constraints.days_available" },
    { label: "Sessioni a settimana", help: "constraints.sessions_per_week_target" }
  ] },
  "profilo-metodologia": { title: "Metodologia", entries: [
    { label: "Distribuzione dell'intensità", help: "methodology_preferences.intensity_distribution_model" },
    { label: "Settimane di carico e di scarico", help: "methodology_preferences.load_deload_pattern" },
    { label: "Aumento e calo del carico", help: "methodology_preferences.load_increase_min_pct" }
  ] },
  "profilo-note": { title: "Note libere", entries: [
    { label: "Note libere", help: "notes_free_text" }
  ] },
  // Il giro intero, un passo per voce (ADR 0085): dal menu «Piano» e dalla pagina senza piano.
  "piano": { title: "Come si fa un piano", entries: [
    { label: "1. Controlla il Profilo", help: "plan.how.profile" },
    { label: "2. Scegli il periodo", help: "plan.how.period" },
    { label: "3. Decidi i minuti", help: "plan.how.minutes" },
    { label: "4. Dai le indicazioni a Claude", help: "plan.how.claude" },
    { label: "5. Controlla la proposta", help: "plan.how.preview" },
    { label: "6. Applica e invia", help: "plan.how.send" },
    { label: "7. Ogni lunedì, leggi il feedback", help: "plan.how.monday" }
  ] },
  "feedback": { title: "Feedback settimanale", entries: [
    { label: "Come funziona", help: "review.flow" },
    { label: "Aderenza", help: "review.adherence" },
    { label: "Com'è andata", help: "review.verdict" },
    { label: "Riduci la settimana", help: "review.reduce" },
    { label: "Intensità bassa, media e alta", help: "review.intensity" }
  ] },
  "impostazioni-claude": { title: "Claude e generazione", entries: [
    { label: "Chiave e modello", help: "settings.claude_api_key" },
    { label: "Preferenze per generare il piano", help: "settings.plan_generation_prompt_template" }
  ] },
  "impostazioni-feedback": { title: "Feedback settimanale", entries: [
    { label: "Ora del lunedì e fuso orario", help: "settings.weekly_feedback_schedule" },
    { label: "Tono del feedback", help: "settings.weekly_feedback_prompt_template" }
  ] },
  "impostazioni-minuti": { title: "Minuti e carico", entries: [
    { label: "Tapering, gara e settimana ridotta", help: "settings.load_rules" },
    { label: "Riscaldamento minimo e massimo", help: "settings.warmup_max" }
  ] },
  "impostazioni-classificazione": { title: "Classificazione delle sedute", entries: [
    { label: "Sedute e scostamenti", help: "settings.feedback_params" },
    { label: "Qualità dei dati", help: "settings.data_quality" }
  ] },
  "impostazioni-modelli": { title: "Modelli di zone", entries: [
    { label: "Limiti delle zone", help: "settings.zone_models" },
    { label: "Intensità bassa, media e alta", help: "settings.intensity_domains" },
    { label: "Sweet Spot (SS)", help: "settings.sweet_spot" },
    { label: "Fonti dei modelli", help: "settings.zone_sources" }
  ] }
} satisfies Record<string, Guide>;

export type GuideKey = keyof typeof GUIDES;

export const isGuideKey = (v: string | null): v is GuideKey => !!v && v in GUIDES;
