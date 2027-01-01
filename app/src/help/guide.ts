// «Come funziona», la «i» accanto al titolo di ogni parte della Scheda, delle Impostazioni e del Feedback (ADR 0035, 0095): le spiegazioni
// per intero, chiuse finche' non si chiedono (PartGuide.vue). Ogni voce prende il testo da FIELD_HELP, l'unica fonte dei
// testi d'aiuto.
import type { FieldHelpKey } from "./fieldHelp";

export interface GuideEntry {
  /** Nome del campo o del gruppo di campi, come compare nella pagina. */
  label: string;
  help: FieldHelpKey;
}

export const GUIDES = {
  "profilo-identita": [
    { label: "Dati inviati a Claude", help: "identity" },
    { label: "Email", help: "identity.email" }
  ],
  "profilo-intervals": [
    { label: "Chiave API di Intervals.icu", help: "integrations.intervals_icu_api_key" }
  ],
  "profilo-discipline": [
    { label: "Livello, anni di pratica e volume", help: "disciplines" }
  ],
  "profilo-soglie": [
    { label: "Sistema di zone", help: "physiological_thresholds.running.zone_system" },
    { label: "Rilevazioni", help: "physiological_thresholds" }
  ],
  "profilo-stato": [
    { label: "Fattori di vita e nota", help: "training_status.lifestyle_factors" }
  ],
  "profilo-obiettivi": [
    { label: "Periodizzazione", help: "goals.periodization_model" },
    { label: "Eventi target e tapering", help: "goals.target_events" }
  ],
  "profilo-vincoli": [
    { label: "Giorni, durata massima e attività prevista", help: "constraints.days_available" },
    { label: "Sessioni a settimana", help: "constraints.sessions_per_week_target" }
  ],
  "profilo-metodologia": [
    { label: "Distribuzione dell'intensità", help: "methodology_preferences.intensity_distribution_model" },
    { label: "Settimane di carico e di scarico", help: "methodology_preferences.load_deload_pattern" },
    { label: "Aumento e calo del carico", help: "methodology_preferences.load_increase_min_pct" }
  ],
  "profilo-note": [
    { label: "Note libere", help: "notes_free_text" }
  ],
  "feedback": [
    { label: "Come funziona", help: "review.flow" },
    { label: "Aderenza", help: "review.adherence" },
    { label: "Com'è andata", help: "review.verdict" },
    { label: "Riduci la settimana", help: "review.reduce" },
    { label: "Intensità bassa, media e alta", help: "review.intensity" }
  ],
  "impostazioni-claude": [
    { label: "Chiave e modello", help: "settings.claude_api_key" },
    { label: "Preferenze per generare il piano", help: "settings.plan_generation_prompt_template" }
  ],
  "impostazioni-feedback": [
    { label: "Ora del lunedì e fuso orario", help: "settings.weekly_feedback_schedule" },
    { label: "Tono del feedback", help: "settings.weekly_feedback_prompt_template" }
  ],
  "impostazioni-minuti": [
    { label: "Tapering, gara e settimana ridotta", help: "settings.load_rules" },
    { label: "Riscaldamento minimo e massimo", help: "settings.warmup_max" }
  ],
  "impostazioni-classificazione": [
    { label: "Sedute e scostamenti", help: "settings.feedback_params" },
    { label: "Qualità dei dati", help: "settings.data_quality" }
  ],
  "impostazioni-modelli": [
    { label: "Limiti delle zone", help: "settings.zone_models" },
    { label: "Intensità bassa, media e alta", help: "settings.intensity_domains" },
    { label: "Sweet Spot (SS)", help: "settings.sweet_spot" },
    { label: "Fonti dei modelli", help: "settings.zone_sources" }
  ]
} satisfies Record<string, GuideEntry[]>;

export type GuideKey = keyof typeof GUIDES;
