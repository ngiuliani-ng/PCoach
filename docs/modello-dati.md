# Modello dati

**Quando leggerlo**: prima di aggiungere/modificare un campo della scheda atleta o delle sedute, o per capire cosa significa un campo esistente di `AthleteTrainingProfile`, di una seduta o dei suoi stati.

## Fonte di verità

Lo schema è **`app/src/schema/athlete_profile.schema.json`** (JSON Schema draft 2020-12). È l'unica fonte di verità: i tipi TypeScript (`types.generated.ts`) sono generati da qui con `npm run gen:types` (vedi [sviluppo-deploy.md](sviluppo-deploy.md)) e non vanno mai modificati a mano. Un file con lo stesso nome esiste anche sotto `docs/`, ma è un duplicato storico non più referenziato: non modificarlo per riflettere cambi di schema.

Procedura per aggiungere un campo: [architettura.md](architettura.md#come-aggiungere-un-campo-al-modello-dati).

## `AthleteTrainingProfile`: sezioni principali

- **`schema_version`**: versione dello schema (attuale: `1.6.0`: senza il piano e senza lo storico dei feedback, che vivono in tabelle proprie). Tutte le schede salvate sono a questa versione; serve a riconoscere le schede da aggiornare se lo schema cambierà.
- **`meta`**: metadati della scheda stessa (non dell'atleta) — `athlete_id` (generato alla creazione, non derivato dal nome), `coach_id`, `created_at`/`updated_at`, `data_source` (`manual` / `garmin_export` / `intervals_icu_api` / `mixed`).
- **`identity`**: `nome`, `cognome` (campi separati dallo schema 1.4.0, vedi [decisioni/0006-modello-dati-identita-e-sync-automatica.md](decisioni/0006-modello-dati-identita-e-sync-automatica.md)), `email` (recapito dell'atleta per il coach: PCoach non lo usa), `birth_year`, `biological_sex` (opzionale), `weight_kg`. `height_cm` resta nelle schede che la hanno, ma non si mostra né si invia ([decisioni/0072](decisioni/0072-dati-puliti-a-claude.md)). A Claude il nome va senza cognome e l'età al posto dell'anno di nascita (vedi [integrazioni.md](integrazioni.md#claude-generazione-delle-sedute)).
- **`disciplines`**: una voce per sport praticato (`running`/`cycling`/`swimming`/`strength`; il triathlon non è una disciplina a sé, ma tre righe separate), con livello e anno d'inizio (`practicing_since`). Le schede di prima hanno `years_practice`, gli anni scritti a mano: si contano dalla creazione della scheda, finché non si scrive l'anno (`practicingSince` in `domain/athlete.ts`, [decisioni/0095](decisioni/0095-scheda-e-impostazioni-da-leggere.md)). `current_weekly_volume` e `peak_weekly_volume_last_12_months` restano nelle schede che li hanno, ma non si mostrano né si inviano: il volume lo dice lo storico ([decisioni/0074](decisioni/0074-storico-al-posto-di-volume-e-picco.md)).
- **`physiological_thresholds`**: soglie per sport. `zone_system` (corsa e bici: 5 o 7 zone; un valore assente o sconosciuto vale 7) è il sistema di zone dell'atleta: limita le zone delle sedute nella generazione, nei controlli della proposta e nell'editor, sceglie il modello di zone da cui vengono i domini d'intensità ([decisioni/0050](decisioni/0050-solo-5-e-7-zone-e-intensita-dai-modelli.md)), e deve coincidere con quello impostato su Intervals.icu (la scheda lo verifica all'apertura, [integrazioni.md](integrazioni.md#intervalsicu-zone-dellatleta)); il nuoto usa sempre 7 zone (`zoneCountsOf`, `_shared/workouts/zones.ts`); `thresholds_log` è uno storico datato (ogni voce con `date`+`source`, vedi `loggedEntryMeta`) — ogni valore (FTP, passo, FC di soglia, CSS) vale dall'ultima voce che lo contiene (a parità di data l'ultima dell'elenco; una voce senza data è la più vecchia): una rilevazione con la sola FC non toglie il passo di prima. Una data nel futuro non si salva. In un giorno passato vale l'ultima voce fino a quel giorno (`entryOf`, `currentThresholds` in `_shared/workouts/thresholds.ts`, [decisioni/0096](decisioni/0096-quale-valore-vale.md)). `lthr_bpm` e `max_hr_bpm` (corsa e bici) sono la FC di soglia, da cui vengono le zone in battiti, e la FC massima, che serve solo a scrivere le zone su Intervals.icu. `measure` è la misura delle sedute nuove ([decisioni/0105](decisioni/0105-battiti-e-misura-per-sport.md)): `hr` per la bici a frequenza e per le corse tutte in Z1-Z2; senza, potenza (frequenza se manca l'FTP) e passo (`measuresOf` in `_shared/workouts/measures.ts`). `cycling.indoor_pct` (da 0 a 30, un decimale) è quanto vale in meno l'FTP sui rulli per quell'atleta; senza, vale quello di Impostazioni. `swimming.pool_length_m` è la vasca, 25 o 50; senza, le distanze devono andare bene in tutte e due ([decisioni/0099](decisioni/0099-gare-orologio-vasca.md)). Le voci si salvano dalla meno alla più recente (`sortThresholdLogs`), quelle senza data per prime. `test_type` (corsa e bici) è l'origine del valore: test, gara, stima dell'orologio o del coach. `vo2max_estimated` resta nelle rilevazioni che lo hanno, ma non si mostra né si invia.
- **`training_status`**: fotografia dello stato di allenamento corrente.
  - `detraining_period`: resta nelle schede che lo hanno, ma non si mostra né si invia.
  - `load_metrics_log`: storico datato di CTL/ATL/TSB (+ `workouts_count`), stesso pattern "ultima voce = valore attuale" di `thresholds_log`. Scritto sia da sincronizzazione Intervals.icu (`source: intervals_icu_sync`: all'apertura della scheda e ogni 30 minuti dal server) che manualmente (`source: manual`). L'aggiornamento del server non cambia `updated_at` della scheda.
  - `lifestyle_factors` / `lifestyle_factors_note`: fattori di vita ricorrenti (turni variabili, viaggi frequenti, sonno disturbato, ecc.), non eventi isolati.
- **`goals`**: `primary_objective`/`secondary_objective` (+ dettaglio libero se `altro`), `periodization_model` (derivato automaticamente da `primary_objective`, non scelto indipendentemente: `race_peak_taper` se `preparazione_gara`, altrimenti `continuous_improvement`), `target_events` (gare con priorità A/B/C, salvate in ordine di data, quelle senza data in fondo; per ognuna `taper_weeks`, le settimane di tapering prima della settimana di gara, predefinite per priorità A 1, B 0, C 0, e `taper_volume_decrease_pct`, il calo del volume nel tapering, facoltativo; `elevation_m`, il dislivello in metri, facoltativo: lo leggono il coach e Claude, sul calendario non va; `id`, dato a ogni gara e mai cambiato, e `intervals_event_id`, l'evento scritto dall'atleta a cui la gara è legata: vedi [Gare sul calendario](#gare-sul-calendario)).
- **`constraints`**: `days_available` per giorno della settimana — `active`/`max_duration_minutes` sono il vincolo reale per la programmazione; `fixed_activity` è l'attività prevista di norma quel giorno: Claude la usa come preferenza per disciplina e tipo di seduta, ma PCoach non la verifica. Più `sessions_per_week_target`. Chi alterna ha due settimane tipo ([decisioni/0110-](decisioni/0110-due-settimane-tipo.md)): `days_available` è la prima, con il nome in `week_name`, e `second_week` (`name`, `days_available`) la seconda. Dove sono due, gli sport di ogni giorno si leggono da `fixed_activity` (`domain/usualWeeks.ts`).
- **`methodology_preferences`**: `intensity_distribution_model` (polarizzato 80/20, piramidale, soglia prevalente, misto), `load_deload_pattern` (formato `N:M`: settimane di carico 1-8 e di scarico 1-4, scelte con due selettori) e la progressione del carico scelta per l'atleta: `load_increase_min_pct` e `load_increase_max_pct` (aumento fra due settimane di carico, predefiniti 5 e 10) e `deload_decrease_pct` (calo nella settimana di scarico, predefinito 33). `custom` dice se questi valori sono solo suoi (`true`) o se vale la metodologia per tutti (`false`), che sta in `app_settings.load_rules.methodology`; se manca, sono suoi solo se diversi da quelli di partenza (`methodologyOf` in `_shared/workouts/methodology.ts`, [decisioni/0095](decisioni/0095-scheda-e-impostazioni-da-leggere.md)). Le percentuali che valgono entrano nel calendario del prompt del piano e nel confronto fra settimane del feedback (`loadProgressionOf` in `_shared/feedback/params.ts`).
- **`notes_free_text`**: testo libero per informazioni non modellate altrove.
- **`integrations`**: `intervals_icu_api_key`, salvata **in chiaro** (compromesso di sicurezza accettato — vedi [sicurezza.md](sicurezza.md)), per-atleta.

## Sedute e piani

Le sedute vivono in tabelle Postgres proprie, separate dalla scheda (definizione in `supabase/migrations/0004_workouts.sql`, motivazione in [decisioni/0017-sedute-entita-proprie-sincronizzazione-intervals.md](decisioni/0017-sedute-entita-proprie-sincronizzazione-intervals.md)). La scheda resta un blob `jsonb` e il suo salvataggio non tocca mai le sedute.

| Tabella | Contenuto |
|---|---|
| `training_plans` | Un periodo di programmazione: `name`, `status` (`active` / `ended` / `archived`), `start_date`, `end_date`, `weeks_meta` (per settimana: `week_start` del lunedì, `label`, `is_deload` e, se lo schema di carico e scarico è noto, `cycle_week` da 1, che fa da ancora del ciclo per la generazione successiva; vedi [integrazioni.md](integrazioni.md#claude-generazione-delle-sedute)), `end_reason`. Con i minuti decisi dal coach ogni settimana ha `minutes`: per disciplina `total`, `long`, `kind` (tipo di settimana per i minuti) e, in un carico con una gara C, `full` ([decisioni/0077](decisioni/0077-minuti-decisi-dal-coach.md)). Una settimana ridotta dal coach ha `reduced` (`on`, il giorno, e `kept_quality`), con `kind` «ridotta» e in `full` i minuti di prima con il loro `kind` ([decisioni/0083](decisioni/0083-il-feedback-guida-la-settimana.md)). Con giorni di assenza `total` è già calato, `full` ha i minuti interi e `lost` la quota tolta (0-1); in una settimana di rientro `level` è il carico a cui si sta tornando, da cui si riparte ripianificando. `went_on`, sulla settimana dopo una pausa, dice che il coach ha fatto proseguire il ciclo; `is_deload` di una settimana di pausa dice se sarebbe stata uno scarico ([decisioni/0097](decisioni/0097-assenze-limiti-rientro.md)). Ogni settimana ha anche `phase`, la fase con cui è stata generata, e `race_date`, la data della gara più importante che vi cade; le settimane salvate prima della 1.26.0 non le hanno ([decisioni/0076](decisioni/0076-avvisi-sul-piano.md)). Con due settimane tipo `usual_week` (1 o 2) dice quale vale; dove manca si deduce dalle sedute (`usualFinder`, [decisioni/0110-](decisioni/0110-due-settimane-tipo.md)). La stessa settimana può stare in più piani: vale l'ultimo creato fra quelli non archiviati che la contengono (`weekMetaOf`). Un solo piano `active` per atleta (indice unico parziale). |
| `plan_generations` | Una proposta di sedute: `kind` (`initial`: primo piano; `continue`: prosegue dopo il piano attivo senza sostituire nulla; `regenerate`: sostituisce le sedute di un periodo), `from_date`, `weeks`, `reason`, `kept_workout_ids`, `cycle_restart` (il coach ha fatto ripartire il ciclo da «carico 1», [decisioni/0067](decisioni/0067-fasi-visibili-e-ciclo-che-riparte.md)), `targets` (minuti decisi dal coach: livello, sedute, giorno del lungo, celle cambiate, rientro (`comeback`, e `comebackOwn` se l'ha deciso il coach), `goOn` se il ciclo prosegue dopo una pausa, `usual` la settimana tipo di ogni settimana se sono due; per la sola qualità anche `scope`, `items`, le sedute chieste a Claude con la revisione, e `skipped`, quelle che il coach non applica; per il piano intero anche `edits`, i ritocchi del coach alla proposta: per posto nella risposta di Claude `date`, `minutes`, `notes` oppure `out`, e `stay`, le sedute che la proposta toglierebbe e che restano, [decisioni/0094](decisioni/0094-il-piano-a-pagina-intera.md); null se li ha decisi Claude), `model` (richiesto; null se la richiesta la porta a Claude il coach, a mano), `system_prompt` e `user_prompt` (ciò che è stato inviato a Claude), `prompt_version`, `preferences_default`, `max_tokens`, `raw_response` (testo di Claude), `response_model`, `response_id`, `stop_reason`, `usage` (token), `proposal` (JSON letto), `status` (`proposed` / `applied` / `discarded` / `failed`), `error` (il motivo per cui non è riuscita o, su una riga `discarded`, perché il coach l'ha scartata, se l'ha detto). Le generazioni precedenti alla migrazione `0008` non hanno prompt né metadati della risposta. |
| `workouts` | Una seduta (vedi sotto). |
| `workout_sync` | Stato di sincronizzazione per seduta e provider (oggi solo `intervals_icu`): `remote_event_id`, `external_id` (`pcoach:<id>`), `synced_revision`, `synced_date`, `remote_updated`, `state` (`synced` / `error` / `removed` / `unlinked`), `pending_delete`, `create_uncertain`, `last_error`, `last_warning`, `synced_hash` (impronta del contenuto inviato, [decisioni/0032](decisioni/0032-indicazioni-separate-e-verifica-di-ritorno.md); null per gli invii precedenti), `remote_hash` (impronta di nome, testo, giorno e sport dell'evento dopo l'invio, per riconoscere le modifiche a mano, [decisioni/0082](decisioni/0082-applica-e-invia.md); null finché un'anteprima non la salva). |
| `send_locks` | Invio in corso per un atleta: chi lo sta facendo (`holder`) e fino a quando (`until`). Vedi [backend.md](backend.md#funzioni-sql-delle-sedute). |
| `workout_events` | Cronologia della seduta, scritta solo in aggiunta: `type`, `revision`, istantanee `before`/`after` (il contenuto oppure, per la scelta delle attività, `{activity_ids, minutes}`), `note`. Serve sia da audit sia da storico delle versioni. |

**Seduta (`workouts`)**
- **Identità**: `id` uuid stabile. Non cambia con una modifica, uno spostamento di data o il passaggio a un altro piano. `plan_id` indica il piano di appartenenza, `generation_id` la generazione che l'ha creata.
- **Contenuto** (ciò che, se cambia, rende obsoleta la copia su Intervals.icu): `planned_date` (data nel calendario locale dell'atleta; il giorno della settimana si ricava dalla data), `discipline` (`running`/`cycling`/`swimming`/`strength`), `title`, `objective`, `notes_for_athlete`, `duration_min` (solo per la palestra), `structure`, `primary_target`.
- **`slot`**: posizione nel giorno (0, 1, …). Un indice unico parziale su `(athlete_id, planned_date, slot)`, limitato alle sedute attive, impedisce i doppioni. Annullate e sostituite non occupano il giorno.
- **`revision`**: la gestisce solo il database. Un trigger la incrementa a ogni cambio di contenuto, e ogni modifica dell'app è condizionata alla revisione nota.
- **`locked`**: il coach chiede di mantenerla nelle rigenerazioni. **`needs_review`**: motivo per cui la seduta va verificata (struttura da completare, giorno non disponibile, durata oltre il massimo del giorno, zone oltre il sistema dell'atleta, sistema di zone, giorni o durate dell'atleta cambiati con la seduta da svolgere); ne blocca l'approvazione e l'invio a Intervals.icu. Si ricalcola quando il coach cambia la seduta; con «Va bene così» la accetta com'è.

- **`absence_id`**: l'assenza o il limite per cui il coach ha deciso la seduta. Su una annullata serve a rimetterla; su una attiva dice che il coach l'ha tenuta o accorciata, e quindi conta anche in un giorno assente. Non è contenuto: non cambia `revision`.

**Struttura (`structure`, versione 2)**, indipendente da qualunque provider (tipi in `supabase/functions/_shared/workouts/structure.ts`):
- `steps[]` contiene step o ripetute.
- Uno step ha:
  - `role`: `warmup` / `work` / `recovery` / `steady` / `cooldown`;
  - `duration`: `{type: "time", seconds}` oppure `{type: "distance", meters}`;
  - `target`: `{zone, zone_to?, sweet_spot?}`, con zone da 1 a 7. Lo Sweet Spot è `{zone: 3, zone_to: 4, sweet_spot: true}` e vale solo per la bici con `primary_target` `power` ([decisioni/0063](decisioni/0063-sweet-spot-come-target-della-bici.md));
  - `cue`: indicazione facoltativa per l'atleta.
- Una ripetuta (`{kind: "repeat", count, label?, steps[]}`) contiene solo step, non altre ripetute.
- La palestra non ha struttura: esercizi e serie stanno in `notes_for_athlete`.
- **`primary_target`** è la metrica di tutte le zone della seduta:
  - bici: `power` se l'ultima soglia di bici ha un FTP, altrimenti `hr`;
  - corsa e nuoto: `pace`;
  - palestra: `none`.

  PCoach la ricava in modo deterministico e il coach può cambiarla seduta per seduta.

  I valori assoluti di una zona (watt dall'FTP, passo dal passo di soglia o dalla CSS, con i limiti del modello di zone dell'atleta) non si salvano: l'app li calcola dalla rilevazione delle soglie valida nel giorno della seduta, cioè l'ultima con data uguale o precedente ([decisioni/0047](decisioni/0047-seduta-in-visualizzazione-e-target-assoluti.md)).

**Tre stati separati**
- **Approvazione** (`status`, salvato): `draft` (da revisionare), `approved`, `cancelled`, `superseded`. Lo cambiano solo il coach o una rigenerazione confermata.
  - Una seduta approvata e poi modificata resta approvata.
  - Approvare non invia nulla a Intervals.icu.
- **Esecuzione** (derivata, non salvata come stato):
  - svolta se `completed_at` è valorizzato: da un'attività Intervals.icu abbinata con certezza (`completion_source: intervals`), oppure a mano (`manual`). Per le prime si salvano anche `completion_outcome` (`completed`, `over`, `partial`, `short`: gli ultimi due si mostrano come «Svolta in parte»), `completion_ratio` (svolto/prescritto) e i dati dell'attività `activity_minutes`, `activity_meters`, `activity_load`, `activity_rpe`. Per le sedute segnate a mano si salvano `activity_rpe`, obbligatorio alla conferma, e `completed_activity_id`, l'id dell'attività che PCoach crea su Intervals.icu perché il carico la conti; è nullo finché la registrazione non riesce ([decisioni/0054](decisioni/0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md)). `completed_by_athlete` dice che l'ha segnata l'atleta, con i suoi `activity_minutes` e `activity_rpe` e, in `completed_at`, le 12 del giorno che aveva sul calendario: finché il coach non la registra, un'attività abbinata con certezza prende il suo posto. `athlete_rpe` è lo sforzo scritto dall'atleta, e vale quando Intervals.icu non ne ha uno ([decisioni/0103](decisioni/0103-l-atleta-risponde.md)). Se il coach sceglie le attività della seduta, `activity_choice` contiene `{included, excluded}`, elenchi di id di Intervals.icu: con `included` non vuoto la seduta è fatta di quelle, `completed_activity_id` è la più lunga, minuti, metri e carico sono la somma e l'RPE è quello della più lunga; con `included` vuoto l'abbinamento resta automatico ma non usa quelle in `excluded`; null è l'abbinamento automatico ([decisioni/0066](decisioni/0066-attivita-della-seduta-scelte-dal-coach.md)). Queste colonne non fanno parte del contenuto: non cambiano la revisione. L'abbinamento viene registrato all'apertura della scheda (ultimi 14 giorni), dal riepilogo prima di un invio e dall'analisi del feedback, con la regola in `_shared/feedback/completion.ts`;
  - non registrata se la data è passata senza esecuzione: PCoach sa solo che non c'è un'attività abbinata, non che l'allenamento non sia stato fatto;
  - mai inviata se la data è passata senza esecuzione e quel giorno l'atleta non l'aveva sul calendario (`neverHad` in `_shared/workouts/sync.ts`): non conta fra le sedute da fare. Vale solo con la chiave Intervals.icu ([decisioni/0090](decisioni/0090-vale-cio-che-era-sul-calendario.md));
  - altrimenti in programma.
- **Sincronizzazione** (da `workout_sync`): non inviata, su Intervals.icu, da aggiornare (revisione o data cambiate dopo l'invio; mai per una seduta svolta, che su Intervals.icu non si tocca), invio non riuscito, da rimuovere, rimossa, scollegata. La logica è in `localSyncState` (`_shared/workouts/sync.ts`). Se dopo un salvataggio il contenuto è di nuovo quello inviato (stessa impronta `synced_hash`, stesso giorno) l'app porta `synced_revision` alla revisione attuale: non c'è nulla da aggiornare ([decisioni/0092](decisioni/0092-settimana-seduta-e-riepilogo.md)).

**Regole di aggiornamento e cancellazione**
- Dall'interfaccia si elimina fisicamente solo una bozza mai inviata. Tutto il resto si annulla e resta nello storico.
- Annullare o sostituire una seduta già su Intervals.icu (e non svolta) imposta `pending_delete`, tramite trigger. La rimozione remota avviene solo con un invio confermato dal coach.
- Eliminare l'atleta elimina a cascata piani, generazioni, sedute e cronologia.

**Date e settimane**: date come `YYYY-MM-DD` nel calendario locale. «Oggi» si calcola nel fuso del dispositivo per l'app e in `weekly_feedback_timezone` lato server. La settimana va da lunedì a domenica. L'aritmetica sulle date (`_shared/workouts/calendar.ts`) lavora a mezzogiorno UTC, così nessun fuso orario può spostare il giorno.

## Valutazioni settimanali

Tabella `weekly_reviews` (migrazione `0007_weekly_reviews.sql`, motivazioni in [decisioni/0019](decisioni/0019-feedback-analisi-deterministica-approvazione.md)). Una riga è il feedback di una settimana di un atleta.

| Campo | Significato |
|---|---|
| `athlete_id`, `period_start`, `period_end` | Atleta e settimana valutata: da lunedì a domenica (vincolo sul giorno ISO e sulla durata). |
| `kind`, `revision` | Oggi solo `weekly`. Ogni rigenerazione crea la revisione successiva. |
| `status` | Vedi sotto. |
| `skip_reason` | Perché la valutazione è `skipped` (`no_assigned_workouts`: nessuna seduta approvata è arrivata all'atleta; `away`: era assente e nessuna seduta conta). |
| `plan_id`, `analysis_version`, `input`, `metrics` | Piano di riferimento, versione dell'analisi e contratto `feedback_input` usato (con le metriche anche a parte, per le query). |
| `model`, `prompt_template_hash`, `output`, `output_text` | Modello che ha scritto, hash del template di tono, risposta strutturata di Claude, testo per l'atleta: quello di Claude fino all'approvazione, poi quello approvato. |
| `coach_text`, `coach_text_at` | Testo corretto dal coach e ora del salvataggio automatico; vuoti se il testo è uguale a quello di partenza. Su una riga `approved` è una correzione non ancora approvata, e conta solo se `coach_text_at` è dopo `approved_at` ([decisioni/0093](decisioni/0093-feedback-percorso-storico.md)); approvando si svuotano. L'app li scrive su una riga `draft` o `approved` (migrazione `0014`, [decisioni/0038](decisioni/0038-bozza-del-feedback-salvata-e-storico-compatto.md)). |
| `error`, `attempts`, `locked_until` | Ultimo errore, tentativi del passo in corso, blocco durante l'elaborazione. |
| `created_at`, `analyzed_at`, `generated_at`, `approved_at`, `updated_at` | Tempi dei passi. |

**Stati**:
- `pending`: da analizzare;
- `analyzed`: analisi salvata, testo da scrivere;
- `draft`: da rivedere;
- `approved`: approvata dal coach; il testo è il messaggio definitivo, che il coach consegna all'atleta ([decisioni/0052](decisioni/0052-niente-email-del-feedback.md));
- `skipped`: nessuna seduta approvata;
- `analysis_failed` o `generation_failed`: errore dopo i tentativi;
- `superseded`: sostituita da una revisione successiva.

**Vincoli**: una revisione per numero (`athlete_id`, `period_start`, `kind`, `revision`) e una sola valutazione non sostituita per settimana. Cancellare l'atleta cancella le valutazioni; cancellare un piano lascia la valutazione con `plan_id` vuoto.

## Assenze e limiti

Migrazione `0028`, decisione in [decisioni/0097](decisioni/0097-assenze-limiti-rientro.md). Stanno in tabelle proprie e non nella scheda; si cancellano con l'atleta. Le regole che le usano sono in `_shared/workouts/absences.ts`, una sola per app e server.

**`athlete_absences`**: un periodo in cui l'atleta non si allena, o si allena poco.

| Campo | Significato |
|---|---|
| `start_date`, `end_date` | Primo e ultimo giorno, compresi. Non ce ne sono due uguali per lo stesso atleta. |
| `max_minutes` | Minuti al giorno, da 10 a 600; null: non si allena. |
| `days_at` | Quando il coach ha deciso giorni e minuti: un invio, o il rientro confermato, non lo cambiano. Dice se un'assenza risponde a una segnalazione. |
| `kind` | `away` (ferie o impegno), `illness`, `injury`. Serve solo al rientro e si cancella 90 giorni dopo la fine: da lì è null. |
| `return_checked_at` | Il coach ha confermato il rientro. Cambiando la fine si azzera. |
| `remote_event_id`, `remote_hash`, `sync_state`, `last_error` | L'evento su Intervals.icu, i giorni e i minuti dell'ultimo invio e l'esito. Con `error` e senza evento non si sa se è nato: `remote_hash` ha i giorni in cui cercarlo. |
| `adopted` | L'evento l'ha creato l'atleta: PCoach ne aggiorna le date e non lo toglie. |
| `pending_delete` | Tolta dal coach con l'evento ancora sul calendario. Non vale più; la riga resta finché non si toglie anche l'evento. |

**`athlete_limits`**: `disciplines` (almeno una), `avoid` (che cosa evitare, fino a 80 caratteri; null: tutto lo sport), `start_date`, `end_date` obbligatoria.

**Quanto tempo c'è in un giorno** (`timeOn`): vale il più stretto fra la settimana tipo e le assenze. Con due settimane tipo vale quella della settimana, e la più larga se non si sa quale (`rulesFor`). Un giorno chiuso lo apre solo una gara. Un limite su tutto lo sport vale come un'assenza per quello sport.

**Che cosa conta** (`outOfCount`): una seduta in un giorno assente e senza attività è fuori dai conti ovunque. Conta se c'è un'attività o se ha `absence_id`.

## Gare sul calendario

Le gare stanno nella scheda (`goals.target_events`). `race_events` (migrazione `0029`, [decisioni/0099](decisioni/0099-gare-orologio-vasca.md)) dice che cosa c'è sul calendario per ognuna; si cancella con l'atleta. Ciò che manca, è cambiato o è da togliere si ricava confrontando le due cose (`raceTasks` in `_shared/workouts/raceEvent.ts`).

| Campo | Significato |
|---|---|
| `athlete_id`, `race_id` | La gara: `race_id` è il suo `id` nella scheda. Alle gare senza `id` se ne dà uno ricavato da giorno e nome, sempre uguale (`raceId`). |
| `name`, `race_date` | Nome e giorno dell'ultimo invio, o del tentativo. |
| `remote_event_id`, `remote_hash`, `sync_state`, `last_error` | L'evento, che cosa è stato inviato e l'esito. Con `error` e senza evento non si sa se è nato: `remote_hash` ha i giorni in cui cercarlo (`triedDays`). |
| `adopted` | L'evento l'ha creato l'atleta: PCoach ne cambia solo giorno e priorità, e non lo toglie. La riga nasce salvando la scheda, senza scrivere sul calendario. |

## Accesso degli atleti

Migrazione `0030`, decisione in [decisioni/0101](decisioni/0101-accesso-degli-atleti.md). Si cancellano con l'atleta, e con loro l'utente con cui entrava.

**`athlete_access`**: una riga per atleta invitato.

| Campo | Significato |
|---|---|
| `athlete_id`, `user_id` | L'atleta e il suo utente, che nasce al primo ingresso. |
| `email` | Quella con cui entra: era nella scheda al momento dell'invito, e può essere diversa da quella di adesso. |
| `invite_hash`, `invite_expires_at`, `invited_at` | L'impronta del codice, la scadenza e quando è stato creato. L'impronta si svuota quando il codice è usato o annullato. |
| `entered_at`, `closed_at` | Primo ingresso; accesso tolto. Un ingresso con un invito nuovo riapre. |
| `consent_at`, `consent_version`, `consent_withdrawn_at` | Il consenso che vale, la versione del testo e il ritiro. |
| `guardian_ok_at` | Il coach ha segnato il consenso di un genitore. |
| `activities_read_at` | L'ultima volta che le attività sono state rilette perché l'atleta ha aperto PCoach (migrazione `0031`). |

A che punto è l'ingresso lo dice `accessState` in `_shared/access/invite.ts`, una sola per tutti.

**`athlete_consents`**: ogni sì e ogni ritiro, con `kind` (`given`, `withdrawn`), `version` e `at`.

In `app_settings`, `privacy_name` e `privacy_contact`: chi tratta i dati e come scrivergli.

<a id="che-cosa-dice-l-atleta"></a>
## Che cosa dice l'atleta

Migrazione `0032`, decisione in [decisioni/0103](decisioni/0103-l-atleta-risponde.md). Le scrive solo `athlete-app`; si cancellano con l'atleta.

**`athlete_moods`**: `athlete_id`, `day`, `mood` (`good`, `so_so`, `bad`). Nessuna riga: non ha risposto. Si cancella dopo 90 giorni.

**`athlete_reports`**: una segnalazione.

| Campo | Significato |
|---|---|
| `reason` | `cannot` (non riesce), `low_energy`, `ill`, `pain`. Null 90 giorni dopo la fine. |
| `from_day`, `to_day`, `discipline` | I giorni, al massimo 60 avanti, e uno sport solo; null: tutti. |
| `workout_ids`, `before` | Le sedute di quei giorni quando l'ha scritta, e com'erano per l'atleta. |
| `can_train`, `words`, `from_mood` | Se riesce ad allenarsi; fino a 200 caratteri, null dopo 90 giorni; nata da «Male». |
| `state` | `open`, `answered`, `withdrawn`. |
| `answer`, `answered_at`, `seen_at` | La risposta: `absent`, oppure una voce per seduta (`moved`, `shorter`, `changed`, `removed`, `kept`). Con la segnalazione ancora `open` sono le voci già decise. `seen_at`: l'atleta l'ha letta. |

Quando conta ancora lo dicono `isOpen` e `isSoon` in `_shared/access/reports.ts`, una sola regola per app e server.

**`session_reports`**: com'è andata una seduta: `said` (`done`, `not_done`), `minutes` (solo senza orologio), `rpe`, `words` (null dopo 90 giorni).

<a id="che-cosa-chiede-l-atleta"></a>
## Che cosa chiede l'atleta

Migrazione `0033`, decisione in [decisioni/0104](decisioni/0104-l-atleta-propone.md). **`athlete_proposals`**: le crea solo `athlete-app`, il coach risponde; si cancellano con l'atleta, e le chiuse 90 giorni dopo la risposta, o dopo essere state scritte se l'atleta le ha ritirate.

| Campo | Significato |
|---|---|
| `id` | Lo sceglie l'app dell'atleta: la stessa spedita due volte resta una. |
| `kind` | `days` (giorni e tempo), `about` (fattori di vita e nota), `race`. |
| `race_id` | La gara della scheda; di una nuova, l'id che avrà se entra. |
| `value` | La scheda come la vuole: ciò che ha cambiato, e per il resto com'era quando la richiesta è arrivata; null: la gara è da togliere. |
| `was` | Com'era la scheda in quel momento; null: una gara nuova. |
| `state` | `open`, `accepted`, `refused`, `withdrawn`. Aperta ce n'è al massimo una per cosa. |
| `answered_at`, `seen_at` | Quando il coach ha risposto; quando l'atleta l'ha letta. |

Nella scheda entra solo la differenza fra `value` e `was` (`withAsked` in `_shared/access/proposals.ts`). Se c'è già lo dice `isInCard`, una sola regola per app e server; una gara nuova c'è anche se il coach l'ha scritta a mano, con lo stesso nome e giorno.

## Controlli su Intervals.icu

`athlete_checks` (migrazione `0013`, [decisioni/0037](decisioni/0037-controllo-periodico-degli-atleti.md)): una riga per atleta, cancellata con l'atleta.
- `athlete_id` (chiave, riferimento ad `athletes`), `checked_at`;
- `key_status`: `valid`, `invalid` (401/403), `none` (nessuna chiave), `unreachable` (Intervals.icu non risponde: nessuna anomalia);
- `zone_problems`, `threshold_problems`: elenchi di testi che iniziano con lo sport, ad esempio «Corsa, zone: 5 zone in PCoach, 7 zone su Intervals.icu»; numero e limiti delle zone e Sweet Spot sono fra gli `zone_problems`. L'FTP sui rulli non c'è, perché non ferma nulla.
- `absences_found`: assenze che l'atleta ha scritto sul suo calendario e PCoach non ha, o ha con altre date: id dell'evento, tipo e giorni, fino alla fine dell'assenza. `absences_ignored`: gli id di quelle che il coach ha ignorato, o tolto dopo averle aggiunte.
- `races_found` e `races_ignored`: lo stesso per le gare, con nome, giorno, priorità e sport. Con `race` è una gara che PCoach ha già: l'atleta l'ha spostata a quel giorno o, con `gone`, l'ha tolta. Quali restano da decidere lo dice `undecided` (`_shared/workouts/raceEvent.ts`).
- `watch`: se Intervals.icu passa le sedute all'orologio, `{ state, service }` con `state` `on`, `off` o `unknown` (`watchOf` in `_shared/workouts/watch.ts`); null se non ancora letto. `watch_ok`: il coach ha detto «Va bene così».
- `push_problems`: le sedute che l'orologio non ha ricevuto, con evento, servizio e motivo.

La scrivono la Edge Function `athlete-checks` ogni 30 minuti e `intervals-sync` all'apertura della scheda; la legge la Squadra.

## Note di modellazione

- **Storici datati** (`thresholds_log`, `load_metrics_log`): tutti condividono la stessa forma (`loggedEntryMeta`: `date` + `source` + `note` opzionale). Il campo `source` è un enum volutamente aperto a fonti future (es. `garmin_sync`) senza richiedere un cambio di struttura.
- **`periodization_model`** non è un input libero del coach: è sempre derivato da `primary_objective` dalla UI, per evitare incoerenze tra obiettivo e modello di periodizzazione.
- **`secondary_objective`** esclude deliberatamente `preparazione_gara` e `ripartenza_post_stop`, perché questi due riguardano solo l'obiettivo primario (definiscono l'impianto dell'intero piano, non possono essere "secondari").

## Sezioni volutamente assenti

Non esistono campi per dati sanitari sensibili, storico infortuni dettagliato, o dati biometrici continui (es. HRV giornaliero) — scelta di perimetro, non lacuna. Dettagli e motivazione in [limiti-roadmap.md](limiti-roadmap.md).

## Storico `schema_version`

L'evoluzione delle versioni dello schema (incluso lo split `nome`/`cognome` introdotto in `1.4.0`) è tracciata in [CHANGELOG.md](../CHANGELOG.md) e nelle relative ADR ([decisioni/0006-modello-dati-identita-e-sync-automatica.md](decisioni/0006-modello-dati-identita-e-sync-automatica.md)), non qui: questo file descrive solo lo stato attuale dello schema.
