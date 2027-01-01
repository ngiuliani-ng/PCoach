// Store Pinia per le impostazioni app-wide, persistite nella riga unica app_settings (id=1).
// La chiave di Claude non si rilegge mai nel browser (ADR 0020): si sa solo se e' configurata
// (rpc claude_key_configured) e la si scrive solo quando il coach ne inserisce una nuova.
// Preferenze del piano e tono del feedback uguali al predefinito si salvano vuote, cosi' un
// miglioramento del predefinito nel codice arriva anche a chi non li ha personalizzati.
import { defineStore } from "pinia";
import { supabase, configured } from "../services/supabase";
import { DEFAULT_PLAN_PREFERENCES, DEFAULT_FEEDBACK_PROMPT, isLegacyPlanTemplate, type DayKey } from "../constants";
import { DEFAULT_FEEDBACK_PARAMS, resolveFeedbackParams, validateFeedbackParams, type FeedbackParams } from "@shared/feedback/params.ts";
import { resolveModel } from "@shared/claude/models.ts";
import { isValidTimeZone } from "@shared/feedback/period.ts";
import { DEFAULT_LOAD_RULES, resolveLoadRules, validateLoadRules, type LoadRules } from "../domain/loadRules";
import { DEFAULT_METHODOLOGY, resolveMethodology, validateMethodology, type Methodology } from "@shared/workouts/methodology.ts";
import { defaultZoneModels, resolveZoneModels, zoneModelsErrors, type ZoneModels } from "@shared/workouts/zoneModels.ts";

export interface AppSettings {
  /** Nuova chiave inserita dal coach in questa sessione; vuota = invariata. */
  claude_api_key: string;
  claude_model: string;
  /** Preferenze metodologiche del coach per la generazione (non il prompt intero). */
  plan_generation_prompt_template: string;
  weekly_feedback_prompt_template: string;
  weekly_feedback_day: DayKey;
  weekly_feedback_time: string;
  weekly_feedback_timezone: string;
  /** Soglie dell'analisi del feedback (ADR 0019). */
  feedback_params: FeedbackParams;
  /** Modelli di zone usati per allineare Intervals.icu a PCoach (ADR 0029). */
  zone_models: ZoneModels;
  /** «Minuti e carico»: tapering, settimane ridotte, rientro, riscaldamento massimo (ADR 0078). */
  load_rules: LoadRules;
  /** Metodologia per tutti (ADR 0095): nel database sta dentro `load_rules`, qui e' un campo suo. */
  methodology: Methodology;
  /** Chi tratta i dati e come contattarlo: l'atleta lo legge prima di accettare (ADR 0101). */
  privacy_name: string;
  privacy_contact: string;
}

/** Attesa prima di rileggere le Impostazioni dopo un errore. */
const RETRY_MS = 15_000;

/** Una lettura sola alla volta: una nuova, o «Esci», fa scartare quella di prima e il suo nuovo tentativo. */
let request = 0;
let retry: ReturnType<typeof setTimeout> | undefined;
/** Salvataggio in corso: un secondo «Salva» lo aspetta. */
let saving: Promise<{ ok: boolean; message: string }> | null = null;

const COLUMNS = "claude_model, plan_generation_prompt_template, weekly_feedback_prompt_template, weekly_feedback_day, weekly_feedback_time, weekly_feedback_timezone, feedback_params, zone_models, load_rules, privacy_name, privacy_contact";

function defaults(): AppSettings {
  return {
    claude_api_key: "",
    claude_model: resolveModel(),
    plan_generation_prompt_template: DEFAULT_PLAN_PREFERENCES,
    weekly_feedback_prompt_template: DEFAULT_FEEDBACK_PROMPT,
    weekly_feedback_day: "lunedi",
    weekly_feedback_time: "08:00",
    weekly_feedback_timezone: "Europe/Rome",
    feedback_params: { ...DEFAULT_FEEDBACK_PARAMS },
    zone_models: defaultZoneModels(),
    load_rules: { ...DEFAULT_LOAD_RULES },
    methodology: { ...DEFAULT_METHODOLOGY },
    privacy_name: "",
    privacy_contact: ""
  };
}

/** Testo da salvare: vuoto (null) se coincide con il predefinito. */
function unlessDefault(text: string, fallback: string): string | null {
  return text.trim() === fallback.trim() ? null : text;
}

