// File generato automaticamente da athlete_profile.schema.json. Non modificare a mano.\n// Rigenerare con: npm run gen:types

/**
 * Profilo completo di un atleta ai fini della programmazione dell'allenamento. Compilato manualmente dal coach. Le sedute di allenamento non fanno parte della scheda: vivono in tabelle proprie (vedi docs/modello-dati.md).
 */
export interface AthleteTrainingProfile {
  /**
   * Versione dello schema, per gestire migrazioni future.
   */
  schema_version: string;
  /**
   * Metadati sulla scheda stessa, non sull'atleta.
   */
  meta: {
    /**
     * Codice univoco generato alla creazione, non derivato dal nome.
     */
    athlete_id: string;
    /**
     * Identificativo del coach che gestisce il piano.
     */
    coach_id?: string;
    created_at: string;
    updated_at: string;
    /**
     * Origine principale dei dati compilati in questa scheda.
     */
    data_source?: "manual" | "garmin_export" | "intervals_icu_api" | "mixed";
    [k: string]: unknown;
  };
  /**
   * Dati anagrafici rilevanti per calcolo carichi/zone (non dati sensibili).
   */
  identity: {
    nome?: string;
    cognome?: string;
    /**
     * Recapito dell'atleta per il coach: PCoach non lo usa e non va a Claude.
     */
    email?: string;
    /**
     * A Claude va solo l'età che ne deriva, non l'anno.
     */
    birth_year?: number;
    /**
     * Contesto per Claude nella generazione. Opzionale.
     */
    biological_sex?: "male" | "female" | "unspecified";
    /**
     * Non più nella scheda né inviata a Claude: resta nelle schede che la hanno.
     */
    height_cm?: number;
    /**
     * Utile per calcolo W/kg in bici e per monitorare variazioni di peso ai fini della performance.
     */
    weight_kg?: number;
    [k: string]: unknown;
  };
  /**
   * Una voce per ogni sport praticato dall'atleta.
   */
  disciplines: {
    /**
     * Discipline di allenamento con volume proprio. Il triathlon non è qui: è nuoto+bici+corsa, già rappresentabili come tre righe separate.
     */
    sport: "running" | "cycling" | "swimming" | "strength";
    level: "principiante" | "intermedio" | "avanzato" | "esperto_agonista";
    /**
     * Anni di pratica scritti a mano nelle schede senza practicing_since.
     */
    years_practice?: number;
    /**
     * Anno in cui ha iniziato: a Claude vanno gli anni che ne derivano.
     */
    practicing_since?: number;
    /**
     * Non più nella scheda né inviato a Claude, che riceve lo storico delle attività: resta nelle schede che lo hanno.
     */
    current_weekly_volume?: {
      value?: number;
      unit?: "km" | "ore" | "sessioni";
      [k: string]: unknown;
    };
    /**
     * Non più nella scheda né inviato a Claude: resta nelle schede che lo hanno.
     */
    peak_weekly_volume_last_12_months?: {
      value?: number;
      unit?: "km" | "ore" | "sessioni";
      [k: string]: unknown;
    };
    [k: string]: unknown;
  }[];
  /**
   * Soglie per ciascuno sport. 'zone_system' è il sistema di zone dell'atleta (5 o 7): le sedute di quello sport usano solo le zone da Z1 a quel numero, come su Intervals.icu; 'thresholds_log' è uno storico datato: ogni valore vale dall'ultima voce che lo contiene, e un campo vuoto vuol dire «come prima».
   */
  physiological_thresholds?: {
    running?: {
      zone_system?: "5-zone" | "7-zone";
      /**
       * Misura delle corse facili: passo (anche se assente) o frequenza cardiaca. Le altre restano a passo.
       */
      measure?: "pace" | "hr";
      /**
       * Una voce per ogni rilevazione/test nel tempo. Il valore attuale è quella con la data più recente.
       */
      thresholds_log?: (LoggedEntryMeta & {
        threshold_pace_per_km?: string;
        /**
         * FC di soglia, battiti al minuto.
         */
        lthr_bpm?: number;
        /**
         * FC massima, battiti al minuto: serve a scrivere le zone di frequenza su Intervals.icu. Non va a Claude.
         */
        max_hr_bpm?: number;
        /**
         * Non più nella scheda né inviato a Claude: resta nelle rilevazioni che lo hanno.
         */
        vo2max_estimated?: number;
        /**
         * Origine della soglia: un test, una gara o una stima.
         */
        test_type?:
          "campo_time_trial" | "laboratorio" | "stima_gara" | "stima_orologio" | "stima_coach" | "nessun_test";
        [k: string]: unknown;
      })[];
      [k: string]: unknown;
    };
    cycling?: {
      zone_system?: "5-zone" | "7-zone";
      /**
       * Misura delle sedute di bici: potenza o frequenza cardiaca. Assente: potenza. Senza un FTP è sempre la frequenza.
       */
      measure?: "power" | "hr";
      /**
       * Rulli, in meno della strada, in percentuale dell'FTP (0-30, al massimo un decimale). Vuoto: vale la percentuale delle Impostazioni, uguale per tutti.
       */
      indoor_pct?: number;
      /**
       * Una voce per ogni test FTP nel tempo. Il valore attuale è quella con la data più recente.
       */
      thresholds_log?: (LoggedEntryMeta & {
        ftp_watts?: number;
        /**
         * FC di soglia, battiti al minuto.
         */
        lthr_bpm?: number;
        /**
         * FC massima, battiti al minuto: serve a scrivere le zone di frequenza su Intervals.icu. Non va a Claude.
         */
        max_hr_bpm?: number;
        /**
         * Origine della soglia: un test, una gara o una stima.
         */
        test_type?:
          "campo_time_trial" | "laboratorio" | "stima_gara" | "stima_orologio" | "stima_coach" | "nessun_test";
        [k: string]: unknown;
      })[];
      [k: string]: unknown;
    };
    swimming?: {
      /**
       * Una voce per ogni rilevazione CSS nel tempo. Il valore attuale è quella con la data più recente.
       */
      thresholds_log?: (LoggedEntryMeta & {
        css_pace_per_100m?: string;
        [k: string]: unknown;
      })[];
      /**
       * Vasca in cui nuota. Assente: tutte e due, e gli step a distanza sono multipli di 50 m.
       */
      pool_length_m?: 25 | 50;
      [k: string]: unknown;
    };
    [k: string]: unknown;
  };
  /**
   * Carico registrato e fattori di vita.
   */
  training_status: {
    /**
     * Non più nella scheda né inviato a Claude, che lo vede dallo storico delle attività: resta nelle schede che lo hanno.
     */
    detraining_period?: {
      /**
       * false = nessun calo di volumi/allenamenti; true = reduce da un calo (compilare gli altri campi).
       */
      active?: boolean;
      duration_weeks?: number;
      cause?: "lavoro" | "infortunio" | "malattia" | "viaggio" | "motivazionale" | "altro";
      severity?: "stop_totale" | "forte_riduzione" | "lieve_riduzione";
      [k: string]: unknown;
    };
    /**
     * Storico datato di CTL/ATL/TSB. Il valore attuale è la voce con la data più recente, non un campo a sé.
     */
    load_metrics_log?: (LoggedEntryMeta & {
      /**
       * Fitness cronica (Chronic Training Load).
       */
      ctl?: number;
      /**
       * Fatica acuta (Acute Training Load).
       */
      atl?: number;
      /**
       * Form/Freschezza (Training Stress Balance).
       */
      tsb?: number;
      /**
       * Numero di allenamenti registrati in quel giorno (da sync Intervals.icu o conteggio manuale).
       */
      workouts_count?: number;
      [k: string]: unknown;
    })[];
    /**
     * Fattori di vita ricorrenti/strutturali (non un evento isolato) che condizionano quanto essere aggressivi con i carichi.
     */
    lifestyle_factors?: (
      | "turni_lavoro_variabili"
      | "viaggia_spesso"
      | "sonno_spesso_disturbato"
      | "stress_lavorativo_elevato"
      | "carichi_familiari_elevati"
    )[];
    lifestyle_factors_note?: string;
    [k: string]: unknown;
  };
  goals: {
    primary_objective:
      | "forma_fisica_generale"
      | "miglioramento_ftp"
      | "miglioramento_vo2max"
      | "miglioramento_soglia"
      | "preparazione_gara"
      | "ripartenza_post_stop"
      | "altro";
    /**
     * Testo libero, usato solo quando primary_objective è 'altro'.
     */
    primary_objective_detail?: string;
    /**
     * Solo obiettivi 'di sviluppo' (esclusi 'preparazione_gara' e 'ripartenza_post_stop', che riguardano solo l'obiettivo principale in quanto definiscono l'impianto del piano). Non deve coincidere con primary_objective. Stringa vuota = nessun obiettivo secondario.
     */
    secondary_objective?:
      "" | "forma_fisica_generale" | "miglioramento_ftp" | "miglioramento_vo2max" | "miglioramento_soglia" | "altro";
    /**
     * Testo libero, usato solo quando secondary_objective è 'altro'.
     */
    secondary_objective_detail?: string;
    /**
     * Derivato automaticamente: 'race_peak_taper' se primary_objective è 'preparazione_gara', altrimenti 'continuous_improvement'. Non è un campo scelto indipendentemente.
     */
    periodization_model: "continuous_improvement" | "race_peak_taper";
    target_events?: {
      /**
       * Identificativo della gara: lega la gara al suo evento sul calendario. Lo mette PCoach.
       */
      id?: string;
      /**
       * L'evento che l'atleta ha scritto da se' su Intervals.icu e che il coach ha riconosciuto come questa gara.
       */
      intervals_event_id?: number;
      name?: string;
      date?: string;
      /**
       * Qui 'triathlon' è corretto: è una categoria di evento, non un bucket di volume di allenamento.
       */
      discipline?: "running" | "cycling" | "swimming" | "triathlon" | "other";
      distance_or_duration?: string;
      /**
       * Dislivello positivo della gara, in metri. Lo legge Claude insieme alla distanza.
       */
      elevation_m?: number;
      priority?: "A" | "B" | "C";
      target_result?: string;
      /**
       * Settimane di tapering prima della settimana di gara. Se assente vale il predefinito per priorità: A 1, B 0, C 0.
       */
      taper_weeks?: number;
      /**
       * Calo del volume nelle settimane di tapering rispetto all'ultima settimana di carico, in %. Se assente, la riduzione la decide Claude.
       */
      taper_volume_decrease_pct?: number;
      [k: string]: unknown;
    }[];
    [k: string]: unknown;
  };
  constraints: {
    /**
     * Un elemento per ogni giorno. 'active'/'max_duration_minutes' sono il vincolo reale di disponibilità, verificato da PCoach; 'fixed_activity' è l'attività prevista quel giorno, usata da Claude come preferenza e non verificata.
     */
    days_available: {
      day?: "lunedi" | "martedi" | "mercoledi" | "giovedi" | "venerdi" | "sabato" | "domenica";
      /**
       * Se il giorno è realisticamente utilizzabile per allenarsi.
       */
      active?: boolean;
      max_duration_minutes?: number;
      /**
       * Attività prevista di norma quel giorno. Claude la usa come preferenza per disciplina e tipo di seduta; non è un vincolo verificato da PCoach.
       */
      fixed_activity?: string;
      [k: string]: unknown;
    }[];
    sessions_per_week_target?: number;
    /**
     * Nome della prima settimana tipo ('days_available'); c'è solo insieme a 'second_week'.
     */
    week_name?: string;
    /**
     * Seconda settimana tipo, per chi alterna (una settimana in bici e una di corsa, turni diversi): quale vale si sceglie settimana per settimana nel piano.
     */
    second_week?: {
      name: string;
      /**
       * Come 'constraints.days_available'.
       */
      days_available: {
        day?: "lunedi" | "martedi" | "mercoledi" | "giovedi" | "venerdi" | "sabato" | "domenica";
        active?: boolean;
        max_duration_minutes?: number;
        fixed_activity?: string;
        [k: string]: unknown;
      }[];
      [k: string]: unknown;
    };
    [k: string]: unknown;
  };
  methodology_preferences: {
    intensity_distribution_model: "polarizzato_80_20" | "piramidale" | "soglia_prevalente" | "misto";
    /**
     * Formato N:M (settimane di carico : settimane di scarico), N da 1 a 8 e M da 1 a 4. Un valore in un altro formato non dà fasi al piano.
     */
    load_deload_pattern: string;
    /**
     * Aumento minimo del carico fra due settimane di carico consecutive, in %. Predefinito 5.
     */
    load_increase_min_pct?: number;
    /**
     * Aumento massimo del carico fra due settimane di carico consecutive, in %. Predefinito 10.
     */
    load_increase_max_pct?: number;
    /**
     * Calo del volume nella settimana di scarico rispetto all'ultima di carico, in %. Predefinito 33.
     */
    deload_decrease_pct?: number;
    /**
     * true: l'atleta ha la sua metodologia; false: vale quella delle Impostazioni. Se manca, ha la sua solo se un valore è diverso da quelli di partenza.
     */
    custom?: boolean;
    [k: string]: unknown;
  };
  /**
   * Qualsiasi informazione utile non modellata sopra.
   */
  notes_free_text?: string;
  /**
   * Credenziali/config per sincronizzazioni automatiche con servizi esterni, per-atleta.
   */
  integrations?: {
    /**
     * API key personale Intervals.icu dell'atleta, salvata in chiaro (compromesso di sicurezza accettato, vedi docs/sicurezza.md). Attiva e aggiorna automaticamente la sincronizzazione del carico di allenamento.
     */
    intervals_icu_api_key?: string;
    [k: string]: unknown;
  };
  [k: string]: unknown;
}
/**
 * Metadati comuni a ogni voce di uno storico datato: quando risale il dato e da dove viene.
 */
export interface LoggedEntryMeta {
  date: string;
  /**
   * 'manual' per voci inserite dal coach, 'intervals_icu_sync' per voci scritte dalla sincronizzazione automatica con Intervals.icu. Enum pensato per accogliere in futuro altre fonti (es. garmin_sync) senza cambiare struttura.
   */
  source: "manual" | "intervals_icu_sync";
  note?: string;
  [k: string]: unknown;
}
