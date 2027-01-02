# Changelog

**Quando leggerlo**: per sapere quando e perché è cambiato qualcosa, in quale versione, o per collegare un comportamento attuale alla versione e al commit che lo ha introdotto.

Ordine: più recente in cima. Versioni con [Semantic Versioning](https://semver.org/lang/it/) adattato a un'app senza API pubbliche: MAJOR se serve un'azione o si rompe la compatibilità di dati o flussi, MINOR per una funzione nuova o cambiata che il coach vede, PATCH per correzioni e testi ([decisioni/0036](docs/decisioni/0036-versione-dell-app-e-rilasci.md)).

- `## [Unreleased]` in cima raccoglie ciò che è nel codice ma non ancora rilasciato. Al rilascio diventa `## [X.Y.Z] — AAAA-MM-GG`, con la versione in `app/package.json` e in `supabase/functions/_shared/version.ts` e il tag `vX.Y.Z`.
- Categorie: **Aggiunto**, **Modificato**, **Corretto**, **Rimosso**, **Sicurezza** per ciò che il coach nota o che cambia i dati; **Interno** per test, refactoring, documentazione e dipendenze.
- Formato per voce: **cambiamento — motivazione — docs aggiornati**, in una riga che inizia con «- ».

---

## [Unreleased]

## [2.4.0] — 2027-01-02

Il dislivello nelle gare.

### Aggiunto
- Una gara ha il dislivello, facoltativo: si vede accanto alla distanza nella Scheda e nel Percorso, e Claude ne tiene conto per il lavoro in salita — in bici e nel trail conta quanto la distanza — docs: modello-dati, integrazioni.

## [2.3.0] — 2027-01-02

Due settimane tipo per chi alterna, da scegliere settimana per settimana nel piano.

### Aggiunto
- Nella Disponibilità si possono avere due settimane tipo, ognuna con nome, giorni, tempi e sport, e nella pagina del piano si sceglie quale vale per ogni settimana. Minuti, numero di sedute e controlli seguono la scelta, e Claude la legge; PCoach propone quella del ciclo prima — chi alterna bici e corsa aveva i minuti di tutte e due in ogni settimana — docs: modello-dati, integrazioni, design-ui, decisioni/0110.

### Interno
- Le prove delle larghezze e dell'accessibilità guardano anche Scheda, piano e proposta con due settimane tipo dal nome lungo — docs: sviluppo-deploy.

## [2.2.1] — 2027-01-02

Correzioni trovate ricontrollando ogni pagina nel tema scuro, sul tablet, su uno schermo grande e su un telefono stretto.

### Corretto
- Nella Disponibilità i titoli delle due colonne non si sovrappongono più, su tablet e telefoni stretti — non si leggevano — docs: nessuno.
- Sul tablet «Piano» sta sulla riga della settimana — finiva da solo a capo — docs: nessuno.
- Sul tablet un messaggio sta sopra le voci in basso — le copriva — docs: nessuno.
- Nelle pagine dell'atleta «Quanto è durata» tiene insieme «−» e «+», l'email va a capo prima della chiocciola e «ai 100 m» non si spezza — succedeva su schermi stretti — docs: nessuno.
- Una (i) va a capo insieme al suo comando, nel Feedback e nella modifica di una seduta — restava sola su una riga — docs: nessuno.
- Sul computer, con una finestra aperta, si scurisce anche la fascia della barra di scorrimento — restava una striscia chiara — docs: design-ui.

### Interno
- Le prove delle larghezze controllano anche che nessun testo finisca su un altro, su tutte le schermate — la sovrapposizione nella Disponibilità era sfuggita — docs: sviluppo-deploy.

## [2.2.0] — 2027-01-02

Ciò che non va arriva in cima alle pagine dell'atleta, le pagine sono in due metà e con meno linee, e la struttura è quella del prototipo.

### Aggiunto
- «Da sistemare», una riga in cima alle pagine di un atleta con la cosa più urgente e le altre a un tocco: si tocca e si arriva dove si sistema — le Anomalie erano una pagina da andare a guardare — docs: design-ui, architettura, integrazioni, decisioni/0109.
- «Squadra» è la prima voce in basso sul telefono — ci si tornava solo dalla testata, lontano dal pollice — docs: design-ui, decisioni/0109.
- Una seduta facile dice «Z2» accanto al nome, e in palestra ogni barra del disegno è una serie, se la nota le scrive — erano le uniche righe mute — docs: design-ui, decisioni/0109.
- Modificando una seduta si vedono i sette giorni con le altre sedute, e si sposta con un tocco — la data era un campo da scrivere — docs: design-ui.
- Nel Percorso le gare sono linee nel loro giorno, e le settimane senza piano sono tratteggiate — la lettera stava sopra la settimana, senza dire quando — docs: design-ui.

### Modificato
- Sul computer la pagina è in due metà, la destra grigia da cima a fondo con il pulsante largo in alto; sul telefono in alto c'è solo il nome dell'atleta, più grande — le due parti non si distinguevano e il pulsante era lontano da ciò che fa — docs: design-ui, decisioni/0109.
- Molte meno linee orizzontali, a partire dalle Impostazioni: le righe si separano con lo spazio — il coach le ha trovate troppe — docs: design-ui, decisioni/0109.
- Sforzo, «Segna come svolta» e «Riduci la settimana» si aprono nella pagina, non in una finestra sopra — coprivano ciò che serve per decidere — docs: design-ui, decisioni/0109.
- «Riduci la settimana» si vede accanto ai numeri della settimana — stava nel menu «Piano» — docs: design-ui.
- «Come funziona» è la (i) accanto al titolo — era in fondo alla pagina — docs: design-ui.
- Nelle Impostazioni «Svolta o no» e «Minuti e carico» stanno insieme in «Regole dei calcoli», e le zone sono disegnate con le fasce bassa, media e alta — erano elenchi di numeri — docs: design-ui.
- Nelle pagine dell'atleta «Non riesco» è sempre in vista — stava in fondo alla seduta — docs: design-ui, decisioni/0109.
- Un errore in basso, sul computer, sta a sinistra — copriva i comandi — docs: design-ui.

### Corretto
- Un «Riprova» solo rilegge tutto ciò che non si è letto — ne serviva uno per cosa, e dopo una rete caduta ne restavano in giro — docs: design-ui.
- Arrivando alla Soglia per un valore diverso da Intervals.icu con la scheda da salvare, una riga dice perché non si può ancora scegliere — non si vedeva niente — docs: design-ui.
- Sul telefono un pulsante o una riga appena toccati non restano grigi, come se fossero ancora premuti — il colore del passaggio del mouse valeva anche per il dito — docs: design-ui.
- Nella Scheda una gara chiesta dall'atleta sta al suo posto per data — stava sempre in fondo — docs: nessuno.
- L'aderenza senza nessun numero non mostra colonne vuote, e una settimana senza sedute non dice «oggi: nessuna» — non dicevano niente — docs: nessuno.
- Un collegamento di prima a una parte della Scheda vale come quello nuovo: il pulsante principale non ripropone la cosa già aperta — docs: nessuno.

### Rimosso
- La pagina Anomalie: un indirizzo di prima apre la Settimana — le stesse cose sono nella riga «Da sistemare» — docs: design-ui, architettura, decisioni/0109.

### Interno
- Prove nuove per la riga «Da sistemare», le serie della palestra, lo sforzo nella pagina, le gare nel Percorso, le regole dei calcoli e gli indirizzi di prima — docs: sviluppo-deploy.

## [2.1.0] — 2027-01-01

Icone, comandi, grafico del carico e «Altri dati» sono quelli del prototipo: tolti gli ultimi pezzi dell'interfaccia di prima.

### Modificato
- Il carico, nel Percorso, mette davanti Fitness, Fatica e Forma di oggi, grandi; sotto, due linee e la forma a colonne, con le gare dei prossimi 90 giorni; toccando un giorno cambiano i numeri in alto — era ancora il grafico di prima, con le sigle e i numeri da cercare — docs: design-ui, decisioni/0108.
- «Altri dati» del Feedback ha una forma sola: minuti per sport in tabella, aderenza in otto colonne, il resto in righe con nome e valore — la stessa cosa aveva tre forme — docs: design-ui, decisioni/0108.
- Le icone sono quelle del prototipo, in tutta l'app; il triangolo rosso è un errore, il cerchio un avviso — venivano da una libreria con un altro disegno — docs: design-ui, architettura, decisioni/0108.
- Un sì o no è un interruttore, e caselle, tendine e pieghe hanno lo stesso disegno su ogni dispositivo — cambiavano da un computer all'altro — docs: design-ui, decisioni/0108.
- Nelle Impostazioni «Salva» c'è sempre, spento finché non cambia niente — compariva e spariva — docs: design-ui, decisioni/0108.
- Una chiave si mostra con «Mostra la chiave», sotto il campo — c'era un occhio senza parole — docs: design-ui.

### Rimosso
- La nuvoletta del salvataggio: lo dice «Salva», e sotto il messaggio del feedback «Testo non salvato. Riprova» — diceva due volte la stessa cosa — docs: design-ui, decisioni/0108.
- La striscia delle attività sotto il grafico del carico: quante sono si legge toccando il giorno — un terzo disegno in poco spazio — docs: design-ui, decisioni/0108.

### Interno
- Tolta la dipendenza `lucide-vue-next`: le icone stanno in `components/ui/icons.ts` — docs: architettura.
- Prove nuove per carico, aderenza, testo non salvato, «Salva» spento e chiave nascosta — docs: sviluppo-deploy.

## [2.0.1] — 2027-01-01

Correzioni: una risposta che si perde, una pagina rimasta aperta e dati non riletti non fanno più perdere lavoro né dire cose non vere. I difetti dell'analisi iniziale rimasti a metà sono chiusi.

### Modificato
- «Esci» vale solo per il dispositivo dove si preme, per il coach e per gli atleti — uscendo dal telefono si usciva anche dal computer, con le modifiche a metà — docs: sicurezza, decisioni/0107.
- Togliere una seduta segnata a mano toglie anche l'attività registrata su Intervals.icu — il carico contava un allenamento che in PCoach non c'era più — docs: design-ui, integrazioni, decisioni/0107.
- Il pulsante della Settimana non conta le sedute a cui manca una soglia nella scheda, e se sono tutte così dice quante sono ferme — prometteva sedute che poi non partivano — docs: design-ui, decisioni/0107.

### Corretto
- Con l'accesso scaduto atleti, sedute, feedback e scheda aperta restano dove sono, e ciò che non si salva lo dice — spariva tutto, e una correzione al messaggio si perdeva senza un avviso — docs: sicurezza, decisioni/0107.
- Un «Salva» di cui si perde la risposta risulta salvato se lo è — diceva «modificata altrove», e un atleta nuovo poteva non salvarsi più — docs: architettura, decisioni/0107.
- «Riprova» dopo una caduta della rete aspetta che l'invio di prima sia finito, e due finestre non registrano due volte la stessa seduta a mano — l'atleta poteva trovarsi un doppione — docs: integrazioni, backend, decisioni/0107.
- «Tieni quella di ora», scelto in «Solo la qualità», non compare più in «Solo i minuti» — lì la seduta sembrava tenuta, e invece cambiava — docs: nessuno.
- Esc su una spiegazione o su una domanda chiude solo quella — si chiudeva anche la finestra sotto, con ciò che si era scritto, e «Claude a mano» rifaceva la domanda — docs: design-ui.
- «Riduci la settimana» dal Feedback resta aperta finché non la chiude il coach, e se le sedute non si rileggono non invia e lo dice — spariva, o parlava di una modifica fatta altrove — docs: nessuno.
- «Ripianifica più piano» al rientro chiede prima di salvare la scheda — Claude riceveva quella vecchia — docs: nessuno.
- L'atleta con PCoach aperto a mezzanotte vede il giorno nuovo, e quando torna la rete si rilegge da solo — restava sul giorno prima — docs: nessuno.
- Una seduta svolta prima del suo giorno dice se l'atleta ce l'ha ancora sul calendario, con «Decidi se toglierla» — restava lì, e nessuno lo diceva — docs: design-ui.
- «Quale vale?» con le sedute non lette non cambia le zone, e quando scrive anche su Intervals.icu dice quante sedute sono da verificare — le segnava senza chiedere — docs: nessuno.
- Aprendo il Feedback si rilegge, e se non riesce lo dice; una risposta in ritardo non copre una correzione appena salvata — con l'app aperta da giorni mancava l'ultimo — docs: nessuno.
- «Apri le soglie» dalle scelte del piano apre lo sport con la soglia vecchia — apriva sempre la corsa — docs: nessuno.
- Le Anomalie aspettano sedute, feedback e Impostazioni prima di dire che va tutto bene, e una seduta passata non risulta più da verificare — ci restava per sempre — docs: nessuno.
- Gara A con un altro obiettivo: si legge che il carico cala lo stesso — diceva che il piano non ne teneva conto — docs: nessuno.
- Una proposta di prima che non si riesce a chiudere, o a scartare, lo dice — ricompariva senza spiegazioni — docs: nessuno.
- Nello Storico «Mai inviate» trova anche le bozze passate — la Settimana le chiamava già così — docs: nessuno.
- Dopo un cambio di zone le sedute da segnare si ritrovano anche ricaricando la pagina — «Riprova» spariva — docs: nessuno.
- Nella modifica di una seduta l'unità scelta segue il blocco spostato o duplicato — tornava ai minuti — docs: nessuno.
- Un passo scritto male in una scheda vecchia, una chiave copiata con caratteri strani e un campo svuotato si riconoscono — sembravano a posto, o un problema di rete — docs: nessuno.
- Con la chiave di Intervals.icu in modifica, nella Scheda restano le gare da togliere dal calendario — vale quella salvata — docs: nessuno.

### Sicurezza
- Cambiare la password fa uscire gli altri dispositivi; le chiavi di Intervals.icu provate si tolgono dalla memoria con «Esci» — serve un modo per chiudere un telefono perso, adesso che «Esci» vale per uno solo — docs: sicurezza, decisioni/0107.

### Interno
- `recovery.spec.ts` prova risposte perse, pagine rimaste aperte e dati non riletti; il database finto degli store sa perdere una risposta — docs: sviluppo-deploy.

## [2.0.0] — 2027-01-01

C'è una sola interfaccia: quella di prima e il suo interruttore non ci sono più, e le funzioni che aveva solo lei sono nelle pagine di adesso.

### Aggiunto
- Una seduta già svolta si può togliere, con conferma — si poteva solo nell'interfaccia di prima — docs: decisioni/0106.
- Nella Settimana l'RPE accanto alle sedute svolte, e nella seduta «bloccata» e chi l'ha segnata — erano scritti solo nell'interfaccia di prima — docs: design-ui, decisioni/0106.
- «Come funziona» in fondo al Feedback — spiega che cosa si conta e che cosa vuol dire ogni parola — docs: decisioni/0106.
- In «Quale vale?» come diventano le zone su Intervals.icu prima di scriverle — si vedeva solo il nome del valore — docs: design-ui, decisioni/0106.
- Il lungo in una sola settimana anche quando il livello non ne ha uno — la casella non c'era — docs: decisioni/0106.
- In una seduta di un giorno assente, perché non conta e come segnarla svolta lo stesso — si leggeva solo «assente» — docs: decisioni/0106.

### Modificato
- C'è una sola interfaccia, quella nuova — con l'ultimo passo copre tutto, e ogni correzione andava fatta due volte — docs: tutti i documenti di stato, decisioni/0106.
- Le finestre hanno tutte la stessa forma, con il pulsante pieno per primo: conferme, «Segna come svolta», «Aggiungi RPE», «Scegli l'attività», «Riduci la settimana», esito di un invio — avevano ancora quella di prima, e i pulsanti in ordine diverso — docs: design-ui, decisioni/0106.
- Nella Squadra, per chi non ha una gara A, i giorni alla prossima gara con la sua lettera — la cella restava vuota fino a sette giorni prima — docs: design-ui, decisioni/0106.
- La Settimana di un atleta senza piano, l'ingresso e le Anomalie hanno lo stile delle altre pagine — erano rimaste con riquadri e colonna stretta — docs: design-ui.
- Nel grafico del carico la fatica è una linea grigia sottile, e gli errori in basso sono rossi su fondo carta — il lilla e il rosa non volevano dire niente — docs: design-ui, decisioni/0106.
- Icone solo dove dicono qualcosa: tolte da «Esporta», «Elimina», «Esci», «Riprova» e dalle voci del menu «Piano» — erano decorazione — docs: design-ui, decisioni/0106.

### Corretto
- «Togli la gara», «Togli la rilevazione» e togliere uno sport chiedono conferma, se erano già salvati — bastava un tocco vicino ai campi, e salvando sparivano — docs: design-ui.
- «Altri dati» di una settimana passata si vede anche se poi sono state tolte tutte le sue sedute — spariva con l'elenco — docs: nessuno.
- Le date con l'articolo giusto: «fino all'8 nov», «settimana dell'11 gen» — si leggeva «al 8 nov» — docs: nessuno.
- Una seduta spostata a un giorno passato, ma ancora più avanti sul calendario dell'atleta, è «da decidere» e il pulsante della Settimana apre la domanda — si leggeva «mai inviata», e l'atleta poteva rifarla — docs: design-ui.
- Un errore nato dentro una finestra si legge sopra la finestra — restava coperto — docs: design-ui.
- Dopo «Riprova» una seduta salvata risulta «Salvata» — la pagina continuava a dire «Non salvata» — docs: nessuno.
- Da tastiera, quando un pulsante sparisce perché ha fatto il suo lavoro si riparte dal titolo della seduta, e salvato un RPE si passa al prossimo che manca — si tornava all'inizio della pagina, o su un altro comando — docs: design-ui.
- I testi d'aiuto chiamano le pagine con il loro nome — dicevano ancora «Profilo» e «Da fare» — docs: nessuno.

### Rimosso
- L'interfaccia di prima e l'interruttore «Nuova interfaccia» — lo ha deciso il coach — docs: design-ui, architettura, limiti-roadmap, decisioni/0106.
- La scelta di tenere sul calendario dell'atleta una seduta tolta — l'atleta vedrebbe una seduta che in PCoach non c'è — docs: decisioni/0106.

### Interno
- Stili in tre fogli, da 3.275 a circa 1.480 righe, e una prova che ferma i colori scritti fuori da `tokens.css`; tolte le funzioni che non usava più nessuno — docs: architettura, design-ui.
- Le prove dell'interfaccia di prima riscritte sulle pagine di adesso — docs: sviluppo-deploy.

## [1.49.0] — 2027-01-01

Le sedute di bici e la corsa facile si possono seguire a battiti, con la FC di soglia nella Scheda e i battiti accanto alle zone.

### Aggiunto
- Nella Scheda la misura delle sedute nuove: «Sedute di bici a» potenza o frequenza, «Corsa facile a» passo o frequenza; quelle già in piano passano con un tocco e con un altro tornano com'erano — si sistemava seduta per seduta — docs: design-ui, modello-dati, decisioni/0105.
- FC di soglia e FC massima anche per la bici, e le zone in battiti — la scheda non aveva un posto per scriverle — docs: modello-dati, design-ui, decisioni/0105.
- I battiti accanto alla zona nelle sedute a frequenza, per il coach e per l'atleta («147–153 battiti») — si leggeva solo «Z2» — docs: design-ui, limiti-roadmap, decisioni/0105.
- «Quale vale?» anche per la FC di soglia e i limiti in battiti, solo se servono; aggiornando Intervals.icu si scrivono insieme soglia, massima e zone — con una soglia diversa l'atleta riceveva altri battiti — docs: integrazioni, backend, design-ui, decisioni/0105.
- I limiti della FC di corsa nelle Impostazioni — valevano quelli del passo, che sono altri — docs: design-ui, decisioni/0105.
- Nella seduta «Blocchi brevi: a battiti non funzionano» sotto i 3 minuti — il cuore arriva tardi, e chi lo insegue spinge troppo — docs: design-ui, decisioni/0105.

### Modificato
- Una seduta a frequenza senza la FC di soglia nella scheda non parte, e si dice che cosa manca — partiva con i battiti di Intervals.icu, qualunque fossero — docs: integrazioni, decisioni/0105.
- Il feedback guarda l'RPE per la qualità a frequenza — pochi minuti in zona sembravano poco lavoro — docs: integrazioni, decisioni/0105.
- L'intensità della settimana conta ogni seduta nella sua misura — un trail a battiti finiva giudicato a passo — docs: integrazioni, decisioni/0105.
- Con la bici a frequenza Claude scrive ripetute da almeno 3 minuti e niente Sweet Spot — docs: integrazioni, decisioni/0105.

### Corretto
- Anche più sedute insieme, rimesse com'erano, non risultano più da inviare: per esempio dopo «Riduci» e il suo annulla — l'atleta le aveva già così — docs: modello-dati, decisioni/0092.
- Una rilevazione con i soli battiti non fa sembrare nuovo il passo di soglia a chi scrive il piano — data e test erano dell'ultima riga, non di quella del passo — docs: integrazioni, decisioni/0105.

## [1.48.0] — 2027-01-01

L'atleta tiene i suoi dati e propone giorni e gare; il coach conferma dalla Scheda. E l'atleta riceve le notifiche.

### Aggiunto
- L'atleta scrive da solo nome, email, età, sesso e peso, e propone giorni, gare e «Da sapere» da «I tuoi dati» — li sapeva lui e li scriveva il coach, dopo un messaggio in chat — docs: design-ui, modello-dati, backend, sicurezza, decisioni/0104.
- In Squadra «Giorni da confermare» o «Gara nuova da confermare», e nella Scheda prima e dopo con «Metti nella scheda» e «Lascia com'è»; la risposta parte salvando — si decide guardando il resto della scheda, che cambia solo se lo vuole il coach — docs: design-ui, decisioni/0104.
- Notifiche all'atleta: una seduta di oggi o domani cambiata, un piano nuovo, un messaggio, una risposta; al massimo una ogni mezz'ora e mai dalle 21 alle 7 — apriva PCoach solo ricordandosene — docs: backend, sicurezza, design-ui, limiti-roadmap, decisioni/0104.
- «Il tuo carico» per l'atleta: più, come o meno del solito, e perché — una settimana pesante prevista non deve sembrare un errore — docs: design-ui, backend, decisioni/0104.
- «Le tue soglie» con le zone in parole, e «È tutto giusto?» la prima volta che l'atleta entra — un dato sbagliato si scopre subito — docs: design-ui.
- In «Accesso» e prima di inviare, se l'atleta riceve le notifiche, e quando arriva quella di oggi — per sapere se serve scrivere in chat — docs: design-ui, limiti-roadmap.

### Modificato
- Ciò che l'atleta cambia nella scheda mentre il coach ci scrive entra da solo, senza perdere le modifiche da salvare — prima si sarebbe dovuto ricaricare — docs: decisioni/0104.
- Il riepilogo delle 7 dice anche chi ha fatto una richiesta — docs: backend.
- «Scarica i tuoi dati» contiene anche segnalazioni, risposte, richieste, messaggi e consensi — prima solo i dati della scheda — docs: backend, limiti-roadmap.
- Dopo «Annulla», «Ritira» o «Ho visto» il fuoco va al titolo della parte — con la tastiera o un lettore di schermo si ripartiva dall'inizio — docs: design-ui.
- Chi aveva accettato l'informativa la rilegge: dice delle notifiche e di «Da sapere» — docs: sicurezza.

### Corretto
- Sullo stesso telefono, ciò che un atleta ha scritto senza rete non si perde se ne entra un altro — la coda era una sola — docs: sicurezza.
- Una cosa che il server non riesce a salvare non ferma più le altre, e se viene rifiutata si legge quale — restavano tutte ad aspettare — docs: decisioni/0104.
- L'email per entrare non resta diversa da quella della scheda se il cambio si ferma a metà — si entrava con una e PCoach ne mostrava un'altra — docs: backend.

### Sicurezza
- Le notifiche accese da una persona si spengono se sullo stesso dispositivo ne entra un'altra — leggerebbe quelle di chi c'era prima — docs: sicurezza.

### Interno
- I dati dell'atleta arrivano da `athlete-app`: tolta la funzione `my_profile` — una strada sola — docs: backend, modello-dati.

## [1.47.0] — 2027-01-01

L'atleta risponde da PCoach: come sta, che non riesce, com'è andata. Il coach lo legge in Squadra e risponde dalla seduta.

### Aggiunto
- «Come stai?» per l'atleta: «Bene» e «Così così» con un tocco, «Male» con due domande — il coach lo sapeva solo da un messaggio in chat, se arrivava — docs: design-ui, modello-dati, backend, sicurezza, decisioni/0103.
- «Non riesco», per una seduta o per più giorni, e la risposta del coach che l'atleta legge in PCoach — la seduta restava sul calendario, e il lunedì risultava senza attività — docs: design-ui, modello-dati, backend, decisioni/0103.
- «L'ho fatta» anche senza orologio, con durata e sforzo, e due parole su com'è andata — una seduta fatta senza registrarla sembrava saltata — docs: design-ui, modello-dati, backend, decisioni/0103.
- In Squadra chi non riesce oggi o domani sta davanti a tutto; nella seduta «Rispondi a Giulia» ha giorno, durata, «Segna assente», «Togli» e «Lascia la seduta» — si risponde cambiando la seduta, senza passare dalla chat — docs: design-ui, decisioni/0103.
- Una notifica appena un atleta scrive per oggi o domani, senza il motivo — aspettare il giro dopo può essere tardi — docs: backend, sicurezza.
- «Così così da 3 giorni» accanto a come sta l'atleta, e le risposte della settimana negli «Altri dati» del feedback — un giorno storto non dice niente, tre di fila sì — docs: design-ui.
- Un comando per rimettere la password del coach dimenticata — PCoach non manda email — docs: sviluppo-deploy, sicurezza.

### Modificato
- Chi aveva accettato l'informativa la rilegge: dice anche che cosa succede a ciò che l'atleta scrive — è un dato nuovo — docs: sicurezza, decisioni/0103.
- Il feedback conta come fatta una seduta che l'atleta ha segnato senza orologio, anche se il coach non l'ha ancora registrata — sembrava saltata — docs: backend, limiti-roadmap, decisioni/0103.
- Per una seduta senza attività il feedback sa se l'atleta aveva avvisato, mai perché — il messaggio non deve chiedergli che cosa è successo — docs: backend, sicurezza, decisioni/0103.

### Sicurezza
- Ciò che l'atleta scrive di sé lo leggono solo lui e il coach: mai Claude, Intervals.icu o una notifica. Dopo 90 giorni si cancella — può essere una malattia — docs: sicurezza, decisioni/0103.

## [1.46.0] — 2027-01-01

L'atleta vede in PCoach sedute, gara e messaggi; il coach cambia la sua password dalle Impostazioni.

### Aggiunto
- Le pagine dell'atleta: Oggi, Settimana, Gara e Messaggi, sul telefono e sul computer. Vede le sedute inviate con watt e passi, quanto manca alla gara e che cosa si fa da qui ad allora, e i messaggi approvati; mai bozze, modifiche non inviate o note del coach — finora trovava le sedute solo su Intervals.icu, e il messaggio in chat — docs: backend, sicurezza, design-ui, modello-dati, architettura, limiti-roadmap, sviluppo-deploy, decisioni/0102.
- Quando un atleta apre PCoach le sue attività nuove si rileggono, e la seduta risulta fatta anche per il coach — prima bisognava aspettare che il coach sincronizzasse la settimana — docs: backend, decisioni/0102.
- Il coach cambia la sua password dalle Impostazioni, sapendo quella di adesso — prima poteva farlo solo un atleta — docs: sicurezza, design-ui.

### Modificato
- Per un atleta che entra in PCoach il messaggio si approva e basta, e si legge lì; «Copia» resta accanto al testo — mandarlo anche in chat non serve più — docs: design-ui, decisioni/0102.
- In «Accesso» si legge che cosa vede l'atleta — prima vedeva solo i suoi dati — docs: design-ui.

### Corretto
- Il feedback automatico segna davvero come svolte le sedute che riconosce — alle funzioni mancava un permesso sul database, e la scrittura era rifiutata senza dirlo: le sedute restavano da fare finché il coach non apriva l'atleta — docs: backend, decisioni/0102.
- Su tablet la colonna a destra finiva sotto la barra delle pagine: ora si ferma prima — le ultime righe non si leggevano senza scorrere fino in fondo — docs: nessuno.

### Interno
- Il riconoscimento delle sedute svolte sul server è un modulo solo, usato da «Sincronizza settimana» e dalle pagine dell'atleta — due copie prima o poi direbbero cose diverse — docs: nessuno.
- Nelle prove, gli id creati dal server finto non coincidono più con quelli scritti a mano — dopo centinaia di prove due sedute avevano lo stesso id, e una prova falliva ogni tanto — docs: nessuno.

## [1.45.0] — 2027-01-01

Accesso degli atleti con un invito, consenso e dati propri; PCoach si ferma se il consenso viene ritirato.

### Aggiunto
- L'atleta può entrare in PCoach con un invito che il coach copia e manda da sé, legge come si usano i suoi dati, accetta e vede i suoi; può scaricarli, cambiare la password e ritirare il consenso. Per ora le sedute restano su Intervals.icu — serve prima delle pagine per gli atleti, e nessuno sapeva che cosa c'è in PCoach su di sé — docs: sicurezza, backend, modello-dati, design-ui, architettura, limiti-roadmap, sviluppo-deploy, decisioni/0101.
- «Accesso» nella Scheda e «Privacy» nelle Impostazioni, nella nuova interfaccia — da lì si invita, si toglie l'accesso e si scrive chi tratta i dati — docs: design-ui, decisioni/0101.
- Se un atleta ritira il consenso PCoach non legge più il suo Intervals.icu e non manda più niente a Claude, e in Squadra compare «Consenso ritirato» — andare avanti non sarebbe lecito — docs: sicurezza, backend, decisioni/0101.

### Modificato
- La pagina d'ingresso vale per il coach e per gli atleti, e dice che cosa fare se non si ricorda la password — prima era solo del coach — docs: sicurezza.
- Eliminando una scheda sparisce anche l'accesso dell'atleta — non deve restare un utente senza dati — docs: modello-dati.

### Sicurezza
- `intervals-sync` risponde solo al coach — prima bastava una sessione valida, e ora le sessioni non sono più solo sue — docs: sicurezza, backend.
- `claude-proxy` chiede sempre di quale piano è la richiesta — senza, non saprebbe se l'atleta ha ritirato il consenso — docs: backend.
- Se un atleta entra su un telefono usato prima dal coach, lì le notifiche del coach si spengono — contengono i nomi degli altri atleti — docs: sicurezza, decisioni/0101.

### Interno
- Le prove nel browser aspettano che l'app sappia chi è entrato prima di toccare la pagina — partivano mentre c'era ancora «Caricamento…», e alcune fallivano o controllavano sezioni chiuse — docs: nessuno.

## [1.44.0] — 2027-01-01

Notifiche al coach, gare sul calendario dell'atleta, orologio e vasca; icona nuova.

### Aggiunto
- Notifiche sul telefono o sul computer del coach: subito per una seduta di oggi o domani che l'atleta non ha, e un riepilogo alle 7 solo se c'è qualcosa di nuovo; dalle 21 alle 7 niente — si sapeva solo aprendo PCoach — docs: backend, sicurezza, sviluppo-deploy, design-ui, limiti-roadmap, decisioni/0098.
- Le gare della Scheda vanno sul calendario dell'atleta, con una conferma dopo «Salva» e le sedute vicine da togliere, se serve — stavano scritte a mano in due posti — docs: integrazioni, modello-dati, design-ui, decisioni/0099.
- Le gare scritte dall'atleta sul suo calendario si possono aggiungere, legare a una che c'è già o ignorare — il piano non le conosceva — docs: integrazioni, design-ui, decisioni/0099.
- Se l'atleta sposta o toglie una gara dal suo calendario PCoach lo dice, in Squadra e nella Scheda, e il coach sceglie quale giorno vale — il piano contava sul giorno vecchio — docs: integrazioni, design-ui, decisioni/0099.
- PCoach dice se l'invio all'orologio è spento e quali sedute non ci sono arrivate — una seduta inviata poteva non vedersi al polso — docs: integrazioni, limiti-roadmap, decisioni/0099.
- Vasca da 25 o da 50 m: una distanza che non finisce a bordo è da verificare, e Claude lo sa — una ripetuta poteva finire a metà vasca — docs: modello-dati, integrazioni, decisioni/0099.

### Modificato
- Icona nuova, una P che è anche un fischietto, per Android, iPhone, computer, scheda del browser e notifiche; lo stesso segno accanto a «Squadra» nella nuova interfaccia — quella di prima non c'entrava con l'app e Android ritagliava un'immagine già rotonda — docs: sviluppo-deploy, design-ui, decisioni/0100.
- «Esci» spegne le notifiche su quel dispositivo — chi lo usa dopo non deve riceverle — docs: sicurezza.

### Interno
- Migrazione `0029` e quinta funzione del server, `notify`, chiamata ogni mezz'ora — docs: backend, sviluppo-deploy.
- Web Push senza librerie (`_shared/push/webpush.ts`), provato con l'esempio dello standard — docs: decisioni/0098.
- `PLAN_PROMPT_VERSION` 3.1.0, con la vasca — docs: integrazioni.
- Prove nuove: `push.spec.ts` e `races.spec.ts` nel browser; `webpush`, `notices`, `raceEvent` e `pool` fra le unitarie.

## [1.43.0] — 2027-01-01

Assenze, limiti e rientro: PCoach propone che cosa fare delle sedute di quei giorni, toglie i minuti persi dal piano e riparte piano dopo una pausa.

### Aggiunto
- Assenze: dal, al, tipo e quanto si allena; PCoach propone che cosa fare di ogni seduta di quei giorni e il coach conferma — andavano tolte una per una, e niente ricordava perché — docs: modello-dati, backend, design-ui, decisioni/0097.
- Limiti con una scadenza, per tutto uno sport o per una sua parte — stavano solo nelle note — docs: modello-dati, design-ui, decisioni/0097.
- L'assenza di due o più giorni va sul calendario di Intervals.icu come «Assente», e quelle scritte dall'atleta si possono aggiungere o ignorare — il calendario e PCoach dicevano cose diverse — docs: integrazioni, decisioni/0097.
- Rientro: «Rientra lunedì 18?», con le sedute dei primi giorni da rendere facili o l'assenza da allungare — dopo una malattia si ripartiva dalla seduta che capitava — docs: design-ui, decisioni/0097.
- «Torna com'era» su una settimana ridotta — le ripetute tolte andavano riscritte — docs: design-ui, decisioni/0097.
- «Assente» fra i filtri dello Storico, e in Squadra quando torna chi è assente — si vedeva solo una settimana non svolta — docs: design-ui.

### Modificato
- Il piano toglie i minuti dei giorni assenti e non li recupera; dopo una pausa il rientro prudente è già acceso, sport per sport, e il ciclo riparte da carico 1 se il coach non sceglie «Prosegue» — ripartiva come se niente fosse — docs: integrazioni, design-ui, decisioni/0097.
- Una seduta in un giorno assente e senza attività non conta, in nessuna pagina e nel feedback — risultava non svolta — docs: modello-dati, integrazioni, decisioni/0097.
- Una settimana di assenza non ha feedback, e due settimane non si confrontano se un'assenza ha tolto più di un quinto dei minuti — il messaggio chiedeva conto delle sedute mancate — docs: backend, integrazioni, decisioni/0097.

### Sicurezza
- Il tipo di assenza resta al coach: a Claude e su Intervals.icu arriva solo «assente», e si cancella 90 giorni dopo la fine — può essere un dato di salute — docs: sicurezza, decisioni/0097.

### Interno
- Migrazione `0028` con `save_absence`: assenza e sedute si salvano insieme, o niente — docs: backend.
- Una funzione sola dice quanto tempo c'è in un giorno (`_shared/workouts/absences.ts`), per Claude, controlli, minuti e feedback — docs: architettura, decisioni/0097.
- Prove nuove: `absences.spec.ts` nel browser; `absences`, `absenceEvent` e `absencePlan` fra le unitarie.

## [1.42.0] — 2027-01-01

Un valore diverso da Intervals.icu ferma solo le sedute che lo usano, il coach sceglie quale vale, e l'FTP sui rulli è una percentuale di quello di strada.

### Aggiunto
- «Quale vale?»: se un valore è diverso fra PCoach e Intervals.icu, tutti quelli dello sport insieme e un pulsante solo, nella Scheda e nelle Anomalie — andavano sistemati uno alla volta, e in un verso solo — docs: design-ui, integrazioni, decisioni/0096.
- FTP sui rulli come percentuale in meno di quello di strada, per tutti nelle Impostazioni e per un atleta nella Scheda — sui rulli molti reggono meno watt — docs: modello-dati, backend, decisioni/0096.
- Scrivendo una soglia nuova si vede prima di salvare quante sedute cambiano e come, e si può aggiornare anche Intervals.icu — si scopriva dopo, e Intervals.icu restava indietro — docs: design-ui, decisioni/0096.
- Nel riepilogo dell'invio «Aggiorna Intervals.icu e invia», oppure «Invia solo» quelle che possono partire — bisognava uscire, sistemare il valore e ricominciare — docs: design-ui, integrazioni.
- Cambiando zone o rulli nelle Impostazioni si vede a quali atleti e a quante sedute cambiano, e si può aggiornare Intervals.icu per tutti — si sapeva solo che cambiavano — docs: design-ui.

### Modificato
- Un valore diverso da Intervals.icu ferma solo le sedute che lo usano: con il passo della corsa da sistemare la bici parte — si fermava tutto — docs: integrazioni, backend, decisioni/0096.
- Il feedback esce anche con zone o soglie diverse, e dice quali sedute di qualità non può giudicare — restava fermo fino alla correzione — docs: integrazioni, backend, decisioni/0096.
- Si confrontano anche i limiti delle zone, non solo quante sono — con limiti diversi «Z4» arrivava con altri watt, senza un avviso — docs: integrazioni, decisioni/0096.
- Se zone e soglie di Intervals.icu non si leggono, le sedute con una zona non partono — partivano senza sapere con quali valori — docs: integrazioni, decisioni/0096.
- Le ripetute e il tempo nelle zone si giudicano con la soglia che l'atleta aveva quel giorno — una soglia nuova cambiava il giudizio delle sedute già fatte — docs: integrazioni, decisioni/0096.

### Corretto
- Una rilevazione con la sola FC di soglia non fa più sparire il passo o l'FTP di prima — contava solo l'ultima voce — docs: modello-dati, decisioni/0096.
- Su Intervals.icu si scrive solo ciò che si è letto: se intanto un valore è cambiato, lo dice e non scrive — poteva sovrascrivere una modifica appena fatta — docs: backend, decisioni/0096.

### Interno
- Un solo elenco delle differenze con Intervals.icu (`_shared/workouts/icuDiff.ts`) e una sola azione di scrittura, `sport_apply`, al posto di tre — ogni schermata aveva il suo confronto — docs: backend, architettura.
- Prove nuove: `thresholds.spec.ts` nel browser, `icuDiff`, `yardstick` e `zoneSettings` fra le unitarie — docs: sviluppo-deploy.

## [1.41.0] — 2027-01-01

Scheda e Impostazioni nella nuova interfaccia (interruttore spento all'inizio), e una metodologia per tutti.

### Aggiunto
- Nella nuova interfaccia il Profilo diventa la Scheda: a sinistra si legge tutto l'atleta, a destra si cambia una parte sola — per sapere quanto vale e quando può allenarsi si aprivano quattro sezioni — docs: design-ui, architettura, decisioni/0095.
- «Nuovo atleta» in quattro passi, con che cosa comporta ogni dato che manca, e alla fine «Genera il piano» — il modulo intero non diceva che cosa serve per il primo piano — docs: design-ui, decisioni/0095.
- Impostazioni nella nuova interfaccia con la stessa forma, e il valore predefinito scritto sotto quelli cambiati — non si vedeva che cosa fosse diverso — docs: design-ui, decisioni/0095.
- Una metodologia per tutti nelle Impostazioni, con «Solo sua» nella scheda — andava scelta atleta per atleta, quasi sempre uguale — docs: modello-dati, backend, integrazioni, decisioni/0095.
- «Annulla» e «Rimetti» per le modifiche non salvate di Scheda e Impostazioni — si poteva solo uscire senza salvare — docs: design-ui.
- Riducendo il tempo di un giorno la Scheda dice prima di salvare quali sedute non ci stanno più — si scopriva dopo — docs: design-ui, decisioni/0095.
- Una gara passata si può correggere, e con una gara A e un altro obiettivo la Scheda lo dice — la gara restava senza picco nel piano, senza un avviso — docs: design-ui, decisioni/0095.

### Modificato
- «Pratica dal», un anno, al posto degli anni di pratica: a Claude arrivano contati ogni volta — un numero scritto una volta invecchia — docs: modello-dati, decisioni/0095.
- Un messaggio che rimandava al Profilo ora dice «nella scheda» — la pagina ha un nome nuovo — docs: design-ui.

### Corretto
- Un valore scritto male non si salva più, e si apre il suo campo: un passo come «405», un peso impossibile, una data nel futuro — le zone sparivano senza un motivo visibile — docs: design-ui, decisioni/0095.
- Due «Salva» di fila, o qualcosa scritto durante un salvataggio: niente si perde — il secondo diceva «modificata altrove» — docs: decisioni/0095.
- Aggiornare il carico non fa più risultare la scheda «modificata altrove» su un altro dispositivo — l'avviso compariva senza una modifica — docs: decisioni/0095.
- Un numero cancellato vuol dire «nessun valore» — restava un testo vuoto — docs: decisioni/0095.
- Una chiave Intervals.icu provata ma non salvata non scrive più il carico; una tolta non resta «non valida»; un servizio fermo non si chiama più «rete» — docs: integrazioni.
- Anomalie: se zone, soglie, sedute o feedback non si leggono, o manca la chiave di Intervals.icu, lo dice — scriveva «Nessuna anomalia», o aspettava senza fine — docs: design-ui, decisioni/0095.
- Se la scheda si salva ma le sedute da verificare non si segnano, un avviso lo dice e si può riprovare — restavano approvate con zone o durate vecchie — docs: decisioni/0095.
- Impostazioni non lette: nella nuova interfaccia un avviso con «Riprova», e il piano non si chiede con i valori di partenza — sembravano quelli scelti — docs: design-ui, decisioni/0095.
- Salvando le Impostazioni si scrive solo ciò che è cambiato — una finestra rimasta aperta rimetteva i valori vecchi del resto — docs: decisioni/0095.

### Interno
- La metodologia che vale è calcolata in un modulo solo, comune ad app e server — due conti avrebbero potuto dare percentuali diverse — docs: modello-dati.

## [1.40.0] — 2027-01-01

Il piano a pagina intera nella nuova interfaccia (interruttore spento all'inizio).

### Aggiunto
- Nella nuova interfaccia «Genera», «Prosegui» e «Ripianifica» sono una pagina: le settimane a sinistra, le scelte o la seduta a destra — nel dialogo la proposta era un elenco lungo, scomodo dal telefono — docs: design-ui, architettura, decisioni/0094.
- Una proposta si ritocca prima di applicarla: giorno, durata e nota di una seduta, «Tieni quella di ora», «Escludi», e i minuti di una settimana — per una seduta sbagliata si scartava tutto — docs: design-ui, integrazioni, modello-dati, decisioni/0094.
- Scartando una proposta si può dire perché, e il motivo compare nella nota della richiesta dopo — Claude ripeteva lo stesso errore — docs: integrazioni, modello-dati, decisioni/0094.
- Squadra dice se una proposta è in arrivo, da leggere o non riuscita — bisognava ricordarsi di riaprire il dialogo — docs: decisioni/0094.
- Riepilogo prima di «Applica e invia» nella nuova interfaccia, con «Toglila» per una seduta vecchia la cui sostituta non parte — il piano partiva subito, e la vecchia restava senza poterla togliere — docs: design-ui, decisioni/0094.
- «Usa Claude a mano» anche con la chiave salvata, nella nuova interfaccia — se Claude non rispondeva non c'era un'altra strada — docs: integrazioni.

### Corretto
- Chiudendo la pagina o bloccando il telefono durante una richiesta di piano la risposta non si perde: la scrive il server — andava chiesta, e pagata, un'altra volta — docs: backend, integrazioni, sicurezza, decisioni/0094.
- Nella nuova interfaccia, se una richiesta nuova non riesce la proposta di prima è ancora lì — si perdeva — docs: decisioni/0094.
- Una proposta che arriva non chiude più una richiesta più recente fatta da un altro dispositivo — la seconda si perdeva — docs: decisioni/0094.

### Interno
- La logica di generazione è in `usePlanMaker`, comune al dialogo di prima e alla pagina nuova — sarebbe stata scritta due volte — docs: architettura.

## [1.39.0] — 2026-12-31

Feedback, Percorso e Storico nella nuova interfaccia (interruttore spento all'inizio).

### Aggiunto
- Nella nuova interfaccia il Feedback mostra prima le sedute diverse dal previsto e accanto il messaggio; «Approva e copia» fa le due cose insieme — per consegnarlo si selezionava il testo a mano — docs: design-ui, architettura, decisioni/0093.
- Un messaggio approvato si corregge, e resta «da ricopiare» finché non si salva — per una parola serviva «Rigenera», che riscriveva tutto — docs: design-ui, modello-dati, backend, decisioni/0093.
- «Rigenera» chiede che cosa correggere, e il testo di prima si può riprendere — Claude riscriveva alla cieca e il testo di prima si perdeva — docs: integrazioni, backend, decisioni/0093.
- «Segna come svolta» dal feedback, accanto alla seduta senza attività — si doveva cercarla nel Piano — docs: design-ui.
- Percorso, nella nuova interfaccia: le settimane fino alla gara, con ore previste e svolte, fasi e gare — non si vedeva da nessuna parte dove porta il piano — docs: design-ui, decisioni/0093.
- Storico con una riga per settimana, filtri per sport ed esito che restano nell'indirizzo, e il messaggio da ricopiare — tornando da una seduta il filtro si perdeva — docs: design-ui, architettura, decisioni/0093.
- Una riga «come sta» in cima alle pagine dell'atleta: settimana conclusa, forma, gara, e sonno o HRV se sono cambiati — serviva aprire tre pagine — docs: design-ui.
- Il grafico del carico si usa anche da tastiera, nella nuova interfaccia — i valori di un giorno si leggevano solo con il mouse — docs: design-ui.

### Modificato
- Nella nuova interfaccia le pagine dell'atleta stanno nella testata, sul telefono in basso — le tab occupavano una riga e su schermi stretti andavano a capo — docs: design-ui, decisioni/0093.
- Nella nuova interfaccia una bozza di feedback mai approvata non è più da fare quando arriva quella dopo — restava in elenco per settimane — docs: decisioni/0093.
- Il volume di una settimana dopo una vuota dice che prima non c'erano attività — il motivo scritto era un altro — docs: nessuno.

### Corretto
- «Nessuna seduta da valutare» si può ricontrollare, nella nuova interfaccia — restava così anche se le sedute tornavano — docs: decisioni/0093.
- Nella nuova interfaccia una seduta registrata in due file, o due dello stesso sport nello stesso giorno, non è più «senza attività» in Squadra e in Settimana se il feedback le ha riconosciute — il feedback diceva svolta e le altre pagine no — docs: decisioni/0093.
- «La settimana che inizia» e «Oggi» in Panoramica dicono se le sedute non si sono lette — sembrava che non ce ne fossero — docs: nessuno.
- Una settimana del feedback richiusa si riapre dal grafico o dallo stesso link — non succedeva nulla — docs: nessuno.
- «Ripianifica» dal feedback chiede di salvare la scheda modificata, come nel Piano — partiva dai dati vecchi — docs: nessuno.

### Interno
- Un conto solo di come è andata una settimana (`domain/weekResult.ts`) per Squadra, Settimana, Feedback, Percorso, Storico e «come sta» — i numeri erano diversi secondo la pagina — docs: architettura, decisioni/0093.
- Prove nuove: `path.spec.ts`, `seasonState.ts`, regole di settimana, messaggio, percorso e storico — docs: sviluppo-deploy.

## [1.38.0] — 2026-12-31

La Settimana, la seduta e un riepilogo prima di ogni invio, nella nuova interfaccia (interruttore spento all'inizio).

### Aggiunto
- Nella nuova interfaccia il Piano apre la Settimana: ogni seduta è un disegno, con una sola parola su come sta — si capisce a colpo d'occhio che cosa è fatto e che cosa manca — docs: design-ui, architettura, decisioni/0092.
- Un pulsante solo approva e invia bozze, modifiche e sedute tolte, dopo un riepilogo con prima e dopo — servivano tre passaggi, e non si leggeva che cosa cambiava per l'atleta — docs: design-ui, decisioni/0092.
- Giorno e durata (− e +, 5 minuti alla volta) si cambiano accanto alla settimana e si salvano da soli — per spostare o accorciare serviva l'editor completo — docs: design-ui, decisioni/0092.
- Modifica della seduta a blocchi: si tocca un blocco del disegno e si cambia quello, con salvataggio automatico e «Annulla» — meno campi e niente lavoro perso — docs: design-ui, decisioni/0092.
- «Torna a quella che ha l'atleta», «Va bene così» per una seduta da verificare, e «Riduci la settimana» anche dal Piano, nella nuova interfaccia — si facevano solo rifacendo la modifica o da un'altra pagina — docs: design-ui.

### Corretto
- Una seduta cambiata e riportata com'era non risulta più da aggiornare — l'atleta l'aveva già così — docs: decisioni/0092, modello-dati.
- «Oggi» cambia anche a pagina aperta dopo mezzanotte, nel Piano e nella Panoramica — restava al giorno prima — docs: nessuno.
- Chiudere la scheda del browser con una seduta in modifica chiede conferma — la modifica si perdeva — docs: nessuno.
- Una cronologia non letta lo dice — sembrava senza eventi — docs: nessuno.
- Una seduta già svolta e da verificare non è più fra le «Bloccate» prima dell'invio — non c'era nulla da correggere — docs: integrazioni.
- Una settimana senza sedute dice il piano che la copre — diceva «Nessun piano in questa settimana» — docs: nessuno.
- «Segna come non svolta» avvisa se, senza la chiave, l'attività creata da PCoach resta su Intervals.icu — non si sapeva — docs: nessuno.
- Dopo «Elimina bozza» l'indirizzo non resta sulla seduta eliminata, e la conferma non dice più che non è mai stata approvata — poteva non essere vero — docs: nessuno.
- «La domenica non è un giorno disponibile» al posto di «Il domenica» — testo sbagliato — docs: nessuno.
- «Ripianifica» toglie il motivo «da verificare» sui minuti del giorno quando non vale più, anche se era scritto con minuti di prima — restava e fermava l'invio — docs: nessuno.
- «Sincronizza settimana» si attiva solo con la chiave salvata — con una chiave scritta e non salvata l'invio non partiva — docs: nessuno.

### Interno
- Prove `week.spec.ts` e delle regole nuove (`sendReview`, `sessionMinutes`, `sessionShape`, `weekRow`, `blockEdit`); il finto server tiene la cronologia dei contenuti — docs: sviluppo-deploy.

## [1.37.0] — 2026-12-31

La base della nuova interfaccia e la pagina «Squadra», dietro un interruttore spento.

### Aggiunto
- Impostazioni › «Nuova interfaccia», spenta all'inizio e solo per il dispositivo in uso: aspetto, navigazione e pagina iniziale nuovi, e dentro le pagine di prima — il coach la prova quando vuole, e l'app di tutti i giorni non cambia — docs: design-ui, architettura, decisioni/0091.
- «Squadra», la pagina iniziale della nuova interfaccia: per ogni atleta la settimana conclusa, la forma, la gara e una sola etichetta su che cosa fare, le altre dietro «+2» — si capisce a colpo d'occhio chi aspetta il coach — docs: design-ui, decisioni/0091.
- Nella nuova interfaccia un solo pulsante principale porta alla prossima cosa da fare, un atleta dopo l'altro, senza eseguire nulla — meno passaggi il lunedì — docs: design-ui, decisioni/0091.

### Corretto
- Una bozza con il giorno passato non resta più in «Da fare» — non c'era modo di toglierla se non eliminandola — docs: decisioni/0091.
- «Manca la CSS» apre le soglie del nuoto — apriva quelle della corsa — docs: nessuno.
- Se è diverso solo lo Sweet Spot, «Da fare» lo dice — parlava di zone diverse — docs: nessuno.
- Dopo una correzione di soglie o zone «Da fare» si aggiorna subito — restava com'era fino a 30 minuti — docs: limiti-roadmap.
- Il link a un feedback appena preparato lo apre anche se la scheda era già aperta — non succedeva nulla — docs: nessuno.
- «Esci» toglie i dati dalla memoria e ferma la rilettura periodica — restavano nella pagina di accesso — docs: sicurezza, decisioni/0091.
- Con la sessione scaduta, le modifiche non salvate nelle Impostazioni restano dopo il nuovo accesso — si perdevano — docs: decisioni/0091.
- L'accesso senza un database configurato dice il motivo — il pulsante sembrava non funzionare — docs: nessuno.

### Interno
- Caratteri `@fontsource-variable/sofia-sans` e `sofia-sans-semi-condensed` 6.0.1 (licenza OFL), serviti dall'app — nessuna richiesta ad altri siti — docs: design-ui.
- Prove di Squadra e cornice (`squad.spec.ts`, `squad.test.ts`); accessibilità e larghezze ripetute con la nuova interfaccia — docs: sviluppo-deploy.

## [1.36.0] — 2026-12-31

Il primo passo della riprogettazione: conta ciò che l'atleta aveva davvero sul calendario.

### Modificato
- Alla conferma di «Sincronizza settimana» PCoach rilegge il calendario, e se è cambiato qualcosa si ferma e lo dice — fra anteprima e invio la seduta poteva cambiare senza che il coach lo vedesse — docs: integrazioni, design-ui, decisioni/0090.
- Una seduta già svolta, o con il giorno passato, ma ancora sul calendario in un giorno che deve venire si propone da togliere — l'atleta poteva rifarla — docs: integrazioni, sicurezza, decisioni/0090.

### Corretto
- Una seduta approvata e mai arrivata all'atleta non conta più come non svolta: è «Mai inviata», detta a parte, in Piano, Panoramica, feedback e nelle richieste a Claude — abbassava l'aderenza senza colpa dell'atleta — docs: modello-dati, design-ui, integrazioni, decisioni/0090.
- Una seduta modificata e non rimandata si giudica sulla versione che l'atleta aveva — si confrontava con una seduta che non aveva visto — docs: integrazioni, decisioni/0090.
- Una seduta con il giorno passato non si invia più — l'atleta non poteva farci nulla, e risultava saltata — docs: integrazioni, decisioni/0090.
- Se arriva l'attività giusta dopo quella sbagliata, l'abbinamento si corregge da solo; le scelte del coach non si toccano — un avvio per sbaglio lasciava la seduta «svolta in parte» — docs: integrazioni, limiti-roadmap, decisioni/0090.
- Un solo invio alla volta per atleta — due finestre insieme potevano creare la stessa seduta due volte — docs: backend, integrazioni, limiti-roadmap, decisioni/0090.

### Sicurezza
- «Esporta JSON» non contiene più la chiave Intervals.icu dell'atleta — con la chiave si può modificare il suo calendario — docs: sicurezza, decisioni/0090.

### Interno
- Migrazione `0027`, da eseguire prima di pubblicare `intervals-sync` — blocco dell'invio (`send_locks`) ed evento `activities_corrected` — docs: backend, modello-dati, architettura.
- `ANALYSIS_VERSION` 1.9.0 — cambia quali sedute conta il feedback — docs: nessuno.

## [1.35.1] — 2026-12-31

I sei difetti gravi trovati dal censimento delle funzioni del 31 dicembre.

### Corretto
- Dopo «Salva» non compare più «Questa scheda è stata modificata altrove» se nessuno l'ha toccata — la stessa ora scritta in due forme sembrava una modifica — docs: decisioni/0089.
- «Rigenera» non riuscito lascia il messaggio di prima, con le correzioni del coach e il motivo — il messaggio approvato spariva — docs: backend, design-ui, decisioni/0089.
- Quando Claude non risponde si legge «Claude non ha risposto: riprova fra qualche minuto» — compariva «Claude: API non raggiungibile» — docs: nessuno.
- Svuotando la durata di uno step l'unità resta quella scelta — 45 secondi diventavano 45 minuti — docs: nessuno.
- Una seduta annullata, tolta da Intervals.icu, ripristinata e riapprovata torna fra quelle da sincronizzare — sembrava a posto, ma l'atleta non la riceveva — docs: integrazioni, decisioni/0089.
- Se Intervals.icu non risponde, la seduta (o l'attività segnata a mano) non viene creata due volte — il nuovo tentativo partiva senza controllare — docs: integrazioni, backend, limiti-roadmap, decisioni/0089.
- Aggiornando una seduta resta l'ora scelta dall'atleta, e se l'atleta l'ha cambiata dopo l'anteprima l'invio si ferma e si rilegge la settimana — ogni aggiornamento la riportava a mezzanotte — docs: integrazioni, decisioni/0089.
- Una lettura che si interrompe durante la preparazione del feedback conta come tentativo — bloccava anche gli atleti dopo — docs: backend.

### Interno
- Migrazione `0026`, da eseguire prima di pubblicare `weekly-feedback` — `restore_weekly_review` rimette la versione precedente del feedback — docs: backend, architettura.
- Invio a Intervals.icu in due moduli puri, `icuClient.ts` e `sendOnce.ts`, provati con un calendario finto che perde le risposte — prima quella parte non aveva test — docs: backend, sviluppo-deploy.

## [1.35.0] — 2026-12-30

Le correzioni dell'analisi UI/UX del 30 dicembre: l'app dice com'è davvero e non perde il lavoro del coach.

### Modificato
- «Svolte» conta allo stesso modo ovunque: svolte per intero, con a parte «2 in parte, 1 senza attività» e «oggi: 1 in programma» — la stessa settimana era 9 di 10 nel Piano e 7 su 10 nel Feedback — docs: design-ui, decisioni/0088.
- «Ripianifica» parte da oggi se aperto da «La settimana che inizia», e dalla prima settimana che cambia se aperto da «Gare cambiate», con il motivo in cima — la settimana da cambiare restava fuori — docs: design-ui, decisioni/0088.

### Corretto
- «Rigenera» su un feedback approvato chiede conferma — sostituiva il messaggio del coach, che poi non si vedeva più — docs: design-ui, decisioni/0088.
- Il feedback avvisa se una seduta senza attività ora risulta svolta — un'attività arrivata dopo la valutazione lasciava scritto «Nessuna attività registrata» — docs: design-ui, decisioni/0088.
- Dopo «Approva» e «Rigenera» la pagina resta dov'è, la rotella è sul pulsante premuto e mentre Claude riscrive il campo non si modifica — il messaggio usciva dallo schermo e il testo scritto intanto si perdeva — docs: design-ui, decisioni/0088.
- «Ripianifica», «Prosegui» e «Genera» chiedono conferma prima di chiudersi se ci sono minuti, nota o sedute scelte; cambiando la data le spunte restano — bastava un clic fuori per perdere tutto — docs: design-ui, decisioni/0088.
- Piano: con sedute in bozza non dice più «allineata con Intervals.icu» — l'atleta poteva restare senza sedute — docs: design-ui, decisioni/0088.
- Durante l'attesa di Claude il testo dice di tenere aperta la pagina, e il browser chiede conferma prima di chiuderla — prometteva di ritrovare la proposta, ma ricaricando si perdeva — docs: limiti-roadmap, decisioni/0088.
- Una lettura non riuscita lo dice e offre «Riprova» — sembrava che non ci fossero feedback o atleti — docs: design-ui, decisioni/0088.
- Cambiando atleta mentre Claude rigenera un feedback, la frase della settimana ridotta non finisce più nel messaggio dell'altro atleta — poteva essere salvata nella bozza sbagliata — docs: nessuno.
- «Da fare» si aggiorna tornando sulla finestra — lasciata aperta mostrava l'elenco vecchio — docs: decisioni/0088.
- Errori di Claude in italiano, con che cosa fare; nella barra laterale un TSB fermo ha la data — si leggeva «Overloaded», e un valore vecchio sembrava di oggi — docs: design-ui, decisioni/0088.

### Interno
- Solo app: nessuna migrazione; le Edge Function si ripubblicano per allineare la versione — docs: nessuno.

## [1.34.1] — 2026-12-30

### Corretto
- La spiegazione dell'RPE per l'atleta dice di votare sull'orologio prima di salvare, e come correggere — un voto messo dopo in Garmin Connect non arriva a Intervals.icu, quindi nemmeno a PCoach — docs: integrazioni, limiti-roadmap, decisioni/0087.

### Interno
- `weekly-feedback` e `intervals-sync` si ripubblicano solo per allineare la versione; nessuna migrazione — docs: nessuno.

## [1.34.0] — 2026-12-30

### Aggiunto
- «Copia la spiegazione per l'atleta» nel dialogo dell'RPE: un messaggio pronto su come votare lo sforzo su Garmin — gli atleti non capivano la scala, 18 sedute di qualità su 28 avevano RPE 4 o meno — docs: design-ui, architettura, limiti-roadmap, decisioni/0087.

### Modificato
- RPE con le parole di Garmin e, sotto, che cosa si sente a ogni livello — coach e atleta leggevano parole diverse per lo stesso numero — docs: design-ui, decisioni/0087.

### Corretto
- Un RPE 0 da Intervals.icu vale come mancante, nel Piano e nel feedback — su Garmin il cursore parte da 0, e una facile mai votata sarebbe risultata «Facile come previsto» — docs: integrazioni, decisioni/0087.
- Il dialogo dell'RPE non cambia altezza quando si sceglie il primo valore — docs: design-ui.

### Interno
- Vanno pubblicate anche `weekly-feedback` e `intervals-sync`; nessuna migrazione — docs: decisioni/0087.

## [1.33.0] — 2026-12-30

### Aggiunto
- «Aggiungi RPE» per una seduta abbinata a un'attività senza fatica percepita, nel pannello della seduta e nel feedback accanto a «RPE mancante»: il valore va sull'attività in Intervals.icu, e quello già messo dall'atleta resta — dal 27 novembre mancava in 37 sedute su 109, e una facile senza RPE non si giudica — docs: integrazioni, backend, design-ui, limiti-roadmap, decisioni/0086.

### Corretto
- «Segna come non svolta» toglie davvero da Intervals.icu l'attività creata da PCoach — l'indirizzo usato non esisteva e il suo «non trovata» sembrava una rimozione già fatta — docs: integrazioni, decisioni/0086.

### Interno
- Va pubblicata anche `intervals-sync`; nessuna migrazione — docs: decisioni/0086.

## [1.32.0] — 2026-12-30

### Aggiunto
- Guida «Come si fa un piano»: sette passi, dal Profilo al feedback del lunedì, che dicono che cosa fare — le icone Info spiegavano i singoli punti, non il giro intero — docs: design-ui, architettura, decisioni/0085.

### Modificato
- Il menu «Piano» c'è sempre, anche senza sedute attive: contiene «Genera il piano» e la guida — la guida si trova in un posto solo — docs: design-ui, decisioni/0085.

### Corretto
- Anteprima del piano: la frase su «Applica senza inviare» dice che le sedute nuove restano in bozza e vanno approvate prima di sincronizzare — mancava un passaggio — docs: decisioni/0085.
- Chiudendo un dialogo aperto da un menu, il focus torna al pulsante del menu — tornava a una voce nascosta, quindi si perdeva — docs: decisioni/0085.
- Le guide più alte dello schermo si scorrono anche da tastiera — docs: design-ui.

## [1.31.1] — 2026-12-30

### Corretto
- Feedback: le ripetute in bici con la potenza e di corsa si giudicano dalla media di ognuna, letta dal file dell'attività senza usare i giri: «2 ripetute su 2 in zona, media 272 W» — contando i secondi in zona, una seduta fatta bene con la potenza che oscilla risultava non riuscita — docs: integrazioni, backend, limiti-roadmap, decisioni/0084.
- Feedback: pochi minuti in zona in bici, senza ripetute misurate, non danno più un giudizio, nemmeno nelle settimane già preparate — docs: integrazioni, decisioni/0084.

### Interno
- Va pubblicata anche `weekly-feedback`; nessuna migrazione — docs: decisioni/0084.

## [1.31.0] — 2026-12-30

Il feedback dice se ogni seduta ha fatto il suo lavoro e aiuta a decidere la settimana dopo.

### Aggiunto
- Feedback: ogni seduta svolta è giudicata dal suo scopo, la facile dall'RPE e la qualità dai minuti in zona; lo riceve anche Claude — una seduta della durata giusta sembrava riuscita anche con metà del lavoro — docs: integrazioni, design-ui, decisioni/0083.
- «Riduci la settimana» nel feedback più recente: −25% da oggi a domenica, con la qualità resa facile o, a scelta, tenuta; prima e dopo, invio a Intervals.icu e frase per l'atleta — per alleggerire una settimana si cambiavano le sedute una per una — docs: integrazioni, modello-dati, design-ui, decisioni/0083.
- Impostazioni › «Classificazione delle sedute»: limiti della qualità riuscita e RPE massimo di una seduta facile — sono scelte del coach — docs: design-ui, decisioni/0083.

### Modificato
- Pagina del feedback in tre blocchi: le sedute, sempre in vista, con il titolo calcolato da PCoach; la settimana che inizia; il messaggio. Andamento e settimane precedenti stanno sotto, chiusi — per decidere si scorreva fra dati e testo — docs: design-ui, decisioni/0083.
- Nel feedback una seduta facile con allunghi non è più «chiave», e un tratto continuo in Z3 lo è — la stessa regola di «Ripianifica» — docs: integrazioni, decisioni/0083.

### Interno
- Va pubblicata anche `weekly-feedback`; nessuna migrazione — docs: decisioni/0083.

## [1.30.0] — 2026-12-30

Dall'anteprima il piano arriva all'atleta con un solo pulsante.

### Aggiunto
- «Applica e invia» nell'anteprima di ogni generazione e di «Ripianifica»: applica, approva le sedute senza nulla da verificare e manda a Intervals.icu tutte le settimane del periodo, con l'avanzamento e «Riprova» su ciò che manca — servivano tre passaggi, l'ultimo ripetuto per ogni settimana — docs: integrazioni, architettura, design-ui, limiti-roadmap, decisioni/0082.
- «Da fare»: «Sedute approvate non inviate» nei prossimi 14 giorni, con il link a ogni settimana — un invio dimenticato o interrotto non si notava — docs: design-ui, decisioni/0082.

### Modificato
- Una seduta sostituita si toglie da Intervals.icu solo quando la sua sostituta è arrivata; in «Sincronizza settimana» le rimozioni partono per ultime, e quelle senza sostituta sul calendario o cambiate a mano su Intervals.icu non sono preselezionate — se la nuova si bloccava l'atleta restava senza seduta — docs: integrazioni, decisioni/0082.
- Un evento risulta «modificato su Intervals.icu» solo se sono cambiati nome, testo, giorno o sport — dopo ogni cambio di soglia Intervals.icu ricalcola gli eventi, e tutti sembravano modificati a mano — docs: integrazioni, backend, modello-dati, decisioni/0082.
- «Applica la nuova programmazione», «Applica i minuti» e «Applica la qualità» si chiamano «Applica senza inviare» — un nome solo accanto ad «Applica e invia» — docs: design-ui.

### Interno
- Migrazione `0025` (colonna `workout_sync.remote_hash`), da applicare prima delle funzioni; va pubblicata anche `intervals-sync` — docs: modello-dati, backend.

## [1.29.0] — 2026-12-30

La qualità segue la metodologia e l'obiettivo dell'atleta, e «Ripianifica» può cambiare solo i minuti o solo la qualità.

### Aggiunto
- «Ripianifica» › «Che cosa rifare»: «Solo i minuti» porta le sedute già in piano ai minuti nuovi senza Claude; «Solo la qualità» fa riscrivere a Claude le sole sedute oltre la Z2, con gli stessi giorni e minuti, e il coach sceglie quali applicare. Restano le stesse sedute, con la loro cronologia — per cambiare una cosa sola si rifaceva tutto il periodo — docs: integrazioni, backend, architettura, modello-dati, design-ui, decisioni/0081.
- Anteprima: avviso se nelle settimane di carico l'intensità si allontana dalla metodologia dell'atleta — una proposta «piramidale» poteva avere quasi zero intensità alta senza che si notasse — docs: integrazioni, decisioni/0080.
- Anteprima: minuti da Z4 in su di ogni settimana, prima e dopo, con tutte le discipline insieme — una settimana troppo carica fra bici e corsa non si vedeva — docs: design-ui, decisioni/0080.
- Dialogo del piano: icone Info su minuti, scelta e anteprima, e «Da dove vengono questi minuti» con il conto della prima riga e il motivo di ogni settimana — richiesta del coach — docs: design-ui.
- Impostazioni › «Minuti e carico»: riscaldamento minimo della qualità, 15' di corsa e 30' di bici — una proposta ne aveva 8 prima di allunghi e ripetute — docs: design-ui, integrazioni, decisioni/0080.

### Modificato
- Generazione delle sedute (prompt 3.0.0): Claude riceve la metodologia spiegata, la gara con il passo dell'obiettivo, la sua zona e il confronto con la soglia di oggi, e le ultime sedute di qualità da cui progredire; ogni qualità serve all'obiettivo della scheda; nella prima settimana di carico dopo settimane leggere o saltate sale una cosa sola; corsi e lezioni restano — le proposte erano quasi solo soglia e ripetevano sedute già svolte — docs: integrazioni, decisioni/0080.
- Preferenze predefinite per il piano: niente palestra gambe prima di qualità o lungo, e una qualità specifica in ogni carico nelle ultime 8 settimane prima di una gara A — richiesta del coach — docs: decisioni/0080.

### Corretto
- Una risposta di Claude senza le virgole fra una seduta e l'altra si legge lo stesso, e le istruzioni ora le chiedono — un piano intero e valido andava perso con «non è un JSON valido» — docs: integrazioni.

### Interno
- Generazione con effort `medium` e 19 000 token di uscita invece di 22 000: con `high` una richiesta aveva superato i 150 secondi di una Edge Function — docs: integrazioni, backend, decisioni/0079.
- Migrazione `0024` (funzione `update_workouts`), da applicare prima dell'app; va pubblicata anche `claude-proxy` — docs: backend, architettura.

## [1.28.0] — 2026-12-29

Claude ragiona prima di scrivere il piano.

### Modificato
- Generazione delle sedute: ragionamento esteso attivo, con 22 000 token in tutto per qualsiasi numero di settimane. Modello e istruzioni non cambiano, il feedback settimanale resta com'è — le proposte rispettavano minuti e sedute ma avevano quasi solo soglia, senza ritmo gara — docs: integrazioni, backend, decisioni/0079.

### Interno
- Vanno pubblicate `claude-proxy` e l'app; un test controlla che i token concessi stiano nei 150 secondi di una Edge Function — docs: sviluppo-deploy.

## [1.27.1] — 2026-12-29

Allunghi in bici riconosciuti come tali quando PCoach adatta i minuti.

### Corretto
- Una seduta di bici con sforzi fino a 30" oltre la Z2 è facile, come una corsa con gli allunghi: i minuti si tolgono e si aggiungono lì, e in una settimana senza qualità non dà un avviso — su una proposta vera PCoach aveva accorciato il riscaldamento della soglia invece del giro facile — docs: integrazioni.

## [1.27.0] — 2026-12-29

I minuti di ogni settimana li decide il coach prima di generare, e PCoach li fa rispettare.

### Aggiunto
- Dialogo di generazione: tabella dei minuti. Il coach decide una settimana di carico, le sedute e il giorno del lungo; PCoach propone il livello, calcola le altre settimane e le ore compaiono nel disegno. Casella «Rientro prudente» (prompt 2.11.0) — i minuti li decideva Claude e si correggevano dopo, seduta per seduta — docs: integrazioni, design-ui, modello-dati, architettura, decisioni/0077.
- PCoach porta le sedute di Claude ai minuti decisi senza toccare la qualità, mostra prima e dopo e dice dove non ci riesce; i minuti si cambiano anche nell'anteprima, senza generare di nuovo — anche scritti nelle indicazioni non erano rispettati — docs: integrazioni, design-ui, decisioni/0077.
- Avvisi prima di generare: minuti impossibili con le sedute scelte, lungo di corsa oltre il 110% del più lungo dei 30 giorni prima, troppe settimane leggere attorno a una gara A — docs: integrazioni, decisioni/0077.
- Impostazioni › «Minuti e carico»: tapering, settimana di gara A, settimana ridotta, crescita nel rientro e riscaldamento massimo, per tutti gli atleti — richiesta del coach — docs: design-ui, backend, decisioni/0078.

### Modificato
- Feedback: due settimane con i minuti decisi si confrontano con quei minuti — un tapering risultava «sotto» il previsto — docs: integrazioni, decisioni/0077.
- Data, settimane e ciclo stanno dietro una riga, «Cambia periodo o ciclo» — di solito vanno bene quelli proposti — docs: design-ui.
- Preferenze predefinite per il piano: tolta la frase sulla ripartenza del ciclo, che ora sta nella tabella — docs: nessuno.

### Interno
- Migrazione `0023` (colonne `plan_generations.targets` e `app_settings.load_rules`), da applicare prima dell'app; `weekly-feedback` va pubblicata, versione dell'analisi 1.6.0 — docs: backend, architettura.

## [1.26.0] — 2026-12-29

Storico di allenamento calcolato, tapering per gare A, B e C, avvisi sul piano in «Da fare».

### Aggiunto
- A Claude va lo storico delle ultime 8 settimane, per disciplina con minuti, km, seduta più lunga e sedute svolte (prompt 2.10.0) — volume e picco scritti a mano erano lontani dallo svolto — docs: integrazioni, modello-dati, architettura, decisioni/0074.
- «Da fare»: «Piano da fare» quando il piano finisce entro 7 giorni, è finito o manca, e «Gare cambiate» quando una gara non corrisponde più alle settimane del piano — ci si doveva ricordare; i link aprono il dialogo e non generano nulla — docs: design-ui, modello-dati, decisioni/0076.
- Cambiando giorni o durate massime nella scheda, le sedute da svolgere che non ci stanno più diventano «Da verificare» — restavano in piano senza segnali — docs: integrazioni, decisioni/0076.
- Dialogo di generazione: avviso per una soglia di oltre 120 giorni con ripetute recenti o in programma — zone, passi e watt partono da lì — docs: design-ui, decisioni/0076.

### Modificato
- Tapering predefinito: 1 settimana per una gara A (era 2), nessuna per una B (era 1); una gara C non ferma più il ciclo — fino a 20 giorni di calo per una A, e una settimana di carico persa per una gara fatta come allenamento — docs: integrazioni, modello-dati, decisioni/0075.
- La sezione «Stato di allenamento» del Profilo si chiama «Fattori di vita» — non contiene altro — docs: design-ui.
- CTL e ATL inviati a Claude con un decimale — partivano con cinque o sei — docs: integrazioni.

### Rimosso
- Volume attuale, picco degli ultimi 12 mesi e calo degli allenamenti dalla scheda e dal messaggio a Claude — li sostituisce lo storico; i valori salvati restano nei dati — docs: modello-dati, decisioni/0074.

## [1.25.0] — 2026-12-29

Dati puliti a Claude, «Ripianifica» che tocca solo il periodo scelto e nessuno scorrimento orizzontale.

### Modificato
- «Ripianifica» propone dal lunedì prossimo alla fine del piano, al massimo 4 settimane, e «Prosegui il piano» se dopo domenica non ce ne sono altre; un periodo finisce sempre di domenica — partiva da domani per due settimane e poteva finire a metà settimana — docs: integrazioni, design-ui, architettura, decisioni/0073.
- A Claude vanno solo dati veri e utili (prompt 2.9.0): il calo degli allenamenti solo se in corso, un valore di carico a settimana, le sedute degli ultimi 28 giorni separate da quelle in programma, «piramidale» spiegato; niente altezza, VO2max, periodizzazione e percentuali vuote — 15 piani su 20 erano stati chiesti con un calo mai avvenuto — docs: integrazioni, modello-dati, decisioni/0072.
- Scheda: «Origine della soglia» anche per la bici, con «Stima dell'orologio» e «Stima del coach»; «Attività prevista» al posto di «Attività abituale» — un valore stimato non vale quanto un test — docs: design-ui, modello-dati, decisioni/0072.
- Le cinque tab della scheda sono sempre tutte visibili: sul telefono si stringono e, se serve, vanno su due righe — la barra scorreva di lato e nascondeva «Anomalie» — docs: design-ui, decisioni/0071.

### Corretto
- «Ripianifica» non toglie più le sedute dopo il periodo: restano con le loro settimane e la fine del piano — due settimane ripianificate cancellavano anche tutte le successive — docs: integrazioni, backend, decisioni/0073.
- La fase di una settimana presente in più piani viene dall'ultimo creato, nella generazione e nel feedback — dopo «Prosegui», ripianificare trasformava uno scarico in «carico 1», e il feedback leggeva il piano più vecchio — docs: integrazioni, modello-dati, decisioni/0073.
- Riprendendo una proposta, le sedute bloccate, aggiunte o spostate dopo la richiesta restano e sono elencate — venivano sostituite — docs: integrazioni, design-ui, decisioni/0073.
- Nessuno scorrimento orizzontale a nessuna larghezza da 280px: a 768px (tablet) sporgevano il riepilogo della settimana e l'intestazione dei feedback, sotto i 340px scorreva il tempo per zona della seduta — docs: design-ui, decisioni/0071.

### Rimosso
- Altezza e VO2max stimato dalla scheda — non servono a un piano; i valori salvati restano nei dati — docs: modello-dati, decisioni/0072.

### Interno
- `weekly-feedback` legge anche `created_at` dei piani e va pubblicata prima dell'app; versione dell'analisi del feedback 1.5.0 — docs: nessuno.
- Un test e2e controlla ogni schermata a dieci larghezze (`widths.spec.ts`); l'elenco delle schermate è condiviso con il controllo di accessibilità — docs: sviluppo-deploy.

## [1.24.0] — 2026-12-29

Ultime settimane e fasi del ciclo in un solo disegno, prima di generare il piano.

### Modificato
- Dialogo di generazione: ore delle ultime settimane e fasi delle nuove in un solo riquadro disegnato, barre piene per lo svolto e gradini per il ciclo, al posto di due elenchi di testo; «Prosegui il ciclo» e «Riparti da carico 1» stanno accanto a data e settimane — gli elenchi occupavano metà del dialogo e il confronto fra settimane andava letto riga per riga — docs: design-ui, architettura, decisioni/0070.

### Corretto
- Sui dispositivi touch i selettori del dialogo di generazione sono alti 44px come il campo della data — erano più bassi e non allineati — docs: nessuno.

## [1.23.0] — 2026-12-28

La scelta delle attività entra nella cronologia della seduta, e la matita sostituisce i link di correzione.

### Modificato
- La matita sostituisce i link «Correggi» (rilevazioni delle soglie) e «Cambia attività» / «Scegli attività» (Esecuzione della seduta), sempre a destra del titolo — un solo segno per correggere ciò che si legge, al posto di testo sottolineato in mezzo alle frasi — docs: design-ui.
- Cronologia della seduta: la scelta delle attività ha un evento suo, con attività e minuti prima e dopo; «Svolta su Intervals.icu» e «Segnata come svolta a mano» al posto di «intervals» e «manual» — una scelta del coach sembrava un abbinamento automatico, o non compariva — docs: design-ui, backend, modello-dati, decisioni/0069.

### Corretto
- La cronologia si aggiorna anche a pannello aperto — dopo un salvataggio mostrava ancora gli eventi letti all'apertura — docs: design-ui.

### Interno
- Migrazione `0022` (trigger `workouts_audit` e funzione `private.workout_execution`), da applicare prima dell'app — docs: backend, architettura.

## [1.22.0] — 2026-12-28

Fasi visibili prima di generare, con il ciclo che può ripartire, e soglie superate in sola lettura.

### Aggiunto
- Dialogo di generazione: la fase di ogni settimana si vede prima di generare e si può scegliere «Riparti da carico 1»; sotto, i minuti svolti nelle ultime quattro settimane, attività fuori piano comprese — il ciclo prosegue per calendario anche se le settimane non sono state svolte, e un'indicazione scritta a Claude non poteva cambiarlo — docs: integrazioni, design-ui, modello-dati, decisioni/0067.

### Modificato
- Claude riceve il riepilogo di quattro settimane invece di due, con i minuti delle attività extra e il totale svolto, e parte da quello per il volume (prompt 2.8.0); un nuovo ciclo riparte dal precedente solo se è stato svolto — le attività fuori piano arrivavano solo come conteggio — docs: integrazioni.
- Profilo › Soglie e zone: la rilevazione più recente è in cima con il badge «Attuale», le precedenti sono in sola lettura con «Correggi» — da loro vengono watt e passi delle sedute passate, e una modifica per sbaglio li cambiava — docs: design-ui, modello-dati, decisioni/0068.

### Interno
- Migrazione `0021` (colonna `plan_generations.cycle_restart`), da applicare prima dell'app — docs: backend, architettura.

## [1.21.0] — 2026-12-28

Il coach sceglie quali attività di Intervals.icu compongono una seduta.

### Aggiunto
- «Cambia attività» nel pannello della seduta: il coach sceglie quali attività di Intervals.icu compongono la seduta, anche più di una, oppure nessuna — un avvio per sbaglio di 4 minuti aveva chiuso un'uscita di quasi 3 ore e dall'app non si poteva correggere; riscaldamento e defaticamento registrati a parte restavano fuori dalla seduta — docs: integrazioni, modello-dati, backend, design-ui, limiti-roadmap, decisioni/0066.

### Interno
- Migrazione `0020` (colonna `workouts.activity_choice`), da applicare prima di `intervals-sync`, `weekly-feedback` e app; versione dell'analisi del feedback 1.4.0 — docs: backend.

## [1.20.1] — 2026-12-28

Icone Info a destra in ogni sezione, incolonnate.

### Modificato
- Icone Info di nuovo a destra, in ogni sezione e anche nel Feedback, centrate sul titolo e a filo del bordo — richiesta del coach: accanto a titoli di lunghezza diversa non erano incolonnate — docs: design-ui, decisioni/0065.

## [1.20.0] — 2026-12-28

Info: testi brevi a punti, corretti dove non erano più esatti, e icone accanto al titolo ovunque.

### Modificato
- Guide delle icone Info riscritte: una frase che dice cos'è il dato, poi punti brevi su cosa cambia; voci separate da filetti, pannello più stretto con «Guida: …» nel titolo — erano paragrafi lunghi e grigi, difficili da scorrere — docs: design-ui, decisioni/0064.
- Icone Info subito accanto al titolo e centrate anche nel Profilo e nelle Impostazioni, come nel Feedback — stavano al bordo destro, lontane da ciò che spiegano — docs: design-ui, decisioni/0064.
- Guida del feedback: aggiunte le voci «Aderenza» e «Sedute chiave» — la tab mostra questi termini senza spiegarli — docs: design-ui.

### Corretto
- Icone Info fuori asse rispetto al titolo, fino a 6px su PC e 10px sul telefono («Identità», «Feedback settimanale») — docs: nessuno.
- Testi delle guide non più esatti: il carico si aggiorna anche ogni 30 minuti; la risposta di Claude si incolla nel dialogo di generazione, non nelle Impostazioni; i modelli di zone danno anche i watt; il feedback mostra la distribuzione dell'intensità — docs: nessuno.

### Interno
- Test sulle lunghezze dei testi d'aiuto e su ciò che dicono di Claude; test e2e sulla posizione delle icone Info — docs: design-ui.

## [1.19.0] — 2026-12-28

Sweet Spot (SS) come target della bici in potenza: nel selettore della zona, nella generazione e su Intervals.icu.

### Aggiunto
- Sweet Spot (SS) come target degli step della bici in potenza: «SS» nel selettore della zona con i watt accanto, limiti in Impostazioni › Modelli di zone (predefiniti 84-97% dell'FTP), usato da Claude nella generazione e inviato a Intervals.icu come `SS` — le sedute generate dicevano «Sweet Spot» ma i loro step erano Z3 o Z3-Z4, cioè 75-105% dell'FTP — docs: modello-dati, integrazioni, design-ui, limiti-roadmap, decisioni/0063.
- Anomalia «SS della bici diversa da Intervals.icu», con «Aggiorna la SS su Intervals.icu»: ferma solo l'invio delle sedute con la SS, e compare anche in «Da fare» — su Intervals.icu lo step vale la fascia impostata sull'account dell'atleta — docs: backend, integrazioni, design-ui, modello-dati.

### Modificato
- «Porta Intervals.icu a N zone» per la potenza della bici scrive anche la SS — zone e SS dipendono dallo stesso FTP e PCoach prima la ignorava — docs: backend, integrazioni.

### Interno
- Prompt del piano 2.7.0 (`sweet_spot_bici` e regola sulla SS); test unitari (`sweetSpot.test.ts`) ed e2e (`zones.spec.ts`) — docs: integrazioni.

## [1.18.0] — 2026-12-01

Profilo › Obiettivi: le gare sono in ordine di data e quelle passate sono in sola lettura.

### Modificato
- Profilo › Obiettivi: gli eventi target sono in ordine di data (all'apertura della scheda e al salvataggio, non mentre si scrive) e le gare passate sono in sola lettura, con un riepilogo al posto dei campi, senza rimozione — richiesta del coach: le gare in ordine si leggono meglio e quelle già corse sono storico, da non cambiare né perdere — docs: design-ui, modello-dati.

### Interno
- Test unitari dell'ordinamento delle gare e test e2e del Profilo (`e2e/profile.spec.ts`): ordine all'apertura senza modifiche, gara passata senza campi né rimozione, gara nuova con data passata modificabile fino al salvataggio — docs: nessuno.

## [1.17.0] — 2026-12-01

«Svolte» conta anche le sedute di oggi non ancora svolte: il totale dice le sedute previste fino a oggi.

### Modificato
- «Svolte» nel riepilogo della settimana e nello Storico, e «Svolte questa settimana» e «Tempo svolto» nella Panoramica, contano anche le sedute di oggi non ancora svolte: un atleta con tre sedute fino a oggi, di cui una svolta, ha «1 di 3», non «1 di 2» — richiesta del coach: il totale deve dire le sedute previste fino a oggi; prima quelle di oggi entravano solo una volta svolte — docs: design-ui.

### Interno
- Test unitari ed e2e: una seduta di oggi non svolta conta nel totale di «Svolte» — docs: nessuno.

## [1.16.0] — 2026-12-01

Tab Piano: le sedute annullate e sostituite si vedono solo nello Storico, e la barra «Intensità prevista» è arrotondata anche senza intensità alta.

### Modificato
- Nella vista Settimana della tab Piano compaiono solo le sedute attive (bozze e approvate): le annullate e le sostituite da una ripianificazione si trovano nello Storico (filtro «Annullate o sostituite»); se sono ancora su Intervals.icu restano contate in «da sincronizzare» e «Sincronizza settimana» le rimuove — richiesta del coach: nella settimana contano le sedute in programma, quelle chiuse servono solo da storico — docs: design-ui.

### Corretto
- La barra «Intensità prevista» del riepilogo della settimana (e quelle del Feedback) è arrotondata su entrambi i lati anche quando manca un dominio, per esempio senza intensità alta — i domini a zero restano nella pagina nascosti, e l'angolo arrotondato finiva su quello invisibile; ora gli angoli li arrotonda la barra — docs: nessuno.

### Interno
- Test e2e: la seduta annullata e quella sostituita da una ripianificazione non sono nella settimana, restano da sincronizzare e compaiono nello Storico con il loro stato — il comportamento era nuovo e senza test — docs: nessuno.

## [1.15.2] — 2026-12-01

Correzione per il telefono: un piano dal nome lungo non allarga più la tab Piano oltre lo schermo.

### Corretto
- Sul telefono la tab Piano di un atleta con un piano dal nome lungo («Preparazione SiRun 10K + Build Misano Run, Settimana 8 - Recovery Post-Gara») non è più larga dello schermo: il nome si taglia con i puntini — la riga del piano allargava il riepilogo della settimana al nome intero e con lui tutta la pagina, che scorreva in orizzontale e sembrava quella del PC, pannello della seduta compreso; la 1.15.1 aveva corretto un altro caso, non questo — docs: design-ui.

### Interno
- Test e2e: un piano dal nome lungo non allarga la pagina sul telefono — i test usavano solo nomi corti — docs: nessuno.

## [1.15.1] — 2026-12-01

Correzione per il telefono: con il testo ingrandito su Android le tab Piano e Feedback non si rimpiccioliscono più come la pagina del PC.

### Corretto
- Su Android con il testo ingrandito la tab Piano (e il Feedback) non si rimpicciolisce più come la pagina del PC: la riga della settimana manda «Oggi» a capo invece di sporgere, e sotto i 360px l'intestazione delle settimane del feedback mette lo stato su una riga sua — il testo ingrandito riduce la larghezza utile a ~280px, e una riga più larga dello schermo faceva rimpicciolire al browser tutta la pagina — docs: design-ui.

### Interno
- Test e2e: a 280px Piano e Feedback non scorrono in orizzontale — la vista telefono era provata solo a 320px e più — docs: nessuno.

## [1.15.0] — 2026-12-01

Revisione dell'interfaccia: dati più facili da leggere e viste che non si spostano. Barre delle zone in proporzione alla durata e grafico Carico e forma sugli ultimi 90 giorni fino a oggi, con le gare; tab Piano con barra ferma, esito e RPE nelle righe e riepilogo della settimana in colonne fisse; le cifre dell'atleta in cima alla Panoramica; pannello della seduta, dialoghi, feedback, profilo e impostazioni più asciutti; i colori dei dati separati da quelli delle azioni ([decisioni/0055](docs/decisioni/0055-barra-mini-proporzionale-e-carico-su-90-giorni.md)–[0062](docs/decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)).

### Aggiunto
- In cima alla Panoramica le cifre dell'atleta: «Forma (TSB)» con «oggi» o la data dei dati, «Svolte questa settimana» e «Tempo svolto» sul previsto, contati come «Svolte» nel Piano sulle sedute già dovute, e «Giorni alla gara» con il nome dell'evento; sul telefono in una griglia 2 × 2. Sotto il nome restano solo le discipline — per sapere com'era la forma e come andava la settimana bisognava leggere la legenda del grafico e aprire il Piano, e quanto mancava alla gara andava calcolato a mente ([decisioni/0057](docs/decisioni/0057-panoramica-con-le-cifre-dell-atleta.md), [0062](docs/decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)) — docs: design-ui.
- Il riepilogo della settimana nella tab Piano ha il piano su una riga e quattro cifre in colonne fisse, sempre presenti: «Sedute» con quante sono da sincronizzare, «Tempo», «Svolte 1 di 2», «Intensità prevista» con una barra dei domini bassa, media e alta e le percentuali; il badge «Scarico» non sposta nulla — era una riga di testo piatta, e per sapere se la settimana rispettava la distribuzione voluta bisognava aprire ogni seduta ([decisioni/0056](docs/decisioni/0056-tab-piano-ordinata.md), [0062](docs/decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)) — docs: design-ui.
- Le righe delle sedute passate dicono l'esito con i minuti («Svolta 42/49 min», «Svolta in parte 20/49 min», «Non registrata») e l'RPE in un chip («RPE 8»); lo storico dice «Svolte 3 di 4» accanto a ogni settimana. Nelle righe una seduta passata non dice più «Non su Intervals.icu», e una annullata o sostituita mostra «Annullata» o «Sostituita» e i badge che chiedono un'azione — per sapere com'era andata una seduta bisognava aprirla, e i badge di stato non più utili affollavano le righe ([decisioni/0056](docs/decisioni/0056-tab-piano-ordinata.md), [0062](docs/decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)) — docs: design-ui.
- Il grafico Carico e forma segna le gare del periodo con una linea sottile, con il nome nel tooltip, e oggi con una linea tratteggiata quando il log è fermo da giorni; le date finiscono oggi — il grafico non diceva dov'era oggi né quando c'era stata una gara, e un log fermo sembrava aggiornato ([decisioni/0055](docs/decisioni/0055-barra-mini-proporzionale-e-carico-su-90-giorni.md)) — docs: design-ui.

### Modificato
- Z1 e Z2 sono meno sature nei due temi (chiaro `#5A86E0` e `#4CC0E6`, scuro Z1 `#4A68C2`), validate come prima per i daltonici e il contrasto — il blu saturo della Z1 pesava quanto i lavori, e nelle barre i recuperi sembravano intensi ([decisioni/0061](docs/decisioni/0061-colori-dei-dati.md), aggiorna [0048](docs/decisioni/0048-colori-di-zona-validati.md)) — docs: design-ui.
- Le barre dell'aderenza, lo svolto e le attività extra nel volume del feedback e la barra d'esecuzione della seduta usano un inchiostro neutro (`--chart-done`) al posto del verde dell'accento, che resta alle azioni — lo stesso verde del pulsante «Approva» colorava anche i dati, e l'occhio confondeva le due cose ([decisioni/0061](docs/decisioni/0061-colori-dei-dati.md)) — docs: design-ui.
- Rifiniture: le icone della guida sono a 16px e grigie; il dettaglio dell'anomalia delle zone dice solo la differenza («5 zone in PCoach, 7 su Intervals.icu.»); «Salva» compare solo con modifiche anche nel Profilo e nelle Impostazioni — le icone pesavano quanto i titoli, il dettaglio ripeteva la conferma dell'azione e il pulsante disattivato era un blocco grigio sempre in vista ([decisioni/0060](docs/decisioni/0060-profilo-e-impostazioni-compatti.md), modifica il punto 4 di [0053](docs/decisioni/0053-viste-della-scheda-stabili.md)) — docs: design-ui.
- Impostazioni più leggibili: i modelli di zone si vedono una misura alla volta, scelta con un selettore a segmenti, con le fonti nella guida; la classificazione delle sedute ha etichette brevi («Svolta da») con l'unità come suffisso del campo e la spiegazione nella guida — la sezione dei modelli era lunghissima, con i triangoli nativi e la fonte sotto ogni modello, e le etichette andavano su tre righe ([decisioni/0060](docs/decisioni/0060-profilo-e-impostazioni-compatti.md)) — docs: design-ui.
- Profilo più compatto: la disponibilità settimanale è una tabella con le intestazioni una volta sola; lo sport si sceglie con «Aggiungi disciplina», senza il selettore «Sport» nella card; nelle rilevazioni delle soglie LTHR, VO2max, tipo di test e nota stanno in «Altri dati», aperto se uno ha un valore — quattordici etichette ripetute, un selettore che ripeteva il titolo e campi quasi sempre vuoti ([decisioni/0060](docs/decisioni/0060-profilo-e-impostazioni-compatti.md)) — docs: design-ui.
- Feedback: in una bozza «Sedute della settimana» è aperta all'arrivo, e le attività fuori dal piano sono righe della tabella («Bici, Extra, 40 min»); l'intestazione di ogni settimana ha colonne fisse, «Aderenza 75%» e «3 su 4 svolte» al posto di «approvato il …», poi stato e versione, senza il badge «Approvato» — per approvare servivano le sedute, che erano chiuse, delle attività extra si leggeva solo il numero, e le settimane passate dicevano «Approvato» due volte ma non com'erano andate ([decisioni/0059](docs/decisioni/0059-feedback-un-livello-di-card.md), [0062](docs/decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)) — docs: design-ui.
- Tab Feedback più asciutta: le cifre della sintesi sono testo con didascalie brevi («su 4 valutabili») invece di riquadri dentro la card; via «(modificabile)» e il titolo «Dettagli»; virgole al posto dei punti mediani e «chiave» come mini badge; l'icona Info accanto al titolo; il benessere in una tabella (settimana, media 28 gg, variazione) e il carico come cifre senza spiegazioni; sopra le barre dell'intensità solo la disciplina, con i domini nella guida; nessuna didascalia sotto l'andamento — card dentro card e testo che ripeteva ciò che si vedeva già ([decisioni/0059](docs/decisioni/0059-feedback-un-livello-di-card.md)) — docs: design-ui, decisioni/0050.
- Editor della struttura: dentro una ripetuta gli step sono righe separate da filetti, non card dentro la card; con il mouse le icone sposta e rimuovi compaiono al passaggio o al focus — l'editor era denso, con due livelli di card e tre icone sempre visibili per step ([decisioni/0058](docs/decisioni/0058-pannello-della-seduta-e-dialoghi-asciutti.md)) — docs: design-ui.
- Dialoghi più asciutti: nell'RPE il pallino del cursore compare solo scegliendo un valore e la spiegazione va dietro l'icona Info; in «Ripianifica» le settimane da generare sono un selettore 1-4, allineato alla data, e la spiegazione sopra le sedute da mantenere sta a tutta larghezza, con la nota sulle sedute già su Intervals.icu scritta una volta — il pallino a 5 sembrava un valore scelto, il campo numerico accettava valori sbagliati e testo ripetuto pesava quanto le scelte ([decisioni/0058](docs/decisioni/0058-pannello-della-seduta-e-dialoghi-asciutti.md), [0062](docs/decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)) — docs: design-ui.
- Pannello della seduta: la durata dice «di cui 12 min stimati dai 2 km», la distanza stimata solo «circa», l'intensità alta «20 min, 31%» con «Z5 e oltre»; all'apertura il focus va al titolo; sul telefono il piede sta su una riga, e «Elimina bozza» o «Annulla seduta» vanno in fondo al contenuto, a tutta larghezza con il nome intero — «12 min stimati» sembrava la durata, la freccia a fuoco sembrava selezionata e il piede su due righe copriva il contenuto ([decisioni/0058](docs/decisioni/0058-pannello-della-seduta-e-dialoghi-asciutti.md), [0062](docs/decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)) — docs: design-ui.
- La pagina «Da fare» mette prima gli atleti con un errore, poi quelli con qualcosa da sistemare, poi quelli con solo approvazioni; a parità per nome — un invio fallito poteva stare in fondo, sotto atleti con solo bozze da approvare ([decisioni/0057](docs/decisioni/0057-panoramica-con-le-cifre-dell-atleta.md)) — docs: design-ui.
- Tab Piano più compatta: la barra ha Settimana / Storico per primo, la settimana con «Oggi» (sempre presente, disattivato nella settimana di oggi), poi a destra il menu «Piano» con «Prosegui il piano» e «Ripianifica da…» e «Sincronizza», sempre presente e disattivato senza sedute; su PC sta su una riga, quando la tab è stretta su tre; un giorno di riposo è una riga sola; l'avviso delle bozze compare solo con almeno due bozze approvabili — la barra cambiava forma fra le settimane, sul telefono occupava circa 230px prima della prima seduta, i riposi erano alti quanto le sedute e con una sola bozza «Approva» compariva due volte ([decisioni/0056](docs/decisioni/0056-tab-piano-ordinata.md), [0062](docs/decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)) — docs: design-ui.
- Il grafico Carico e forma mostra gli ultimi 90 giorni — il log del carico cresce ogni giorno e con il tempo le linee sarebbero diventate illeggibili ([decisioni/0055](docs/decisioni/0055-barra-mini-proporzionale-e-carico-su-90-giorni.md)) — docs: design-ui.

### Corretto
- Il grafico Carico e forma, la cifra «Forma (TSB)» e il TSB nella sidebar si fermano a oggi, e il controllo periodico legge il carico da Intervals.icu solo fino a oggi — il server leggeva anche domani, per cui Intervals.icu restituisce un carico proiettato: il grafico finiva a domani e la forma mostrata era quella di domani — docs: integrazioni, design-ui.
- L'asse y del grafico Carico e forma è stretto sui valori, con al massimo 6 tacche (con valori fra −20 e 61 va da −20 a 80, prima da −50 a 100) — il passo saltava da 20 a 50, metà del grafico restava vuota e la banda della forma era schiacciata ([decisioni/0055](docs/decisioni/0055-barra-mini-proporzionale-e-carico-su-90-giorni.md)) — docs: design-ui.
- Le date sotto il grafico Carico e forma stanno in una riga propria — su telefono coprivano le barre degli allenamenti al giorno ([decisioni/0055](docs/decisioni/0055-barra-mini-proporzionale-e-carico-su-90-giorni.md)) — docs: design-ui.
- La barra delle zone nelle righe delle sedute è lunga quanto la seduta, rispetto alla più lunga della lista (la settimana, un gruppo dello storico, «Oggi»), con un minimo di 60 minuti. «Approva» passa in alto a destra della riga — la barra era sempre lunga uguale, e su telefono una bozza da 65 minuti appariva più corta delle corse da 45 accanto ([decisioni/0055](docs/decisioni/0055-barra-mini-proporzionale-e-carico-su-90-giorni.md)) — docs: design-ui.

### Interno
- Ordine degli atleti di «Da fare» in `buildTodo` (`domain/todo.ts`), con test Vitest.
- `latestLoad` (`domain/loadChart.ts`, usata anche dalla sidebar), `weekProgress` (`domain/weekSummary.ts`) e `countdownText` (`domain/planWeeks.ts`) con test Vitest; stile `.figures` in `base.css`, condiviso con le cifre della seduta. E2e in `ux.spec.ts` per le cifre della Panoramica e la riga sotto il nome.
- `domain/weekSummary.ts` (`workoutBands`, `weekIntensity`, `timeByDiscipline`, `intensityText`) con test Vitest; il pannello della seduta e il feedback ne usano i domini e il testo delle percentuali. E2e del riepilogo in `plan.spec.ts`.
- `execBadgeText` ed `executionTally` in `domain/workoutState.ts`, con test Vitest; e2e in `plan.spec.ts` per esito, RPE, badge delle sedute annullate e conteggio nello storico.
- `ui/DisclosureMenu.vue`, menu a scomparsa per le azioni secondarie, solo sul telefono con `narrow-only`. Aiuto e2e `planAction` per le azioni del piano, che aspetta il menu o il pulsante prima di scegliere (senza, sul telefono un test falliva a intermittenza); e2e in `plan.spec.ts` per barra, avviso, riposi e menu.
- `miniBarScaleSeconds` in `domain/workoutState.ts`, con test Vitest. E2e in `plan.spec.ts` per la proporzione della barra su desktop e telefono.
- `domain/loadChart.ts` (`chartWindow`, `chartScale`, `chartDomain`, `dateRatio`, `eventsInDomain`) con test Vitest, al posto del calcolo dell'asse dentro `LoadMetricsChart.vue`; le x del grafico vengono dalle date. E2e in `ux.spec.ts` per periodo, tacche, posizione delle date, linea di oggi e gare.

## [1.14.0] — 2026-11-30

Le sedute segnate come svolte a mano entrano nel grafico Carico e forma: PCoach le registra come attività su Intervals.icu, con il carico stimato dall'RPE. L'RPE ora è obbligatorio e si sceglie con un cursore ([decisioni/0054](docs/decisioni/0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md)).

### Aggiunto
- Una seduta segnata come svolta a mano diventa un'attività su Intervals.icu, con durata prevista, RPE e carico stimato (minuti × RPE ÷ 6). Così entra nel grafico Carico e forma e negli allenamenti al giorno. «Segna come non svolta» rimuove l'attività. Se Intervals.icu non risponde, la seduta resta svolta e il pannello offre «Registra su Intervals.icu», che serve anche alle sedute segnate a mano in precedenza. Migrazione `0019`: commento di `workouts.completed_activity_id`, che per queste sedute contiene l'id dell'attività creata — le sedute segnate a mano non comparivano nel grafico del carico, perché CTL e ATL vengono da Intervals.icu ([decisioni/0054](docs/decisioni/0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md)) — docs: integrazioni, backend, modello-dati, sicurezza, architettura, design-ui.

### Modificato
- «Segna come svolta» chiede l'RPE con un cursore orizzontale da 1 a 10, con il valore e la parola della scala («7 Duro»), al posto di dieci pulsanti. L'RPE è obbligatorio: non c'è un valore preselezionato e la conferma resta disattivata finché il coach non lo sceglie — richiesta del coach ([decisioni/0054](docs/decisioni/0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md)) — docs: design-ui.

### Rimosso
- «Senza RPE» nel dialogo di «Segna come svolta»: era già selezionato all'apertura, quindi cliccarlo non cambiava nulla e sembrava rotto; ora l'RPE è obbligatorio ([decisioni/0054](docs/decisioni/0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md)) — docs: design-ui.

### Interno
- Il comando di pubblicazione delle Edge Function usa `--remote=<ref>` invece di `--project-ref`, deprecato dal CLI di Supabase e destinato a sparire nella v4 — docs: sviluppo-deploy.
- `_shared/workouts/manualActivity.ts` (carico e attività, con test Vitest) e azione `manual_activity` di `intervals-sync`. E2e in `plan.spec.ts` per il cursore, la registrazione, la rimozione e il nuovo tentativo dopo un errore di Intervals.icu.

## [1.13.0] — 2026-11-30

La scheda dell'atleta non si sposta più cambiando tab: una sola colonna per tutte le viste, Feedback compreso, testata ferma con la nuvola del salvataggio a destra, tab che non si allargano e che tornano sotto l'intestazione; su telefono la barra delle tab sfuma dove scorre ([decisioni/0053](docs/decisioni/0053-viste-della-scheda-stabili.md)).

### Aggiunto
- Su telefono la barra delle tab sfuma dal lato dove ci sono altre tab da scorrere — la barra scorreva senza segni che ci fossero altre tab — docs: design-ui.

### Modificato
- La tab Feedback usa la stessa colonna di 680px delle altre viste: ogni settimana è in una colonna (sintesi, messaggio, dettagli) e il grafico dell'aderenza è largo quanto quello del carico — la colonna a 1120px faceva saltare titolo e tab entrando ed uscendo dal Feedback ([decisioni/0053](docs/decisioni/0053-viste-della-scheda-stabili.md)) — docs: design-ui.
- Nella testata della scheda e delle Impostazioni la nuvola del salvataggio è l'ultima a destra e «Salva» compare alla sua sinistra — la nuvola scivolava di lato passando dal Profilo alle altre viste ([decisioni/0053](docs/decisioni/0053-viste-della-scheda-stabili.md)) — docs: design-ui.
- Il pulsante delle Impostazioni dice «Salva», come nel Profilo — richiesta del coach: il titolo della pagina dice già che cosa si salva — docs: design-ui.

### Corretto
- Cambiando tab titolo, tab e contenuto non si spostano più: spazio della barra di scorrimento riservato, tab larghe quanto il loro grassetto, testata della stessa altezza con e senza «Salva», stessa distanza fra le tab e il contenuto in ogni vista; un clic su una tab in fondo a una vista lunga riporta le tab sotto l'intestazione invece di aprire la nuova vista a metà ([decisioni/0053](docs/decisioni/0053-viste-della-scheda-stabili.md)) — docs: design-ui.
- Nella tab con il numero («Feedback 1», «Anomalie 2») l'etichetta stava 1px più in alto delle altre — docs: nessuno.

### Interno
- Due e2e in `ux.spec.ts`: posizioni di titolo, tab, nuvola e inizio del contenuto uguali nelle cinque viste, su desktop e telefono; ritorno delle tab sotto l'intestazione. Tolte le regole CSS delle due colonne del Feedback (`form-wrap-wide`, container query a 820px).

## [1.12.0] — 2026-11-30

Niente più email del feedback settimanale: «Approva» fissa il messaggio definitivo, che il coach consegna all'atleta ([decisioni/0052](docs/decisioni/0052-niente-email-del-feedback.md)).

### Rimosso
- Invio per email (Resend) del feedback settimanale approvato: via l'impostazione «Invia via email…», la casella «Invia anche questa versione», gli stati «Inviato all'atleta» e «Approvato, email non inviata», «Riprova l'invio» e le anomalie «Manca l'email dell'atleta» e «approvato ma non inviato» (tab Anomalie e pagina «Da fare»); «Approva» fissa il messaggio definitivo, che il coach consegna all'atleta. Il campo Email della scheda resta come recapito. Migrazione `0018`: tolte `app_settings.weekly_feedback_email_enabled` e le colonne `delivery_*` di `weekly_reviews` — l'invio non serviva più e non era mai stato attivato ([decisioni/0052](docs/decisioni/0052-niente-email-del-feedback.md)) — docs: architettura, backend, integrazioni, sicurezza, modello-dati, design-ui, sviluppo-deploy.

## [1.11.0] — 2026-11-30

Solo sistemi a 5 e 7 zone; intensità bassa, media e alta ricavate dai Modelli di zone, con la stessa regola in feedback, seduta e generazione del piano. Le cifre della seduta dicono da dove vengono e la distanza è quella totale, stimata dal passo delle zone ([decisioni/0050](docs/decisioni/0050-solo-5-e-7-zone-e-intensita-dai-modelli.md), [0051](docs/decisioni/0051-cifre-della-seduta-spiegate.md)).

### Modificato
- «Distanza» della seduta e delle righe è la distanza totale: esatta se la seduta è tutta a distanza, «circa 9,2 km» stimata dal passo delle zone per corsa e nuoto con la soglia, assente se non si può stimare; ogni cifra in cima alla seduta ha sotto una riga che dice da dove viene il numero («12 min stimati dai 2 km», «stimata dal passo delle zone», «Z5 e oltre, 20%») — la distanza contava solo gli step prescritti in km («2 km» per una corsa di 9 km) e le stime non dicevano di esserlo ([decisioni/0051](docs/decisioni/0051-cifre-della-seduta-spiegate.md)) — docs: design-ui.
- Intensità bassa, media e alta ricavate dai Modelli di zone: bassa Z1-Z2, alta le zone che iniziano dalla soglia in su, media le altre; in Impostazioni › Modelli di zone una riga sotto i limiti dice come risulta. Per gli atleti di oggi la Z4 (90-105% dell'FTP, 94-100% della velocità di soglia) passa da alta a media: cambiano i prossimi feedback, non quelli già preparati — l'impostazione per numero di zone era indipendente dai modelli, classificava diversamente lo stesso sforzo a 5 e a 7 zone e contava come alta il lavoro a soglia ([decisioni/0050](docs/decisioni/0050-solo-5-e-7-zone-e-intensita-dai-modelli.md)) — docs: design-ui, integrazioni, backend.
- La generazione del piano riceve le intensità di ogni disciplina e conta la distribuzione come il feedback (prompt 2.6.0) — Claude rispettava la distribuzione scelta senza sapere quali zone il feedback considera alte ([decisioni/0050](docs/decisioni/0050-solo-5-e-7-zone-e-intensita-dai-modelli.md)) — docs: integrazioni.
- In «Volume e intensità» del feedback, sopra le barre, i domini con cui si è contato scritti per esteso («Bici, potenza: bassa Z1-Z2, media Z3-Z4, alta Z5-Z7»); virgole al posto dei punti mediani nelle percentuali e nei riepiloghi — docs: design-ui.

### Corretto
- Uno step con un intervallo di zone (Z4-Z5) conta in parti uguali in ciascuna anche in «Intensità alta» e «Tempo per zona» della seduta, come nel feedback — prima la seduta lo contava tutto nella zona più alta ([decisioni/0050](docs/decisioni/0050-solo-5-e-7-zone-e-intensita-dai-modelli.md)) — docs: integrazioni.

### Rimosso
- Il sistema a 3 zone (scheda, Modelli di zone, zone accettate da Intervals.icu) e la sezione «Intensità per sistema di zone» delle Impostazioni — decisione del coach: nessun atleta lo usava e i domini vengono ora dai modelli ([decisioni/0050](docs/decisioni/0050-solo-5-e-7-zone-e-intensita-dai-modelli.md)) — docs: design-ui, modello-dati, integrazioni, backend.

### Interno
- `workoutDistance` e i secondi stimati in `workoutTotals` (`_shared/workouts/structure.ts`), con test; e2e delle cifre della seduta.
- Migrazione `0017`: toglie i modelli a 3 zone e le soglie d'intensità salvate e porta a 7 zone le schede a 3 (nessuna); `ANALYSIS_VERSION` 1.3.0; nuovo modulo `_shared/workouts/intensity.ts` con test; `plannedDomains` usa `timeByZone`. Elenco delle migrazioni in backend.md completato con 0015 e 0016.

## [1.10.0] — 2026-11-30

La seduta si legge dall'alto: quando, quanto e quanto intensa, poi la struttura collegata alla barra, il tempo per zona e l'esecuzione; «Segna come svolta» chiede l'RPE ([decisioni/0049](docs/decisioni/0049-vista-della-seduta-cifre-esecuzione-e-rpe.md)). Nuovi colori delle zone, validati per chi non distingue bene i colori ([decisioni/0048](docs/decisioni/0048-colori-di-zona-validati.md)).

### Aggiunto
- Nella seduta in visualizzazione, le cifre «Durata», «Distanza» e «Intensità alta» (minuti oltre la media, con la regola del feedback), il «Tempo per zona» in un elenco a barre e la sezione «Esecuzione» con svolto su previsto — durata e intensità erano un testo piccolo accanto alla struttura e andavano calcolate a mano ([decisioni/0049](docs/decisioni/0049-vista-della-seduta-cifre-esecuzione-e-rpe.md)) — docs: design-ui.
- Barra della struttura con l'asse dei minuti e un tooltip per segmento, collegata all'elenco: il segmento sotto il puntatore evidenzia la riga dello step e viceversa — la barra non diceva quale step fosse né dove cadesse nella seduta ([decisioni/0049](docs/decisioni/0049-vista-della-seduta-cifre-esecuzione-e-rpe.md)) — docs: design-ui.
- Frecce nell'intestazione del pannello, e tasti ← →, per passare alle altre sedute della settimana senza chiuderlo; «indietro» chiude ancora il pannello — decisione del coach ([decisioni/0049](docs/decisioni/0049-vista-della-seduta-cifre-esecuzione-e-rpe.md)) — docs: design-ui, architettura.
- «Segna come svolta» chiede la fatica percepita (RPE 1-10, o «Senza RPE»), che arriva a Claude alla generazione successiva come quello di Intervals.icu — decisione del coach ([decisioni/0049](docs/decisioni/0049-vista-della-seduta-cifre-esecuzione-e-rpe.md)) — docs: design-ui, modello-dati.

### Modificato
- Nuovi colori delle zone, con una serie per il tema chiaro e una per lo scuro, applicati ovunque compaiono (righe delle sedute, pannello, editor degli step, Modelli di zone, dove ora c'è il quadratino della zona); nella barra mini le zone vicine sono separate da 2px — Z3 e Z4 erano quasi uguali per chi ha una protanopia, Z4 e Z5 vicine per tutti, Z7 quasi invisibile nel tema scuro, dove Z4 era lo stesso colore dell'avviso ([decisioni/0048](docs/decisioni/0048-colori-di-zona-validati.md)) — docs: design-ui.
- Data per esteso e disciplina sotto il nome della seduta; gli step in un solo riquadro con la durata in colonna, le ripetute come gruppo con la durata totale, il tempo stimato accanto agli step a distanza; «Versione N» solo dalla seconda versione — prima veniva lo stato, poi il quando, e ogni step era una card dentro la card della ripetuta ([decisioni/0049](docs/decisioni/0049-vista-della-seduta-cifre-esecuzione-e-rpe.md)) — docs: design-ui.
- «Segna come svolta» è un pulsante nel piede del pannello, non più un link nel corpo; il testo per Intervals.icu si vede solo in modifica; la cronologia è chiusa con un riepilogo — decisione del coach ([decisioni/0049](docs/decisioni/0049-vista-della-seduta-cifre-esecuzione-e-rpe.md)) — docs: design-ui, architettura.

### Corretto
- La barra della struttura di una seduta con Z7 usciva dal riquadro; una seduta senza step diceva «Nessuno step» due volte; «Target in potenza · FTP…» usava un punto mediano — docs: design-ui.

### Interno
- `zoneColor()` in `domain/zoneTargets.ts` al posto delle copie locali; test dei colori di zona in `tokens.test.ts` con gli stessi calcoli dello script di dataviz (luminosità, distanza fra zone vicine anche simulando protanopia e deuteranopia, distanza da accento e stati, contrasto) e dell'uguaglianza dei due blocchi del tema scuro.
- `blockSeconds` e `timeByZone` in `_shared/workouts/structure.ts`, `formatLongDate` in `constants.ts`, con test; e2e della vista (cifre, frecce, cronologia chiusa) e di «Segna come svolta» con l'RPE. Migrazione `0016` di solo commento per `activity_rpe`.

## [1.9.0] — 2026-11-27

La seduta si apre in visualizzazione, con «Modifica» per entrare nell'editor; accanto a ogni zona i watt o il passo, calcolati con la soglia valida nel giorno della seduta ([decisioni/0047](docs/decisioni/0047-seduta-in-visualizzazione-e-target-assoluti.md)).

### Aggiunto
- Accanto alla zona di ogni step, in visualizzazione e nell'editor, i watt (bici, dall'FTP) o il passo (corsa in min/km dal passo di soglia, nuoto in min/100 m dalla CSS), con la soglia della rilevazione valida nel giorno della seduta (lo storico resta com'era) e i limiti del modello di zone dell'atleta; la FC resta in zone — il coach conosce soglie e zone dell'atleta e vuole leggere la seduta in valori concreti ([decisioni/0047](docs/decisioni/0047-seduta-in-visualizzazione-e-target-assoluti.md)) — docs: design-ui, modello-dati, limiti-roadmap.

### Modificato
- Il pannello della seduta si apre in visualizzazione, con approvazione, annullamento ed esecuzione a portata di mano; «Modifica» apre l'editor, «Scarta modifiche» e «Salva modifiche» tornano alla visualizzazione. Il nome del dialogo è quello della seduta e su telefono non si apre più la tastiera — aprire una seduta per leggerla la metteva subito in modifica ([decisioni/0047](docs/decisioni/0047-seduta-in-visualizzazione-e-target-assoluti.md)) — docs: design-ui, architettura.

### Interno
- Test unitari della traduzione delle zone (`zoneTargets.test.ts`) ed e2e della visualizzazione; gli e2e che modificano una seduta passano da «Modifica».

## [1.8.0] — 2026-11-25

Il feedback ha una tab propria, ordinata: andamento dell'aderenza, sintesi con i numeri chiave e messaggio sempre visibili, dettagli richiudibili. La Panoramica mostra le sedute di oggi ([decisioni/0046](docs/decisioni/0046-tab-feedback-e-panoramica-di-oggi.md)).

### Modificato
- Il feedback ha una tab propria, nell'ordine Panoramica, Piano, Feedback, Profilo, Anomalie, con il numero dei feedback da approvare, non riusciti o non inviati; «Da fare», le anomalie e i link salvati prima (`…/panoramica?feedback=…`) portano lì; su un telefono la barra delle tab scorre in orizzontale al suo interno, senza allargare la pagina — decisione del coach: il feedback in fondo o in cima alla Panoramica la affollava ([decisioni/0046](docs/decisioni/0046-tab-feedback-e-panoramica-di-oggi.md)) — docs: design-ui, architettura.
- La Panoramica mostra il carico e le sole sedute di oggi; la settimana intera resta nel Piano — decisione del coach ([decisioni/0046](docs/decisioni/0046-tab-feedback-e-panoramica-di-oggi.md)) — docs: design-ui, architettura.
- Pagina Feedback ordinata: in cima l'aderenza delle ultime 8 settimane in una card compatta (un clic apre la settimana); per ogni settimana, sempre visibili la sintesi con tre numeri chiave (aderenza, sedute svolte, volume sulla settimana prima) e il messaggio per l'atleta, a destra su schermo largo; sotto, «Dettagli» richiudibili e chiusi con un riepilogo di una riga: volume e intensità (grafici), benessere e carico, sedute in tabella, limiti dei dati — il coach voleva una pagina leggibile, non un agglomerato di dati, e i dati calcolati dal server (volume, intensità, benessere, carico) non erano mostrati ([decisioni/0046](docs/decisioni/0046-tab-feedback-e-panoramica-di-oggi.md)) — docs: design-ui.

### Interno
- Feedback di prova degli e2e con le metriche complete, schermata «Feedback» nel controllo di accessibilità, test unitari per widget e riepiloghi; i feedback li legge la scheda, non più la loro sezione — docs: sviluppo-deploy.

## [1.7.0] — 2026-11-24

Nella scheda del feedback la sintesi per il coach e il messaggio per l'atleta sono due card distinte, e l'aderenza in percentuale c'è sempre in entrambi.

### Modificato
- Nella scheda del feedback la sintesi per il coach e il messaggio per l'atleta sono due card distinte (la sintesi su fondo grigio, il messaggio su fondo bianco con la barra d'accento); «Limiti dei dati» si apre e si chiude come «Sedute della settimana»; tolta la frase dei conteggi in alto, che diventa una riga di dati nella sintesi con l'aderenza sempre in % — decisione del coach: le due parti si confondevano e i conteggi in alto erano fuori posto ([decisioni/0045](docs/decisioni/0045-sintesi-e-messaggio-separati-aderenza-sempre.md)) — docs: design-ui.
- Il messaggio per l'atleta riporta sempre fra i numeri la riga «- Aderenza: N%» calcolata da PCoach, oppure «non calcolabile» con il motivo; il server fa riscrivere un messaggio che non la contiene tale e quale — decisione del coach ([decisioni/0045](docs/decisioni/0045-sintesi-e-messaggio-separati-aderenza-sempre.md)) — docs: integrazioni.

## [1.6.4] — 2026-11-24

Il feedback per l'atleta informa soltanto: niente richieste di risposta e niente inviti a recuperare sedute non svolte.

### Modificato
- Il feedback per l'atleta informa soltanto: nessuna richiesta di risposta o di dati («fammelo sapere con una nota») e nessun invito a recuperare o rimettere in calendario sedute non svolte; il server fa riscrivere un messaggio che li contiene — nel feedback di Elia comparivano entrambe le frasi; decisione del coach ([decisioni/0044](docs/decisioni/0044-messaggio-informativo-senza-recuperi.md)) — docs: integrazioni.

## [1.6.3] — 2026-11-24

Il tono predefinito del feedback chiede di non sminuire le sedute non chiave.

### Modificato
- Il tono predefinito del feedback settimanale aggiunge «Anche le sedute non chiave fanno parte del piano: non sminuirle.» — nel feedback di Elia frasi come «il resto viene dopo» davano l'idea che le altre sedute contassero poco; decisione del coach — docs: nessuno (il testo è in `DEFAULT_FEEDBACK_STYLE`).

## [1.6.2] — 2026-11-24

Il controllo sull'aderenza non comunicabile riconosce anche la forma «Aderenza: 20%».

### Corretto
- Il controllo che blocca una percentuale di aderenza non comunicabile riconosce anche le forme «Aderenza: 20%», «aderenza del 20%» e «20% delle sedute», non solo «20% di aderenza» — con la struttura a elenco del messaggio all'atleta la forma «Aderenza: 20%» è diventata la più frequente e passava il controllo — docs: integrazioni.

## [1.6.1] — 2026-11-24

Il feedback settimanale non ipotizza più che una seduta sia stata spostata a un altro giorno ([decisioni/0043](docs/decisioni/0043-nessuno-spostamento-ipotizzato.md)).

### Corretto
- Il feedback settimanale non ipotizza più che una seduta sia stata spostata a un altro giorno: un'attività in un giorno senza seduta prevista resta «attività in più» e la seduta resta «nessuna attività registrata» (tolta la regola R5 dell'abbinamento). Una seduta davvero spostata si sposta di data e la valutazione si rigenera — un'uscita libera di Elia del sabato era stata presa per la soglia del venerdì, raccontata all'atleta e contata nell'aderenza ([decisioni/0043](docs/decisioni/0043-nessuno-spostamento-ipotizzato.md)) — docs: integrazioni, limiti-roadmap.

## [1.6.0] — 2026-11-24

Il feedback per l'atleta ha una struttura fissa (saluto, spiegazione semplice, numeri della settimana, firma «Coach») e non fa più domande ([decisioni/0042](docs/decisioni/0042-messaggio-all-atleta-struttura-e-nessuna-domanda.md)).

### Modificato
- Il feedback per l'atleta ha una struttura fissa: `Ciao <nome>,`, una spiegazione a parole semplici, «I numeri della settimana:» con i dati, e la firma «Coach»; nessuna domanda all'atleta e nessun termine interno (software, contratto, codici); limite di 250 parole. Il server fa riscrivere un messaggio che non rispetta queste regole — con Sonnet 5.5 il feedback era diventato un resoconto senza saluto né firma, con frasi come «(è un'ipotesi del software)», e ogni settimana faceva circa tre domande; decisione del coach ([decisioni/0042](docs/decisioni/0042-messaggio-all-atleta-struttura-e-nessuna-domanda.md)) — docs: integrazioni.

## [1.5.0] — 2026-11-24

Claude Sonnet 5.5 sostituisce Claude Sonnet 4.5, che Anthropic ritira il 30 novembre 2026, per la generazione delle sedute e il feedback settimanale ([decisioni/0041](docs/decisioni/0041-migrazione-a-claude-sonnet-5-5.md)).

### Modificato
- Claude Sonnet 5.5 (`claude-sonnet-5-5`) sostituisce Claude Sonnet 4.5 per la generazione delle sedute e il feedback settimanale. Il feedback riceve il JSON come output strutturato invece che con lo strumento forzato; le due chiamate rispondono senza ragionamento esteso (`between_tools`); `max_tokens` più alti (piano: 5200 per settimana + 2600, tetto 26 000; feedback: 4000); un rifiuto di Claude ha un messaggio dedicato. Migrazione `0015` per il modello salvato — Sonnet 4.5 viene ritirato da Anthropic il 30/11/2026, e Sonnet 5.5 rifiuta lo strumento forzato e usa un tokenizer che conta circa il 30% di token in più ([decisioni/0041](docs/decisioni/0041-migrazione-a-claude-sonnet-5-5.md)) — docs: integrazioni, backend, architettura, sviluppo-deploy.

### Interno
- Parametri e lettura della risposta di Claude in un solo modulo condiviso (`_shared/claude/request.ts`) per `claude-proxy` e `weekly-feedback`; un nuovo test unitario per il rifiuto nel feedback — docs: architettura, sviluppo-deploy.
- Messaggi dei tag di versione uniformi («PCoach X.Y.Z» e il riepilogo della versione dal CHANGELOG), anche per i tag dalla 1.0.0 alla 1.4.1 — erano diversi da un rilascio all'altro, alcuni con il solo numero — docs: sviluppo-deploy.

## [1.4.1] — 2026-11-23

Una seduta svolta, spostata o modificata dopo l'invio, non resta più segnata «Da aggiornare su Intervals.icu».

### Corretto
- Una seduta svolta, modificata o spostata dopo l'invio, non mostra più «Da aggiornare su Intervals.icu» (né «Invio non riuscito»): «Sincronizza settimana» non tocca le sedute svolte, quindi il badge restava per sempre senza un'azione possibile — segnalato su due sedute scambiate di giorno e svolte prima della sincronizzazione — docs: modello-dati.

## [1.4.0] — 2026-11-08

Il feedback settimanale lo prepara solo il server, ogni lunedì: tolto «Prepara il feedback di un'altra settimana» ([decisioni/0040](docs/decisioni/0040-feedback-creato-solo-dal-server.md)). Le sedute proposte da Claude senza step si completano dal pannello.

### Rimosso
- «Prepara il feedback di un'altra settimana» nella Panoramica e l'azione `create` della Edge Function `weekly-feedback`: il feedback lo prepara solo il server, ogni lunedì; senza feedback la sezione dice quando arriva — decisione del coach, il feedback dev'essere solo automatico ([decisioni/0040](docs/decisioni/0040-feedback-creato-solo-dal-server.md)) — docs: design-ui, architettura, backend, sviluppo-deploy, limiti-roadmap.

### Corretto
- Una seduta di corsa, bici o nuoto proposta da Claude senza step («Struttura da completare: Aggiungi almeno uno step.») ora mostra nel pannello «Aggiungi step» e «Aggiungi ripetuta» — l'editor compariva solo con una struttura già presente, quindi la seduta non si poteva completare né approvare — docs: design-ui.

## [1.3.0] — 2026-10-13

Correzioni dell'audit UI/UX della 1.2.0 ([docs/audit/2026-10-ux-ui-1-2-0](docs/audit/2026-10-ux-ui-1-2-0/README.md), [decisioni/0039](docs/decisioni/0039-correzioni-dell-audit-ui-ux-1-2-0.md)): dialoghi di generazione affidabili dopo un ricaricamento, bozze che non si perdono con «Resta», errori che portano al campo, messaggi che restano il tempo di leggerli, tastiera e lettori di schermo su telefono e desktop, tema scuro leggibile. Tolto «Copia per una segnalazione».

### Modificato
- «Modifica i parametri» dopo una proposta di Claude, e «Indietro» con una risposta incollata, chiedono conferma («Scarta la proposta e modifica i parametri» / «Tieni la proposta») — la proposta si perdeva con un clic — decisione del coach D-01 ([audit A-07](docs/audit/2026-10-ux-ui-1-2-0/README.md#a-07)) — docs: design-ui, sviluppo-deploy.
- I messaggi informativi restano a schermo in base alla lunghezza del testo (da 4 a 10 secondi), si fermano con il puntatore o il focus sopra e hanno il pulsante di chiusura — sparivano dopo 2,6 secondi anche se lunghi — decisione del coach D-02 ([audit A-08](docs/audit/2026-10-ux-ui-1-2-0/README.md#a-08)) — docs: design-ui, sviluppo-deploy.

### Corretto
- «Prosegui il piano» e «Ripianifica», riaperti da un ricaricamento o da un link, partivano da domani invece che dopo il piano attivo e non tenevano più le sedute bloccate: ora aspettano che sedute e piano siano letti, e con una lettura non riuscita mostrano l'errore con «Riprova» e non preparano né applicano la proposta — i valori iniziali si calcolavano prima del caricamento ([audit A-01](docs/audit/2026-10-ux-ui-1-2-0/README.md#a-01)) — docs: design-ui, sviluppo-deploy.
- Impostazioni con un modello di zone non valido: l'app non chiede più «Salvare?» prima di rifiutare il salvataggio; la sezione «Modelli di zone» si apre sulla misura con l'errore e, chiusa, dice «Un limite non è valido» — la conferma arrivava prima della validazione e l'errore restava nascosto ([audit A-14](docs/audit/2026-10-ux-ui-1-2-0/README.md#a-14)) — docs: design-ui, sviluppo-deploy.
- «Settimane da generare» oltre il massimo è segnato sul campo e blocca «Genera la proposta», invece di essere ridotto in silenzio ([audit A-27](docs/audit/2026-10-ux-ui-1-2-0/README.md#a-27)) — docs: design-ui.
- Salvare una scheda senza nome apre Identità, porta il focus su «Nome» e mostra l'errore sotto il campo — c'era solo un toast, con la sezione chiusa ([audit A-06](docs/audit/2026-10-ux-ui-1-2-0/README.md#a-06)) — docs: design-ui, sviluppo-deploy.
- Login: senza rete il messaggio è «Server di accesso non raggiungibile» e non più «Credenziali non valide.»; dopo un errore il focus torna sulla password ([audit A-15](docs/audit/2026-10-ux-ui-1-2-0/README.md#a-15)) — docs: sicurezza, sviluppo-deploy.
- Feedback di un atleta senza email: la nota su cosa succede approvando sta prima di «Approva», e «Aggiungi l'indirizzo nel Profilo» è un link che apre Identità, anche nella riga «Email non inviata» ([audit A-18](docs/audit/2026-10-ux-ui-1-2-0/README.md#a-18)) — docs: design-ui, sviluppo-deploy.
- Bozza di un nuovo atleta: scegliendo «Resta» all'uscita (o con «Salva e continua» rifiutato, o con «indietro» del browser) quanto scritto restava perso e la pagina bloccata su «Caricamento…»; ora la bozza resta intatta — la chiusura della bozza scattava anche sulle navigazioni annullate ([audit A-28](docs/audit/2026-10-ux-ui-1-2-0/README.md#a-28)) — docs: architettura, sviluppo-deploy.
- Gli errori delle azioni su Intervals.icu dalla tab Anomalie, «Salva o annulla prima le modifiche della scheda.» e «Copia non riuscita» del prompt sono errori che restano, non messaggi che spariscono; il salvataggio non riuscito del testo del feedback non mostra più il messaggio tecnico del server ([audit A-19](docs/audit/2026-10-ux-ui-1-2-0/README.md#a-19)) — docs: design-ui, sviluppo-deploy.
- Barra laterale su telefono (e con lo zoom al 200%): chiusa non si raggiunge più con il Tab né la legge un lettore di schermo, aperta tiene il focus fino alla chiusura, e chiusa non lascia l'ombra sul bordo sinistro — il Tab passava per sette comandi fuori schermo ([audit A-02, A-12, A-13](docs/audit/2026-10-ux-ui-1-2-0/README.md#a-02)) — docs: design-ui, sviluppo-deploy.
- Navigando con la tastiera, un campo che riceve il focus non finisce più dietro l'intestazione fissa della pagina — andando indietro con Shift+Tab caselle e campi restavano coperti ([audit A-03](docs/audit/2026-10-ux-ui-1-2-0/README.md#a-03)) — docs: design-ui, sviluppo-deploy.
- Tema scuro: il segnaposto dei campi («predefinito: N») è leggibile (da 3,55:1 a 6,2:1) e date, menu e caselle native seguono il tema invece di restare chiari, con l'icona del calendario che si vedeva appena ([audit A-05](docs/audit/2026-10-ux-ui-1-2-0/README.md#a-05)) — docs: design-ui, sviluppo-deploy.
- Titoli delle pagine senza salti di livello (sezioni, dialoghi e storico erano `h3` e `h4` sotto l'`h1`) e titolo della scheda del browser che dice dove si è, per esempio «Piano – Giulia Ferri – PCoach» invece di sempre «PCoach»; nessun cambio visivo ([audit A-10, A-11](docs/audit/2026-10-ux-ui-1-2-0/README.md#a-10)) — docs: design-ui, sviluppo-deploy.

### Rimosso
- «Copia per una segnalazione» in Impostazioni › Informazioni: restano versione, build e versione del server — decisione del coach — docs: design-ui, sviluppo-deploy, decisioni/0036.

### Interno
- Controllo automatico di accessibilità negli e2e con axe-core (`@axe-core/playwright` 4.13.0, dipendenza di sviluppo): regole WCAG A e AA su 14 schermate nei due temi; nessuna violazione oggi. Non è una prova di conformità WCAG — decisione del coach D-03 ([audit](docs/audit/2026-10-ux-ui-1-2-0/README.md#h-stato-delle-correzioni)) — docs: sviluppo-deploy, design-ui.
- Documentazione allineata al codice: tre frasi di design-ui e architettura non più vere (numero delle anomalie, etichetta «Modifiche non salvate» su telefono, numeri accanto agli atleti); nuova [decisioni/0039](docs/decisioni/0039-correzioni-dell-audit-ui-ux-1-2-0.md) con le decisioni e le regole emerse dall'audit ([audit A-22](docs/audit/2026-10-ux-ui-1-2-0/README.md#a-22)) — docs: design-ui, architettura, decisioni/0039.

## [1.2.0] — 2026-10-13

Feedback settimanale rivisto dopo la verifica UI/UX ([docs/audit/2026-10-feedback-settimanale-ui](docs/audit/2026-10-feedback-settimanale-ui/README.md)): il testo corretto si salva da solo e non si perde più. Stato del salvataggio come sola nuvola colorata; versione tolta dalla barra laterale.

### Aggiunto
- Il testo del feedback che correggi si salva da solo, sul server, un secondo dopo l'ultima battuta: la nuvola è rossa finché non è salvato, e uscendo dalla scheda con un salvataggio non riuscito l'app chiede cosa fare — le correzioni si perdevano uscendo dalla scheda (audit FB-02) — docs: modello-dati, backend, design-ui, architettura, decisioni/0038.

### Modificato
- «Rigenera» con il testo corretto chiede conferma; se la rigenerazione non riesce, le correzioni restano — prima sparivano senza avviso (audit FB-01) — docs: design-ui, decisioni/0038.
- Il lunedì non sostituisce più una bozza anticipata di cui hai corretto il testo: decidi tu con «Rigenera» — docs: backend, architettura, decisioni/0038.
- Feedback settimanale più compatto: le settimane già chiuse sono una riga che si apre con un clic, con l'email non partita e «Riprova l'invio» sempre visibili; il campo del testo cresce con il contenuto; «Invia anche questa versione» sta sopra «Approva»; conteggi in una frase, «Limiti dei dati:» e «Sintesi per te:» — la sezione passa da 2,2 a 1,3 schermi a 1440 px e da 2,8 a 1,6 a 390 px (audit FB-04…FB-09) — docs: design-ui, decisioni/0038.
- Lo stato del salvataggio è solo una nuvola colorata, senza testo né data: verde se salvato, rossa con modifiche, grigia e barrata per una bozza mai salvata; c'è anche nelle Impostazioni; su telefono «Salva impostazioni» e «Salva il profilo» diventano «Salva», così il titolo non si taglia — richiesta del coach — docs: design-ui, architettura.

### Corretto
- «Prepara il feedback» propone solo le settimane che non ne hanno ancora uno e non risponde più «Valutazione in corso» per una settimana già approvata; la guida non suggerisce più di usarlo per rivalutare una settimana; il selettore compare solo a feedback caricati (audit FB-03) — docs: design-ui, backend.

### Rimosso
- «Versione X.Y.Z» in fondo alla barra laterale: la versione resta in Impostazioni › Informazioni — richiesta del coach — docs: design-ui, architettura, sviluppo-deploy, decisioni/0036.

### Interno
- Feedback diviso in `WeeklyReviews.vue` (elenco) e `FeedbackWeek.vue` (settimana); conteggi in `domain/feedbackText.ts`; e2e `feedback-ui.spec.ts`; il backend finto gestisce «Rigenera» e «Prepara il feedback»; i test della nuvola distinguono `saved` da `unsaved` — docs: architettura, sviluppo-deploy.

## [1.1.0] — 2026-10-13

Rifiniture dopo la 1.0.0: richieste del coach e i quattro punti P3 dell'audit UI/UX completo (UX-05, UX-25, UX-35, UX-55).

### Modificato
- Il contatore «Da fare» nella barra laterale è sempre un quadrato della stessa misura, grigio o giallo: il giallo prendeva lo stile del riquadro d'avviso del Piano e cambiava forma — richiesta del coach — docs: design-ui.
- La pagina «Da fare» non dice più a che ora sono state controllate chiave, zone e soglie — richiesta del coach — docs: design-ui, decisioni/0037.
- Editor della struttura: etichette visibili sopra i campi (sul primo step di ogni gruppo, su ogni step da telefono) e zona singola, con «+ Intervallo» per un intervallo di zone — «fino a…» non si capiva (audit UX-25) — docs: design-ui, architettura.
- Il numero sulla tab «Anomalie» ha la stessa forma quadrata del contatore «Da fare» — un solo aspetto per i numeri d'anomalia — docs: design-ui.
- Sotto il nome dell'atleta, su telefono, solo il prossimo evento; accanto a «Salva», in ogni vista e anche su telefono, una nuvola dice se la scheda è salvata (con la data, al posto di «Aggiornata il»), ha modifiche non salvate o è una bozza mai salvata — su telefono la riga occupava tre righe sopra le tab e la data si leggeva come aggiornamento del carico (audit UX-05) — docs: design-ui.

### Rimosso
- Novità della versione in Impostazioni › Informazioni: l'utente non le deve leggere — decisione del coach — docs: design-ui, architettura, sviluppo-deploy, decisioni/0036.

### Corretto
- Il riepilogo giallo di una sezione chiusa (per esempio «Manca l'email») prendeva il bordo e lo sfondo del riquadro d'avviso del Piano; ora cambia solo il colore del testo.
- Rilevazioni delle soglie: i selettori «Fonte» e «Tipo test» non tagliano più «Intervals.icu (sync)», «Time trial in campo» e «Nessun test (stima)» (audit UX-35) — docs: design-ui.

### Interno
- Il Profilo è diviso in una componente per sezione (`Profile*.vue`); `AthleteEditor.vue` passa da 749 a 419 righe e tiene ordine, riepiloghi e stato condiviso (audit UX-55) — docs: architettura.

## [1.0.0] — 2026-10-13

Prima versione numerata: corrisponde al commit con cui viene pubblicata e comprende tutto ciò che è elencato sotto «Prima del versionamento». Le voci di questa sezione sono l'audit UI/UX completo di ottobre 2026 ([docs/audit/2026-10-ux-ui-completo](docs/audit/2026-10-ux-ui-completo/README.md)).

### Aggiunto
- Pagina iniziale «Da fare»: per ogni atleta feedback da approvare o fermi, email e soglie mancanti, sedute da verificare, invii non riusciti e bozze delle prossime due settimane, con il link al punto esatto; si torna alla pagina dalla voce «Da fare» in cima alla barra laterale, con un contatore globale grigio se ci sono solo cose da approvare e giallo se c'è almeno un'anomalia — prima bisognava aprire ogni atleta — docs: design-ui, decisioni/0035.
- Profilo e Impostazioni a sezioni comprimibili con riepilogo e indice, tutte chiuse all'arrivo; nelle Impostazioni i parametri che cambiano i calcoli per tutti gli atleti sono in «Avanzate» — pagine lunghe fino a 14 schermi su telefono — docs: design-ui, decisioni/0035.
- Guida per ogni gruppo di dati, aperta dall'icona Info: i testi d'aiuto non stanno più sotto i campi — decisione del coach, sul modello di Garmin Connect — docs: design-ui, decisioni/0035.
- Controllo automatico ogni 30 minuti di chiave, zone e soglie su Intervals.icu per tutti gli atleti, con il risultato nella pagina «Da fare», e aggiornamento del carico (fitness, fatica, forma) senza aprire la scheda — richiesta del coach — docs: backend, modello-dati, integrazioni, sicurezza, limiti-roadmap, decisioni/0037.
- Versione dell'app in fondo alla barra laterale e in Impostazioni › Informazioni, con build, versione del server, novità e «Copia per una segnalazione» — la versione non era identificabile — docs: sviluppo-deploy, design-ui, decisioni/0036.
- Anomalia «Manca l'email dell'atleta» quando l'invio via email è attivo; la scheda si salva anche senza — decisione del coach — docs: design-ui, decisioni/0034.

### Modificato
- Tab Anomalie: un solo elenco, prima ciò che è fallito, ognuno con la riga «Ferma: …» — i gruppi non aiutavano a scegliere cosa fare prima — docs: design-ui, decisioni/0034.
- Nomi degli stati: «Bozza» al posto di «Da revisionare», «Da approvare» per il feedback, «Versione N» al posto di «Revisione N»; nelle righe delle sedute solo gli stati da sistemare — nomi quasi uguali per cose diverse — docs: design-ui.
- Storico del piano: un selettore «Sedute» al posto dei dodici filtri a chip — docs: design-ui.
- Con un feedback da approvare la Panoramica parte dal feedback; «Prepara il feedback» va in fondo; un clic su una seduta della settimana apre il suo pannello — docs: design-ui.
- Valori predefiniti scritti «predefinito: N» nei campi vuoti; fasce d'intensità in tabella; salvare modelli di zone cambiati chiede conferma; i ripristini chiedono conferma se ci sono valori personalizzati — docs: design-ui.
- Le regole tecniche sul formato degli step passano dalle preferenze di generazione alle istruzioni fisse; prompt 2.5.0 — le preferenze del coach restano in italiano semplice — docs: architettura.
- Eliminazione dell'atleta solo da Profilo › Gestione scheda — la «X» nella barra laterale stava accanto alla navigazione — docs: design-ui.

### Corretto
- Testi d'aiuto non più veri: soglie (una soglia diversa ferma feedback e invio), modelli di zone (stimano anche la durata delle sedute a distanza), chiave Claude, «Prosegui il piano»; la nota del feedback per un atleta senza email — docs: design-ui.
- A 320 px la barra delle tab non scorre più in orizzontale; etichette del grafico del carico a 12 px anche su telefono; titolo della pagina in `h1`; «Sincronizza settimana» nascosto in una settimana senza sedute.

### Interno
- Test sulle etichette citate nei testi d'aiuto, sul glossario degli stati, sulla coerenza della versione fra app, server e CHANGELOG; backend finto degli e2e con la consegna del feedback come il server.
- Tabella `athlete_checks` e job `athlete-checks-30min` (migrazione 0013), Edge Function `athlete-checks`; unione del carico in `_shared/workouts/loadMetrics.ts`.
- `version.json` nella build; intestazione `x-pcoach-version` nelle Edge Function; pubblicazione su GitHub Pages solo dai tag `v*`.

## Prima del versionamento

Voci datate fino al 13 ottobre 2026 (commit `1a98ab3`), nel formato precedente: **data — cambiamento — motivazione — docs aggiornati**.

**2026-10-13 — Zone e soglie bloccano anche l'invio; anomalie senza richiamo sopra le tab**
- Zone diverse, soglie diverse o soglia mancante fermano anche l'invio delle sedute a Intervals.icu: in «Sincronizza settimana» creazioni e aggiornamenti risultano bloccati con il motivo, e `apply` ricontrolla lato server. Le rimozioni restano possibili.
- Tolta la riga di richiamo sopra le tab: resta il numero accanto a «Anomalie». Nuovo gruppo «Fermano il feedback e l'invio a Intervals.icu».
- Motivazione: sedute inviate con zone o soglie diverse arrivano all'atleta diverse da come sono state pensate; il richiamo ripeteva il numero della tab.
- Test: 196 unitari, 60 end-to-end.
- Docs: decisioni/0033 (nuova), decisioni/0031 (stato), design-ui, integrazioni, backend.

**2026-10-13 — Indicazioni separate nel testo per Intervals.icu, verifica di ritorno, rinvio quando cambia la conversione**
- Il testo inviato chiude ogni indicazione con `<!>`: «1000m @ ritmo gara 5K» non diventa più una durata di 1000 minuti. Verificato su un account di prova.
- Dopo ogni invio la struttura letta da Intervals.icu si confronta step per step con quella della seduta, con un avviso sullo scostamento.
- Nuova colonna `workout_sync.synced_hash` (migrazione 0012): una seduta torna «Da aggiornare» se ciò che PCoach invierebbe oggi è diverso da ciò che ha inviato. Al rilascio tornano da aggiornare solo le 11 sedute già inviate con numeri in un'indicazione; le altre ricevono l'impronta del nuovo formato.
- Preferenze di generazione: ripetute di corsa e nuoto di solito a distanza, bici a tempo, allunghi di circa 100 m; il cue non ripete durata o distanza. `PLAN_PROMPT_VERSION` 2.4.0.
- Motivazione: sedute di corsa con durate assurde su Intervals.icu, perché la distanza scritta nell'indicazione veniva letta come durata, senza alcun avviso.
- Test: 193 unitari, 58 end-to-end.
- Docs: decisioni/0032 (nuova), integrazioni, modello-dati, architettura.

**2026-10-12 — Tab «Anomalie» della scheda atleta**
- Nuova tab «Anomalie», con il conteggio nell'etichetta. Raggruppa le anomalie per ciò che fermano: il feedback settimanale (zone o soglie diverse da Intervals.icu, soglia mancante, feedback non preparato o non inviato) o l'invio a Intervals.icu (chiave non valida, sedute da verificare, invii non riusciti). Ogni anomalia ha la sua azione. Sopra le tab, una riga di richiamo con «Vedi le anomalie» sostituisce gli avvisi separati di zone e soglie (`ZoneAlignBanner.vue` rimosso, logica in `useAthleteAnomalies.ts`).
- Motivazione: gli avvisi in cima alla scheda stavano diventando troppi; il coach ha chiesto di raggrupparli per atleta.
- Test: 186 unitari, 58 end-to-end.
- Docs: decisioni/0031 (nuova), design-ui (tab Anomalie, richiamo), integrazioni, decisioni/0030.

**2026-10-12 — Durata degli step a distanza dalla soglia; soglie allineate con Intervals.icu**
- La durata degli step a distanza di corsa e nuoto si stima dal passo della zona, a partire dall'ultima soglia della scheda (passo di soglia, CSS) e dal modello di zone, come Intervals.icu. Le zone intermedie valgono il loro centro, Z1 il limite superiore, l'ultima zona quello inferiore. Prima si usava una velocità fissa (5:30/km, 2:00/100 m), che resta solo senza soglia e per la bici. La nuova stima vale per totali, barra, durata massima del giorno, controlli della generazione, prompt, abbinamento delle attività e feedback (`ANALYSIS_VERSION` 1.2.0).
- La scheda confronta passo di soglia, CSS e FTP con Intervals.icu (tolleranza 1 s/km, 1 s/100 m, 1 W) e propone «Aggiorna Intervals.icu» (azione `threshold_apply` di `intervals-sync`). Il feedback settimanale si ferma con soglie diverse o mancanti. «Soglia mancante» per corsa e nuoto praticati senza soglia.
- Motivazione: con ripetute a distanza veloci la stima fissa era troppo lunga (8×800 m a 4:00/km di soglia: 67' invece di circa 56') e segnava per errore le sedute «Da verificare» per la durata massima del giorno.
- Test: 186 unitari, 56 end-to-end.
- Docs: decisioni/0030 (nuova), integrazioni, backend, design-ui, limiti-roadmap.

**2026-10-12 — «Segna verificata» per le sedute già approvate «Da verificare»**
- Il pannello di una seduta già approvata con un avviso («Da verificare») mostra «Segna verificata» (o «Salva e segna verificata»). Il vincolo viene ricalcolato: se è ancora violato chiede conferma, altrimenti chiude l'avviso.
- Motivazione: il pulsante di approvazione esisteva solo per le bozze. Una seduta approvata, modificata e finita oltre la durata massima del giorno restava bloccata in «Da verificare», e quindi non si poteva più inviare a Intervals.icu.
- Test: 174 unitari, 52 end-to-end.
- Docs: design-ui (piede del pannello), modello-dati (`needs_review`).

**2026-10-12 — Feedback solo con zone allineate; sedute da verificare dopo un cambio di zone**
- Il feedback settimanale controlla le zone su Intervals.icu prima dell'analisi. Se non coincidono con la scheda si ferma («Zone non allineate con Intervals.icu…») e riparte con «Riprova».
- Cambiare il sistema di zone con un piano in corso chiede conferma. Se il coach procede, le sedute da svolgere della disciplina, da oggi compreso, tornano «Da verificare» con il motivo. Vale per ogni salvataggio della scheda: Profilo, uscita, «Salva e genera», «Usa N zone in PCoach».
- Test: 174 unitari, 50 end-to-end.

*Motivazione*: richiesta del coach: il feedback deve partire solo con i sistemi allineati, e le sedute pianificate con il vecchio sistema vanno ricontrollate a mano.
*Docs aggiornati*: [decisioni/0029](docs/decisioni/0029-zone-allineate-con-intervals.md), [backend.md](docs/backend.md), [integrazioni.md](docs/integrazioni.md), [modello-dati.md](docs/modello-dati.md), [limiti-roadmap.md](docs/limiti-roadmap.md).

**2026-10-12 — Zone allineate fra PCoach e Intervals.icu**
- All'apertura della scheda PCoach legge le zone dell'atleta su Intervals.icu. Se il numero di zone non coincide con la scheda, mostra un avviso con due scelte, entrambe con conferma: «Usa N zone in PCoach» oppure «Porta Intervals.icu a N zone».
- Nuova sezione «Zone su Intervals.icu» in Impostazioni: per potenza e FC della bici, passo di corsa e di nuoto, e per 3, 5 e 7 zone, un preset dalla letteratura (Coggan, Friel, Seiler) o limiti propri. I predefiniti sono i modelli più usati.
- `intervals-sync`: azioni `zones_read` e `zones_apply`. Migrazione `0011` (`app_settings.zone_models`).
- Test: 170 unitari, 48 end-to-end.

*Motivazione*: richiesta del coach di verificare, con la chiave di ogni atleta, che PCoach e Intervals.icu usino le stesse zone.
*Docs aggiornati*: [decisioni/0029](docs/decisioni/0029-zone-allineate-con-intervals.md), [integrazioni.md](docs/integrazioni.md), [backend.md](docs/backend.md), [architettura.md](docs/architettura.md), [modello-dati.md](docs/modello-dati.md), [sicurezza.md](docs/sicurezza.md), [limiti-roadmap.md](docs/limiti-roadmap.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-12 — Domini d'intensità del feedback per sistema di zone**
- `feedback_params` ha una coppia di soglie (intensità bassa e media) per ciascun sistema di zone: 3 zone Z1/Z2, 5 zone Z2/Z3, 7 zone Z2/Z4. Si modificano in Impostazioni, nel riquadro «Intensità bassa, media e alta per sistema di zone».
- L'analisi usa la coppia del sistema dell'atleta per disciplina, sia per la distribuzione dell'intensità sia per riconoscere le sedute di qualità; il contratto salva i domini usati. `ANALYSIS_VERSION` 1.1.0.
- Le soglie salvate prima valgono come quelle a 7 zone: per gli atleti attuali, tutti a 7 zone, il feedback non cambia.
- Nel Profilo il nuoto mostra «Sistema di zone: 7 zone» come campo non modificabile.
- Test: 157 unitari, 40 end-to-end.

*Motivazione*: decisione del coach di rendere le soglie modulari per atleta; con 3 zone la Z3 contava come intensità media.
*Docs aggiornati*: [decisioni/0028](docs/decisioni/0028-domini-d-intensita-per-sistema-di-zone.md), [integrazioni.md](docs/integrazioni.md), [backend.md](docs/backend.md), [modello-dati.md](docs/modello-dati.md), [limiti-roadmap.md](docs/limiti-roadmap.md), [design-ui.md](docs/design-ui.md).

**2026-10-12 — Job del feedback versionato, attesa della risposta a 150 s**
- Il job `weekly-feedback-hourly` è ora definito in una migrazione (`0010`) e aspetta la risposta della funzione fino a 150 s invece di 5.

*Motivazione*: al primo feedback reale (lunedì 12 ottobre, circa 35 s di lavoro, riuscito) la risposta risultava «Timeout of 5000 ms» in `net._http_response`, e l'esito del lunedì non era leggibile dal database.
*Docs aggiornati*: [backend.md](docs/backend.md), [architettura.md](docs/architettura.md).

**2026-10-11 — Contrasti, conferme e rifiniture**
- Testo d'avviso del tema chiaro più scuro (`--warning` `#8A5E00`, 5:1 sul suo sfondo) e nuovo token `--border-control` per i bordi dei campi (almeno 3:1); un test verifica i contrasti dei due temi.
- Le conferme non distruttive («Approva comunque», «Rigenera») hanno il pulsante primario, non rosso.
- Nella scheda, fuori dal Profilo, «Salva il profilo» compare solo con modifiche da salvare.
- Editor della struttura: «Sposta giù» anche dentro le ripetute. Generazione manuale: «Copia il prompt», e «Indietro» scarta la richiesta. Ripristinare le preferenze personalizzate chiede conferma.
- Test: 153 unitari, 38 end-to-end.

*Motivazione*: problemi U-12, U-16, U-21, U-25, U-26, U-31 dell'[audit UI/UX](docs/audit/2026-10-ux-e-usabilita/PCOACH_UX_AUDIT.md).
*Docs aggiornati*: [design-ui.md](docs/design-ui.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-11 — Aiuti contestuali dei campi tecnici**
- Nuovo componente `FieldHelp`: una riga d'aiuto sempre visibile e, se serve, «Come lo usa PCoach». Usato in Profilo (identità ed email, chiave Intervals.icu, volumi, soglie e sistema di zone, fattori di vita, periodizzazione, eventi, disponibilità, sedute a settimana, metodologia, note libere), Impostazioni (preferenze del piano, soglie del feedback con un esempio) e nel pannello della seduta (metrica dei target).
- I testi vivono in `help/fieldHelp.ts`; un test verifica che i dati dichiarati inviati a Claude siano nel contesto del prompt e quelli dichiarati riservati no.
- Test: 149 unitari, 38 end-to-end.

*Motivazione*: §7-§8 e problema U-13 dell'[audit UI/UX](docs/audit/2026-10-ux-e-usabilita/PCOACH_UX_AUDIT.md).
*Docs aggiornati*: [decisioni/0027](docs/decisioni/0027-aiuti-contestuali-dei-campi.md), [design-ui.md](docs/design-ui.md), [architettura.md](docs/architettura.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-11 — Misure per il tocco e orientamento libero della PWA**
- Su telefono e tablet (`pointer: coarse`) i campi hanno il testo a 16px, per evitare lo zoom di iOS al tocco, e pulsanti, campi, tab, chip e voci dell'elenco sono alti almeno 44px.
- Su schermi stretti «Prosegui il piano» e «Ripianifica da…» stanno affiancati nella barra del Piano.
- La PWA installata non è più bloccata in verticale.
- Test: 147 unitari, 38 end-to-end; misure verificate con emulazione touch a 320, 375, 430 e 768 px.

*Motivazione*: decisione D-UX-6 del coach e problemi U-15, U-20, U-22, U-23 dell'[audit UI/UX](docs/audit/2026-10-ux-e-usabilita/PCOACH_UX_AUDIT.md).
*Docs aggiornati*: [decisioni/0026](docs/decisioni/0026-touch-e-orientamento-pwa.md), [design-ui.md](docs/design-ui.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-11 — Sistema di zone dell'atleta effettivo, dati personali ridotti verso Claude**
- Il sistema di zone di corsa e bici (3, 5 o 7) entra nel prompt (`zone_per_disciplina`, con una regola fissa), nei controlli della proposta (sedute oltre il limite da verificare), nell'editor della struttura (solo quelle zone) e nel ricontrollo al salvataggio della seduta. Il nuoto usa 7 zone.
- A Claude vanno solo il nome di battesimo e l'età, non più cognome e anno di nascita (prompt 2.3.0).
- Test: 147 unitari, 38 end-to-end.

*Motivazione*: decisioni D-UX-3 e D-UX-7 del coach e problemi U-10, U-13 dell'[audit UI/UX](docs/audit/2026-10-ux-e-usabilita/PCOACH_UX_AUDIT.md).
*Docs aggiornati*: [decisioni/0025](docs/decisioni/0025-sistema-di-zone-e-dati-personali-a-claude.md), [integrazioni.md](docs/integrazioni.md), [modello-dati.md](docs/modello-dati.md), [design-ui.md](docs/design-ui.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md); corretta la §15 dell'audit.

**2026-10-11 — Interfaccia coerente con i dati usati**
- Schema di carico e scarico con due selettori (settimane di carico 1-8, di scarico 1-4); un valore salvato non riconosciuto è segnalato nel Profilo e prima di generare.
- La generazione usa la scheda salvata: con modifiche non salvate chiede «Salva e genera» o «Genera con i dati salvati».
- Fuso orario scelto da un elenco. Il feedback automatico ripiega su `Europe/Rome` se il fuso salvato non è valido, invece di fermarsi.
- «Genera la proposta» non accetta un secondo clic; gli avvisi della proposta sono in un riquadro con il conteggio.
- Feedback: per un atleta senza email il pulsante dice «Approva» con una nota; le valutazioni in preparazione si aggiornano da sole.
- Badge e filtro «Da verificare» al posto di «Struttura da verificare», che indicava anche i vincoli di disponibilità.
- Test: 145 unitari, 36 end-to-end.

*Motivazione*: decisioni D-UX-2 e D-UX-4 del coach e problemi U-03, U-04, U-05, U-06, U-09, U-11, U-17, U-18 dell'[audit UI/UX](docs/audit/2026-10-ux-e-usabilita/PCOACH_UX_AUDIT.md).
*Docs aggiornati*: [decisioni/0024](docs/decisioni/0024-interfaccia-coerente-con-i-dati-usati.md), [architettura.md](docs/architettura.md), [design-ui.md](docs/design-ui.md), [modello-dati.md](docs/modello-dati.md), [backend.md](docs/backend.md), [integrazioni.md](docs/integrazioni.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-11 — Navigazione con vue-router, modifiche non salvate protette, salvataggi falliti visibili**
- Atleta, vista della scheda, Impostazioni, pannello della seduta e dialoghi del piano stanno nell'URL (`vue-router`, cronologia a hash). Ricaricare o riaprire la PWA riporta alla stessa vista; «indietro» chiude pannelli e dialoghi.
- Lasciare una scheda o le Impostazioni con modifiche non salvate, o premere «Esci», chiede «Salva e continua», «Esci senza salvare» o «Resta». Alla chiusura della pagina compare l'avviso del browser.
- Dalle Impostazioni il clic sull'atleta già aperto torna alla sua scheda.
- Un salvataggio fallito della scheda dice «Scheda non salvata» e lascia la scheda modificata con «Salva» attivo; un atleta nuovo riceve l'id solo a salvataggio riuscito. Una scheda si elimina in locale solo dopo il database.
- Un errore di rete al salvataggio di una seduta lascia il pannello aperto con le modifiche; il toast d'errore sale sopra il piede di pannelli e dialoghi.
- Le Impostazioni mostrano «Modifiche non salvate»; il dialogo di conferma accetta più scelte e un pulsante non distruttivo.
- Test: 143 unitari, 22 end-to-end.

*Motivazione*: decisioni D-UX-1 e D-UX-5 del coach e problemi U-01, U-02, U-07, U-14, U-19 dell'[audit UI/UX](docs/audit/2026-10-ux-e-usabilita/PCOACH_UX_AUDIT.md).
*Docs aggiornati*: [decisioni/0023](docs/decisioni/0023-navigazione-router-modifiche-non-salvate.md), [architettura.md](docs/architettura.md), [design-ui.md](docs/design-ui.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-11 — Gare e tapering calcolati da PCoach, controlli sulla proposta**
- Ogni evento target ha le settimane di tapering (predefinite per priorità: A 2, B 1, C 0) e, facoltativo, il calo del volume. PCoach calcola le fasi «tapering» e «gara», sospende il ciclo e, dopo una gara A, lo fa ripartire da «carico 1»; il calendario indica il giorno della gara (prompt 2.2.0).
- La proposta mostra avvisi per le settimane con un numero di sedute diverso da quello dell'atleta o con una variazione di volume fuori dalla fase.
- Le sedute con struttura incompleta arrivano «da verificare»; nel pannello, salvare ricontrolla disponibilità e durata e approvare nonostante un vincolo chiede conferma.
- Test: 143 unitari, 8 end-to-end.

*Motivazione*: decisioni D-02 e D-03 del coach e problemi E-12, E-13, E-15 dell'[audit](docs/audit/2026-10-generazione-e-feedback/PCOACH_GENERATION_AND_FEEDBACK_AUDIT.md).
*Docs aggiornati*: [decisioni/0022](docs/decisioni/0022-gare-tapering-controlli-proposta.md), [integrazioni.md](docs/integrazioni.md), [modello-dati.md](docs/modello-dati.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-11 — Esito e RPE sulle sedute svolte, analisi settimanali nella generazione**
- Una seduta riconosciuta come svolta salva esito, rapporto svolto/prescritto e dati dell'attività (minuti, metri, carico, RPE); sotto la soglia di completamento è «Svolta in parte», con un filtro nello storico (migrazione `0009`).
- All'apertura della scheda i dati delle sedute già svolte negli ultimi 14 giorni si rileggono: un RPE inserito più tardi arriva in PCoach.
- L'anteprima di «Sincronizza settimana» usa la stessa regola di abbinamento dell'apertura della scheda e del feedback.
- La generazione riceve esito, minuti svolti e RPE delle sedute approvate recenti (non più le bozze) e un riepilogo calcolato delle ultime due analisi settimanali, anche non approvate (prompt 2.1.0).
- Corretto in `claude-proxy` il separatore fra i blocchi di testo della risposta, rotto dalla modifica precedente e mai pubblicato.
- Test: 135 unitari, 8 end-to-end.

*Motivazione*: decisioni D-09 e D-10 del coach e problemi E-21, E-26 dell'[audit](docs/audit/2026-10-generazione-e-feedback/PCOACH_GENERATION_AND_FEEDBACK_AUDIT.md).
*Docs aggiornati*: [decisioni/0021](docs/decisioni/0021-esito-rpe-sedute-feedback-nel-piano.md), [modello-dati.md](docs/modello-dati.md), [integrazioni.md](docs/integrazioni.md), [backend.md](docs/backend.md), [architettura.md](docs/architettura.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-11 — Feedback: sempre il lunedì, valutazione anticipata sostituita, reinvio a scelta**
- Il feedback automatico parte sempre il lunedì per la settimana appena conclusa; in Impostazioni si sceglie solo l'ora.
- Una valutazione preparata durante la settimana e non ancora approvata viene sostituita da quella del lunedì (nuova revisione).
- «Rigenera» su un feedback già inviato chiede conferma; all'approvazione della nuova versione il coach sceglie se inviarla (azione `approve` con `send`).
- Test: 132 unitari, 8 end-to-end.

*Motivazione*: decisioni D-07, D-08 e D-11 del coach e problemi E-10, E-11, E-25 dell'[audit](docs/audit/2026-10-generazione-e-feedback/PCOACH_GENERATION_AND_FEEDBACK_AUDIT.md).
*Docs aggiornati*: [decisioni/0019](docs/decisioni/0019-feedback-analisi-deterministica-approvazione.md), [backend.md](docs/backend.md), [architettura.md](docs/architettura.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-11 — Generazione: regole nel codice, preferenze del coach, prompt salvato e modelli ammessi**
- Il prompt della generazione è diviso in istruzioni di sistema (regole fisse e formato nel codice, poi le preferenze metodologiche del coach) e messaggio con i dati dell'atleta, il calendario, il motivo e le sedute fisse, sempre presenti. In Impostazioni si modificano solo le preferenze, con un pulsante per ripristinarle.
- Preferenze e tono del feedback uguali al predefinito si salvano vuoti; il salvataggio delle impostazioni è bloccato se il caricamento non è riuscito.
- Ogni generazione salva il prompt inviato, la versione, `max_tokens`, il modello effettivo, `stop_reason` e i token (migrazione `0008`).
- Modello scelto da un elenco chiuso (`_shared/claude/models.ts`), applicato anche da `claude-proxy` e `weekly-feedback`.
- L'app non rilegge più la chiave di Claude; `claude-proxy` accetta solo il coach e limita `max_tokens`. `apply_plan_generation` rifiuta una data di partenza passata.
- «Attività abituale»: preferenza per Claude, non vincolo (schema e prompt allineati).
- Test: 129 unitari, 8 end-to-end.

*Motivazione*: decisioni D-01, D-04 e D-06 del coach e problemi E-01, E-02, E-03, E-04, E-06, E-18 dell'[audit](docs/audit/2026-10-generazione-e-feedback/PCOACH_GENERATION_AND_FEEDBACK_AUDIT.md).
*Docs aggiornati*: [decisioni/0020](docs/decisioni/0020-generazione-istruzioni-separate-tracciabilita.md), [integrazioni.md](docs/integrazioni.md), [backend.md](docs/backend.md), [modello-dati.md](docs/modello-dati.md), [sicurezza.md](docs/sicurezza.md), [architettura.md](docs/architettura.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-11 — Correzioni puntuali dall'audit della generazione e del feedback**
- Feedback: il controllo dei giorni della settimana nel testo usa l'anno giusto anche nelle settimane a cavallo d'anno (prima «venerdì 1 gennaio 2027» risultava sbagliato).
- Generazione: l'email dell'atleta non è più inviata a Claude; i segnaposto scritti nei dati dell'atleta restano testo; il JSON si legge anche con testo intorno senza blocco di codice.
- Una proposta salvata che parte da una data passata non si riprende più: viene scartata con un avviso. Le richieste senza risposta da oltre 30 minuti si chiudono come fallite.
- La pubblicazione su GitHub Pages esegue prima i test unitari. Test: 127.

*Motivazione*: problemi E-05, E-07 (decisione D-05), E-09, E-16, E-17, E-19 ed E-22 dell'[audit](docs/audit/2026-10-generazione-e-feedback/PCOACH_GENERATION_AND_FEEDBACK_AUDIT.md).
*Docs aggiornati*: [integrazioni.md](docs/integrazioni.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-11 — Audit della generazione dei piani e del feedback settimanale**
- Nuovo documento `docs/audit/2026-10-generazione-e-feedback/PCOACH_GENERATION_AND_FEEDBACK_AUDIT.md`: flussi effettivi, chiamate a Claude, payload e provenienza dei dati, prompt e configurazioni, rischi di modifica, dominio, test, problemi verificati, decisioni del coach (D-01…D-11) e piano di intervento. Verifiche in sola lettura sul database di produzione. Nessuna modifica al codice o ai dati.

*Motivazione*: sapere con esattezza cosa riceve Claude e dove una modifica può rompere la generazione o il feedback, prima di intervenire. Fra i problemi: prompt della generazione non salvato, template che può togliere a Claude il profilo dell'atleta, feedback incompatibile con i modelli più recenti, proposte riprese con data passata, validazione dei giorni errata a cavallo d'anno.
*Docs aggiornati*: [docs/audit/2026-10-generazione-e-feedback/](docs/audit/2026-10-generazione-e-feedback/PCOACH_GENERATION_AND_FEEDBACK_AUDIT.md).

**2026-10-11 — Sedute svolte riconosciute all'apertura della scheda**
- Aprendo un atleta, l'app legge da Intervals.icu le attività degli ultimi 14 giorni e segna come svolte le sedute approvate abbinate con certezza: evento abbinato su Intervals.icu, oppure stesso giorno e stessa disciplina con una sola coppia possibile.
- La regola è unica (`_shared/feedback/completion.ts`) e vale anche per l'analisi del feedback (`weekly-feedback` versione 17).
- Test: 120 unitari.

*Motivazione*: prima una seduta risultava svolta solo aprendo «Sincronizza settimana» o con l'analisi del lunedì; nel frattempo appariva «Non registrata».
*Docs aggiornati*: [decisioni/0019](docs/decisioni/0019-feedback-analisi-deterministica-approvazione.md), [modello-dati.md](docs/modello-dati.md), [integrazioni.md](docs/integrazioni.md), [architettura.md](docs/architettura.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-11 — Feedback settimanale: analisi deterministica, valutazioni con stati e approvazione del coach**
- **Analisi in PCoach** (`supabase/functions/_shared/feedback/`):
  - periodo da lunedì a domenica;
  - solo sedute approvate;
  - attività normalizzate: disciplina, dati non disponibili via API, doppioni;
  - abbinamento a regole con confidenza: evento abbinato su Intervals.icu, stesso giorno, ordine, seduta frazionata, spostamento, sostituzione;
  - esiti «non registrata» e «dato non disponibile» al posto di «non svolta»;
  - metriche con numeratori e denominatori, distribuzione dell'intensità nella stessa metrica, confronto con la settimana precedente solo se significativo;
  - RPE, HRV, frequenza a riposo e sonno con la loro copertura;
  - anomalie e limitazioni.
- **Claude scrive soltanto**:
  - riceve il contratto calcolato e risponde con uno strumento a schema fisso;
  - gli argomenti di interpretazioni e raccomandazioni sono limitati a quelli consentiti per la settimana;
  - il server valida riferimenti, affermazioni vietate, giorni della settimana e limitazioni;
  - un output non valido non diventa un feedback.
- **Tabella `weekly_reviews`** (migrazione `0007`, applicata in produzione):
  - stati da `pending` a `approved`;
  - idempotenza con indici unici e blocco a tempo durante l'elaborazione;
  - rigenerazione come nuova revisione;
  - istantanea dei dati usati, modello e hash del template;
  - consegna dell'email con nuovi tentativi.

  `weekly_feedback_log` è stato rimosso dalla scheda (schema 1.6.0): era vuoto per tutti gli atleti.
- **Approvazione del coach**:
  - nella Panoramica ci sono esiti delle sedute, limitazioni, sintesi, testo modificabile, «Approva e invia», «Rigenera», «Riprova» e «Prepara il feedback» per una settimana a scelta;
  - l'email parte solo dopo l'approvazione.
- **Esecuzione in produzione**: lunedì alle 08:00, sulla settimana appena conclusa. L'email, spenta durante il lavoro, è riattivata.
- **Soglie del feedback modificabili** in Impostazioni (`app_settings.feedback_params`).
- **Percentuali di carico e scarico per atleta** nella Metodologia: valgono nel calendario del prompt del piano (`variazione_carico`) e nel confronto fra settimane del feedback.
- **Altre correzioni**:
  - le sedute abbinate con certezza risultano svolte anche nel piano;
  - «Non svolta» diventa «Non registrata»;
  - il carico si risincronizza sugli ultimi 14 giorni;
  - `intervals-sync` salva l'orario di svolgimento in UTC.
- **Test**: 118 unitari e 8 end-to-end.
- **Prova in produzione**: valutazione della settimana 5-11 ottobre di un atleta, con dati reali, poi eliminata.

*Motivazione*: audit del feedback ([docs/audit/2026-10-feedback/](docs/audit/2026-10-feedback/07-executive-summary.md)) e decisioni del coach:
- approvazione prima dell'invio;
- esecuzione il lunedì mattina;
- soglie modificabili;
- percentuali di carico per atleta;
- uso dei dati RPE già presenti su Intervals.icu.

*Docs aggiornati*: [decisioni/0019](docs/decisioni/0019-feedback-analisi-deterministica-approvazione.md) (nuova), [decisioni/0008](docs/decisioni/0008-feedback-automatico-schedulato.md) (superata), [backend.md](docs/backend.md), [integrazioni.md](docs/integrazioni.md), [modello-dati.md](docs/modello-dati.md), [architettura.md](docs/architettura.md), [design-ui.md](docs/design-ui.md), [sicurezza.md](docs/sicurezza.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md), [limiti-roadmap.md](docs/limiti-roadmap.md).

**2026-10-11 — Audit del feedback settimanale**
- Nuova cartella `docs/audit/2026-10-feedback/` con sette documenti: stato attuale e problemi verificati, modello di dominio del feedback endurance, contratto dati, abbinamento e metriche, strategia di test, architettura raccomandata e piano, sintesi. Nessuna modifica al codice o ai dati.

*Motivazione*: verificare se il feedback confronta i dati corretti prima di riprogettarlo. L'audit ha trovato, fra l'altro, un periodo di 8 giorni, le bozze incluse, l'abbinamento delegato a Claude e l'invio all'atleta senza revisione.
*Docs aggiornati*: [CLAUDE.md](CLAUDE.md) (mappa), [docs/audit/2026-10-feedback/](docs/audit/2026-10-feedback/07-executive-summary.md).

**2026-10-11 — Ciclo di carico aggiunto ai due piani attivi generati prima dell'ancoraggio**
- In produzione, nei piani attivi di due atleti (schema 3:1), aggiunto `cycle_week` a ogni settimana di `weeks_meta`, contato dalla prima settimana del piano: 1-4 e 1-4-1-4. Gli scarichi già salvati coincidono.
- Nel piano che inizia domenica 11 ottobre, con una seduta approvata in quel giorno, aggiunta la settimana del 5 ottobre come «Raccordo», senza `cycle_week`, come la salverebbe oggi il codice.
- Nessuna seduta modificata.

*Motivazione*: senza `cycle_week` una ripianificazione a metà piano sarebbe ripartita da «carico 1» invece che dalla settimana in corso. Verificato con `planWeeks` e `cycleAnchor` su prosecuzione e ripianificazione di entrambi i piani.
*Docs aggiornati*: nessuno oltre al changelog.

**2026-10-11 — «Prosegui il piano» distinto da «Ripianifica»**
- Nel piano, con sedute attive, due azioni: «Prosegui il piano» aggiunge settimane dopo la fine del piano attivo senza sostituire nulla (`continueFromDate`); «Ripianifica da…» sostituisce le sedute da una data. Il dialogo cambia titolo, testi e campi secondo l'azione e riapre una proposta in sospeso nel modo in cui era stata chiesta.
- Nuovo tipo di generazione `continue` (migrazione `0006_generation_kind_continue.sql`, applicata in produzione).
- Test: 72 unitari.

*Motivazione*: con il limite di 4 settimane, proseguire il piano passava da «Ripianifica», con la domanda «Cosa è cambiato» e le sedute da mantenere. Il coach ha fatto notare che proseguire non è ripianificare.
*Docs aggiornati*: [modello-dati.md](docs/modello-dati.md), [backend.md](docs/backend.md), [architettura.md](docs/architettura.md), [integrazioni.md](docs/integrazioni.md), [design-ui.md](docs/design-ui.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md), [decisioni/0018](docs/decisioni/0018-generazione-a-finestre-ciclo-ancorato.md).

**2026-10-11 — Generazione di al massimo 4 settimane, con il ciclo di carico calcolato da PCoach**
- Eliminata la generazione a parti: una generazione copre al massimo 4 settimane, in una sola chiamata (`MAX_PLAN_WEEKS`); le successive si pianificano con «Ripianifica».
- Nuovo `domain/planWeeks.ts`: PCoach calcola numero e fase del ciclo di ogni settimana (da lunedì) dallo schema dell'atleta e li passa a Claude nel calendario. Li salva in `weeks_meta` (`is_deload`, `cycle_week`), che fa da ancora per la generazione successiva o per una ripianificazione a metà ciclo.
- Le regole sulle fasi sono nel template predefinito, modificabile in Impostazioni; la proposta tiene una sola voce per settimana.
- In produzione: cancellate su richiesta del coach tutte le sedute, il piano e le generazioni di un atleta. Rimossi da Intervals.icu gli 8 eventi creati da PCoach.
- Test: 71 unitari.

*Motivazione*: il piano di 12 settimane generato a parti rispettava il ciclo 3:1 solo in parte (settimane 1-3 in calo, settimana 11 già scaricata, nuoto dimezzato dalla 3), perché ogni parte deduceva da sola la posizione nel ciclo. Una finestra breve con il ciclo calcolato e ancorato al piano è più semplice e verificabile.
*Docs aggiornati*: [integrazioni.md](docs/integrazioni.md), [modello-dati.md](docs/modello-dati.md), [architettura.md](docs/architettura.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md), [decisioni/0018](docs/decisioni/0018-generazione-a-finestre-ciclo-ancorato.md).

**2026-10-10 — Blocchi di 2 settimane e risposta di Claude compatta**
- Blocchi di generazione da 3 a 2 settimane, con `max_tokens` di 4000 per settimana più 2000 (`blockMaxTokens`).
- Il formato richiesto a Claude chiede JSON compatto, una seduta per riga, senza campi null o vuoti.
- In un piano a blocchi, `plan_name` descrive il piano intero.

*Motivazione*: un piano di 10 settimane si fermava con «Risposta di Claude troncata per limite di token». Il primo blocco, 3 settimane e 16 sedute di un triatleta, ha superato i 7400 token concessi, con JSON indentato e pieno di campi null.
*Docs aggiornati*: [integrazioni.md](docs/integrazioni.md).

**2026-10-10 — Generazione dei piani lunghi a blocchi**
- La generazione chiede a Claude blocchi consecutivi di al massimo 3 settimane, in sequenza, e ne riunisce le risposte in un'unica proposta (`domain/planBlocks.ts`). Ogni blocco conosce la sua posizione nel piano e le sedute proposte nei blocchi precedenti. Il dialogo mostra la parte in corso.
- L'errore 546 di `claude-proxy` è spiegato al coach come superamento del tempo massimo.
- Test: 66 unitari.

*Motivazione*: un piano di 10 settimane falliva con «Errore proxy (546)». Dai log, Supabase interrompe `claude-proxy` dopo 150 secondi (`WallClockTime`), e Claude impiega circa 25 secondi per settimana (4 settimane: 101 s). Oltre 5 settimane la chiamata unica non poteva riuscire.
*Docs aggiornati*: [integrazioni.md](docs/integrazioni.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-10 — Rimossa la migrazione nome/cognome dello schema 1.4.0**
- Eliminata `app/src/schema/migrations/`: la migrazione euristica `identitySplit.ts`, il suo test e il punto d'ingresso `migrateProfile`.
- Lo store atleti carica le schede così come sono, senza l'avviso «Nome e cognome separati automaticamente».
- Verificato in produzione che tutte e 4 le schede sono alla versione 1.5.0 con `nome` e `cognome` separati e senza il vecchio campo `name`.
- Test: 62 unitari.

*Motivazione*: tutte le schede erano già state corrette; la migrazione non aveva più nulla da fare.
*Docs aggiornati*: [architettura.md](docs/architettura.md), [modello-dati.md](docs/modello-dati.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md), [decisioni/0006](docs/decisioni/0006-modello-dati-identita-e-sync-automatica.md).

**2026-10-10 — Pulizia: atleti senza piani generati, rimozione del codice legacy e dei backup**
- **Dati in produzione**: cancellati piani, generazioni, sedute, cronologia e i 2 feedback settimanali dei 4 atleti, e `training_plan` dalle schede. Profilo, soglie, carico CTL/ATL, vincoli e chiavi sono rimasti. Le schede passano a `schema_version` 1.5.0.
- **Intervals.icu**: rimossi dal calendario di un atleta gli eventi creati da PCoach (7 eliminati, 7 già assenti), lasciando quelli creati fuori da PCoach. Cancellati i backup nello schema `private`.
- **Codice e database**: tolti `legacyPlanToImport`, l'import all'avvio, la funzione SQL `import_legacy_plan`, la colonna `workouts.legacy`, il tipo `legacy_import` (migrazione `0005_remove_legacy_import.sql`), il ripiego di `weekly-feedback` sul vecchio piano (ripubblicata) e la definizione di `training_plan` nello schema della scheda. La lettura degli step accetta solo il formato v2.
- **Test**: 69 unitari.

*Motivazione*: richiesta del coach, a funzionamento verificato, di ripartire da una condizione pulita e semplificare il progetto.
*Docs aggiornati*: [architettura.md](docs/architettura.md), [backend.md](docs/backend.md), [modello-dati.md](docs/modello-dati.md), [limiti-roadmap.md](docs/limiti-roadmap.md), [sicurezza.md](docs/sicurezza.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md), [decisioni/0017](docs/decisioni/0017-sedute-entita-proprie-sincronizzazione-intervals.md).

**2026-10-10 — Giorni delle sedute: calendario esplicito per Claude e controllo dei vincoli**
- Nel prompt di generazione, nuovo segnaposto `{{calendario_json}}`: ogni data del periodo con giorno della settimana, disponibilità, durata massima e attività abituale. Claude restituisce `date` e `day`.
- `parseProposal` porta la data al giorno indicato se non coincidono. Segna inoltre «da verificare» le sedute in giorni non disponibili o oltre la durata massima del giorno (`domain/availability.ts`), con il motivo mostrato nell'anteprima.
- Nell'import dei piani salvati vale il giorno e non la data.
- In produzione, 29 sedute importate di 2 atleti sono state riportate di un giorno indietro, al giorno del piano originale, con una nota nella cronologia di ciascuna.
- Test: 75 unitari.

*Motivazione*: molte sedute risultavano spostate di un giorno in avanti e una rigenerazione non rispettava la disponibilità. Claude sbaglia il calcolo del giorno della settimana a partire da una data, e l'import aveva dato ragione alla data.
*Docs aggiornati*: [integrazioni.md](docs/integrazioni.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md), [decisioni/0017](docs/decisioni/0017-sedute-entita-proprie-sincronizzazione-intervals.md).

**2026-10-10 — Filtro «Struttura da verificare» nello Storico della tab Piano**
Nuovo chip nello Storico per le sedute attive con `needs_review`, cioè quelle importate con un target non riconoscibile o senza durata, che non si possono inviare a Intervals.icu finché non vengono corrette.
*Motivazione*: dopo l'import dei piani esistenti 4 sedute su 237 richiedevano una correzione e si potevano trovare solo scorrendo le settimane.
*Docs aggiornati*: [design-ui.md](docs/design-ui.md).

**2026-10-10 — Sedute come entità proprie: tab Piano, rigenerazione controllata, «Sincronizza settimana» con Intervals.icu**
Le sedute escono dalla scheda e passano in tabelle proprie (`0004_workouts.sql`: `training_plans`, `plan_generations`, `workouts`, `workout_sync`, `workout_events`). Ogni seduta ha identità stabile, revisione gestita da trigger, cronologia e tre stati separati: approvazione, esecuzione, sincronizzazione.
- **Tab Piano** con vista per settimana e storico filtrabile, pannello della seduta con editor della struttura (step e ripetute) e anteprima del testo per Intervals.icu, approvazione singola o della settimana, annullamento e ripristino.
- **«Genera il piano» / «Ripianifica da…»**: data di ripartenza, sedute da mantenere, motivo; proposta di Claude salvata, anteprima delle differenze, applicazione in un'unica transazione (`apply_plan_generation`).
- **Nuovo formato di risposta di Claude** (solo zone, struttura v2) e nuovi segnaposto del prompt. Il template salvato è stato sostituito dal nuovo predefinito, con backup di quello precedente.
- **«Sincronizza settimana»** con la nuova Edge Function `intervals-sync`: anteprima delle operazioni, conflitti, rimozioni preselezionate ma da confermare, esito per riga, nuovi tentativi, riconciliazione contro i doppioni.
- **Metrica dei target**: bici in potenza con FTP, altrimenti FC; corsa e nuoto in zone di passo.
- **Import** una tantum e idempotente dei piani salvati nella scheda, con sedute approvate e `needs_review` sui target non riconoscibili. `weekly-feedback` legge le tabelle.
- **Correzioni e codice condiviso**: corretto `addDaysISO`, che in UTC+2 restituiva il giorno sbagliato. Codice condiviso tra app ed Edge Function in `supabase/functions/_shared/workouts/` (alias `@shared`). Migrazione baseline versionata di `athletes` e `app_settings`.
- **Rimossi** `PlanView`, `PlanWeekBlock`, `PlanSessionCard`, `planViewModel` e `usePlanWeeksUi`.
- **Test**: 69 test unitari in 8 file e Playwright con 3 flussi end-to-end su desktop e mobile.

*Motivazione*: una nuova generazione sostituiva il piano senza storico; non si poteva ripianificare da una data mantenendo parte del lavoro; non esisteva sincronizzazione verso Intervals.icu e il formato delle sedute non era convertibile.
*Docs aggiornati*: [architettura.md](docs/architettura.md), [modello-dati.md](docs/modello-dati.md), [backend.md](docs/backend.md) (anche: `athletes.id` è text, non uuid), [integrazioni.md](docs/integrazioni.md) (anche: trigger di sincronizzazione del carico corretti sul codice), [design-ui.md](docs/design-ui.md), [sicurezza.md](docs/sicurezza.md), [limiti-roadmap.md](docs/limiti-roadmap.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md), [decisioni/0017](docs/decisioni/0017-sedute-entita-proprie-sincronizzazione-intervals.md), [decisioni/0007](docs/decisioni/0007-plan-view-model-puro.md) (superata).

**2026-10-10 — Revisione della UI: dati al centro, scheda in Panoramica e Profilo, conformità alle regole di design**
Scheda atleta divisa in due viste (Panoramica: carico e forma, piano, feedback; Profilo: dati dell'atleta, esporta/elimina) con header sticky e "Salva" sempre raggiungibile; soglie unificate con selettore di disciplina. Sezioni piatte e un solo livello di card; sessioni del piano come righe dentro la settimana. Nuovi token per scala tipografica, spaziature e raggi; Z3 e Z7 ricolorate, badge "Scarico" neutro, grafico del carico ridisegnato (CTL in inchiostro, ATL sottile, TSB come banda attorno allo zero, allenamenti in una striscia separata, asse y e valori attuali in legenda). Sidebar con nome per intero (va a capo invece di essere troncato) e, sotto, discipline e ultimo TSB al posto dell'ID; righe come `<button>`. Stato vuoto senza pulsanti che ripetono i comandi della sidebar o dell'hamburger mobile. Toast di errore persistenti con chiusura e regioni live (`showToast(msg, "error")`, `showResultToast`); `ConfirmDialog` modale con focus trap, Esc ed etichetta di conferma obbligatoria. Icone Lucide per le discipline, etichette associate ai campi, date in italiano (`formatDate`), periodizzazione e discipline come testo leggibile, testi di stati vuoti ed errori riscritti. Corretti l'header sticky (non funzionava per l'`overflow` di `.main`) e la sovrapposizione dell'hamburger su mobile.
*Motivazione*: la scheda seguiva l'ordine dei dati invece del lavoro del coach; diverse regole di `design-ui.md` (tastiera, toast, dialog, icone) non erano rispettate dal codice; il linguaggio visivo era generico e i colori avevano più significati.
*Docs aggiornati*: [design-ui.md](docs/design-ui.md), [architettura.md](docs/architettura.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md), [decisioni/0016](docs/decisioni/0016-direzione-visiva-dati-al-centro.md).

**2026-10-10 — Cleanup README e formattazione markdown in sicurezza.md**
Eliminato `app/README.md` in quanto ridondante rispetto a `docs/sviluppo-deploy.md` e `CLAUDE.md`; rimossa la riga "Quando leggerlo" da `README.md` per mantenere la descrizione del progetto pulita e diretta. Aggiunta riga vuota prima dell'elenco puntato nella sezione chiamanti Edge Function in `docs/sicurezza.md`.
*Motivazione*: rimozione di ridondanze nel rispetto della regola 2 di CLAUDE.md ("una sola casa per ogni informazione") e corretto parsing della sintassi Markdown.
*Docs aggiornati*: [README.md](README.md), [sicurezza.md](docs/sicurezza.md), rimosso `app/README.md`.

**2026-10-10 — Allineamento dei docs al codice e alle regole di CLAUDE.md**
`design-ui.md`: tabella dei token riallineata a `tokens.css` (rimossi `--bg-elevated`, `--success`, `--chart-tsb`, `--radius`, `--shadow`, `--font-size-*`, `--space-*`, che non esistono; aggiunti `--surface`, `--surface-2`, `--accent-contrast`, `--focus`, `--danger-bg`, `--warning-bg`, `--zone-*`, `--font-ui`, `--font-mono`); tipografia e spaziatura descritte come valori in px diretti; rimosso il componente "Card", che non esiste (il pannello è la classe `section.block`); corretti il layout della sidebar e l'intervallo delle zone (Z1-Z7). `sicurezza.md`: eliminato il riferimento allo stato precedente. ADR 0009: corretto il link al changelog. Rimossa `docs/athlete_profile.schema.json`, copia identica e non referenziata di `app/src/schema/athlete_profile.schema.json`, che resta l'unica fonte di verità. `README.md` e `app/README.md`: aggiunta la riga "Quando leggerlo"; il secondo non contiene più il testo del template Vite ma rimanda ai docs.
*Motivazione*: regole 1, 2, 5 e 7 di CLAUDE.md (solo stato attuale nei file di stato, una sola casa per ogni informazione, riga "Quando leggerlo", correzione sul posto dei docs disallineati dal codice).
*Docs aggiornati*: [design-ui.md](docs/design-ui.md), [sicurezza.md](docs/sicurezza.md), [decisioni/0009](docs/decisioni/0009-rifinitura-mobile-fase-8.md), [README.md](README.md), [app/README.md](app/README.md).

**2026-10-10 — Barra del titolo PWA desktop senza nome, con linea di separazione (Window Controls Overlay)**
Aggiunto `display_override: ['window-controls-overlay']` al manifest (`vite.config.ts`). Nuovo token `--titlebar-h` (`tokens.css`) e fascia di trascinamento `body::before` con sfondo `--surface` e linea inferiore di 1px in `--border` (`base.css`), attiva solo in quella modalità. Altezze `100vh`, sidebar sticky, drawer/toggle/backdrop mobile e schermate di caricamento/login (`App.vue`, `LoginView.vue`) adeguate a `--titlebar-h`.
*Motivazione*: togliere il nome dell'app dalla barra di trascinamento di Windows e distinguere la barra dal resto dell'interfaccia con una linea dello stesso colore dei bordi della sidebar.
*Docs aggiornati*: [design-ui.md](docs/design-ui.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md), [decisioni/0015](docs/decisioni/0015-barra-titolo-window-controls-overlay.md).

**2026-10-09 — Icona app e favicon ritagliate in formato circolare**
Rigenerate `app/public/favicon.png` (32×32 px), `app/public/icons/icon-192.png` (192×192 px) e `app/public/icons/icon-512.png` (512×512 px) con maschera circolare e trasparenza negli angoli (anti-aliasing tramite supersampling).
*Motivazione*: richiesta del coach di visualizzare l'immagine dell'app e la favicon in forma circolare.
*Docs aggiornati*: [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-09 — Nuova icona app (favicon + icone PWA)**
Icona dell'app sostituita con un'immagine gradiente multicolore personalizzata. Generati `app/public/favicon.png` (32×32 px, usato come favicon del browser), `app/public/icons/icon-192.png` e `app/public/icons/icon-512.png` (icone PWA per manifest e `apple-touch-icon`). `index.html` aggiornato: `<link rel="icon">` punta ora a `favicon.png` (PNG) invece di `favicon.svg`.
*Motivazione*: allineare l'identità visiva dell'app all'immagine scelta dal coach.
*Docs aggiornati*: [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-09 — Bump GitHub Actions a runtime Node.js 24**
`actions/checkout` v4→v7, `actions/setup-node` v4→v7, `actions/upload-pages-artifact` v3→v5, `actions/deploy-pages` v4→v5 in `.github/workflows/deploy.yml`.
*Motivazione*: GitHub ha deprecato il runtime Node.js 20 su tutte le runner; le action precedenti venivano forzate su Node.js 24 generando warning nei log di CI/CD.
*Docs aggiornati*: [sviluppo-deploy.md](docs/sviluppo-deploy.md).

**2026-10-09 — Allineamento colore barra PWA allo sfondo sidebar**
`theme-color` in `index.html` impostato tramite due meta tag con `prefers-color-scheme: dark/light` (`#1C2025` / `#FFFFFF`), corrispondenti al token `--surface` (sfondo della sidebar) per garantire continuità visiva verticale. `theme_color` e `background_color` nel manifest (`vite.config.ts`) impostati su `#1C2025`.
*Motivazione*: creare continuità cromatica diretta tra la barra del titolo della finestra PWA e la testata della sidebar sia in modalità scura che in modalità chiara.
*Docs aggiornati*: [design-ui.md](docs/design-ui.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md), [decisioni/0013](docs/decisioni/0013-pwa-manifest-only.md), [decisioni/0014](docs/decisioni/0014-colore-finestra-pwa-continuita-sidebar.md).

**2026-10-09 — Iconografia unificata (lucide-vue-next) e rimozione tooltip nativi**
Introdotta la libreria `lucide-vue-next` come dipendenza in `app/package.json` per uniformare l'iconografia dell'interfaccia ed eliminare glifi Unicode, emoji e SVG inline: icone `Settings` e `LogOut` nella sidebar (`AthleteSidebar.vue`), `X` per l'eliminazione atleta e `UserPlus` per la card nuovo atleta, `Menu` per il toggle mobile (`App.vue`), `User` per il placeholder, `Eye`/`EyeOff` per il toggle password (`PasswordField.vue`) e `ChevronDown`/`ChevronRight` per le sezioni comprimibili del piano (`PlanWeekBlock.vue`). Contestualmente rimossi gli attributi `title`/`:title` a favore di `aria-label` su tutti i controlli a icona e sull'icona disciplina in `PlanSessionCard.vue` per evitare la comparsa di tooltip nativi del browser al passaggio del puntatore preservando la piena accessibilità; armonizzata la label del bottone impostazioni in `AthleteSidebar.vue` e corretto un riferimento documentale obsoleto in `SettingsPanel.vue`.
*Motivazione*: garantire coerenza stilistica e dimensionale nell'iconografia UI, prevenire tooltip nativi ridondanti sui comandi visuali e mantenere piena accessibilità assistiva.
*Docs aggiornati*: [architettura.md](docs/architettura.md), [design-ui.md](docs/design-ui.md).

**2026-10-09 — PWA installabile (manifest + icone)**
Aggiunta configurazione `vite-plugin-pwa` in `vite.config.ts` con manifest Web App (nome, colori brand, `start_url`/`scope` relativi alla base `/PCoach/`, icone 192×512 px). Nessun Service Worker attivo (`selfDestroying: true`): l'app è installabile dalla schermata home ma non funziona offline. Aggiunti meta tag PWA in `index.html` (`theme-color`, `apple-mobile-web-app-*`, `apple-touch-icon`). Icone PNG generate in `app/public/icons/`.
*Motivazione*: rendere l'app aggiungibile alla schermata home su mobile/desktop senza barra del browser, con il minimo di complessità (nessuna strategia offline da gestire).
*Docs aggiornati*: [architettura.md](docs/architettura.md), [sviluppo-deploy.md](docs/sviluppo-deploy.md), [decisioni/0013](docs/decisioni/0013-pwa-manifest-only.md).

**2026-10-08 — Hardening: `is_coach()` in schema `private`**
`public.is_coach()` spostata in `private.is_coach()` (migrazione `0002_move_is_coach_private.sql`) con `search_path` vuoto e `EXECUTE` revocato a `public`/`anon` e concesso solo ad `authenticated`; le policy RLS la referenziano per OID e non sono state riscritte. Nessuna modifica al codice dell'app. Verificato: `GET /rest/v1/rpc/is_coach` risponde `404` (`PGRST202`). Documentato come passo di setup opzionale l'attivazione di *Prevent use of leaked passwords*.
*Motivazione*: il Security Advisor di Supabase segnalava la funzione `SECURITY DEFINER` come eseguibile da `anon` e `authenticated` tramite `/rest/v1/rpc/is_coach`.
*Docs aggiornati*: [backend.md](docs/backend.md), [sicurezza.md](docs/sicurezza.md), [architettura.md](docs/architettura.md), [decisioni/0012](docs/decisioni/0012-is-coach-schema-privato.md).

**2026-10-04 — Fix generazione piano senza esito a schermo**
`max_tokens` calcolato in proporzione al numero di settimane richieste (invece di un valore fisso), propagazione di `stop_reason` da `claude-proxy` fino al client per distinguere un piano troncato per limite di token da un JSON malformato, toast di errore reso persistente invece di sparire prima che il coach potesse leggerlo. Verificato end-to-end sul backend reale. Indagato e documentato `ERR_ABORTED` su richieste HEAD come artefatto innocuo di Chromium.
*Motivazione*: piani lunghi (molte settimane) venivano troncati silenziosamente dal limite di token fisso, risultando in un JSON incompleto senza un messaggio d'errore comprensibile per il coach.
*Docs aggiornati*: [integrazioni.md](docs/integrazioni.md), [limiti-roadmap.md](docs/limiti-roadmap.md).

**2026-10-04 — Rifinitura sidebar: IconButton e drawer mobile via composable**
Footer della sidebar compattato con due `IconButton` al posto dei bottoni testuali "Impostazioni"/"Esci"; logica del drawer mobile (backdrop cliccabile, transizioni, Esc, scroll-lock, gestione del focus) estratta nel composable `useMobileSidebar.ts`; bottone hamburger nascosto mentre il drawer è aperto.
*Motivazione*: liberare spazio verticale nel footer della sidebar e separare la responsabilità del comportamento del drawer da `App.vue`.
*Docs aggiornati*: [architettura.md](docs/architettura.md), [design-ui.md](docs/design-ui.md), [decisioni/0011](docs/decisioni/0011-rifinitura-sidebar-iconbutton.md) (voce aggiunta retroattivamente).

**2026-10-04 — Fase 9 (hardening): weekly-feedback**
`weekly-feedback` verifica ora il chiamante (richiede la service-role key come bearer), legge la service-role key da Supabase Vault, sincronizza CTL/ATL prima del confronto piano/reale, usa una finestra di attivazione resiliente (resto della giornata, non match esatto sull'ora).
*Motivazione*: senza verifica del chiamante, il gateway JWT di Supabase avrebbe accettato anche la anon key pubblica per invocare la function; un match esatto sull'ora avrebbe fatto slittare il feedback di una settimana intera in caso di invocazione cron mancata.
*Docs aggiornati*: [backend.md](docs/backend.md), [sicurezza.md](docs/sicurezza.md), [decisioni/0008](docs/decisioni/0008-feedback-automatico-schedulato.md).

**2026-10-04 — Fase 9: autenticazione coach e RLS**
Supabase Auth a singolo utente coach (store/UI di login), poi RLS su `athletes`/`app_settings` con `public.is_coach()` + hardening di `claude-proxy` (richiede JWT di sessione, non la sola anon key), poi aggiornamento della documentazione.
*Motivazione*: l'app era raggiungibile tramite link senza alcuna autenticazione né restrizione a livello database.
*Docs aggiornati*: [sicurezza.md](docs/sicurezza.md), [backend.md](docs/backend.md), [decisioni/0010](docs/decisioni/0010-autenticazione-coach-rls-reale.md) (supera [0001](docs/decisioni/0001-niente-auth-rls-iniziale.md)).

**2026-10-04 — Fix: `training_status` obbligatorio nello schema**
`training_status` reso `required` in `athlete_profile.schema.json`, risolvendo un fallimento della build CI. Stato dei test in quel momento: 33 test.
*Motivazione*: una scheda senza stato di allenamento non ha senso ai fini della generazione del piano; il campo opzionale permetteva stati incompleti non gestiti a valle.
*Docs aggiornati*: [decisioni/0009](docs/decisioni/0009-rifinitura-mobile-fase-8.md).

**2026-10-04 — Fase 8: rifinitura mobile**
Sidebar atleti come drawer sotto i 720px, grafico del carico con interazione touch/mouse unificata e `aspect-ratio` fisso, cleanup e aggiornamento documentazione.
*Motivazione*: il layout desktop semplicemente ristretto non era utilizzabile comodamente su schermi piccoli.
*Docs aggiornati*: [design-ui.md](docs/design-ui.md), [decisioni/0009](docs/decisioni/0009-rifinitura-mobile-fase-8.md).

**2026-10-04 — Fase 7: feedback settimanale automatico**
Introdotta la Edge Function schedulata `weekly-feedback` (confronto piano/reale via Claude, invio email opzionale via Resend) e il relativo pannello impostazioni, sostituendo il precedente flusso manuale lato client.
*Motivazione*: il coach doveva ricordarsi di generare manualmente il confronto ogni settimana; automatizzarlo rimuove questo carico.
*Docs aggiornati*: [backend.md](docs/backend.md), [integrazioni.md](docs/integrazioni.md), [decisioni/0008](docs/decisioni/0008-feedback-automatico-schedulato.md), [decisioni/0002](docs/decisioni/0002-email-feedback-via-resend.md).

**2026-10-04 — Fase 6: vista grafica del piano di allenamento**
`PlanView.vue`/`PlanWeekBlock.vue`/`PlanSessionCard.vue` per visualizzare il piano generato, con `planViewModel` come funzione pura testabile per la trasformazione dei dati.
*Motivazione*: il piano generato da Claude (JSON) necessitava di una vista leggibile invece di essere mostrato come testo grezzo.
*Docs aggiornati*: [architettura.md](docs/architettura.md), [decisioni/0007](docs/decisioni/0007-plan-view-model-puro.md).

**2026-10-03 — Fase 5: modello dati e form**
Split identità (`nome`/`cognome`, schema_version 1.4.0) con migrazione euristica, sezione integrazioni (chiave Intervals.icu per-atleta), discipline multiple, grafico carico (CTL/ATL/TSB).
*Motivazione*: il modello dati iniziale non distingueva nome/cognome né supportava più discipline per atleta in modo strutturato.
*Docs aggiornati*: [modello-dati.md](docs/modello-dati.md), [decisioni/0006](docs/decisioni/0006-modello-dati-identita-e-sync-automatica.md).

**2026-10-03 — Fase 3: sincronizzazione sicura e concorrenza ottimistica**
Update ad `athletes` condizionato a `updated_at` noto; `syncLoadMetrics` come scrittura mirata esclusa dal tracciamento delle modifiche non salvate del form.
*Motivazione*: un salvataggio concorrente (due schermi, o sync in background) rischiava di sovrascrivere silenziosamente dati validi.
*Docs aggiornati*: [backend.md](docs/backend.md), [decisioni/0005](docs/decisioni/0005-concorrenza-ottimistica-sync-mirata.md).

**2026-10-03 — Fase 2: sidebar definitiva e stato di connessione**
Sidebar atleti nella forma attuale (lista + card "Nuovo atleta"), indicatore di stato connessione Supabase.
*Motivazione*: dare un riscontro visivo immediato sulla disponibilità del backend.
*Docs aggiornati*: [architettura.md](docs/architettura.md).

**2026-10-03 — Fase 1: migrazione a Vue 3 + Vite + Pinia**
Riscrittura dell'app (precedentemente un singolo `index.html`) in componenti Vue 3 con Composition API, build Vite, stato in Pinia — a parità funzionale con la versione precedente.
*Motivazione*: il file unico `index.html` non era più gestibile man mano che le funzionalità crescevano.
*Docs aggiornati*: [architettura.md](docs/architettura.md).