export const useSettingsStore = defineStore("settings", {
  state: () => ({
    settings: defaults(),
    /** La chiave di Claude e' salvata nel database. */
    hasClaudeKey: false,
    /** Impostazioni lette dal database: senza, il salvataggio sovrascriverebbe i valori reali con i predefiniti. */
    loaded: false,
    loading: false,
    /** Lettura non riuscita: la pagina lo dice e offre «Riprova». */
    loadError: "",
    /** La riga delle Impostazioni c'e' gia' nel database. */
    hasRow: false,
    /** Salvataggi rifiutati: la pagina apre la parte da correggere a ogni nuovo tentativo. */
    rejectedAttempts: 0,
    /** Ultima versione letta o salvata, per riconoscere le modifiche non salvate. */
    baseline: JSON.stringify(defaults())
  }),
  getters: {
    /** I valori sono quelli veri: letti, oppure senza un database da cui leggerli. */
    ready: (s): boolean => s.loaded || !configured,
    isDirty: (s) => JSON.stringify(s.settings) !== s.baseline,
    /** Modelli di zone salvati (non le modifiche in corso in Impostazioni): quelli che legge il server. */
    savedZoneModels: (s): ZoneModels => resolveZoneModels((JSON.parse(s.baseline) as Partial<AppSettings>).zone_models),
    /** Regole di «Minuti e carico» salvate, non le modifiche in corso. */
    savedLoadRules: (s): LoadRules => resolveLoadRules((JSON.parse(s.baseline) as Partial<AppSettings>).load_rules),
    /** Metodologia per tutti salvata, non le modifiche in corso. */
    savedMethodology: (s): Methodology => resolveMethodology((JSON.parse(s.baseline) as Partial<AppSettings>).methodology),
    /** Nome e contatto salvati: senza, un atleta non si puo' invitare. */
    privacyReady: (s): boolean => { const b = JSON.parse(s.baseline) as Partial<AppSettings>; return !!b.privacy_name?.trim() && !!b.privacy_contact?.trim(); },
    /** Primo motivo per cui le impostazioni in modifica non si possono salvare, o "" se sono valide. */
    validationError: (s): string => {
      if (Object.keys(validateFeedbackParams(s.settings.feedback_params)).length) return "Correggi le soglie del feedback prima di salvare.";
      if (Object.keys(validateLoadRules(s.settings.load_rules)).length) return "Correggi i valori di «Minuti e carico» prima di salvare.";
      if (Object.keys(validateMethodology(s.settings.methodology)).length) return "Correggi la metodologia prima di salvare.";
      if (Object.keys(zoneModelsErrors(s.settings.zone_models)).length) return "Correggi i modelli di zone prima di salvare.";
      if (!isValidTimeZone(s.settings.weekly_feedback_timezone)) return "Scegli un fuso orario dall'elenco prima di salvare.";
      return "";
    }
  },
  actions: {
    /** Scarta le modifiche non salvate: tornano i valori letti o salvati per ultimi. */
    discardChanges() {
      this.settings = JSON.parse(this.baseline);
    },
    /** «Esci»: via i dati dalla memoria, e nessuna lettura di prima li riporta. */
    forget() {
      request++;
      clearTimeout(retry);
      this.$reset();
    },
    async load() {
      if (!configured || !supabase) return;
      clearTimeout(retry);
      const mine = ++request;
      this.loading = true;
      const [{ data, error }, key] = await Promise.all([
        supabase.from("app_settings").select(COLUMNS).eq("id", 1).maybeSingle(),
        supabase.rpc("claude_key_configured")
      ]);
      // Senza una sessione il database non da' un errore ma nessuna riga: non vuol dire «mai salvate».
      const failed = !!error || !!key.error || (!data && !(await supabase.auth.getSession()).data.session);
      if (mine !== request) return;
      this.loading = false;
      if (failed) {
        if (this.loaded) return;
        this.loadError = "Non riesco a leggere le Impostazioni: controlla la connessione e riprova.";
        // Senza, «Claude non configurato» e salvataggio fermo anche con tutto a posto: si riprova da soli.
        retry = setTimeout(() => void this.load(), RETRY_MS);
        return;
      }
      this.loadError = "";
      // Nuovo accesso dopo una sessione scaduta: le modifiche in corso restano.
      if (this.loaded && this.isDirty) return;
      const fallback = defaults();
      const row = (data ?? {}) as Record<string, unknown> & Partial<AppSettings>;
      const planPrefs = row.plan_generation_prompt_template;
      this.settings = {
        claude_api_key: "",
        claude_model: resolveModel(row.claude_model),
        plan_generation_prompt_template: planPrefs && !isLegacyPlanTemplate(planPrefs) ? planPrefs : DEFAULT_PLAN_PREFERENCES,
        weekly_feedback_prompt_template: row.weekly_feedback_prompt_template ?? DEFAULT_FEEDBACK_PROMPT,
        weekly_feedback_day: row.weekly_feedback_day ?? fallback.weekly_feedback_day,
        // Conta solo l'ora: i minuti non sono mai stati usati dall'esecuzione oraria.
        weekly_feedback_time: `${(row.weekly_feedback_time ?? fallback.weekly_feedback_time).slice(0, 2)}:00`,
        weekly_feedback_timezone: row.weekly_feedback_timezone ?? fallback.weekly_feedback_timezone,
        feedback_params: resolveFeedbackParams(row.feedback_params),
        zone_models: resolveZoneModels(row.zone_models),
        load_rules: resolveLoadRules(row.load_rules),
        methodology: resolveMethodology((row.load_rules as { methodology?: unknown } | null)?.methodology),
        privacy_name: row.privacy_name ?? "",
        privacy_contact: row.privacy_contact ?? ""
      };
      this.hasClaudeKey = key.data === true;
      this.hasRow = !!data;
      this.baseline = JSON.stringify(this.settings);
      this.loaded = true;
    },
    /** Un salvataggio alla volta: il secondo aspetta, e scrive solo se nel frattempo e' cambiato altro. */
    async save(): Promise<{ ok: boolean; message: string }> {
      if (saving) {
        const first = await saving;
        return first.ok && this.isDirty ? this.save() : first;
      }
      saving = this.write().finally(() => { saving = null; });
      return saving;
    },
    async write(): Promise<{ ok: boolean; message: string }> {
      if (!configured || !supabase) {
        return { ok: false, message: "Impossibile salvare: Supabase non configurato." };
      }
      if (!this.loaded) {
        return { ok: false, message: "Impostazioni non ancora lette: riprova fra poco." };
      }
      if (this.validationError) {
        this.rejectedAttempts++;
        return { ok: false, message: this.validationError };
      }
      const sent = JSON.stringify({ ...this.settings, claude_api_key: "" });
      const { claude_api_key, methodology, ...rest } = this.settings;
      const newKey = claude_api_key.trim();
      const row: Record<string, unknown> = {
        ...rest,
        load_rules: { ...rest.load_rules, methodology },
        // Il giorno non si sceglie piu' (decisione D-11): resta il lunedi' anche nel database.
        weekly_feedback_day: "lunedi",
        plan_generation_prompt_template: unlessDefault(rest.plan_generation_prompt_template, DEFAULT_PLAN_PREFERENCES),
        weekly_feedback_prompt_template: unlessDefault(rest.weekly_feedback_prompt_template, DEFAULT_FEEDBACK_PROMPT),
        privacy_name: rest.privacy_name.trim() || null,
        privacy_contact: rest.privacy_contact.trim() || null
      };
      // Solo cio' che e' cambiato: un'altra finestra puo' aver salvato il resto.
      const was = JSON.parse(this.baseline) as AppSettings;
      const differs = (k: keyof AppSettings) => JSON.stringify(this.settings[k]) !== JSON.stringify(was[k]);
      if (this.hasRow) for (const k of Object.keys(rest) as (keyof typeof rest)[]) if (k !== "weekly_feedback_day" && !differs(k) && !(k === "load_rules" && differs("methodology"))) delete row[k];
      if (newKey) row.claude_api_key = newKey;
      const table = supabase.from("app_settings");
      const { data, error } = await (this.hasRow ? table.update(row).eq("id", 1) : table.upsert({ id: 1, ...row })).select("id");
      if (error || !data?.length) return { ok: false, message: "Impostazioni non salvate: il server non ha risposto. Le modifiche restano qui: riprova." };
      this.hasRow = true;
      if (newKey) this.hasClaudeKey = true;
      // Anche una chiave di soli spazi: non e' una chiave, e resterebbe da salvare per sempre.
      if (this.settings.claude_api_key === claude_api_key) this.settings.claude_api_key = "";
      // Cio' che si e' scritto durante il salvataggio resta da salvare.
      this.baseline = sent;
      return { ok: true, message: "Impostazioni salvate." };
    }
  }
});
