# Backend

**Quando leggerlo**: prima di modificare le tabelle Postgres, le policy RLS, le funzioni SQL delle sedute o le Edge Function (`claude-proxy`, `intervals-sync`, `weekly-feedback`).

## Tabelle Postgres

Lo schema è versionato in `supabase/migrations/`, da eseguire in ordine numerico:
- `0001`/`0002`: RLS e `is_coach()`;
- `0003`: definizione di `athletes` e `app_settings`, create in origine dalla dashboard;
- `0004`: tabelle delle sedute, trigger e funzioni SQL;
- `0005`: rimozione dell'import una tantum dei piani salvati nella scheda, concluso;
- `0006`: tipo di generazione `continue` in `plan_generations.kind`;
- `0007`: tabella `weekly_reviews`, funzione `regenerate_weekly_review`, colonna `app_settings.feedback_params`;
- `0008`: colonne di tracciabilità di `plan_generations`, rifiuto delle proposte con data di partenza passata, funzione `claude_key_configured`;
- `0009`: esito e dati dell'attività sulle sedute svolte (`workouts.completion_outcome`, `completion_ratio`, `activity_*`);
- `0010`: job orario del feedback, con attesa della risposta fino a 150 s;
- `0011`: colonna `app_settings.zone_models`;
- `0012`: colonna `workout_sync.synced_hash`;
- `0013`: tabella `athlete_checks` e job `athlete-checks-30min` ([decisioni/0037](decisioni/0037-controllo-periodico-degli-atleti.md));
- `0014`: colonne `weekly_reviews.coach_text` e `coach_text_at`, il testo della bozza corretto dal coach ([decisioni/0038](decisioni/0038-bozza-del-feedback-salvata-e-storico-compatto.md));
- `0015`: modello di Claude salvato allineato al nuovo predefinito ([decisioni/0041](decisioni/0041-migrazione-a-claude-sonnet-5-5.md));
- `0016`: commento di `workouts.activity_rpe`, scritto anche dal coach quando segna una seduta svolta ([decisioni/0049](decisioni/0049-vista-della-seduta-cifre-esecuzione-e-rpe.md));
- `0017`: pulizia dei dati del sistema a 3 zone e delle soglie d'intensità tolte ([decisioni/0050](decisioni/0050-solo-5-e-7-zone-e-intensita-dai-modelli.md));
- `0018`: rimozione dell'invio email del feedback ([decisioni/0052](decisioni/0052-niente-email-del-feedback.md));
- `0019`: commento di `workouts.completed_activity_id`, anche per le attività create da PCoach ([decisioni/0054](decisioni/0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md));
- `0020`: colonna `workouts.activity_choice`, le attività scelte dal coach per una seduta ([decisioni/0066](decisioni/0066-attivita-della-seduta-scelte-dal-coach.md));
- `0021`: colonna `plan_generations.cycle_restart`, la scelta «Riparti da carico 1» ([decisioni/0067](decisioni/0067-fasi-visibili-e-ciclo-che-riparte.md));
- `0022`: la scelta delle attività nella cronologia della seduta, funzione `private.workout_execution` ([decisioni/0069](decisioni/0069-scelta-delle-attivita-nella-cronologia.md));
- `0023`: colonne `plan_generations.targets`, i minuti decisi dal coach ([decisioni/0077](decisioni/0077-minuti-decisi-dal-coach.md)), e `app_settings.load_rules`, le regole di «Minuti e carico» ([decisioni/0078](decisioni/0078-minuti-e-carico-nelle-impostazioni.md));
- `0024`: funzione `update_workouts`, per «Ripianifica» solo i minuti o solo la qualità ([decisioni/0081](decisioni/0081-ripianifica-mirata.md)).
- `0025`: colonna `workout_sync.remote_hash`, per riconoscere gli eventi cambiati a mano ([decisioni/0082](decisioni/0082-applica-e-invia.md));
- `0026`: funzione `restore_weekly_review`, che rimette il feedback di prima se «Rigenera» non riesce ([decisioni/0089](decisioni/0089-una-sola-creazione-e-messaggio-che-resta.md));
- `0027`: tabella `send_locks` e funzione `take_send_lock`, un invio alla volta per atleta; evento `activities_corrected` nella cronologia ([decisioni/0090](decisioni/0090-vale-cio-che-era-sul-calendario.md));
- `0028`: tabelle `athlete_absences` e `athlete_limits`, colonne `workouts.absence_id`, `athlete_checks.absences_found` e `absences_ignored`, funzione `save_absence` ([decisioni/0097](decisioni/0097-assenze-limiti-rientro.md));
- `0029`: tabelle `push_keys`, `push_subscriptions` e `push_sent` e job `notify-30min` ([decisioni/0098](decisioni/0098-notifiche-sul-dispositivo.md)); tabella `race_events` e colonne `athlete_checks.races_found`, `races_ignored`, `watch`, `watch_ok` e `push_problems` ([decisioni/0099](decisioni/0099-gare-orologio-vasca.md));
- `0030`: tabelle `athlete_access` e `athlete_consents`, colonne `app_settings.privacy_name` e `privacy_contact`, funzione `my_role` ([decisioni/0101](decisioni/0101-accesso-degli-atleti.md));
- `0031`: colonna `athlete_access.activities_read_at`, e uso dello schema `private` alla service role: senza, i trigger di `workouts` rifiutano le scritture delle funzioni ([decisioni/0102](decisioni/0102-pagine-dell-atleta.md));
- `0032`: tabelle `athlete_moods`, `athlete_reports` e `session_reports`, colonne `workouts.completed_by_athlete`, `workouts.athlete_rpe` e `athlete_absences.days_at`, origine `athlete` nella cronologia ([decisioni/0103](decisioni/0103-l-atleta-risponde.md));
- `0033`: tabelle `athlete_proposals` e `push_athletes`, colonna `push_subscriptions.athlete_id`, funzioni `put_proposal` e `notified_athletes`; toglie `my_profile` ([decisioni/0104](decisioni/0104-l-atleta-propone.md)).

