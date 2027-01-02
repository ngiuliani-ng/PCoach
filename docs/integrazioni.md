# Integrazioni

**Quando leggerlo**: prima di toccare la sincronizzazione Intervals.icu o i prompt e le chiamate a Claude.

## Intervals.icu

Ogni atleta può avere una `integrations.intervals_icu_api_key` personale (vedi [modello-dati.md](modello-dati.md)), salvata in chiaro (vedi [sicurezza.md](sicurezza.md)). Autenticazione verso l'API con **Basic auth**, username letterale `API_KEY` e password la chiave dell'atleta.

Due endpoint usati, entrambi su `https://intervals.icu/api/v1/athlete/0/...`:
- `wellness?oldest=&newest=`: restituisce i dati giornalieri (`id` = data). Il carico usa CTL e ATL; il feedback anche HRV, frequenza a riposo e sonno.
- `activities?oldest=&newest=`: restituisce le attività svolte. Il carico le usa per contare gli allenamenti al giorno (`workouts_count`), il feedback per l'abbinamento con le sedute.

Le sedute segnate come svolte a mano entrano nel carico perché PCoach le registra come attività su Intervals.icu (vedi [Intervals.icu: sedute svolte a mano](#intervalsicu-sedute-svolte-a-mano)).

**Logica di merge** (`mergeLoadMetrics` in `_shared/workouts/loadMetrics.ts`, usata da `refreshFromIntervalsIcu` nell'app e dalla Edge Function `athlete-checks`): per ogni voce wellness con `ctl`/`atl` validi, se esiste già una voce nel log per quella data con `source: "manual"` viene **lasciata intatta** (non sovrascritta); altrimenti viene scritta/aggiornata con `source: "intervals_icu_sync"`, `tsb` ricalcolato (`round((ctl − atl) × 10) / 10`) e `workouts_count` dal conteggio attività dello stesso giorno.

**Finestra di sincronizzazione**: gli ultimi 14 giorni fino a oggi compreso, mai oltre (`RESYNC_DAYS`; per i giorni futuri Intervals.icu restituisce un carico proiettato, che non è un dato), oppure dal giorno dopo l'ultima voce se il log è più vecchio, oppure 30 giorni se è vuoto (`syncWindowStart`). Gli ultimi giorni si rileggono sempre perché un'attività caricata in ritardo cambia il carico dei giorni già salvati. Se nessuna voce cambia, la funzione restituisce `upToDate: true` e la scheda non viene riscritta.

**Sincronizzazione del carico**: ogni 30 minuti sul server, per tutti gli atleti con la chiave (`athlete-checks`, [decisioni/0037](decisioni/0037-controllo-periodico-degli-atleti.md)), senza cambiare `updated_at` della scheda. In più, tre trigger nell'app (coordinati da `composables/useIntervalsSync.ts`: niente chiamate concorrenti sullo stesso atleta):
1. Apertura della scheda atleta: `watch` in `AthleteEditor.vue` (non lo store) — vedi [architettura.md](architettura.md).
2. Inserimento o modifica della chiave Intervals.icu nella Scheda, dopo 1,5 s dall'ultima digitazione.
3. Avvio di una generazione o rigenerazione delle sedute (`usePlanMaker.ts`), così Claude riceve il carico aggiornato.

Il feedback settimanale non usa il log della scheda: legge carico e benessere direttamente da Intervals.icu al momento della valutazione.

<a id="sedute-svolte"></a>**Sedute svolte all'apertura della scheda**: dopo il caricamento delle sedute, l'app legge le attività degli ultimi 14 giorni (`fetchActivities`) e segna come svolte le sedute approvate abbinate con certezza: attività scelte dal coach, evento abbinato su Intervals.icu (`paired_event_id`), oppure stesso giorno e stessa disciplina con una sola coppia possibile (`matchedIn` in `_shared/feedback/completion.ts`, la stessa regola dell'analisi del feedback). Con la seduta si salvano l'esito rispetto al prescritto (sotto `completed_min_pct` è «Svolta in parte») e i dati dell'attività: minuti, metri, carico e RPE. Per le sedute già svolte nella stessa finestra i dati dell'attività vengono riletti, così un RPE inserito più tardi dall'atleta arriva comunque in PCoach. Una seduta riconosciuta da sola si corregge se poi arriva, con un abbinamento certo, un'altra attività, o se la sua è di un'altra seduta (`correctionsFrom`); mai se l'ha scelta il coach, se è segnata a mano, o se l'attività registrata è di un giorno non letto ([decisioni/0090](decisioni/0090-vale-cio-che-era-sul-calendario.md)). Le sedute si confrontano come le aveva l'atleta (`asAssigned` in `_shared/feedback/assigned.ts`): con una modifica non inviata vale la versione inviata, presa da `workout_events`, nel giorno in cui era sul calendario o, se lì non c'è un'attività, in quello di PCoach; una mai arrivata non si abbina per giorno. Si leggono anche le sedute dei 28 giorni intorno (`AROUND_DAYS`): un'attività abbinata all'evento di una di quelle, o scelta per lei, resta sua. Gli abbinamenti incerti (più sedute nello stesso giorno, spostamenti, sostituzioni) restano «Non registrata»: il coach li risolve scegliendo le attività (sotto). Questa lettura non scrive nulla su Intervals.icu, e un errore lascia le sedute come sono.

**Attività scelte dal coach** ([decisioni/0066](decisioni/0066-attivita-della-seduta-scelte-dal-coach.md)): «Cambia attività» nella seduta legge le attività dei 7 giorni prima e dopo e mostra quelle del giorno nella stessa disciplina, più quelle già abbinate (`activityOptions` in `app/src/domain/activityChoice.ts`).
- Con una o più attività la seduta è svolta con quelle: esito sul totale, dati sommati, RPE della più lunga (`chosenCompletion` in `_shared/feedback/completion.ts`). La rilettura dei dati aggiorna la somma solo se ci sono tutte.
- Senza attività la seduta torna non svolta e quelle escluse non si riabbinano; un'attività arrivata dopo sì.
- «Torna all'automatico» toglie la scelta e riapplica subito la regola.
- Non si scrive nulla su Intervals.icu: attività, abbinamento all'evento e carico restano come sono.
- Non vale per le sedute segnate a mano e serve la chiave Intervals.icu. Le attività senza dati non si possono scegliere.

Errori gestiti esplicitamente: chiave non valida (401 o 403), Intervals.icu che risponde con un altro errore, rete assente. Una chiave scritta ma non ancora salvata si prova, senza salvare il carico letto. L'esito compare come stato accanto al campo della chiave nella Scheda («Chiave valida.», «Chiave non valida…», «Non verificabile ora…»), senza bloccare il resto dell'interfaccia.

**Limite noto**: nessun retry/backoff sui rate limit di Intervals.icu nelle letture del carico — vedi [limiti-roadmap.md](limiti-roadmap.md). La scrittura delle sedute invece li ha (sezione seguente).

## Intervals.icu: zone dell'atleta

Chiave, zone e soglie si controllano anche ogni 30 minuti sul server (`athlete-checks`) e l'esito, salvato in `athlete_checks`, alimenta la Squadra ([decisioni/0037](decisioni/0037-controllo-periodico-degli-atleti.md)). La lettura all'apertura della scheda (`zones_read`) aggiorna lo stesso esito.

All'apertura della scheda `useIcuAlignment.ts` legge le impostazioni degli sport su Intervals.icu (`intervals-sync`, azione `zones_read`, contratto in [backend.md](backend.md#intervals-sync-edge-function)) e le confronta con il profilo salvato. Le differenze sono un elenco solo (`icuDiffs` in `_shared/workouts/icuDiff.ts`, decisione in [decisioni/0096](decisioni/0096-quale-valore-vale.md)), lo stesso per Scheda, riga [«Da sistemare»](design-ui.md#da-sistemare), invio, controllo periodico e scrittura.

- **Cosa si confronta**, per ogni disciplina praticata e con le misure in cui PCoach scrive le sue sedute ([decisioni/0105](decisioni/0105-battiti-e-misura-per-sport.md)):
  - la soglia in vigore oggi: passo della corsa, CSS, FTP. Tolleranza 1 s/km, 1 s/100 m, 1 W;
  - l'FTP sui rulli (`indoor_ftp`): quello di strada meno la percentuale della scheda o delle Impostazioni, entro 1 W;
  - quante zone ci sono (il nuoto ne ha sempre 7) e, se sono tante uguali, i loro limiti con quelli del modello di Impostazioni, entro 1 punto percentuale;
  - la FC di soglia di corsa e bici, quante zone di frequenza ci sono e i loro limiti in battiti, entro 2 battiti. Se lo sport non va a frequenza la differenza è `aside`: conta, e si vede, solo per le sedute a frequenza da oggi in poi. I limiti si confrontano solo con la stessa FC di soglia, e vanno bene se coincidono con quelli di una delle due;
  - lo Sweet Spot della bici in potenza, `sweet_spot_min` e `sweet_spot_max`.
- **Che cosa si ferma** (`blockOf`): le sole sedute da creare o aggiornare che hanno una zona in quello sport e in quella misura; per lo Sweet Spot quelle che lo usano. Le sedute a passo si fermano anche se la scheda non ha la soglia, quelle a frequenza se non ha la FC di soglia, e quelle con una zona se le impostazioni non si sono lette. L'FTP sui rulli non ferma nulla, perché nessuna seduta parte «sui rulli». Le rimozioni partono sempre.
- **Scrittura** (azione `sport_apply`): tutti i valori scelti di uno sport insieme, mai uno che il coach non ha visto. I limiti vengono dal modello di Impostazioni; le zone di frequenza si scrivono in battiti, insieme a `lthr` e `max_hr`, dalla FC di soglia della scheda e dalla FC massima più alta fra scheda e Intervals.icu, che deve stare sopra l'ultimo limite. Con un numero di zone diverso su Intervals.icu la sola FC di soglia non le tocca.
- **«Quale vale?»** (`useIcuAlignment.ts`, [design-ui.md](design-ui.md#quale-vale)). Con PCoach si scrive su Intervals.icu. Con Intervals.icu si aggiorna la scheda: la soglia diventa una rilevazione di oggi, l'FTP sui rulli una percentuale solo dell'atleta, il numero di zone il suo sistema (5 o 7, mai per il nuoto). Limiti e Sweet Spot in PCoach sono uguali per tutti: si cambiano nelle Impostazioni.
- **Soglia mancante**: se per uno sport praticato la scheda non ha il passo di soglia o la CSS, o la FC di soglia quando serve (`missingValues`), la voce «Manca …» porta alle soglie, anche senza chiave Intervals.icu.
- **Errori**: se la lettura non riesce, la riga dice «Zone e soglie non controllate», con «Riprova» (una chiave non valida ha la sua voce); se la scrittura non riesce, la differenza resta e compare il messaggio di Intervals.icu.
- **Cambio del sistema di zone in PCoach** (dalla Scheda o con «Quale vale?»): se ci sono sedute da svolgere della disciplina da oggi compreso, una conferma dice quante sono. Se il coach procede, tornano «Da verificare» con il motivo, e le loro zone vanno adattate a mano (`useZoneChange.ts`, `domain/zoneChange.ts`).
- **Giorni o durate massime cambiati** nella scheda: al salvataggio le sedute da svolgere che non ci stanno più diventano «Da verificare» con il motivo, senza conferma ([decisioni/0076](decisioni/0076-avvisi-sul-piano.md)). Finché sono da verificare non si inviano.

## Intervals.icu: sincronizzazione delle sedute

«Approva e invia», nella Settimana, apre il [riepilogo prima dell'invio](#riepilogo-invio), e da lì le sedute vanno sul calendario Intervals.icu dell'atleta attraverso la Edge Function `intervals-sync` (contratto in [backend.md](backend.md#intervals-sync-edge-function)).

**API usate** (verificate nella specifica OpenAPI ufficiale, `https://intervals.icu/api/v1/docs`, il 2026-10-10), tutte su `/api/v1/athlete/0/...`:
- `GET events?oldest&newest&category=WORKOUT`: eventi della settimana, con `id`, `external_id` e `updated`;
- `GET events/{id}`: evento memorizzato fuori dalla settimana (404 = sparito);
- `POST events`: creazione;
- `PUT events/{id}`: aggiornamento, anche della data;
- `DELETE events/{id}`: rimozione;
- `GET activities`: il campo `paired_event_id` indica l'evento svolto.

**Limite delle chiavi API personali**: `POST events/bulk?upsert=true` e `PUT events/bulk-delete` agiscono per `external_id` solo sugli eventi «created by the same OAuth application». PCoach usa la chiave API di ogni atleta, non un'applicazione OAuth, quindi memorizza `remote_event_id` e opera per id. `external_id` (`pcoach:<id seduta>`) resta valorizzato e serve alla riconciliazione.

**Conversione** (`_shared/workouts/intervals.ts`, la stessa usata per l'anteprima nella seduta):

| PCoach | Evento Intervals.icu |
|---|---|
| `discipline` | `type`: `Run`, `Ride`, `Swim`, `WeightTraining` |
| `planned_date` | `start_date_local` = data + `T00:00:00`; in un aggiornamento nello stesso giorno resta l'ora dell'evento |
| `title` | `name` |
| note e struttura | `description`: note, riga vuota, testo del workout |
| durata e distanza | `moving_time` solo se tutti gli step sono a tempo; `distance` solo se tutti sono a distanza; altrimenti le calcola Intervals.icu |
| `primary_target` | `target`: `POWER`, `HR`, `PACE` |

Sintassi del testo, dal workout builder documentato sul forum di Intervals.icu:
- uno step per riga, come `- Riscaldamento<!> 15m Z1-Z2`: l'indicazione precede la durata ed è chiusa da `<!>`, così i numeri che contiene («1000m», «8'») restano testo e non diventano la durata ([decisioni/0032](decisioni/0032-indicazioni-separate-e-verifica-di-ritorno.md)); dall'indicazione si tolgono `<!>` e `^`;
- `m` significa minuti; le distanze si scrivono `2km` o `400mtr`;
- le zone sono di potenza senza suffisso, altrimenti `Z2 HR` o `Z2 Pace`;
- lo Sweet Spot si scrive `SS` (`- 10m SS`): la sintassi non è nella guida di Intervals.icu, ma è verificata su una seduta reale ([decisioni/0063](decisioni/0063-sweet-spot-come-target-della-bici.md));
- una ripetuta ha un'intestazione `Serie principale 4x`, con una riga vuota prima e una dopo; il testo dell'intestazione non viene interpretato e non ha separatore.

Le zone si riferiscono a quelle impostate sull'account Intervals.icu dell'atleta (FTP, FC di soglia, passo di soglia, CSS). Dopo ogni invio la funzione confronta, step per step, la struttura letta da Intervals.icu (`workout_doc.steps`) con quella della seduta (`workoutDocIssue`): numero di step, ripetizioni, durata o distanza di ogni step, e per gli step in SS la presenza di un target di potenza. Al primo scostamento salva un avviso (`last_warning`) che compare nella seduta, per esempio «Intervals.icu ha letto lo step 1 come 1000' invece di 4'».

**Regole della settimana** (classificazione in `_shared/workouts/sync.ts`):
- **Bozza**: non si invia ed è elencata come esclusa.
- **Bloccata**: non ancora svolta, con la struttura non valida o da verificare; si indica il motivo.
- **Approvata mai inviata**, oppure tolta da Intervals.icu e poi riapprovata: si crea, [una volta sola](#una-sola-creazione).
- **Modificata o spostata dopo l'invio**, oppure **invio precedente fallito**: si aggiorna per id.
- **Usa una soglia o una zona diversa** da Intervals.icu, o che manca nella scheda: resta bloccata con il motivo; le altre partono ([che cosa si ferma](#intervalsicu-zone-dellatleta)).
- **Contenuto da inviare diverso da quello inviato** (impronta `synced_hash`, per esempio dopo una correzione della conversione o per un invio precedente all'impronta): si aggiorna per id. Le sedute svolte non si confrontano.
- **Modificata su Intervals.icu**: `updated` diverso dall'ultimo noto e nome, testo, giorno o sport diversi da quelli dell'evento dopo l'invio (impronta `remote_hash`). `updated` da solo non basta: cambia per tutti gli eventi futuri anche quando su Intervals.icu cambia una soglia. È un conflitto. Il coach sceglie se sovrascrivere o lasciarla com'è; non c'è mai sovrascrittura silenziosa.
- **Sparita da Intervals.icu**: il coach sceglie se ricrearla.
- **Annullata o sostituita, ancora su Intervals.icu**: la rimozione è preselezionata, elencata a parte e contata nel pulsante di conferma, e parte dopo gli invii. Non è preselezionata se l'evento è stato cambiato su Intervals.icu dopo l'ultimo invio, o se la sostituta non è sul calendario e non parte in questo invio; se la sostituta doveva partire e non riesce, la vecchia resta.
- **Già svolta, o con il giorno passato, ma ancora sul calendario in un giorno che deve venire**: il riepilogo chiede se toglierla o lasciarla, e senza una risposta non parte nulla ([decisioni/0090](decisioni/0090-vale-cio-che-era-sul-calendario.md)). Non si propone se l'evento è abbinato a un'attività (degli ultimi 28 giorni, o della seduta) o se non si è potuto controllare.
- **Con il giorno passato e non svolta**: non si invia più, né nuova né modificata. È elencata sotto «Giorno passato, non si inviano più», senza scelta ([decisioni/0090](decisioni/0090-vale-cio-che-era-sul-calendario.md)).
- **Svolta**, negli altri casi: non si modifica né si rimuove.
- **Invariata**: nessuna operazione.

Eliminare o annullare una seduta in PCoach non rimuove mai da solo l'evento remoto.

<a id="riepilogo-invio"></a>**Il riepilogo prima dell'invio** (`domain/sendReview.ts`, [decisioni/0092](decisioni/0092-settimana-seduta-e-riepilogo.md)) parte da queste regole, e:
- le bozze senza nulla da verificare sono in elenco, e la conferma le approva;
- una seduta cambiata o tolta dall'atleta, già svolta e ancora sul calendario, o sostituita da una che non parte ancora, non ha una scelta preselezionata e senza scelta resta com'è. Se l'atleta ha cambiato solo il giorno si può tenere il suo: PCoach sposta la seduta e la reinvia;
- partono prima le tolte senza sostituta, poi nuove e cambiate, per ultime le sostituite la cui nuova è arrivata;
- una seduta porta con sé quella che sostituisce, anche se è in un'altra settimana: si leggono anche le settimane in cui era;
- se alcune sono ferme per un valore diverso da Intervals.icu, il pulsante lo aggiorna e le invia tutte, oppure si inviano solo le altre (`fixes`, `reviewAfterFixes`). Se l'aggiornamento non riesce non parte nessuna seduta;
- dopo tre errori di fila l'invio si ferma. Una seduta cambiata nel frattempo non conta come errore.

<a id="una-sola-creazione"></a>**Una sola creazione** (`_shared/workouts/sendOnce.ts`, [decisioni/0089](decisioni/0089-una-sola-creazione-e-messaggio-che-resta.md)):
- prima di creare si cerca fra gli eventi del giorno l'`external_id`; se un tentativo precedente è rimasto senza risposta (`create_uncertain`) si cerca nei 14 giorni prima e dopo, e in mancanza si accetta un evento senza `external_id` con lo stesso nome, testo, sport e giorno. Se la lettura non riesce, non si crea nulla;
- dopo una creazione senza risposta si rilegge una volta, 2 secondi dopo, escludendo ciò che c'era già; se l'evento non c'è, l'esito resta sconosciuto e il coach può riprovare;
- prima di aggiornare si rilegge l'evento: nello stesso giorno resta l'ora scelta dall'atleta; se l'atleta l'ha cambiato dopo l'anteprima ci si ferma e si rilegge la settimana, salvo che il coach abbia scelto di sovrascrivere.

**Un invio alla volta** ([decisioni/0090](decisioni/0090-vale-cio-che-era-sul-calendario.md)): ogni invio ha un identificativo e tiene il blocco dell'atleta finché non finisce; se ne è in corso un altro ci si ferma e si riprova dopo. Se la rete cade e una risposta si perde, il server può essere ancora al lavoro: il blocco resta 45 secondi e «Riprova» aspetta che siano passati (`services/intervalsSync.ts`, [decisioni/0107](decisioni/0107-esci-da-un-dispositivo-e-correzioni.md)). La conferma del riepilogo rilegge la settimana: se è cambiata un'operazione da eseguire non parte nulla e il coach ricontrolla.

**Esecuzione**: un'operazione per seduta, in sequenza, con timeout e nuovi tentativi (vedi [backend.md](backend.md#intervals-sync-edge-function)). L'esito è mostrato riga per riga, con «Riprova» solo sulle non riuscite, o «Rileggi la settimana» se l'atleta ne ha cambiata una nel frattempo.

<a id="applica-e-invia"></a>**«Applica e invia»** (`domain/sendPlan.ts`, `composables/useSendPlan.ts`, decisione in [decisioni/0082](decisioni/0082-applica-e-invia.md)): dall'anteprima di una proposta manda tutto il periodo, con le stesse operazioni.
1. Applica la proposta e approva le sedute nuove, o le bozze appena cambiate, senza nulla da verificare. Le bozze mantenute restano bozze.
2. Legge tutte le settimane (`preview`). Le sedute che usano una soglia o una zona diversa da Intervals.icu restano ferme, con il motivo; le altre partono.
3. Settimana per settimana crea e aggiorna, poi rimuove. Una sostituita si toglie solo se la sostituta finale (`superseded_by` seguito fino all'ultima) è sul calendario o è appena partita; se non c'è o è annullata, si toglie subito. Con la sostituta spostata in una settimana dopo, la rimozione parte con quella.
4. Non tocca gli eventi cambiati o spariti su Intervals.icu, né quelli rimasti di sedute già svolte o passate: li elenca, e decide il coach nel riepilogo prima dell'invio.
5. Dopo tre errori di fila si ferma. «Riprova», che c'è anche con sedute ferme per un valore diverso, rifà la lettura e manda solo ciò che manca.

Si lavora solo sulle sedute del periodo: quelle di prima, anche nella stessa settimana, non partono. Se la pagina si chiude a metà, ciò che manca compare in Squadra nelle due settimane prima.

## Intervals.icu: sedute svolte a mano

Una seduta segnata come svolta a mano ([design-ui.md](design-ui.md), RPE obbligatorio) diventa un'attività sul conto Intervals.icu dell'atleta, così Intervals.icu ne conta il carico in CTL e ATL e il grafico Carico e forma la mostra alla sincronizzazione successiva. Con «Non l'ha svolta» e con «Togli la seduta» l'attività si toglie da lì, prima che la seduta cambi in PCoach. Decisione in [decisioni/0054](decisioni/0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md); contratto dell'azione `manual_activity` in [backend.md](backend.md#intervals-sync-edge-function).

**API usate** (verificate nella specifica OpenAPI ufficiale, `https://intervals.icu/api/v1/docs`, il 2026-11-30):
- `POST /athlete/0/activities/manual`: creazione, con il corpo `Activity`;
- `GET /athlete/0/activities?oldest&newest`: ricerca per `external_id` prima di creare e dopo una creazione senza risposta;
- `DELETE /activity/{id}`: rimozione.

L'upsert `POST activities/manual/bulk` per `external_id` vale solo per le attività create dalla stessa applicazione OAuth: come per gli eventi, PCoach memorizza l'id (`workouts.completed_activity_id`) e opera per id.

**Attività** (`manualActivityPayload` in `_shared/workouts/manualActivity.ts`):

| PCoach | Attività Intervals.icu |
|---|---|
| `planned_date`, o il giorno di `completed_at` se l'ha segnata l'atleta | `start_date_local` = data + `T12:00:00` |
| `discipline` | `type`, come per gli eventi |
| `title` | `name` |
| durata prevista (`workoutTotals`, step a distanza stimati dal passo di soglia) | `moving_time`, `elapsed_time` |
| `activity_rpe` | `icu_rpe` |
| minuti × RPE ÷ 6, arrotondato (`manualLoad`) | `icu_training_load` |
| id della seduta | `external_id` = `pcoach-manual:<id>` |
| evento già inviato (`workout_sync.remote_event_id`) | `paired_event_id`, se presente |

`description` è «Segnata come svolta in PCoach, RPE N.». Se Intervals.icu rifiuta la creazione con un errore 4xx e c'era `paired_event_id`, la funzione riprova senza abbinamento.

**Flusso nell'app** (`markDone`, `markUndone` in `stores/workouts.ts`):
- «Segna come svolta» salva la seduta e poi chiede la creazione. Se riesce, l'app rilegge il carico (`useIntervalsSync().syncNow`). Se non riesce, la seduta resta svolta e offre «Registrala su Intervals.icu». Senza chiave non si crea nulla.
- «Segna come non svolta» rimuove prima l'attività creata da PCoach; se la rimozione non riesce, la seduta resta svolta e compare il motivo. Le attività riconosciute da Intervals.icu non si rimuovono mai.

**Effetti sull'abbinamento**: l'attività creata si abbina alla seduta manuale stessa (R1 con l'evento, altrimenti R2), che ha già `completed_at`, quindi nessuna seduta cambia stato. Il feedback settimanale la vede come le altre attività, con durata, carico e RPE.

## Intervals.icu: RPE aggiunto dal coach

L'RPE di una seduta riconosciuta è quello dell'attività su Intervals.icu (`icu_rpe`). Se manca, il coach lo chiede all'atleta e lo aggiunge con «Aggiungi RPE», dalla seduta o dal feedback (`AddRpe.vue`, `addRpe` in `stores/workouts.ts`). Decisione in [decisioni/0086](decisioni/0086-rpe-aggiunto-dal-coach.md); contratto dell'azione `activity_rpe` in [backend.md](backend.md#intervals-sync-edge-function).

- Si scrive **sull'attività**, con `PUT /api/v1/activity/{id}`, perché il feedback e la rilettura dei dati partono da lì: un valore salvato solo in PCoach andrebbe perso.
- Con più attività vale la più lunga, la stessa da cui si legge l'RPE.
- Da Garmin arriva solo l'RPE messo sull'orologio prima di salvare l'attività: Intervals.icu riceve il file originale, non le modifiche fatte dopo in Garmin Connect. Quelle fatte su Intervals.icu arrivano con la rilettura degli ultimi 14 giorni.
- Uno 0 è un RPE mancante, ovunque si legga un'attività (`readRpe` in `_shared/workouts/activityRpe.ts`): su Garmin il cursore parte da 0 ([decisioni/0087](decisioni/0087-rpe-con-le-parole-di-garmin.md)).
- Un RPE già presente non si sovrascrive; per correggerlo si va su Intervals.icu.
- Le attività arrivate da Strava non si modificano via API.
- Un feedback già preparato non cambia da solo: la riga dice «RPE 4, da valutare» e un avviso invita a premere «Rigenera», che rilegge le attività.

## Intervals.icu: assenze

Un'assenza di due o più giorni è un evento solo sul calendario dell'atleta (`_shared/workouts/absenceEvent.ts`, decisione in [decisioni/0097](decisioni/0097-assenze-limiti-rientro.md)). Parte dal riepilogo dell'invio, dopo le sedute, e mai da sola.

| PCoach | Evento Intervals.icu |
|---|---|
| `start_date` | `start_date_local`, a mezzanotte |
| `end_date` | `end_date_local` = mezzanotte del giorno dopo |
| non si allena, o si allena poco | `training_availability` `UNAVAILABLE` o `LIMITED` |
| sempre | `category` `HOLIDAY`, qualunque sia il tipo |
| nome | «Assente», oppure «Poco tempo: 45 min al giorno» |
| id dell'assenza | `external_id` = `pcoach:absence:<id>` |

- **Fine esclusa**: così Intervals.icu risponde per gli eventi di un giorno; la documentazione non lo dice. Dopo la scrittura si confrontano i giorni salvati con quelli chiesti, e se sono diversi l'assenza risulta non riuscita.
- **`max_training_time` non si scrive**: la sua unità non è documentata. I minuti li dice il nome.
- Si crea una volta sola, come le [sedute](#una-sola-creazione). Se una creazione resta senza risposta l'evento si cerca fra i giorni di allora e quelli di adesso, anche per toglierlo. Un'assenza di un giorno, o già passata e mai inviata, non crea eventi; una già sul calendario si tiene aggiornata.
- Un limite non va sul calendario.

**Assenze scritte dall'atleta**: `athlete-checks` legge gli eventi `HOLIDAY`, `SICK` e `INJURED` in corso e dei prossimi 120 giorni. Non si importano da sole: il coach preme «Aggiungi» o «Ignora». Se i giorni sono già segnati in PCoach non si dice nulla. Un'assenza aggiunta resta legata all'evento dell'atleta: PCoach ne aggiorna date e disponibilità, non il nome, e non lo toglie. Se l'atleta ne cambia le date la differenza compare fra quelle da decidere, con «Aggiorna».

## Intervals.icu: gare

Una gara della Scheda, con nome e giorno da oggi in poi, è un evento sul calendario dell'atleta (`_shared/workouts/raceEvent.ts`, decisione in [decisioni/0099](decisioni/0099-gare-orologio-vasca.md)). Parte dalla finestra che si apre salvando la Scheda, o dal riepilogo dell'invio delle sedute di quei giorni; mai da sola.

| PCoach | Evento Intervals.icu |
|---|---|
| priorità | `category` `RACE_A`, `RACE_B`, `RACE_C` |
| giorno | `start_date_local`, a mezzanotte |
| nome | `name` |
| sport | `type` `Run`, `Ride`, `Swim`; per gli altri `Other`, o nessuno se non è accettato |
| distanza o durata | `description` |
| `id` della gara | `external_id` = `pcoach:race:<id>` |

- **L'obiettivo non parte.**
- Si crea una volta sola, come le [sedute](#una-sola-creazione); se una creazione resta senza risposta l'evento si cerca in tutti i giorni provati. Dopo la scrittura si controlla il giorno salvato.
- Un evento è di PCoach solo se ha il suo `external_id`: con lo stesso nome può averlo scritto l'atleta, e allora si chiede.
- **Prima di aggiornare** si rilegge l'evento: se ha un giorno che PCoach non conosce non si scrive niente, e decide il coach.
- **Prima di creare** si guarda se entro due giorni c'è già una gara dello stesso sport, o di uno sport non chiaro come il triathlon: se c'è non si scrive niente, e il coach decide se è la stessa.
- Un evento scritto dall'atleta cambia solo in giorno e priorità, tiene l'ora e non si toglie mai.
- Una gara passata resta com'era sul calendario.

**Gare scritte dall'atleta**: `athlete-checks` legge gli eventi `RACE_A`, `RACE_B` e `RACE_C` fino a un anno avanti e segna quelle che PCoach non ha. Nella Scheda il coach le aggiunge, le lega a una gara che c'è già o le ignora. Aggiunta così com'è, sul calendario non si scrive niente.

**Gare spostate o tolte dall'atleta** (`movedRaces`): lo stesso controllo confronta ogni gara già inviata o legata con il suo evento. Nella Scheda il coach prende il giorno nuovo o rimette il suo, toglie la gara o la rimette.

## Intervals.icu: orologio

Le sedute all'orologio le passa Intervals.icu, se l'atleta l'ha acceso; PCoach legge soltanto (`_shared/workouts/watch.ts`).
- `GET /athlete/0` e `GET /athlete/0/connections` dicono quale servizio è collegato e quale riceve le sedute. La prima risposta contiene anche email e chiave dell'atleta: si tengono solo lo stato e il nome del servizio.
- **Spento** solo se nessun servizio riceve e non ce n'è uno di cui Intervals.icu non lo dice (Polar, Hammerhead, Sigma, iGPSPORT): in quel caso «non si sa».
- `push_errors` degli eventi dei prossimi 7 giorni dice quali sedute non sono arrivate, e perché.

## Claude (generazione delle sedute)

Flusso: `composables/usePlanMaker.ts` (dalla pagina `PlanPage.vue`) → `planPrompt.ts` costruisce il prompt → `services/claude.ts` (`callClaudeProxy`) → Edge Function `claude-proxy` (vedi [backend.md](backend.md)) → `api.anthropic.com`. Dalla risposta `extractJsonBlock` estrae il JSON (blocco ```` ```json ````, testo intero, oppure dalla prima `{` all'ultima `}` se c'è testo intorno). La risposta viene salvata in `plan_generations` e letta da `parseProposal` (`domain/regeneration.ts`):
- se `day` e `date` non coincidono, porta la data al giorno indicato (entro tre giorni) e lo segnala tra gli avvisi;
- scarta le sedute fuori dal periodo richiesto;
- assegna la metrica dei target per disciplina;
- con `availabilityIssues` (`domain/availability.ts`) segna «da verificare» (`needs_review`) le sedute in un giorno non disponibile, o che fanno superare la durata massima del giorno contando anche le sedute mantenute. Il motivo compare sotto la seduta nell'anteprima, e la seduta non si approva finché il coach non la rivede;
- segna «da verificare» le sedute con zone oltre il sistema dell'atleta («Usa la zona Z6, oltre le 5 zone impostate per la bici»);
- segna «da verificare» anche le sedute con la struttura incompleta (step senza durata o zona, seduta senza step), invece di lasciarle passare;
- se il coach ha deciso i minuti, porta le sedute a quei minuti (`alignProposal` in `domain/minutesPlan.ts`, vedi [sotto](#minuti-decisi-dal-coach)) prima di ogni altro controllo;
- con `weeklyIssues` (`domain/planChecks.ts`, decisione in [decisioni/0022](decisioni/0022-gare-tapering-controlli-proposta.md)) con la tabella dei minuti vuota aggiunge agli avvisi le settimane complete con un numero di sedute diverso da `sessions_per_week_target` e quelle con una variazione di volume rispetto alla precedente fuori da quella attesa per la fase (percentuali dell'atleta, tolleranza di 5 punti). Sono solo avvisi: tapering, gara e raccordo non si controllano; una gara C conta come una seduta, e di quella settimana il volume non si confronta.

Cambiando una seduta (`useSessionChecks.ts`) si legge se quel giorno l'atleta ha meno tempo, e decide il coach; una zona che l'atleta non ha la rende «da verificare», e così non parte. L'editor propone solo le zone del sistema dell'atleta per quella disciplina.

Il coach la vede come anteprima delle differenze prima di applicarla (vedi [architettura.md](architettura.md#flussi-principali)). Riaprendo la pagina si riprende l'ultima proposta non applicata, salvo che parta da una data già passata: in quel caso viene scartata, perché applicarla sostituirebbe sedute dei giorni trascorsi. Le sedute bloccate, aggiunte, ripristinate o spostate dopo la richiesta (`changedAfterRequest`, dalla cronologia) si mantengono e sono elencate nell'anteprima; se la cronologia non si legge la proposta non si riprende. Una richiesta aperta rimasta senza risposta da oltre 30 minuti viene chiusa come fallita alla generazione successiva.

<a id="risposta-del-piano"></a>**Una risposta che non si perde** ([decisioni/0094](decisioni/0094-il-piano-a-pagina-intera.md)): la risposta la scrive anche `claude-proxy`, nella riga della richiesta ([backend.md](backend.md#claude-proxy-edge-function)). La richiesta vive in `stores/planRequests.ts`, non nella pagina; se la risposta non torna, o la pagina si ricarica, lo store rilegge la riga ogni 4 secondi e quando la pagina torna visibile, fino a 170 secondi (`PLAN_ANSWER_MS`). A che punto è una richiesta lo dice `requestState` (`domain/planRequest.ts`): in preparazione, da leggere, da incollare a mano, non riuscita. Una non riuscita si ricorda per un giorno. Chiedendone un'altra la proposta di prima resta aperta finché la nuova non è arrivata. Riprendendo una richiesta in attesa, o da incollare, le sedute bloccate, aggiunte o spostate dopo si mantengono, come per una proposta già arrivata.

**Ritocchi alla proposta** (`domain/proposalEdit.ts`): giorno, durata, nota, «Tieni quella di ora», «Escludi». Si applicano dopo il riallineamento ai minuti e prima dei controlli, quindi una seduta spostata in un giorno non disponibile diventa da verificare. La durata usa le stesse regole di − e + di una seduta in piano (`domain/sessionMinutes.ts`).

**Motivo dello scarto**: scelto fra quattro, si scrive in testa alla nota della richiesta dopo («Proposta di prima scartata: troppo carico.»), se è di meno di 30 giorni fa e nel frattempo non se n'è applicata un'altra. «Era una prova» non si scrive. Applicando, la frase si toglie da `reason`.

**Calendario esplicito**: Claude sbaglia a ricavare il giorno della settimana da una data. Verificato il 2026-10-10: piani interi sfalsati di un giorno, anche verso giorni non disponibili. Per questo il prompt non chiede mai a Claude di fare questo calcolo. `planningCalendar` gli passa ogni data del periodo con il giorno, la disponibilità, la durata massima e l'attività prevista; Claude copia `date` e `day` dal calendario, e il controllo sopra rimedia agli errori residui. Una data di assenza ha `assente: true`, una con un limite `evita` («corsa: salite ripide»); il tipo di assenza non c'è ([decisioni/0097](decisioni/0097-assenze-limiti-rientro.md)).

**Contesto atleta inviato a Claude** (`buildAthleteContextForPrompt`):
- identità ridotta (decisione in [decisioni/0025](decisioni/0025-sistema-di-zone-e-dati-personali-a-claude.md)): solo il nome di battesimo, l'età calcolata dall'anno di nascita, sesso e peso; né cognome, né anno di nascita, né email. Anche nel messaggio e in `{{nome_atleta}}` l'atleta è chiamato per nome;
- discipline con livello e anni di pratica;
- `storico_allenamento` (`domain/trainingHistory.ts`, [decisioni/0074](decisioni/0074-storico-al-posto-di-volume-e-picco.md)): le ultime 8 settimane concluse e quella in corso, per disciplina con minuti, km, seduta più lunga e sedute svolte su quelle previste, attività fuori piano comprese. Le attività si leggono da Intervals.icu alla generazione (`fetchActivities`) o, se non risponde, da quelle salvate con i feedback; `fonte` dice quale. Una settimana senza attività ha `"dati": "mancanti"`. Una regola fissa chiede di ricavarne il volume di partenza. Senza nessuna attività è «nessuno storico disponibile»;
- `zone_per_disciplina`: il numero di zone del sistema dell'atleta (corsa e bici dal loro `zone_system`, nuoto 7); una regola fissa chiede di usare solo le zone da Z1 a quel numero;
- `intensita_per_disciplina`: per ogni disciplina, le zone di intensità bassa, media e alta del modello della sua misura, per la corsa sempre quello del passo («bassa Z1-Z2, media Z3-Z4, alta Z5-Z7», [decisioni/0050](decisioni/0050-solo-5-e-7-zone-e-intensita-dai-modelli.md)); la regola sulla distribuzione dell'intensità chiede di contare le zone così, come le conta il feedback;
- `vasca_m`: per chi nuota, la vasca scelta, 25 o 50; senza una scelta 50, che va bene in tutte e due. Una regola fissa chiede distanze che ne siano multipli. `parseProposal` segna «da verificare» le sedute che non ci stanno («75 m non va in una vasca da 50 m.», `poolIssue` in `_shared/workouts/pool.ts`), senza arrotondare;
- `sweet_spot_bici`: i limiti dello Sweet Spot («84-97% dell'FTP») se la bici è in potenza, altrimenti null. Una regola fissa chiede di scrivere lo Sweet Spot come zona `SS`, mai come Z3, Z4 o Z3-Z4, e di non usarlo quando il campo è null ([decisioni/0063](decisioni/0063-sweet-spot-come-target-della-bici.md));
- `bici_a_frequenza`: `true` se la bici va a battiti, altrimenti non c'è. Una regola fissa chiede allora ripetute di lavoro da almeno 3 minuti ([decisioni/0105](decisioni/0105-battiti-e-misura-per-sport.md));
- ultima soglia nota per sport (running/cycling/swimming), con l'origine; data, test e nota sono della rilevazione da cui viene il passo o l'FTP; il VO2max stimato e la FC massima non si inviano;
- stato di allenamento: `lifestyle_factors`/`lifestyle_factors_note` e `carico_settimanale`, cioè CTL, ATL e TSB degli ultimi 30 giorni, l'ultimo valore di ogni settimana con un decimale, oppure «storico di carico insufficiente» se l'ultimo CTL è sotto 5 o manca;
- obiettivi (senza il modello di periodizzazione), vincoli, preferenze metodologiche, note libere; le percentuali lasciate vuote non si inviano;
- `recent_workouts`: le sedute approvate degli ultimi 28 giorni da oggi (`RECENT_DAYS`), tranne quelle [mai arrivate all'atleta](modello-dati.md#sedute-e-piani), con l'esito (svolta, svolta in parte, nessuna attività registrata) e, se riconosciute da Intervals.icu, minuti svolti e RPE;
- `sedute_in_programma`: le sedute approvate ancora da svolgere fra oggi e l'inizio del periodo;
- le ultime quattro analisi settimanali concluse prima della data d'inizio, anche non approvate (`recent_reviews`, `reviewSummaryForPrompt`, `REVIEW_WEEKS`): conteggi delle sedute, tasso di completamento se comunicabile, volume per disciplina con lo scostamento, i minuti delle attività extra (`extra_min`) e il totale svolto (`totale_svolto_min`), variazione di volume se confrontabile, RPE medio e copertura, limitazioni. Solo dati calcolati, mai il testo del feedback; un contratto incompleto viene tralasciato.

**Istruzioni e messaggio** (`buildPlanPrompt`, decisione in [decisioni/0020](decisioni/0020-generazione-istruzioni-separate-tracciabilita.md)):
- **istruzioni di sistema**: regole fisse nel codice (`PLAN_RULES`: giorni disponibili, durata massima del giorno, attività prevista come preferenza, sedute a settimana, corsi e lezioni che restano, scelta della qualità, zone del sistema dell'atleta, fase e variazione di carico, sedute fisse, step a distanza con `distance_m` e a tempo con `duration_sec`, `cue` che non ripete durata o distanza) e formato della risposta, seguite dalle **preferenze metodologiche del coach** (Impostazioni, colonna `plan_generation_prompt_template`; predefinite in `DEFAULT_PLAN_PREFERENCES`), presentate come non in grado di cambiare regole e formato. Le preferenze sono in linguaggio da coach, senza nomi di campo (un test lo verifica), e possono citare `{{nome_atleta}}`;
- **messaggio**: periodo, contesto dell'atleta, motivo indicato dal coach, calendario e sedute fisse, sempre presenti qualunque siano le preferenze. I dati dell'atleta non sono interpretati come segnaposto. Con due settimane tipo ([decisioni/0110-](decisioni/0110-due-settimane-tipo.md)) il calendario ha giorni, durata massima e attività di quella scelta per ogni settimana, un elenco dice quale vale quando (`usualForPrompt`) e dai vincoli escono i giorni (`constraintsForPrompt`).

Le preferenze uguali al predefinito si salvano vuote, così un miglioramento del predefinito arriva anche a chi non le ha cambiate. Un template del vecchio formato (prompt intero con `{{contesto_atleta_json}}`) viene ignorato e sostituito dal predefinito.

**Tracciabilità**: ogni generazione salva in `plan_generations` le istruzioni e il messaggio inviati (`system_prompt`, `user_prompt`), la versione (`prompt_version`, `PLAN_PROMPT_VERSION`), se le preferenze erano quelle predefinite, `max_tokens` e, dalla risposta, modello effettivo, id, `stop_reason` e consumo di token (`usage`).

**Formato richiesto** (`TRAINING_PLAN_JSON_SHAPE`): `plan_name`, `weeks[]` (`week_start`, `label`, `is_deload`) e `workouts[]`. Ogni seduta ha `date` e `day` (copiati dal calendario), `discipline`, `title`, `objective`, `notes`, `duration_min` (solo palestra) e `steps[]` (step con `duration_sec` o `distance_m` e `zone`/`zone_to` da Z1 alla zona massima della disciplina, oppure `SS`; ripetute con `count` e `steps`). Claude indica solo zone: la metrica la sceglie PCoach. Il JSON va scritto compatto, una seduta per riga, senza i campi null o vuoti, per contenere la lunghezza della risposta. Se mancano le virgole fra un elemento e il successivo le aggiunge `extractJsonBlock` (`services/claude.ts`), senza toccare i testi; una risposta troncata resta un errore.

<a id="scelta-della-qualita"></a>**Scelta della qualità** (`domain/qualityGuide.ts`, decisione in [decisioni/0080](decisioni/0080-qualita-dalla-metodologia-e-dall-obiettivo.md)): regole comuni al piano intero e alla sola qualità (`QUALITY_RULES`), con quattro dati in più nel messaggio:
- `distribuzione_intensita`: la metodologia che vale per l'atleta, sua o per tutti ([decisioni/0095](decisioni/0095-scheda-e-impostazioni-da-leggere.md)), con la sua spiegazione (`methodForPrompt`);
- `stagione`: la prossima gara A, o la prossima gara (`seasonForPrompt`), con le settimane che mancano, il dislivello se c'è (`dislivello_m`), il passo del risultato obiettivo rispetto alla soglia di oggi e la zona in cui cade (solo corsa, se distanza e risultato si leggono), le fasi dopo il periodo e il lungo massimo previsto dalla tabella dei minuti;
- `ultime_qualita`: le ultime 6 sedute oltre la Z2 per disciplina negli ultimi 56 giorni, comprese quelle in programma, con struttura, esito e RPE (`lastQuality`);
- `settimane_prudenti`: le settimane di carico dopo una settimana leggera o saltata con il motivo (`cautiousWeeks`), in cui sale una cosa sola per disciplina.

Nell'anteprima `methodIssue` confronta le quote delle settimane di carico con la metodologia e, se se ne allontanano, aggiunge un avviso. Con più discipline guarda anche la sola disciplina della gara.

<a id="ripianifica-mirata"></a>**«Ripianifica» mirata** (`domain/replanScope.ts`, decisione in [decisioni/0081](decisioni/0081-ripianifica-mirata.md)): cambia le stesse sedute, non svolte e non bloccate, con la funzione `update_workouts`.
- **Solo i minuti** (`minutesOnly`): nessuna chiamata a Claude e nessuna riga in `plan_generations`. Le voci di `weeks_meta` prendono fase e minuti nuovi.
- **Solo la qualità** (`buildQualityPrompt`, `readQuality`): istruzioni `QUALITY_ONLY_RULES`; ogni seduta ha un numero `n`, che Claude restituisce con titolo, obiettivo, note e step. In `targets` si salvano `scope` e `items` (id e revisione delle sedute chieste), per riprendere la proposta. Una seduta con una revisione diversa non si tocca. Il coach può lasciarne fuori alcune (`skipped`).

**Settimane e ciclo di carico** (`domain/planWeeks.ts`, decisione in [decisioni/0018](decisioni/0018-generazione-a-finestre-ciclo-ancorato.md)): le settimane del piano sono settimane di calendario, da lunedì. Un periodo finisce sempre di domenica, quella della settimana numero N contando quella di partenza (`periodEnd`, [decisioni/0073](decisioni/0073-ripianifica-solo-il-periodo.md)): iniziato a metà settimana è più corto. Se il periodo inizia da lunedì a giovedì, quella settimana è la 1; se inizia da venerdì a domenica, quei giorni sono un raccordo (settimana 0) e la 1 parte dal lunedì successivo. PCoach calcola la fase di ogni settimana dallo schema di carico e scarico dell'atleta (`methodology_preferences.load_deload_pattern`: ad esempio `3:1` dà «carico 1 di 3», «carico 2 di 3», «carico 3 di 3», «scarico») e la passa a Claude nel calendario. Il ciclo prosegue dall'ultima settimana con `cycle_week` noto, fino a quella della data di partenza (`cycleAnchor`). Una settimana può stare in più piani: fra quelli non archiviati che la contengono vale l'ultimo creato (`weekMetaOf` in `_shared/workouts/planWeek.ts`, la stessa regola del feedback). Senza settimane note parte dalla settimana 1 e il raccordo resta fuori dal ciclo. Il ciclo conta le settimane di calendario, non quelle svolte: nella pagina del piano il coach vede le fasi prima di generare e può scegliere «Riparti da carico 1», che ignora l'ancora ([decisioni/0067](decisioni/0067-fasi-visibili-e-ciclo-che-riparte.md)). Se lo schema salvato non è nella forma `N:M` la fase resta vuota e la sceglie Claude: la Scheda e la pagina del piano lo segnalano. Le regole su come trattare le fasi (carico crescente, scarico di circa un terzo, ripartenza del ciclo successivo) sono nel template predefinito, modificabile in Impostazioni. Nella proposta, scarico e settimana del ciclo di ogni settimana vengono da PCoach (`withPhases`) e l'etichetta da Claude; sono salvati in `weeks_meta` e fanno da ancora per la generazione successiva. **Pausa** ([decisioni/0097](decisioni/0097-assenze-limiti-rientro.md)): una settimana con almeno 4 giorni di assenza di fila e più di metà dei minuti persi ha fase «pausa», e quella dopo riparte da carico 1; il coach può scegliere «Prosegue». **Gare** (decisione in [decisioni/0022](decisioni/0022-gare-tapering-controlli-proposta.md)): la settimana che contiene una gara A o B degli eventi target ha fase «gara» e le `taper_weeks` precedenti (predefinite per priorità: A 1, B 0, C 0) fase «tapering», con la riduzione `taper_volume_decrease_pct` se indicata. In queste settimane il ciclo è sospeso; dopo una gara A riparte da «carico 1», anche se la gara cade fra l'ancora e l'inizio del periodo. Una gara C è un allenamento: la settimana tiene la sua fase e il ciclo non si ferma, a meno che il coach le abbia scritto un tapering ([decisioni/0075](decisioni/0075-gare-a-b-c.md)). Il giorno di ogni gara, C comprese, ha nel calendario il campo `gara` (nome e priorità). Tapering e gara sono salvati come settimane di scarico (`is_deload`), senza `cycle_week`.

<a id="minuti-decisi-dal-coach"></a>**Minuti decisi dal coach** (decisione in [decisioni/0077](decisioni/0077-minuti-decisi-dal-coach.md)): nella pagina del piano il coach decide i minuti di una settimana di carico, le sedute e il giorno del lungo di ogni disciplina.
- `proposeLevel` (`domain/minutesPlan.ts`) propone il livello: le sedute già in piano se si ripianifica, la tabella che continua se l'atleta ha svolto almeno l'80% dei minuti decisi, altrimenti la media delle ultime settimane seguite almeno al 60%, senza scarico, tapering e gara;
- `buildMinutes` (`domain/weekMinutes.ts`) calcola le settimane dalle fasi, con le percentuali dell'atleta e le regole di Impostazioni › Minuti e carico ([decisioni/0078](decisioni/0078-minuti-e-carico-nelle-impostazioni.md)). Una settimana iniziata vale le sedute ancora in programma o, se non ce ne sono, i giorni che restano, tolti quelli assenti;
- <a id="minuti-e-assenze"></a>con un'assenza (`domain/absencePlan.ts`, [decisioni/0097](decisioni/0097-assenze-limiti-rientro.md)) ogni sport perde la quota di minuti che quei giorni hanno nell'ultima settimana di carico intera, e le sue sedute. I minuti persi non si recuperano. Con una gara al posto del lungo il giorno del lungo non si perde due volte. Oltre il 20% la settimana di carico dopo ripete lo stesso gradino. Senza una settimana di riferimento si va in proporzione ai giorni. Dopo 7 giorni di fila, 4 con malattia o infortunio, il rientro prudente è già acceso: vale sport per sport, dal giorno in cui si torna e qualunque sia la fase, ricomincia dopo ogni pausa e finisce con una gara A o B. Ripianificando durante il rientro il livello è quello a cui si sta tornando (`level`), non i minuti ridotti. Dopo 28 giorni il livello lo sceglie il coach;
- nel messaggio entra «Minuti decisi dal coach» (`minutesForPrompt`): per settimana e disciplina `minuti`, `lungo_min`, `sedute`, più `senza_qualita`, della settimana intera o di uno sport solo, e `giorno_del_lungo`. Le istruzioni usano la variante `PLAN_RULES_WITH_MINUTES`; escono `variazione_carico` dal calendario e `sessions_per_week_target` dai vincoli. Con la tabella vuota vale `PLAN_RULES`, senza differenze;
- `alignWorkouts` e `alignStrength` (`domain/alignMinutes.ts`) portano la proposta ai minuti, toccando solo le parti in Z1-Z2 fuori dalle ripetute. Una seduta con allunghi brevi (fino a 100 m di corsa, fino a 30" in bici) resta facile. Minimi: 20' una seduta facile, 5' gli altri step; il riscaldamento quello di Impostazioni › Minuti e carico (`warmup_min_running`, `warmup_min_cycling`: 15' di corsa, 30' di bici), 10' nel nuoto. Se Claude ne scrive meno lo allunga `withMinWarmup`, anche nella sola qualità. Un avviso compare se lo scarto supera sia il 10% sia i 10', se manca o avanza una seduta, se una settimana senza qualità ne ha, o se una corsa supera il 110% della più lunga dei 30 giorni prima;
- con due settimane tipo ([decisioni/0110-](decisioni/0110-due-settimane-tipo.md)) uno sport con meno giorni che nell'altra fa solo quelli (`sportPart`): il lungo se il suo giorno c'è, le altre sedute in proporzione. Quella settimana non fa da base alla crescita né al livello proposto; se uno sport torna solo nello scarico, il livello è quello scarico riportato a un carico pieno. `giorno_del_lungo` va settimana per settimana se cambia;
- `explainWeek` dice da dove vengono i minuti di ogni settimana, nella (i) accanto;
- le scelte si salvano in `plan_generations.targets`, i minuti di ogni settimana in `weeks_meta.minutes`.

**Durata massima**: una generazione copre al massimo 4 settimane (`MAX_PLAN_WEEKS`), in una sola chiamata. Una chiamata a `claude-proxy` non può durare più di 150 secondi (limite delle Edge Function; oltre, Supabase interrompe la funzione e risponde 546, mostrato al coach come superamento del tempo massimo), e Claude scrive da 132 a 154 token al secondo: le sedute di 4 settimane ne occupano 4 000-8 000, a cui si aggiunge il ragionamento. Le settimane successive si aggiungono con «Prosegui il piano»: parte dal giorno dopo la fine del piano attivo o dell'ultima seduta attiva, ma mai prima di domani (`continueFromDate`), non sostituisce nulla e il ciclo prosegue dall'ancora. «Ripianifica da…» sostituisce le sedute di un periodo quando qualcosa cambia: propone dal lunedì prossimo alla fine del piano, al massimo 4 settimane (`replanPeriod`). Le sedute dopo il periodo restano, con le loro settimane e la fine del piano, e non passano a Claude.

**`max_tokens`**: 19 000 per qualsiasi numero di settimane (`PLAN_MAX_TOKENS`, `_shared/claude/request.ts`), ragionamento compreso: al massimo 144 secondi alla velocità più bassa misurata. È anche il tetto di `claude-proxy`.

**Modello**: solo quelli dell'elenco chiuso `SUPPORTED_MODELS` (`_shared/claude/models.ts`), oggi solo Claude Sonnet 5.5 (`claude-sonnet-5-5`), scelto in Impostazioni; un valore non ammesso torna al predefinito, sia in `claude-proxy` sia in `weekly-feedback`.

**Ragionamento** (decisione in [decisioni/0079](decisioni/0079-ragionamento-nella-generazione-del-piano.md)): nella generazione Claude ragiona prima di scrivere (`thinking: { type: "adaptive" }`, `PLAN_THINKING`) e decide quanto; i token usati sono in `usage.output_tokens_details.thinking_tokens`. Nel feedback non ragiona (`between_tools`, `NO_THINKING`), così durata e token restano prevedibili.

**Parametri comuni delle chiamate** (`_shared/claude/request.ts`, decisione in [decisioni/0041](decisioni/0041-migrazione-a-claude-sonnet-5-5.md)), uguali per la generazione e per il feedback:
- `output_config.effort`: `high` nel feedback, il livello più alto ammesso con `between_tools`; `medium` nella generazione (`PLAN_EFFORT`), per contenere il ragionamento e i tempi;
- fallback lato server sui rifiuti (`fallbacks: "default"`, intestazione `anthropic-beta: server-side-fallback-2026-07-01`): un rifiuto che il server sa ripetere viene ripetuto su un altro modello, e il modello effettivo resta quello salvato dalla risposta;
- della risposta si leggono solo i blocchi di tipo `text`.

**`stop_reason`**: propagato da `claude-proxy` fino al client (`callClaudeProxy` imposta `truncated: true` quando `stop_reason === "max_tokens"`), per distinguere un piano troncato per limite di token da un JSON malformato restituito da Claude — mostrato al coach con un toast persistente invece di un errore generico silenzioso. Con `stop_reason === "refusal"` (rifiuto dei filtri di sicurezza di Claude) la generazione fallisce con il messaggio «Claude ha rifiutato la richiesta».

**Fallback senza chiave configurata**: se la chiave di Claude non è salvata (`claude_key_configured`), istruzioni e messaggio vengono copiati negli appunti come testo unico (`promptAsText`) invece di essere inviati. La finestra «Claude a mano» mostra il prompt e un campo in cui incollare la risposta di Claude, che segue poi lo stesso percorso (salvataggio della proposta, anteprima, applicazione). Si può scegliere anche con la chiave salvata («Usa Claude a mano»), per esempio se Claude non risponde.

## Claude (feedback settimanale)

Chiamata lato server dentro `weekly-feedback` (contratto in [backend.md](backend.md#weekly-feedback-edge-function)), con le regole in [decisioni/0019](decisioni/0019-feedback-analisi-deterministica-approvazione.md). Moduli in `supabase/functions/_shared/feedback/`.

**Cosa calcola PCoach prima di chiamare Claude** (contratto `feedback_input`, salvato in `weekly_reviews.input`):
- **Periodo**: la settimana di calendario, da lunedì a domenica, con i giorni della settimana già calcolati.
- **Sedute assegnate**: solo quelle approvate e arrivate all'atleta, nella versione inviata ([decisioni/0090](decisioni/0090-vale-cio-che-era-sul-calendario.md)). Le bozze, quelle mai arrivate e quelle [in un giorno assente](modello-dati.md#assenze-e-limiti) sono solo contate (`excluded`). A Claude si dice quanti giorni di assenza ci sono stati, con la regola di non chiedere il motivo.
- **Attività normalizzate** (`normalize.ts`):
  - il tipo di Intervals.icu diventa una disciplina;
  - le attività senza dati via API (ad esempio importate da Strava) sono «non disponibili»;
  - due attività della stessa disciplina iniziate entro 5 minuti e con durate entro il 10% sono un doppione: resta quella con più sensori.
- **Abbinamento** (`match.ts`), in ordine di priorità:
  - **R0** attività scelte dal coach ([decisioni/0066](decisioni/0066-attivita-della-seduta-scelte-dal-coach.md)), confidenza `confirmed`; quelle escluse non si abbinano alla seduta in R1-R4. Se quelle scelte non ci sono più, valgono le regole seguenti;
  - **R1** evento abbinato su Intervals.icu (`paired_event_id` = `workout_sync.remote_event_id`), confidenza `confirmed`, salvo la regola delle due attività di R2;
  - **R2** stesso giorno e stessa disciplina, coppia unica, `high`; con una seduta e due attività, quella fra l'80 e il 120% del previsto se è una sola;
  - **R3** più sedute e attività nello stesso giorno, abbinate per ordine se le durate sono compatibili, `medium`, altrimenti «ambiguo»;
  - **R4** seduta frazionata in più attività, `medium`;
  - **R5** (spostamento a un altro giorno) non si applica ([decisioni/0043](decisioni/0043-nessuno-spostamento-ipotizzato.md)): un'attività in un giorno senza una seduta della sua disciplina è «extra» e la seduta resta «non registrata»; una seduta davvero spostata si sposta di data e vale R1 o R2;
  - **R6** sostituzione con un'altra disciplina nello stesso giorno, che non conta come svolta;
  - **R7** senza attività: «in programma», «dato non disponibile» o «non registrata», mai «non svolta».
- **Esito per seduta**: dal rapporto fra svolto e prescritto, con le soglie di `feedback_params`.
- <a id="metro-dell-attivita"></a>**Metro dell'attività** (`_shared/feedback/yardstick.ts`, [decisioni/0096](decisioni/0096-quale-valore-vale.md)): il tempo nelle zone di Intervals.icu dipende dalla soglia e dalle zone registrate nell'attività (`icu_ftp`, `threshold_pace`, `lthr`, `icu_power_zones`, `pace_zones`, `icu_hr_zones`; ciò che manca si prende dalle impostazioni di oggi, quelle del suo tipo se ci sono, come `VirtualRide`). Si usa se coincide con quello di PCoach di quel giorno, con quello in vigore prima dell'ultima rilevazione o, in bici, con l'FTP sui rulli. Altrimenti l'attività non entra nel giudizio della sua seduta di qualità (`no_data`, con il motivo) né nella distribuzione dell'intensità, e il contratto lo dice fra le limitazioni. Lo stesso se una seduta ha due attività misurate con soglie diverse. Le ripetute si misurano con la soglia dell'attività.
- **Giudizio per seduta** (`verdict`, `_shared/feedback/verdict.ts`, decisione in [decisioni/0083](decisioni/0083-il-feedback-guida-la-settimana.md)), solo se è svolta:
  - facile (niente oltre la Z2, allunghi esclusi: `isEasy` in `_shared/workouts/easy.ts`): `good` fino a `easy_rpe_max`, poi `harder`, con i minuti oltre la Z2 al netto degli allunghi previsti; senza RPE `no_rpe`. Vale l'RPE dell'attività più lunga;
  - ripetute, in bici con la potenza e di corsa con il passo (`_shared/feedback/reps.ts`, [decisioni/0084](decisioni/0084-ripetute-lette-dal-file.md)): almeno due step di lavoro oltre la Z2 di almeno 60 secondi. Dal file dell'attività (`GET /activity/{id}/streams.json?types=time,watts,distance`) si cercano le ripetute previste, in ordine, senza sovrapposizioni e con almeno metà del recupero fra l'una e l'altra, dove le medie sono più alte. Contano quelle con la media almeno al 98% del limite basso della zona: `low` sotto `completed_min_pct` delle previste, `too_much` se più della metà supera il limite alto di oltre il 3%. Il risultato è in `quality.reps`; il file non si salva. Se non si legge, `not_judged`;
  - qualità a frequenza ([decisioni/0105](decisioni/0105-battiti-e-misura-per-sport.md)): `not_judged` con l'RPE e, se ci sono, i minuti in zona («RPE 7, 12 minuti in zona su 20: a battiti si guarda l'RPE»); senza RPE `no_rpe`;
  - altra qualità, dai minuti in zona: `low` sotto `completed_min_pct` dei previsti (con la potenza `not_judged`: ogni secondo sotto il limite non conta), `too_much` oltre `quality_max_pct` e con almeno `quality_extra_min` minuti in più, altrimenti `good`; senza dati di zona `no_data`;
  - palestra e ogni altro esito: null, basta l'esito.

  Per i feedback preparati prima della 1.31.0 la pagina lo ricava dagli stessi dati salvati.
- **Metriche**:
  - conteggi e tasso di completamento con numeratore, denominatore e flag di comunicabilità;
  - volume e carico per disciplina;
  - distribuzione dell'intensità in 3 domini (bassa, media, alta), ogni seduta nella misura in cui è scritta, prevista e svolta, e poi sommate (`metrics` se sono più di una; un'attività senza seduta usa la misura più usata). I domini vengono dal modello di zone di quella misura e del sistema dell'atleta (`intensityBands`, `_shared/workouts/intensity.ts`, [decisioni/0050](decisioni/0050-solo-5-e-7-zone-e-intensita-dai-modelli.md)): bassa Z1-Z2, alta le zone che iniziano dalla soglia in su (limite precedente almeno 99%), media le altre. Il contratto salva il testo (`domains`) e i dati (`bands`). Uno step con un intervallo di zone conta in parti uguali in ciascuna (`timeByZone`, la stessa regola della seduta aperta);
  - lavoro oltre la Z2 per le sedute di qualità, allunghi esclusi;
  - confronto con la settimana precedente, confrontabile solo se entrambe le settimane sono concluse e dentro un piano, con la variazione attesa ricavata dai minuti decisi per le due settimane (±10 punti), o dalle percentuali dell'atleta se una non li ha. Non si confrontano se in una delle due un'assenza ha tolto più del 20% dei minuti di uno sport (`lostToAbsence`). Con una settimana ridotta senza minuti decisi non c'è una variazione attesa;
  - CTL e ATL;
  - RPE, HRV, frequenza a riposo e sonno con la loro copertura.
- **Qualità**: anomalie, limitazioni, argomenti consentiti, affermazioni vietate.
- **Testo non attendibile**: i nomi delle attività vanno in un blocco separato, presentato a Claude come testo da non eseguire.

**Chiamata**:
- prompt di sistema con le regole fisse (`FEEDBACK_RULES`) più il tono scelto dal coach (`weekly_feedback_prompt_template`, segnaposto `{{nome_atleta}}`; se la colonna è vuota vale `DEFAULT_FEEDBACK_STYLE`);
- messaggio con il contratto e, se il coach l'ha scritto in «Rigenera», che cosa correggere: al massimo 600 caratteri, solo per quella richiesta ([decisioni/0093](decisioni/0093-feedback-percorso-storico.md));
- output strutturato: `output_config.format` con il JSON Schema di `buildFeedbackSchema` (argomenti limitati a quelli consentiti nella settimana), senza ragionamento, più i [parametri comuni](#claude-generazione-delle-sedute);
- `max_tokens` 4000.

**Messaggio all'atleta** (`athlete_message`, decisione in [decisioni/0042](decisioni/0042-messaggio-all-atleta-struttura-e-nessuna-domanda.md)): al massimo 250 parole, testo semplice senza markdown, che il coach consegna all'atleta. Le parti, in quest'ordine:
1. `Ciao <nome>,`;
2. uno o due paragrafi a parole semplici: cosa è andato bene, cosa non risulta, su cosa concentrarsi;
3. «I numeri della settimana:» con un elenco dei dati per chi vuole il dettaglio, sempre con la riga dell'aderenza calcolata da PCoach (`_shared/feedback/adherence.ts`) e passata nel messaggio a Claude da copiare tale e quale: «- Aderenza: 71%», oppure «- Aderenza: non calcolabile, nessuna seduta passata da valutare» / «…, troppi dati mancanti» ([decisioni/0045](decisioni/0045-sintesi-e-messaggio-separati-aderenza-sempre.md));
4. la firma «Coach» sull'ultima riga.

Il messaggio informa e non chiede nulla: nessuna domanda e nessuna richiesta di risposta o di dati («fammi sapere», «scrivimi»); un dato mancante si dice come informazione. Le indicazioni per la prossima settimana seguono il piano così com'è: nessun invito a recuperare, rimettere in calendario o spostare sedute non svolte ([decisioni/0044](decisioni/0044-messaggio-informativo-senza-recuperi.md)). Lo schema non ha più `questions_for_athlete`, che resta solo nelle valutazioni scritte prima della 1.6.0.

<a id="riduci-la-settimana"></a>**«Riduci la settimana»** (`domain/reduceWeek.ts`, decisione in [decisioni/0083](decisioni/0083-il-feedback-guida-la-settimana.md)): nel feedback più recente, finché la settimana dopo non è finita.
- Riguarda le sedute di corsa, bici e nuoto da oggi a domenica, non svolte e non bloccate. Ognuna cala di `light_pct` (Impostazioni › Minuti e carico), a passi di 5' e mai sotto 20'. La qualità diventa continua in Z2, oppure, con «Tieni la qualità», si accorciano solo riscaldamento, defaticamento e parti facili: il calo può essere minore.
- Non si offre in una settimana di scarico, raccordo, tapering, gara o recupero, già ridotta, senza un piano o senza sedute da ridurre. Avvisa se la settimana dopo è leggera e se una corsa dopo supera il 110% della più lunga dei 30 giorni prima.
- Salva con `update_workouts` e invia come [«Applica e invia»](#applica-e-invia). Nella settimana del piano scrive `reduced`, i minuti nuovi con `kind` «ridotta» e quelli di prima in `full`: `proposeLevel` non la conta come carico e `cautiousWeeks` la tratta come una settimana leggera. Ripianificando i minuti il segno si toglie.
- La frase per l'atleta (`reducedNote`) è fissa: va nella bozza prima della firma, e «Rigenera» la rimette; se il messaggio è già approvato si aggiunge, e il messaggio torna «da ricopiare».

**Validazione** (`validateFeedbackOutput`):
- `stop_reason` uguale a `end_turn` e JSON leggibile che rispetta lo schema (un rifiuto, `refusal`, porta subito a `generation_failed` senza secondo tentativo);
- ogni affermazione con riferimenti esistenti nel contratto;
- argomenti di interpretazioni e raccomandazioni dentro quelli consentiti;
- nessuna espressione vietata (sovrallenamento, rischio di infortunio, «hai saltato», giudizi su fatica o recupero);
- giorni della settimana corretti accanto alle date;
- limitazioni presenti quando i dati sono incompleti;
- nessuna percentuale di aderenza quando non è comunicabile, in qualunque forma («20% di aderenza», «Aderenza: 20%», «aderenza del 20%», «20% delle sedute»);
- la riga dell'aderenza presente nel messaggio all'atleta, identica a quella calcolata;
- messaggio all'atleta (`athleteMessageProblems`) entro 250 parole (controllo a 290), che inizia con «Ciao» e il primo nome dell'atleta e finisce con la sola riga «Coach», senza punti interrogativi, senza richieste all'atleta («fammi sapere», «scrivimi», «mandami», «dimmi»…), senza inviti a recuperare sedute («rimettere in calendario», «recuperare la seduta»; «senza recuperare» e «non recuperare» sono ammessi) e senza termini interni (software, contratto, identificatori con il trattino basso come `not_recorded`).
