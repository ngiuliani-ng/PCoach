# Limiti noti e roadmap

**Quando leggerlo**: prima di proporre una modifica che tocchi autenticazione, sicurezza delle chiavi, modello dati, o per capire se un comportamento "strano" osservato è un limite già noto.

## Un solo coach

<a id="autenticazione-mono-utente"></a>Un solo utente coach, creato manualmente da dashboard Supabase — vedi [sicurezza.md](sicurezza.md). Nessuna gestione di più coach o di permessi diversi fra coach: `is_coach()` è un confronto diretto con un unico UUID letterale. Estendere a più coach richiederebbe ripensare RLS da "singolo UUID" a "tabella di utenti autorizzati".

## Nessuna cifratura applicativa delle chiavi API

`intervals_icu_api_key` e `claude_api_key` sono in chiaro nel database (cifrate solo a livello di infrastruttura Supabase). Compromesso accettato per un'app con un solo coach — dettagli e motivazione in [sicurezza.md](sicurezza.md).

## `ERR_ABORTED` su richieste HEAD (Chromium)

Durante lo sviluppo si osservano in console errori `net::ERR_ABORTED` su richieste HEAD verso Supabase. Verificato trattarsi di un artefatto innocuo di Chromium (il browser annulla proattivamente richieste HEAD di probing che poi non servono), non un problema applicativo: le richieste GET/POST effettive completano correttamente e i dati arrivano. Nessuna azione necessaria; confermato end-to-end sul backend reale (vedi [CHANGELOG.md](../CHANGELOG.md), voce del fix sulla generazione piano).

## Sezioni di dati volutamente assenti

Il modello dati ([modello-dati.md](modello-dati.md)) non include deliberatamente: dati sanitari sensibili, storico infortuni dettagliato, dati biometrici continui (es. HRV giornaliero). Scelta di perimetro per un'app di programmazione dell'allenamento, non una lacuna da colmare. Il feedback settimanale legge HRV, frequenza a riposo e sonno da Intervals.icu al momento della valutazione e li conserva solo come medie nell'istantanea della valutazione.

## Struttura delle sedute