- **`athletes`**: `id` (text, chiave primaria: l'identificativo di 8 caratteri generato dall'app), `data` (jsonb, l'intero `AthleteTrainingProfile` — vedi [modello-dati.md](modello-dati.md)), `updated_at` (timestamptz, usato per il controllo di concorrenza ottimistico).
- **`app_settings`**: riga singola (`id = 1`), contiene configurazione globale del coach: `claude_api_key` (scritta dall'app solo quando il coach ne inserisce una nuova, mai riletta: l'app sa solo se c'è, con `claude_key_configured()`), `claude_model` (uno dei modelli ammessi), preferenze del piano e tono del feedback (vuoti = predefiniti nel codice), `weekly_feedback_*` (timezone, giorno, ora), `load_rules` (regole di «Minuti e carico» e, in `methodology`, la metodologia per tutti gli atleti che non ne hanno una loro, [decisioni/0095](decisioni/0095-scheda-e-impostazioni-da-leggere.md); jsonb; i valori assenti o non validi prendono il predefinito), `feedback_params` (soglie dell'analisi del feedback, jsonb; i valori assenti prendono i predefiniti di `_shared/feedback/params.ts`, le chiavi sconosciute si ignorano), `zone_models` (modelli di zone a 5 e 7 zone per allineare Intervals.icu a PCoach, da cui vengono anche i domini d'intensità, [decisioni/0050](decisioni/0050-solo-5-e-7-zone-e-intensita-dai-modelli.md); jsonb; i valori assenti o non validi prendono i predefiniti di `_shared/workouts/zoneModels.ts`; la chiave `sweet_spot`, `{min, max}` in % intere dell'FTP, sono i limiti dello Sweet Spot, [decisioni/0063](decisioni/0063-sweet-spot-come-target-della-bici.md); `indoor_pct`, da 0 a 30, è quanto vale in meno l'FTP sui rulli per tutti, 5 se manca, [decisioni/0096](decisioni/0096-quale-valore-vale.md)).
- **`training_plans`, `plan_generations`, `workouts`, `workout_sync`, `workout_events`**: le sedute e ciò che le riguarda. Colonne, vincoli e stati in [modello-dati.md § Sedute e piani](modello-dati.md#sedute-e-piani).
- **`weekly_reviews`**: le valutazioni settimanali. Colonne e stati in [modello-dati.md § Valutazioni settimanali](modello-dati.md#valutazioni-settimanali).
- **`athlete_checks`**: l'ultimo controllo di ogni atleta su Intervals.icu. Colonne in [modello-dati.md § Controlli su Intervals.icu](modello-dati.md#controlli-su-intervalsicu).
- **`athlete_absences`, `athlete_limits`**: assenze e limiti. Colonne e regole in [modello-dati.md § Assenze e limiti](modello-dati.md#assenze-e-limiti).
- **`race_events`**: che cosa c'è sul calendario per ogni gara. Colonne in [modello-dati.md § Gare sul calendario](modello-dati.md#gare-sul-calendario).
- **`athlete_access`, `athlete_consents`**: chi può entrare e lo storico dei consensi. Colonne in [modello-dati.md § Accesso degli atleti](modello-dati.md#accesso-degli-atleti).
- **`athlete_moods`, `athlete_reports`, `session_reports`**: che cosa dice l'atleta. Colonne in [modello-dati.md § Che cosa dice l'atleta](modello-dati.md#che-cosa-dice-l-atleta).
- **`athlete_proposals`**: che cosa chiede l'atleta. Colonne in [modello-dati.md § Che cosa chiede l'atleta](modello-dati.md#che-cosa-chiede-l-atleta).
- **`push_keys`** (una riga sola: le chiavi con cui il server firma), **`push_subscriptions`** (un dispositivo per riga: indirizzo, chiavi per cifrare, ultimo invio, `athlete_id` di chi è, null per il coach), **`push_sent`** (ciò che è già stato detto al coach) e **`push_athletes`** (ciò che un atleta sa già: giorno e impronta delle sedute da oggi in poi, fin dove si è guardato, le settimane degli ultimi cinque messaggi, risposte non lette): vedi [`notify`](#notify-edge-function).

## Funzioni SQL del feedback

- `regenerate_weekly_review(p_id)`: nella stessa transazione rende `superseded` la valutazione e ne crea una `pending` con `revision + 1`. Rifiuta (`review_busy`) se la riga è bloccata da un'elaborazione in corso. `security invoker`, eseguibile da `authenticated` e `service_role`.
- `restore_weekly_review(p_failed, p_reason)`: se la rigenerazione non ha dato un messaggio, nella stessa transazione la cancella (con le altre prove non riuscite della stessa settimana) e rimette l'ultima versione che ne ha uno, `approved` se era approvata e `draft` altrimenti, con il motivo in `error`. Restituisce il suo id; null, senza toccare nulla, se la rigenerazione è riuscita o è in lavorazione, o se non c'è un messaggio da rimettere (una versione preparata a settimana in corso, nel fuso di `weekly_feedback_timezone`, e mai toccata dal coach non torna). Stessi permessi ([decisioni/0089](decisioni/0089-una-sola-creazione-e-messaggio-che-resta.md)).

## Trigger delle sedute

- `workouts_before_update`: incrementa `revision` quando cambia il contenuto della seduta (`private.workout_content`). Il client non può impostarla. Azzera `change_note` se non ne arriva una nuova, così una nota descrive una sola modifica.
- `workouts_before_insert`: ogni seduta nasce con `revision = 1`.
- `workouts_audit`: dopo ogni insert o update scrive gli eventi in `workout_events`:
  - creata, modificata o spostata, con le istantanee prima e dopo;
  - approvata, annullata, sostituita o ripristinata;
  - passata a un altro piano;
  - bloccata o sbloccata;
  - svolta o non svolta, con l'origine (`intervals`, `manual`, o `athlete` se l'ha segnata l'atleta) nella nota;
  - attività scelte dal coach, tolte o tornate all'abbinamento automatico (`activities_chosen`, `activities_removed`, `activities_automatic`), con attività e minuti prima e dopo (`private.workout_execution`). Sostituisce l'evento svolta o non svolta dello stesso salvataggio;
  - attività corretta da PCoach (`activities_corrected`), quando una seduta riconosciuta da sola passa a un'altra attività, con le stesse istantanee.

  Quando una seduta già inviata (e non svolta) viene annullata o sostituita, imposta `workout_sync.pending_delete`. Se la seduta torna attiva, lo azzera.

## Funzioni SQL delle sedute

`security invoker` (vale la RLS del chiamante), `search_path` vuoto, `EXECUTE` solo ad `authenticated`.

- **`apply_plan_generation(p jsonb)`**: applica una proposta in un'unica transazione. Contenuto di `p`:
  - `generation_id`, `athlete_id`, `from_date`;
  - `plan` (`name`, `start_date`, `end_date`, `weeks_meta`);
  - `keep` (comprese le sedute dopo il periodo) e `supersede`, ciascuno come elenco di `{id, revision}`;
  - `insert` (sedute nuove, con `replaces`).

  Rifiuta con un'eccezione, e quindi non applica nulla, se:
  - la generazione non è `proposed` (`generation_not_proposed`);
  - una seduta classificata non è più alla revisione vista nell'anteprima (`stale_workouts`);
  - resta una seduta attiva dalla data di ripartenza non classificata (`unclassified_workouts`).

  Altrimenti:
  1. chiude il piano attivo al giorno prima della ripartenza e crea il nuovo;
  2. segna le sedute da sostituire (prima, per liberare gli slot);
  3. sposta le mantenute nel nuovo piano;
  4. inserisce le nuove come bozze, collegando `superseded_by`;
  5. segna la generazione `applied`.

  Rifiuta anche una data di partenza già passata nel fuso del coach (`from_date_past`).
- **`take_send_lock(p_athlete, p_holder, p_seconds)`**: prende o rinnova il blocco dell'invio di un atleta in `send_locks` (`athlete_id`, `holder`, `until`). `true` se è di chi lo chiede: nuovo, già suo o scaduto. Una sola istruzione, così due richieste insieme non lo ottengono entrambe. `security invoker`, quindi vale la RLS ([decisioni/0090](decisioni/0090-vale-cio-che-era-sul-calendario.md)).
- **`update_workouts(p jsonb)`**: cambia il contenuto di sedute esistenti in un'unica transazione e restituisce quante. Contenuto di `p`:
  - `athlete_id`, `note` (per la cronologia), `generation_id` (null per i soli minuti);
  - `items`: `id`, `revision` e il contenuto nuovo, senza giorno e disciplina;
  - `weeks`: `plan_id` e `meta`, la voce di `weeks_meta` che sostituisce quella con la stessa `week_start`.

  Rifiuta tutto se una seduta è svolta, bloccata, non attiva o a un'altra revisione (`stale_workouts`), se una settimana non è nel piano (`week_not_found`) o se la generazione non è `proposed`.

  Ripeterla è innocuo.
- **`save_absence(p jsonb)`**: salva un'assenza o un limite insieme alle sedute che cambia, in un'unica transazione, e restituisce quante sedute. Contenuto di `p`:
  - `athlete_id`, `note` (per la cronologia), `create` se è nuova, `remove` se si toglie;
  - una sola fra `absence` e `limit`;
  - `items`: `id`, `revision`, `was` (lo stato che il coach ha visto), stato nuovo, giorno, posto, contenuto, `needs_review` e `absence_id` delle sedute.

  Rifiuta tutto se una seduta è svolta, sostituita, di un altro atleta, a un'altra revisione o in un altro stato (`stale_workouts`), se ciò che si cambia non c'è più o è già da togliere (`absence_not_found`, `limit_not_found`) o se ce n'è un'altra con le stesse date (`athlete_absences_once`). Togliendo un'assenza già sul calendario, o che potrebbe esserci, la riga resta con `pending_delete`. Un'assenza dell'atleta aggiunta esce da `absences_found`; tolta, entra in `absences_ignored`.
- **`claude_key_configured()`**: `true` se la chiave di Claude è salvata, senza restituirla.
- **`my_role()`**: chi è entrato, `coach`, `athlete` (con nome, email, consenso e contatto del coach) o `none`. In `public` è un passaggio con i permessi di chi chiama; il lavoro è nella funzione omonima di `private`, con i campi scritti uno per uno.
- **`notified_athletes()`**: gli atleti con un accesso aperto e il consenso che hanno le notifiche accese su almeno un dispositivo, senza dire quali. Solo per il coach.
- **`put_proposal(…)`**: ritira la richiesta aperta per la stessa cosa e scrive la nuova, tutto o niente e una alla volta per atleta; la stessa spedita due volte non fa niente. Solo per `athlete-app`. Un indice unico impedisce comunque due richieste aperte per la stessa cosa.

## Autenticazione e RLS

Supabase Auth con un utente coach e un utente per ogni atleta invitato (vedi [sicurezza.md](sicurezza.md)). Le regole qui sotto valgono per il coach; un atleta ne ha una sola, sui propri dispositivi in `push_subscriptions`, e per il resto legge solo da `my_role()` e da `athlete-app`. `supabase/migrations/0001_enable_rls.sql` e `supabase/migrations/0002_move_is_coach_private.sql` (da eseguire in quest'ordine) definiscono:

- `private.is_coach()`: funzione SQL `security definer` con `search_path` vuoto, che confronta `auth.uid()` con l'UUID letterale dell'utente coach (incollato in `0001` al posto del placeholder `INCOLLA-QUI-UUID-UTENTE-COACH`). Vive nello schema `private`, che non è esposto da PostgREST: non esiste un endpoint `/rest/v1/rpc/is_coach` e nessun client può chiamarla direttamente. `EXECUTE` è revocato a `public` e `anon` e concesso solo ad `authenticated` (con `USAGE` sullo schema `private`), perché le policy RLS sono valutate con i privilegi del chiamante. Motivazione in [decisioni/0012-is-coach-schema-privato.md](decisioni/0012-is-coach-schema-privato.md).
- RLS abilitata su `athletes` e `app_settings`, con 4 policy ciascuna (select/insert/update/delete, tutte `to authenticated using/with check (private.is_coach())`).
- RLS abilitata anche sulle tabelle delle sedute e su `weekly_reviews`. `training_plans`, `plan_generations`, `workouts`, `workout_sync`, `weekly_reviews`, `athlete_checks`, `send_locks`, `athlete_absences`, `athlete_limits` e `race_events` hanno una policy `for all` con `private.is_coach()`; `push_subscriptions` chiede che la riga sia dell'utente, e che `athlete_id` sia il suo, o null per il coach. `athlete_access` e `athlete_consents` si possono solo leggere, e di `athlete_access` non si legge `invite_hash` (quindi niente `select=*`): le scrive solo `athlete-access`. `athlete_moods`, `athlete_reports` e `session_reports` le legge solo il coach, che di `athlete_reports` può cambiare solo `state`, `answer` e `answered_at`; il resto lo scrive `athlete-app`. Di `athlete_proposals` il coach legge tutto e cambia solo `state` e `answered_at`. `push_keys`, `push_sent` e `push_athletes` non hanno policy né permessi: le legge solo `notify`, con la service-role key. `workout_events` ha solo select e insert: la cronologia non si modifica né si cancella, se non a cascata con la seduta. Nessuna policy per il ruolo `anon`: con RLS abilitata, Postgres nega di default ogni richiesta priva di policy applicabile.
- Il JWT del coach autenticato è allegato automaticamente dal client `supabase-js`: nessuna modifica è stata necessaria alle query esistenti per abilitare RLS (vedi [decisioni/0010-autenticazione-coach-rls-reale.md](decisioni/0010-autenticazione-coach-rls-reale.md)).

## Concorrenza ottimistica: `syncLoadMetrics`

Scrittura mirata usata per aggiornare `training_status.load_metrics_log` senza richiedere un salvataggio esplicito della scheda (es. dopo una sincronizzazione Intervals.icu in background):

1. Legge la riga corrente (`data`, `updated_at`) da `athletes`.
2. Fonde i nuovi dati nel log esistente, senza mai sovrascrivere una voce con `source: "manual"` per la stessa data.
3. Scrive con `PATCH .../athletes?id=eq.<id>&updated_at=eq.<updated_at noto>`: se nel frattempo la riga è stata modificata altrove, la condizione sull'`updated_at` noto non trova righe da aggiornare e la risposta è vuota (nessuna sovrascrittura silenziosa).
4. Se la risposta contiene la riga aggiornata, aggiorna `updated_at` locale.
5. Aggiorna anche la mappa in memoria `athletes[id]` nello store Pinia, cosi la UI riflette subito il nuovo log senza un refetch.

## `claude-proxy` (Edge Function)

Proxy verso `api.anthropic.com` per la generazione delle sedute, necessario perché Anthropic rifiuta le chiamate dirette dal browser (CORS) e perché la Claude API key non deve mai raggiungere il client.

- **Autenticazione del chiamante**: JWT di sessione valido, verificato con `auth.getUser()`, e lettura di `app_settings` con quel JWT: solo il coach ottiene la riga (RLS), altrimenti 403. La sola anon key non basta.
- **Richiesta**: `POST { prompt, system?, max_tokens?, model?, effort?, generation_id }`: `prompt` è il messaggio, `system` le istruzioni.
- **Consenso ritirato**: `generation_id` è obbligatorio, perché dice di quale atleta è la richiesta; senza la sua riga risponde 400. Se l'atleta ha ritirato il consenso risponde 403 con `code: "withdrawn"`, segna la richiesta come fallita e non chiama Claude.
- **`generation_id`** ([decisioni/0094](decisioni/0094-il-piano-a-pagina-intera.md)): con l'id di una riga di `plan_generations` la funzione vi scrive anche la risposta (`raw_response`, `response_model`, `response_id`, `stop_reason`, `usage`) o, se la chiamata non riesce o Claude rifiuta, `status: failed` ed `error` (`_shared/claude/planAnswer.ts`). Scrive solo se la riga è ancora `proposed`, con la service-role key, dopo aver verificato che chi chiama è il coach. Il lavoro continua anche se chi ha chiamato se n'è andato (`EdgeRuntime.waitUntil`).
- **Risposta**: `{ text, stop_reason, model, usage, id }` in caso di successo; `{ error }` (stringa) con status 4xx/5xx in ogni caso di fallimento (JSON non valido, prompt mancante, non autenticato o non coach, chiave Claude non configurata, errore Anthropic, rete).
- `max_tokens`: quello del client (generazione: vedi [integrazioni.md](integrazioni.md#claude-generazione-delle-sedute)), 4096 se assente, mai oltre 19 000.
- `effort`: `low`, `medium` o `high` (`effortOf`), `high` se assente o non ammesso.
- `model`: il primo modello ammesso (`_shared/claude/models.ts`) fra quello della richiesta e quello di `app_settings`, altrimenti il predefinito.
- Parametri della chiamata e lettura della risposta: [integrazioni.md](integrazioni.md#claude-generazione-delle-sedute).

## `intervals-sync` (Edge Function)

Scrive le sedute sul calendario Intervals.icu dell'atleta, registra come attività quelle segnate come svolte a mano, e legge e allinea le zone dell'atleta. Regole di sincronizzazione e formato in [integrazioni.md](integrazioni.md#intervalsicu-sincronizzazione-delle-sedute), zone in [integrazioni.md](integrazioni.md#intervalsicu-zone-dellatleta).

- **Autenticazione del chiamante**: JWT di sessione, verificato con `auth.getUser()`, e lettura di `app_settings`: chi non è il coach riceve 403. Con un atleta che ha ritirato il consenso risponde `{ code: "withdrawn" }` a ogni azione tranne `send_done`. Il database è letto e scritto con lo stesso JWT (la chiave pubblica inviata dal client nell'header `apikey`, perché la anon key legacy del progetto è disattivata, più il JWT del coach), quindi vale la RLS.
- **Richiesta `{ action: "preview", athlete_id, week_start }`**:
  - legge gli eventi `WORKOUT` della settimana e, uno per uno, quelli memorizzati che non compaiono (404 = spariti);
  - registra come svolte, con esito e dati dell'attività, le sedute approvate abbinate con certezza a un'attività e corregge quelle riconosciute da sole con un'altra attività (regola unica `matchedIn` in `_shared/feedback/completion.ts`, [integrazioni.md](integrazioni.md#sedute-svolte)). Se la versione inviata di una seduta modificata non si legge, non registra nulla;
  - per le sedute svolte con l'evento in un giorno che deve venire legge se l'evento è abbinato alla loro attività (`paired`);
  - collega le sedute la cui creazione era rimasta senza risposta (`create_uncertain`) all'evento con il loro `external_id`, e se sono annullate o sostituite le segna da rimuovere (`adoptEvents`);
  - salva l'impronta dell'evento (`remote_hash`) nelle righe che non l'hanno, se l'evento è ancora quello inviato;
  - confronta zone e soglie della scheda con le impostazioni su Intervals.icu (`alignmentOf` in `_shared/workouts/icuDiff.ts`).

  Risponde `{ remote: { events: [{id, updated, hash, date, paired?}], missingIds }, completed, alignment }`, con `alignment` `{ read, diffs, missing }`: se le impostazioni si sono lette, le differenze sport per sport e gli sport senza soglia nella scheda. Quali sedute si fermano lo dice `blockOf` (regole in [integrazioni.md](integrazioni.md#intervalsicu-zone-dellatleta)). Non scrive nulla su Intervals.icu.
- **Richiesta `{ action: "apply", athlete_id, workout_id, op, expected_revision, send_id }`**, con `op` tra `create`, `update`, `overwrite`, `recreate` e `delete`. Esegue una sola operazione:
  - prende il blocco dell'atleta per 180 s con `send_id`, l'identificativo dell'invio, e lo rinnova a ogni seduta; se è in corso un altro invio risponde 409 (`code: "busy"`). Senza `send_id` il blocco vale per la sola richiesta ([decisioni/0090](decisioni/0090-vale-cio-che-era-sul-calendario.md));
  - rifiuta con 409 (`code: "stale"`) se la revisione è cambiata dall'anteprima;
  - invia solo sedute approvate e valide che non usano un valore diverso da Intervals.icu, riletto prima di ogni creazione o aggiornamento (altrimenti risponde `{ ok: false, error }` con il motivo, e così se la lettura non riesce); una seduta che nel frattempo risulta svolta non si scrive (`code: "changed"`). Rimuove le sedute annullate o sostituite con `pending_delete`, mai se svolte, e l'evento di una seduta approvata già svolta o passata se è ancora in un giorno che deve venire e non è abbinato alla sua attività (`leftoverProblem` rilegge entrambi prima di togliere);
  - scrive con `sendEvent` (`_shared/workouts/sendOnce.ts`, regole in [integrazioni.md](integrazioni.md#una-sola-creazione)): `code: "changed"` se l'atleta ha cambiato l'evento dopo l'anteprima, senza scrivere nulla; `create_uncertain` se non si sa se la creazione è avvenuta;
  - dopo l'invio confronta il `workout_doc` con la struttura (`workoutDocIssue`) e salva l'impronta del contenuto (`synced_hash`) e quella dell'evento restituito (`remote_hash`), [decisioni/0032](decisioni/0032-indicazioni-separate-e-verifica-di-ritorno.md);
  - salva subito l'esito in `workout_sync` e in `workout_events`.

  Risponde `{ ok, outcome, warning }` oppure `{ ok: false, error }`.
- **Richiesta `{ action: "absence_apply", athlete_id, absence_id, send_id }`** ([decisioni/0097](decisioni/0097-assenze-limiti-rientro.md)): porta l'assenza sul calendario, ne aggiorna l'evento o lo toglie, secondo la riga riletta dal database, con lo stesso blocco delle sedute. Regole in [integrazioni.md](integrazioni.md#intervalsicu-assenze). Salva l'esito in `athlete_absences` e risponde `{ ok: true, outcome }` (`created`, `updated`, `deleted`, `none`) oppure `{ ok: false, error }`. Se non riesce l'assenza vale comunque in PCoach.
- **Richiesta `{ action: "race_apply", athlete_id, race_id, send_id }`** ([decisioni/0099](decisioni/0099-gare-orologio-vasca.md)): porta una gara sul calendario, ne aggiorna l'evento o lo toglie. Che cosa fare lo ricava dalla scheda salvata e da `race_events` (`raceTasks`), con lo stesso blocco delle sedute. Regole in [integrazioni.md](integrazioni.md#intervalsicu-gare). Risponde `{ ok: true, outcome }` (`created`, `updated`, `deleted`, `none`) oppure `{ ok: false, error }`, con `code: "ask"` se sul calendario c'è già una gara che può essere quella, o se l'atleta l'ha spostata: non si scrive niente e ciò che c'è entra in `races_found`.
- **Richiesta `{ action: "send_done", athlete_id, send_id }`**: libera il blocco dell'invio appena finito. Se si è persa una risposta l'app la manda 45 secondi dopo ([decisioni/0107](decisioni/0107-esci-da-un-dispositivo-e-correzioni.md)).
- **Richiesta `{ action: "zones_read", athlete_id }`**: legge `GET /sport-settings` e risponde `{ settings }` con, per ogni sport, solo `id`, `types`, `ftp`, `indoor_ftp`, `lthr`, `max_hr`, `threshold_pace`, `power_zones`, `hr_zones`, `pace_zones`, `sweet_spot_min` e `sweet_spot_max`. Non scrive nulla.
- **Richiesta `{ action: "sport_apply", athlete_id, discipline, values, seen }`** ([decisioni/0096](decisioni/0096-quale-valore-vale.md)), con `values` fra `threshold`, `indoor`, `zones`, `bounds`, `sweet_spot`, `lthr`, `hr_zones` e `hr_bounds`, e `seen` i due valori letti dal coach per ciascuno. Legge la scheda salvata, i modelli di `app_settings.zone_models` e `GET /sport-settings`:
  - se uno dei valori non è più quello visto non scrive nulla e risponde `{ ok: false, code: "changed", error }`; quelli già uguali li salta;
  - scrive gli altri in una volta sola (`sportUpdate` in `_shared/workouts/icuDiff.ts`) con `PUT /sport-settings/{id}?recalcHrZones=false`: `ftp`, `threshold_pace` in m/s, `indoor_ftp`, le zone, `sweet_spot_min` e `sweet_spot_max`, `lthr` e `max_hr`. Se Intervals.icu ha rifatto le zone di frequenza dalla FC di soglia nuova, le riscrive una volta, da sole;
  - confronta ciò che Intervals.icu ha salvato e aggiorna `athlete_checks`, così la Squadra non dice più «diverso». Risponde `{ ok: true, settings }` oppure `{ ok: false, error }`, con `code: "uncertain"` se non si sa se la scrittura è avvenuta.
- **Richiesta `{ action: "manual_activity", athlete_id, workout_id, op }`**, con `op` `create` o `delete`, per le sedute segnate come svolte a mano (`completion_source = "manual"`), con il blocco dell'atleta per la sola operazione, [decisioni/0054](decisioni/0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md):
  - `create`: solo per sedute approvate con `activity_rpe`. Se `completed_activity_id` è già valorizzato non fa nulla. Altrimenti cerca fra le attività del giorno quella con `external_id` `pcoach-manual:<id>` e, se non c'è, la crea una volta sola, con la stessa regola delle sedute (`POST /activities/manual`, campi in [integrazioni.md](integrazioni.md#intervalsicu-sedute-svolte-a-mano)). Salva l'id in `workouts.completed_activity_id` e registra un evento `manual_activity` in `workout_events`;
  - `delete`: rimuove l'attività (`DELETE /activity/{id}`; un 404 vale come rimossa) e azzera `completed_activity_id`.

  Risponde `{ ok: true, activity_id? }` oppure `{ ok: false, error }`. Senza chiave risponde `{ ok: false, code: "no_key", error }`.
- **Richiesta `{ action: "activity_rpe", athlete_id, workout_id, rpe }`**, con `rpe` intero da 1 a 10, per le sedute riconosciute da Intervals.icu (`completion_source = "intervals"`), [decisioni/0086](decisioni/0086-rpe-aggiunto-dal-coach.md): legge l'attività `completed_activity_id` (`GET /activity/{id}`); se ha già un RPE lo tiene, altrimenti lo scrive (`PUT /activity/{id}` con il solo `icu_rpe`) e controlla il valore restituito. Poi aggiorna `workouts.activity_rpe` e, se ha scritto, registra un evento `activity_rpe`. Un'attività di Strava non si modifica. Risponde `{ ok: true, rpe, kept }` oppure `{ ok: false, error }`.
- **Trasporto** (`_shared/workouts/icuClient.ts`): gli indirizzi li compone `icuUrl` (`_shared/workouts/activityRpe.ts`): quelli di un'attività esistente stanno in `/api/v1/activity/{id}`, gli altri sotto `/api/v1/athlete/0`. Timeout di 10 s e fino a 2 nuovi tentativi su 429, 5xx ed errori di rete (attesa di 1 s, poi 3 s, oppure `Retry-After`, al massimo 10 s). Una creazione (`POST`) si ripete solo dopo un 429: dopo un 5xx o senza risposta può essere già avvenuta. I messaggi d'errore sono riformulati senza header né chiavi.

## `weekly-feedback` (Edge Function)

Adattatore della pipeline in `supabase/functions/_shared/feedback/pipeline.ts`, che contiene tutta la logica (stati, nuovi tentativi, abbinamento, metriche, validazione) ed è testata con Vitest. La funzione fornisce solo il database (supabase-js), Intervals.icu e Claude. Motivazioni in [decisioni/0019](decisioni/0019-feedback-analisi-deterministica-approvazione.md).

**Due chiamanti**:
- **`pg_cron`, ogni ora**, con un bearer che deve essere **esattamente** la service-role key (letta da Vault). Il gateway JWT da solo accetterebbe anche la chiave pubblica.
  1. Il lunedì, dall'ora di `weekly_feedback_time` (contano solo le ore) fino a fine giornata, nel fuso `weekly_feedback_timezone` (se non è un fuso valido vale `Europe/Rome`, `safeTimeZone` in `_shared/feedback/period.ts`), crea una valutazione `pending` per la settimana appena conclusa, per ogni atleta con chiave Intervals.icu e almeno una seduta approvata in quella settimana. La creazione è un `upsert … ignoreDuplicates` sull'indice unico della revisione: due esecuzioni non creano due righe. Se esiste già una valutazione creata durante la settimana e non ancora approvata, viene sostituita da una nuova revisione (`regenerate_weekly_review`). Restano una valutazione approvata e una bozza di cui il coach ha corretto il testo (`coach_text`, [decisioni/0038](decisioni/0038-bozza-del-feedback-salvata-e-storico-compatto.md)). `weekly_feedback_day` non è più usato: vale sempre `lunedi`.
  2. Elabora la coda (al massimo 20 righe, entro 100 s): righe `pending` o `analyzed` con meno di 3 tentativi. Ogni riga viene prima bloccata per 180 s (`locked_until`).
- **Il coach**, con il JWT di sessione: il database è letto e scritto con RLS. Dopo l'autenticazione la funzione verifica che il chiamante possa leggere `app_settings`, cioè che sia il coach. Agisce solo su valutazioni esistenti: crearle spetta a `pg_cron`. Azioni `POST { action, … }`:
  - `regenerate` (`review_id`, `note` facoltativa): `regenerate_weekly_review`, poi elaborazione; senza un messaggio nuovo rimette quello di prima (`restore_weekly_review`) e risponde 502 `{ id, error, code: "kept" }`. Il giro automatico fa lo stesso con una rigenerazione rimasta a metà, al primo tentativo che non riesce;
  - `retry` (`review_id`): riparte da `analysis_failed` o `generation_failed`; se era una rigenerazione e non riesce, rimette il messaggio di prima come `regenerate`;
  - `approve` (`review_id`, `text`, `approved_at` se si corregge un messaggio approvato): da `draft` ad `approved` con il testo del coach, che è il messaggio definitivo per l'atleta; vale anche su una valutazione già `approved` che il coach ha corretto, se `approved_at` è ancora quello (altrimenti errore 409), e svuota `coach_text` ([decisioni/0093](decisioni/0093-feedback-percorso-storico.md)). PCoach non lo invia: lo consegna il coach ([decisioni/0052](decisioni/0052-niente-email-del-feedback.md)).

  Risposta `{ id, status }` oppure `{ error }`.

**Passi di una valutazione**:
1. **Analisi** (`pending` → `analyzed`):
   - legge zone e soglie dell'atleta su Intervals.icu (`sport-settings`), che servono a dire quali attività sono misurate con valori diversi da quelli di PCoach ([integrazioni.md](integrazioni.md#metro-dell-attivita)). Una differenza o una soglia che manca non ferma la valutazione ([decisioni/0096](decisioni/0096-quale-valore-vale.md));
   - legge le sedute approvate della settimana come le aveva l'atleta sul calendario (`asAssigned` in `_shared/feedback/assigned.ts`, [decisioni/0090](decisioni/0090-vale-cio-che-era-sul-calendario.md)), il numero di bozze, le modifiche del coach (`workout_events`) e i piani;
   - legge le attività dal lunedì precedente alla domenica e il benessere dei 35 giorni precedenti;
   - costruisce il contratto `feedback_input` ([integrazioni.md § Claude (feedback settimanale)](integrazioni.md#claude-feedback-settimanale));
   - per le sole sedute con ripetute da misurare legge il file dell'attività (`/activity/{id}/streams.json`: tempo, potenza, distanza) e rifà l'analisi con quello; se non si legge la valutazione prosegue, senza quel giudizio ([decisioni/0084](decisioni/0084-ripetute-lette-dal-file.md));
   - segna come svolte le sedute abbinate con confidenza `confirmed` o `high`, e corregge quelle riconosciute da sole;
   - legge assenze e limiti delle due settimane, mai il tipo di assenza, e per quali sedute l'atleta aveva avvisato, mai il motivo né le parole;
   - conta come svolta una seduta segnata dall'atleta senza orologio e non ancora registrata dal coach, con la sua durata e il suo sforzo, anche se quel giorno c'è un'attività di un altro sport o l'atleta risultava assente (`saidActivities` in `_shared/feedback/completion.ts`). Non ne salva un abbinamento;
   - se nessuna seduta approvata è arrivata all'atleta, o se era assente e nessuna conta, la valutazione diventa `skipped`, senza chiamare Claude;
   - un errore di Intervals.icu lascia la riga `pending` con il tentativo contato, e dopo 3 tentativi la porta in `analysis_failed`.
2. **Testo** (`analyzed` → `draft`):
   - chiamata a Claude con output strutturato e `max_tokens` 4000 ([integrazioni.md](integrazioni.md#claude-feedback-settimanale));
   - un output non valido viene ritentato una volta con l'elenco degli errori, poi diventa `generation_failed`; un rifiuto di Claude (`refusal`) diventa subito `generation_failed`;
   - un errore transitorio (rete, 429, 5xx, nessuna risposta in 100 s) lascia la riga `analyzed` per il giro successivo.

**Trasporto**:
- letture di Intervals.icu con timeout di 15 s e fino a 2 nuovi tentativi su 429, 5xx ed errori di rete;
- Claude con timeout di 100 s, e 140 s in tutto dall'inizio dell'invocazione;
- un'eccezione durante l'elaborazione conta come tentativo non riuscito e non ferma le altre righe della coda.

**Risposta all'invocazione schedulata**: `{ ranAt, planned, processed: [{ id, status }] }`.

Configurazione di `pg_cron` e Vault in [decisioni/0008](decisioni/0008-feedback-automatico-schedulato.md). Il job `weekly-feedback-hourly` (`5 * * * *`) è definito in `migrations/0010_weekly_feedback_cron_timeout.sql`. `net.http_post` aspetta la risposta fino a 150 s (`timeout_milliseconds`), il limite di una Edge Function, così `net._http_response` registra l'esito reale anche il lunedì, quando la funzione lavora più a lungo. Le risposte restano in quella tabella per 6 ore (`pg_net.ttl`).

## `athlete-checks` (Edge Function)

Controllo periodico degli atleti ([decisioni/0037](decisioni/0037-controllo-periodico-degli-atleti.md)). Il job `athlete-checks-30min` (`20,50 * * * *`, `migrations/0013_athlete_checks.sql`) la chiama con un bearer che deve essere **esattamente** la service-role key, letta da Vault (`weekly_feedback_service_role_key`, la stessa del feedback). Nessun altro chiamante è ammesso.

Per ogni atleta, uno alla volta:
1. senza chiave Intervals.icu salva `key_status: none`;
2. legge `/sport-settings` e salva in `athlete_checks` l'esito (`athleteCheck`, `_shared/workouts/athleteChecks.ts`): `invalid` su 401/403, `unreachable` se Intervals.icu non risponde, altrimenti `valid` con soglie, zone e Sweet Spot diversi (`icuDiffs`). Le differenze che contano solo per le sedute a frequenza cominciano con «(a battiti)» (`savedProblem`), e l'app le legge con `readProblem`;
3. con una chiave valida legge wellness e attività (finestra `syncWindowStart`), unisce il log (`mergeLoadMetrics`, `_shared/workouts/loadMetrics.ts`) e, se qualcosa cambia, aggiorna `athletes.data` **senza cambiare `updated_at`**, con la condizione `updated_at = valore letto`: se il coach ha salvato nel frattempo, la scrittura si salta;
4. legge dal calendario le assenze da 42 giorni prima, per quelle già cominciate, a 120 dopo, e segna in `athlete_checks.absences_found` quelle che PCoach non ha o ha con altre date; senza una chiave valida svuota l'elenco ([integrazioni.md](integrazioni.md#intervalsicu-assenze));
5. legge le gare fino a un anno avanti e segna in `races_found` quelle che PCoach non ha e quelle che l'atleta ha spostato o tolto; legge se l'invio all'orologio è acceso (`watch`; quando lo è, `watch_ok` torna falso) e le sedute dei prossimi 7 giorni che l'orologio non ha ricevuto (`push_problems`), [integrazioni.md](integrazioni.md#intervalsicu-gare). Una lettura non riuscita lascia ciò che si sapeva; senza una chiave valida si svuotano.

Prima degli atleti, per ciò che è più vecchio di 90 giorni, toglie il tipo dalle assenze, motivo e parole da `athlete_reports`, le parole da `session_reports`, e cancella le righe di `athlete_moods` e le richieste chiuse di `athlete_proposals`.

Risponde con un riepilogo (atleti, controllati, chiavi non valide, non raggiungibili, carichi aggiornati o saltati), che resta in `net._http_response`. Un errore su un atleta non ferma gli altri. Anche `intervals-sync` (`zones_read`) salva lo stesso esito in `athlete_checks`, con RLS del coach, quando la scheda controlla zone e soglie.

## `athlete-access` (Edge Function)

L'accesso degli atleti ([decisioni/0101](decisioni/0101-accesso-degli-atleti.md)). Solo lei scrive `athlete_access` e `athlete_consents`, e crea gli utenti. Le azioni, per chi chiama:

| Chi | Azione | Che cosa fa |
|---|---|---|
| chi ha il codice | `look` | a chi è intestato e se ha già una password; non consuma il codice |
| chi ha il codice | `enter` | consuma il codice e salva la password: crea l'utente, o lo aggiorna e lo sblocca. Se qualcosa non riesce il codice torna valido, a meno che il coach abbia tolto l'accesso intanto. Un utente rimasto da un ingresso interrotto si riprende |
| l'atleta | `consent`, `withdraw` | accetta, oppure ritira o rifiuta: scrive prima lo storico, poi la riga. `consent` vale solo per la versione di testo che il server conosce |
| il coach | `invite` | crea il codice e lo restituisce, una volta sola. Rifiuta senza email o anno di nascita, senza nome e contatto del coach, se può essere minorenne e manca il consenso di un genitore, se l'email è già usata |
| il coach | `close` | toglie l'accesso o annulla l'invito |
| il coach | `email` | porta l'email per entrare a quella della scheda, senza mandare email |

Un rifiuto previsto è una risposta 200 con `{ ok: false, code, error }`; gli errori veri hanno uno stato 4xx o 5xx.

## `athlete-app` (Edge Function)

Ciò che un atleta vede delle sue sedute, gare e messaggi ([decisioni/0102](decisioni/0102-pagine-dell-atleta.md)), ciò che dice al coach ([decisioni/0103](decisioni/0103-l-atleta-risponde.md)), i suoi dati e ciò che propone ([decisioni/0104](decisioni/0104-l-atleta-propone.md)). Risponde solo a chi ha un accesso aperto e ha accettato il testo di adesso; l'atleta lo dice `athlete_access`, mai la richiesta. Legge con la service-role key e restituisce solo i campi scritti in `_shared/access/ownView.ts` e `proposals.ts` (`ownCard`). Tre azioni per leggere:

- `read`: solo dal database;
- `refresh`: prima rilegge da Intervals.icu le attività degli ultimi 14 giorni e segna le sedute svolte, con la stessa regola dell'app (`_shared/feedback/record.ts`). Al massimo una volta ogni 5 minuti per atleta (`activities_read_at`). Senza chiave, o se Intervals.icu non risponde, vale ciò che si sa già. Su Intervals.icu non scrive mai;
- `export`: la copia per «Scarica i tuoi dati»: la sua parte della scheda, ciò che ha scritto, le risposte, i messaggi e i consensi.

| Che cosa | Regola |
|---|---|
| Sedute | dal lunedì della settimana scorsa alla domenica della prossima, nella versione e nel giorno che l'atleta ha sul calendario; le svolte sempre. Tolte o sostituite, finché l'evento è sul suo calendario |
| Assenze | solo le date, quelle dell'ultimo invio, finché l'evento è sul calendario; quella di un giorno, che non ci va, se quel giorno non resta niente da fare |
| Messaggi | l'ultimo testo approvato di ogni settimana, al massimo 12 |
| Gare e settimane | nome, data, distanza e obiettivo; le fasi dall'inizio del piano, al massimo da 8 settimane fa, alla prossima gara A |
| Soglie | i valori con la data e i modelli di zone: watt e passi li calcola l'app |
| Dalla scheda | nome, email, nascita, sesso, peso, sport, giorni (con ciò che fa di solito), fattori di vita con la nota, gare. Mai livello, «Note libere» e metodologia |
| Richieste | quelle aperte, e quelle con una risposta non ancora letta |
| «Il tuo carico» | `_shared/access/ownLoad.ts`: più, come o meno del solito (acuto su cronico oltre 1,30 o sotto 0,70) e le ultime otto settimane, con i minuti previsti e fatti. Solo con sei settimane di allenamenti e dati di non più di tre giorni |

Se una lettura non riesce risponde con un errore, mai con una parte. Il giorno è quello del fuso del feedback.

Nove azioni per scrivere, che rispondono con la pagina aggiornata. `day` è il giorno in cui l'atleta ha scritto, al massimo una settimana fa, perché senza rete partono dopo; le regole sono in `_shared/access/reports.ts` e `proposals.ts`. Un errore su un campo torna con `field`.

| Azione | Che cosa fa |
|---|---|
| `mood` | «Come stai?» di quel giorno. «Bene» ritira una malattia o un dolore dei giorni prima |
| `report` | «Non riesco», o il perché di «Male». Il numero lo sceglie l'app, così la stessa spedita due volte resta una; una nuova per gli stessi giorni prende il posto di quella aperta. Le sedute che tocca le trova la funzione, e salva com'erano. Poi chiama `notify`, senza aspettarla |
| `withdraw`, `seen` | la ritira; ha letto la risposta. Ritirarne una già ritirata o mai arrivata va bene lo stesso, perché l'app può non sapere se era partita; se il coach ha già risposto rifiuta con `code: "answered"` |
| `session` | fatta o non fatta. Con durata e sforzo una seduta senza attività diventa svolta (`completed_by_athlete`), nel giorno che l'atleta aveva sul calendario; «non fatta» la rimette da fare solo se l'aveva segnata l'atleta e il coach non l'ha registrata né ha scritto un altro sforzo. Con un'attività riconosciuta lo sforzo arriva fino ad `activity_rpe` solo se Intervals.icu non ne ha uno |
| `profile` | scrive nella scheda i campi mandati fra nome, cognome, email, anno, sesso, peso, solo se la riga è ancora quella letta (altrimenti rilegge, fino a tre volte). L'email cambia prima quella per entrare (`_shared/access/loginEmail.ts`, usata anche da `athlete-access` per «Usa … anche per entrare» e per un invito nuovo): se è di un altro, anche solo invitato, o se si ferma a metà, resta quella di prima. Un anno che rende l'atleta minorenne si rifiuta se non c'è il sì di un genitore. `seen` sono i valori che l'atleta aveva davanti, più d'uno se l'ha riscritto prima che partisse: partita un altro giorno, se intanto la scheda è cambiata si rifiuta |
| `propose` | giorni, una gara o «Da sapere». Il numero lo sceglie l'app. Di `value` vale solo ciò che è diverso da `seen`, ciò che l'atleta aveva davanti; il resto è com'è adesso nella scheda. Prende il posto di quella aperta per la stessa cosa (`put_proposal`); uguale alla scheda, la ritira e basta |
| `unpropose`, `proposal_seen` | la ritira (`answered` se il coach ha già risposto); ha letto la risposta |

## `notify` (Edge Function)

Notifiche sui dispositivi del coach ([decisioni/0098](decisioni/0098-notifiche-sul-dispositivo.md)) e degli atleti ([decisioni/0104](decisioni/0104-l-atleta-propone.md)). Chi la chiama:
- **`pg_cron`**, job `notify-30min` (`0,30 * * * *`, `migrations/0029_notifiche_e_gare.sql`), e **`athlete-app`** appena un atleta manda una segnalazione (`{ only: "coach" }`: gli altri atleti aspettano il giro della mezz'ora), con un bearer che deve essere **esattamente** la service-role key;
- **il coach o un atleta**, con il JWT di sessione e solo se `my_role()` lo riconosce: `{ action: "key" }` dà la chiave pubblica per accenderle, e per un atleta scrive da dove si parte, `{ action: "test", endpoint }` manda una prova a un dispositivo suo.

A ogni giro, per il coach:
1. senza suoi dispositivi in `push_subscriptions` non fa nulla e non segna nulla come detto;
2. legge le sedute di oggi e domani, quelle che oggi o domani sono ancora sul calendario, i feedback dell'ultima settimana conclusa, i piani attivi, lo stato delle chiavi, le segnalazioni aperte fino a domani (senza le parole), le richieste aperte (solo di chi) e `push_sent`. Se una lettura non riesce non manda niente;
3. `buildNotices` (`_shared/push/notices.ts`) decide che cosa dire. Giorno e ora sono quelli del fuso del feedback;
4. scrive in `push_sent` prima di mandare, così due giri insieme non mandano due volte; se non arriva a nessun dispositivo toglie ciò che ha scritto e si riprova al giro dopo;
5. manda con `sendPush` (`_shared/push/webpush.ts`). Un dispositivo che non c'è più (404 o 410) si cancella.

| Notifica | Quando |
|---|---|
| «Giulia: segnalazione per oggi», o «per domani» | subito, dalle 7 alle 21; scritta di notte, alle 7. Una per atleta e giorno. Mai il motivo |
| «Giulia: seduta di domani non partita», o «calendario di domani da aggiornare» | dalle 7 alle 21, per una seduta di oggi o domani ferma da almeno un'ora. Una per atleta e giorno. Non per chi non ha una chiave valida |
| Riepilogo: feedback da leggere, feedback non riusciti, richieste degli atleti, piani che finiscono entro 7 giorni, chiavi non valide | una al giorno, alle 7 o alle 7:30, se c'è qualcosa di nuovo. Il giorno del feedback aspetta che siano pronti, fino a 3 ore dopo la loro ora, mai oltre le 20 |

Ciò che è stato detto si dimentica dopo 60 giorni; una chiave, quando torna valida.

Poi, per ogni atleta con un accesso aperto, il consenso al testo di adesso e almeno un dispositivo (`_shared/push/athleteNotices.ts`):
1. legge le sue sedute di qui a 120 giorni come le vede lui (`_shared/access/readOwn.ts`, le stesse regole di `athlete-app`), gli ultimi cinque messaggi e le risposte non lette. Mentre il coach sta inviando (`send_locks`) aspetta il giro dopo;
2. le confronta con `push_athletes`. Senza un punto di partenza lo scrive e basta, anche di notte; chi le spegne riparte da capo;
3. scrive ciò che sa adesso prima di mandare, e se non arriva a nessun dispositivo lo rimette com'era. Di notte non manda: alle 7 arriva ciò che è cambiato, in una volta sola.

| Notifica all'atleta | Quando |
|---|---|
| «Il tuo coach ti ha risposto» | a una segnalazione o a una richiesta |
| «La seduta di domani è cambiata», «è stata spostata», «è stata tolta», «Una seduta nuova per oggi», «Il programma di oggi e domani è cambiato» | solo oggi e domani, e solo ciò che è arrivato sul calendario |
| «Il tuo coach ha mandato gli allenamenti nuovi» | almeno tre sedute nuove insieme |
| «Un messaggio dal tuo coach» | una settimana nuova; una correzione allo stesso messaggio no |

Una sola per giro: la prima è il titolo, le altre stanno sotto.