La struttura v2 (vedi [modello-dati.md](modello-dati.md#sedute-e-piani)) ha queste limitazioni:
- **Ripetute annidate**: non sono ammesse (come su Intervals.icu). Una piramide, ad esempio 1-2-3-2-1 minuti, si scrive come sequenza di step.
- **Target**: solo zone 1-7 e, per la bici in potenza, lo Sweet Spot ([decisioni/0063](decisioni/0063-sweet-spot-come-target-della-bici.md)), con una metrica per seduta. Lo Sweet Spot conta sempre metà in Z3 e metà in Z4, anche con limiti che cadono in una sola zona. Niente watt, passi assoluti o percentuali salvati o inviati, e niente step con metriche diverse nella stessa seduta. Il pannello mostra accanto alla zona i watt, il passo o i battiti calcolati dalle soglie della scheda ([decisioni/0047](decisioni/0047-seduta-in-visualizzazione-e-target-assoluti.md)).
- **Battiti** ([decisioni/0105](decisioni/0105-battiti-e-misura-per-sport.md)): non è verificato come un ciclocomputer Garmin mostra i target di frequenza; prima di passare la bici a frequenza conviene provare una seduta. Il trail non ha una misura sua: si sceglie «Frequenza cardiaca» nella seduta e si scrivono i minuti. Il nuoto non ha zone in battiti. Se la FC di soglia è molto vicina alla massima (oltre il 94%) l'ultima zona non ci sta, e per scriverla su Intervals.icu serve una massima più alta.
- **Rampe e cadenza**: non sono modellate.
- **Palestra**: è testo libero più una durata.

Le zone delle sedute si riferiscono a quelle dell'account Intervals.icu dell'atleta: PCoach ne confronta numero e soglie con la scheda (vedi [§ Feedback settimanale](#feedback-settimanale)). In più il feedback confronta FTP e soglia anaerobica registrati sulle singole attività con quelli della scheda e lo segnala fra le limitazioni oltre il 3%.

## Sincronizzazione delle sedute con Intervals.icu

- **Identità remota per id**: con le chiavi API personali le operazioni per `external_id` non sono disponibili (vedi [integrazioni.md](integrazioni.md#intervalsicu-sincronizzazione-delle-sedute)). Se un evento viene cancellato su Intervals.icu e ricreato a mano, PCoach lo vede come sparito e propone di ricrearlo.
- **Pagina chiusa durante un invio**: per 3 minuti lo stesso atleta non si può sincronizzare da un'altra finestra, finché il blocco non scade ([decisioni/0090](decisioni/0090-vale-cio-che-era-sul-calendario.md)).
- **Da verificare con un account di prova**:
  - se `external_id` viene conservato per gli eventi creati con chiave API (la riconciliazione dopo un timeout lo usa per primo e, in mancanza, ripiega su nome, testo e tipo nel giorno);
  - se `POST /events?upsertOnUid=true` evita i doppioni con le chiavi personali;
  - come Intervals.icu interpreta il testo per nuoto e palestra.

  L'avviso sul numero di step letti segnala i casi anomali.
- **Nessun invio automatico**, per scelta: ogni scrittura sul calendario dell'atleta parte da un'anteprima confermata, quella della proposta con «Applica e invia» (tutto il periodo) o quella di «Sincronizza settimana» (una settimana alla volta, [decisioni/0082](decisioni/0082-applica-e-invia.md)).
- **Seduta vecchia cambiata a mano su Intervals.icu e poi sostituita**: «Applica e invia» manda la nuova e non cancella la vecchia, quindi l'atleta le vede entrambe finché il coach non decide in «Sincronizza settimana».

## Rate limit Intervals.icu

La lettura del carico (wellness e attività) non ha retry/backoff: l'errore compare come stato accanto alla chiave nel Profilo e la sincronizzazione si ripete alla prossima apertura della scheda o al giro successivo del server, entro 30 minuti. La scrittura delle sedute invece riprova da sola su 429 e, se non è una creazione, su 5xx (vedi [backend.md](backend.md#intervals-sync-edge-function)). Vedi [integrazioni.md](integrazioni.md) per i trigger di sincronizzazione.

## Rischio di sovrascrittura su blob `jsonb`

Ogni scheda atleta è un unico blob `jsonb` (`athletes.data`). Il salvataggio scrive l'intero blob, non singoli campi. **Mitigazione**: controllo di concorrenza ottimistico su `updated_at` (vedi [backend.md](backend.md) e [decisioni/0005-concorrenza-ottimistica-sync-mirata.md](decisioni/0005-concorrenza-ottimistica-sync-mirata.md)) — un salvataggio concorrente che trova `updated_at` cambiato viene rifiutato con avviso, invece di sovrascrivere silenziosamente. Resta un rischio se due modifiche avvengono a schermi diversi senza ricaricare: l'ultima a salvare "vince" solo se nessun'altra scrittura è intervenuta nel frattempo. Le sedute non sono in questo blob: hanno tabelle e revisioni proprie (vedi [modello-dati.md](modello-dati.md#sedute-e-piani)).

## Proposta di Claude in arrivo

Una proposta la salva l'app quando arriva la risposta, non il server: ricaricando o chiudendo la pagina durante l'attesa si perde, e il browser chiede conferma prima ([decisioni/0088](decisioni/0088-stati-veri-e-niente-lavoro-perso.md)). Una volta arrivata resta salvata e si ritrova riaprendo il dialogo.

## Feedback settimanale

Limiti noti dell'analisi ([decisioni/0019](decisioni/0019-feedback-analisi-deterministica-approvazione.md)), con le fasi successive della roadmap dell'audit ([06](audit/2026-10-feedback/06-target-architecture-and-roadmap.md)):
- **Feedback solo automatico** ([decisioni/0040](decisioni/0040-feedback-creato-solo-dal-server.md)): una settimana che il server non valuta il lunedì (senza sedute approvate, senza chiave Intervals.icu, fuori dalla finestra oraria) resta senza feedback: dall'app non si può preparare.
- **Abbinamenti corretti da soli solo se certi**: PCoach passa all'attività giusta quando si apre la scheda, si sincronizza la settimana o si prepara il feedback, e solo con un abbinamento certo ([decisioni/0090](decisioni/0090-vale-cio-che-era-sul-calendario.md)); negli altri casi non segnala il dubbio, e il coach lo cambia dal pannello della seduta ([decisioni/0066](decisioni/0066-attivita-della-seduta-scelte-dal-coach.md)), fra le attività del giorno nella stessa disciplina. Un feedback già preparato va rigenerato. Uno spostamento non viene mai ipotizzato: se l'atleta ha fatto una seduta in un altro giorno, il coach sposta la data della seduta, senza inviarla di nuovo, e la valutazione va rigenerata.
- **Seduta in più registrazioni**: riscaldamento, lavoro e defaticamento separati non si uniscono da soli; il coach li sceglie insieme.
- **Dati soggettivi del benessere**: fatica, dolore, stress e umore inseriti su Intervals.icu non sono usati, perché la direzione delle loro scale non è stata verificata. Si usano RPE, HRV, frequenza a riposo e sonno.
- **Attività importate da Strava**: via API arrivano senza dati, quindi le sedute di quei giorni risultano «dato non disponibile».
- **Soglie operative**: le soglie di classificazione sono regole pratiche modificabili in Impostazioni, non valori fisiologici.
- **Zone e soglie diverse fra scheda e Intervals.icu** ([decisioni/0096](decisioni/0096-quale-valore-vale.md)): si confronta solo ciò con cui PCoach scrive le sedute; la FC solo se uno sport o una seduta va a frequenza, e la FC massima mai. Con 4 o 6 zone su Intervals.icu si può aggiornare solo Intervals.icu. Le sedute già sul calendario prendono da sole la soglia nuova di Intervals.icu; un feedback già preparato con sedute non giudicabili resta com'è finché non si rigenera.
- **Limiti o numero di zone cambiati**: PCoach non conserva quelli di prima, quindi la qualità già fatta e non ancora giudicata resta senza giudizio. Conviene cambiarli dopo aver ricevuto i feedback.
- **Attività misurate con una soglia di prima**: se dopo un test l'atleta tiene sull'orologio la soglia vecchia per più di una rilevazione, le sue sedute di qualità risultano non giudicabili.
- **FTP sui rulli**: si confronta e si scrive, ma una seduta non si può ancora segnare «sui rulli», quindi parte sempre con l'FTP di strada. «Va bene così» vale sul dispositivo su cui si preme.
- **Stima della durata degli step a distanza** ([decisioni/0030](decisioni/0030-soglie-allineate-e-stima-della-durata.md)): usa i limiti delle zone del modello di Impostazioni, che devono coincidere con quelli di Intervals.icu. Le soglie confrontate sono il passo di soglia della corsa, la CSS e l'FTP: la bici senza FTP (in FC) non ha una soglia da confrontare. Senza soglia nella scheda, e per la bici, la stima usa una velocità fissa per disciplina.

## Zone del nuoto

Il nuoto non ha un sistema di zone proprio nella scheda: le sue sedute e il suo feedback usano sempre 7 zone. Nel Profilo il campo è visibile ma non modificabile.

## Giudizio delle sedute e «Riduci la settimana»

- **RPE**: senza, una seduta facile non si giudica. Un voto messo in Garmin Connect dopo il salvataggio non arriva ([integrazioni.md](integrazioni.md#intervalsicu-rpe-aggiunto-dal-coach)). Se l'atleta non lo registra su Intervals.icu, il coach può aggiungerlo dall'app; non per le attività arrivate da Strava. La documentazione di Intervals.icu non dice se un RPE aggiunto dopo cambia il carico dell'attività: PCoach rilegge il carico, qualunque sia. Il valore dipende da come l'atleta intende la scala: un voto basso su una seduta dura può voler dire che non gli è chiara ([decisioni/0087](decisioni/0087-rpe-con-le-parole-di-garmin.md)).
- **Ripetute lette dal file**: una ripetuta accorciata risulta sotto la zona, perché la media comprende il recupero; quelle in più non si contano; di corsa, in salita e in discesa il passo inganna. Ripetute sotto il minuto e nuoto restano ai minuti in zona ([decisioni/0084](decisioni/0084-ripetute-lette-dal-file.md)).
- **Soglia vecchia**: il giudizio della qualità dipende dalle zone; più sedute di fila sotto o sopra il previsto possono voler dire che la soglia va aggiornata.
- **Corse fuori dal piano**: l'avviso del 110% di «Riduci» guarda solo le sedute in piano.
- **«Torna com'era»**, solo nella nuova interfaccia, rimette le sedute rimaste come le ha lasciate «Riduci»: quelle svolte, cambiate dopo o in un giorno assente restano come sono.

## Assenze e limiti

Limiti noti ([decisioni/0097](decisioni/0097-assenze-limiti-rientro.md)):
- **Ultimo giorno su Intervals.icu**: la fine esclusa si ricava dalle risposte, non dalla documentazione. Da guardare sul calendario vero alla prima assenza di due giorni.
- **Solo una parte di uno sport**: PCoach non sa quali sedute contengono ciò che si evita. Le elenca, e le cambia il coach.
- **Seduta solo accorciata**: i minuti tolti non entrano nella quota del 20% che il feedback usa per non confrontare due settimane.
- **Settimana già iniziata**: nel piano non si tolgono minuti, perché contano le sedute ancora in programma.
- **Assenza trovata sul calendario**: compare al controllo dopo, entro 30 minuti, e fino a 120 giorni avanti.
- **Assenza dell'atleta cambiata da tutti e due**: cambiandola in PCoach le date dell'evento si riscrivono senza rileggerle. Una modifica dell'atleta si vede solo al controllo dopo e, se il coach la ignora, non si segnala più.
- **Pausa lunga con il rientro prudente spento**: il livello scelto non si ricorda, e ripianificando si chiede di nuovo.
- **Interfaccia di prima**: le assenze valgono nei controlli, nei conti e per Claude, ma si scrivono e si leggono solo nella nuova.

## Notifiche

Limiti noti ([decisioni/0098](decisioni/0098-notifiche-sul-dispositivo.md)):
- **iPhone e iPad**: solo per l'app nella schermata Home, da iOS 16.4.
- **Ogni dispositivo è a sé**: si accendono su ognuno, e ciò che è stato detto vale per tutti. Un dispositivo acceso dopo non riceve le cose già dette.
- **Una seduta di oggi o domani** si dice da un'ora dopo l'ultima modifica, al primo giro utile: fra una e una e mezza.
- **Riepilogo perso**: se alle 7 e alle 7:30 il server o il servizio del browser non risponde, ciò che c'era da dire arriva il giorno dopo.
- **Giro non riuscito**: una notifica immediata che non parte si riprova al giro dopo, senza avvisare.
- **All'atleta entro mezz'ora** ([decisioni/0104](decisioni/0104-l-atleta-propone.md)): i cambiamenti si guardano a ogni giro. Una seduta cambiata dopo le 21 si legge nella notifica delle 7, anche se è di quella mattina: se è urgente scrive il coach, e il riepilogo dell'invio glielo dice.
- **Il coach sa se l'atleta le ha accese**, non se le ha lette.

## Accesso degli atleti

Limiti noti ([decisioni/0101](decisioni/0101-accesso-degli-atleti.md)):
- **Che cosa fa l'atleta in PCoach**: legge sedute, gara, messaggi e i suoi dati ([decisioni/0102](decisioni/0102-pagine-dell-atleta.md)), dice come sta, che non riesce e com'è andata ([decisioni/0103](decisioni/0103-l-atleta-risponde.md)), tiene i suoi dati e propone giorni, gare e «Da sapere» ([decisioni/0104](decisioni/0104-l-atleta-propone.md)). Sport, soglie e livello li scrive solo il coach.
- **Un «no» del coach** non ha un perché: lo scrive in chat.
- **«Il tuo carico»** usa il carico già letto da Intervals.icu (ogni 30 minuti) e le sedute di PCoach: ciò che l'atleta fa fuori dal piano conta nel livello, non nelle barre delle settimane.
- **Risposta del coach**: è ciò che cambia nelle sedute. Per scrivere due parole all'atleta serve la chat.
- **Segnalazioni e richieste**: il coach le vede solo nella nuova interfaccia. Una segnalazione per più giorni copre le sedute che c'erano quando è stata scritta.
- **«L'ho fatta» senza orologio**: il feedback la conta subito, il carico solo dopo che il coach la registra su Intervals.icu.
- **Senza rete**: l'atleta vede solo ciò che aveva già aperto senza chiudere l'app. Ciò che scrive parte quando riapre PCoach con la rete, entro una settimana.
- **Un'assenza di un giorno solo** non va sul calendario: l'atleta la legge se quel giorno non gli resta una seduta.
- **Messaggio nuovo**: il numero accanto a «Messaggi» vale per dispositivo; il coach non sa se l'atleta l'ha letto.
- **Informativa non controllata da un legale**: va fatta controllare prima di uscire dalla beta.
- **Atleti mai invitati**: PCoach non sa se hanno dato il consenso. Il coach lo chiede fuori da PCoach.
- **Consenso ritirato**: ciò che c'è già resta finché il coach non elimina la scheda, e le sedute già inviate restano sul calendario dell'atleta.
- **Copia dei dati**: «Scarica i tuoi dati» contiene la sua parte della scheda, ciò che ha scritto, i messaggi e i consensi. Sedute, soglie e ciò che arriva da Intervals.icu si chiedono al coach.
- **Tentativi di accesso**: li limita solo Supabase.
- **Ciò che scrive il coach**: una nota, o il motivo di un piano, va a Claude com'è. Se ci scrive una malattia, Claude la legge.
- **Interfaccia di prima**: inviti e privacy si gestiscono solo dalla nuova; il consenso ritirato vale in tutte e due.

## Gare, orologio e vasca

Limiti noti ([decisioni/0099](decisioni/0099-gare-orologio-vasca.md)):
- **Gara trovata, spostata o tolta sul calendario**: compare al controllo dopo, entro 30 minuti. Di una gara già in PCoach si confronta solo il giorno: un nome o una priorità cambiati dall'atleta non si vedono, e si riscrivono al prossimo invio.
- **Distanza di una gara trovata**: non si legge, la scrive il coach.
- **Triathlon e altri sport**: non è verificato che Intervals.icu accetti il tipo `Other` per una gara; se lo rifiuta si manda senza tipo.
- **Orologio**: per Polar, Hammerhead, Sigma e iGPSPORT Intervals.icu non dice se le sedute arrivano.
- **Vasca**: si controllano le distanze degli step, non i metri totali. Con l'interfaccia di prima il controllo non c'è.

## Pagina «Da fare»

Chiave, zone e soglie rispetto a Intervals.icu arrivano dall'ultimo controllo, ogni 30 minuti o all'apertura della scheda ([decisioni/0037](decisioni/0037-controllo-periodico-degli-atleti.md)): una modifica fatta direttamente su Intervals.icu compare nella pagina iniziale entro mezz'ora; una fatta in PCoach, subito. Se il coach salva una scheda aperta da prima di un giro, il carico torna a quello di poco prima fino al giro successivo.

## Nuova interfaccia

Finché è dietro l'interruttore ([decisioni/0091](decisioni/0091-nuova-interfaccia-squadra.md)):
- si accende su ogni dispositivo, e con la memoria del browser non disponibile vale fino alla chiusura della pagina;
- sono nuove la cornice, la pagina iniziale, la Settimana con la seduta e l'invio, il Feedback, il Percorso, lo Storico, il piano da chiedere a Claude, la Scheda, «Nuovo atleta», le Anomalie e le Impostazioni: «Riduci la settimana» e le conferme hanno ancora la struttura di prima;
- la metodologia per tutti si cambia solo da qui; l'interfaccia di prima mostra i valori che valgono, salva quelli dell'atleta e permette di tornare a quelli di tutti ([decisioni/0095](decisioni/0095-scheda-e-impostazioni-da-leggere.md));
- il Percorso mostra al massimo quaranta settimane: una gara più lontana si legge solo in testa;
- un feedback resta diverso dalle sedute di adesso finché il coach non rigenera: la pagina lo dice, il messaggio no ([decisioni/0093](decisioni/0093-feedback-percorso-storico.md));
- con «Lascia la sua» PCoach non tiene la versione dell'atleta: il riepilogo la chiede di nuovo la volta dopo ([decisioni/0092](decisioni/0092-settimana-seduta-e-riepilogo.md));
- annullando una richiesta di piano Claude finisce lo stesso di scriverla, e si paga ([decisioni/0094](decisioni/0094-il-piano-a-pagina-intera.md));
- una seduta della proposta si ritocca solo in giorno, durata e nota: ripetute e zone si cambiano dopo averla applicata;
- cambiando la metodologia per tutti, le sedute già scritte restano come sono;
- con la proposta aperta su due dispositivi vale l'ultimo ritocco salvato;
- le cose da fare hanno due insiemi di regole, uno per pagina iniziale.

## Versione del server

La versione delle Edge Function si legge dall'intestazione `x-pcoach-version` di `weekly-feedback` ([decisioni/0036](decisioni/0036-versione-dell-app-e-rilasci.md)): se le altre funzioni fossero pubblicate da un altro commit, Impostazioni › Informazioni non lo mostrerebbe. Il contatore di versione di Supabase resta l'unico riferimento per ognuna.
