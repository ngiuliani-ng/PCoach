# 0095 — Scheda e Impostazioni: si legge tutto, si cambia una parte

**Quando leggerlo**: prima di toccare la Scheda dell'atleta, «Nuovo atleta», le Impostazioni o le Anomalie nella nuova interfaccia, i controlli prima di salvare una scheda, o la metodologia per tutti e per il singolo atleta.

**Stato**: attiva. Le pagine valgono con «Nuova interfaccia» accesa ([0091](0091-nuova-interfaccia-squadra.md)); con l'interruttore spento restano le sezioni di [0035](0035-pagina-da-fare-sezioni-e-guida.md) e [0060](0060-profilo-e-impostazioni-compatti.md). La metodologia per tutti (punto 5), i controlli prima di salvare (punto 6) e il salvataggio (punto 7) valgono con entrambe; in quella di prima un errore si legge nel messaggio, senza aprire la sua sezione.

## Contesto

Il Profilo era un modulo di dieci sezioni chiuse: per sapere quanto vale un atleta, per che cosa si prepara e quando può allenarsi bisognava aprirne quattro. Si guarda molte volte e si cambia di rado, ma era fatto per scrivere. Un atleta nuovo apriva lo stesso modulo, senza dire che cosa serve davvero per il primo piano. La metodologia andava scelta atleta per atleta, quasi sempre uguale. Un passo scritto «405» si salvava, e le zone sparivano senza un motivo visibile. Le anomalie dicevano «Nessuna anomalia» anche quando il controllo non era riuscito.

## Decisione

1. **A sinistra si legge, a destra si cambia.** Una riga per cosa: soglie, gare, obiettivo, disponibilità, da sapere, discipline, metodologia, dati personali, Intervals.icu, esporta ed elimina. Toccandola si apre la sua parte, una sola, che sta nell'indirizzo (`?parte=`). Sul computer una è sempre aperta: ciò che è fermo, altrimenti la prima soglia, ed è quella a cui torna «indietro». La pagina si chiama «Scheda». Accanto ai campi la (i) dice l'essenziale; in fondo a ogni parte «Come funziona», chiuso, ha la guida intera di [0035](0035-pagina-da-fare-sezioni-e-guida.md).
2. **Le soglie sono un diario.** Si aggiunge una rilevazione nuova, che parte da oggi; quelle di prima si correggono solo se lo si chiede, perché danno i watt e i passi delle sedute passate. Le zone si vedono in watt o in passo. Una differenza con Intervals.icu si legge e si sistema accanto alla soglia, oltre che nelle Anomalie.
3. **PCoach avvisa, il coach decide.** Con una gara A e un altro obiettivo lo dice, con un pulsante per cambiarlo. Riducendo il tempo di un giorno dice, prima di salvare, quali sedute non ci stanno più.
4. **Un atleta nuovo in quattro passi**: chi è, quanto vale, per che cosa, quando. Bastano un nome e uno sport; accanto, per ogni dato che manca, c'è che cosa comporta. Alla fine «Genera il piano» o «Solo salva».
5. **La metodologia è una per tutti, con l'eccezione nella scheda.** Sta nelle Impostazioni. Un atleta segue quella, finché il coach non sceglie «Solo sua». Chi aveva già valori diversi da quelli di partenza li tiene; chi aveva ancora quelli di partenza segue le Impostazioni.
6. **Prima di salvare si controllano solo i valori cambiati** (`domain/profileErrors.ts`): un dato vecchio scritto male non ferma il resto. Un errore apre la sua parte, con il campo pronto, da qualunque pagina si salvi.
7. **Un salvataggio alla volta**, per la scheda e per le Impostazioni. Un secondo «Salva» aspetta il primo, poi scrive ciò che si è aggiunto intanto. «Annulla» ha «Rimetti»; se nel frattempo la scheda è cambiata altrove, torna l'avviso e non si sovrascrive. Delle Impostazioni si scrive solo ciò che è cambiato, perché un'altra finestra può aver salvato il resto.
8. **«Pratica dal» è un anno**, non un numero di anni, che invecchia. Gli anni a Claude si contano ogni volta.
9. **Le Impostazioni hanno la stessa forma.** In cima ciò che si usa (Claude, Feedback, Metodologia), sotto «Avanzate» i numeri che cambiano i calcoli. Nelle «Avanzate» con un numero un valore diverso da quello di partenza lo scrive sotto il campo. «In parte» e «svolta» si vedono su una seduta da un'ora.
10. **Un controllo non riuscito non è una buona notizia.** Le Anomalie dicono che cosa non hanno potuto guardare (zone e soglie, sedute, feedback, o la chiave che manca). Le Impostazioni non lette non mostrano i valori di partenza come se fossero quelli scelti: la metodologia per tutti non si vede e non si cambia, e il piano non si chiede, finché non si leggono.

## Conseguenze

- Nessuna migrazione: la metodologia per tutti sta in `app_settings.load_rules.methodology`, l'eccezione in `methodology_preferences.custom` e l'anno in `disciplines[].practicing_since`, nella scheda.
- Cambiare la metodologia nelle Impostazioni vale dal piano chiesto dopo: le sedute già scritte non cambiano.
- Chi aveva scelto apposta proprio i valori di partenza ora segue le Impostazioni: se cambiano, va messo «Solo sua».
- `weekly-feedback` legge la metodologia che vale: va pubblicata insieme all'app.
- Aggiornare il carico non cambia più `updated_at` della scheda: su un altro dispositivo non risulta «modificata altrove».
- I link di prima (`?sezione=`) aprono la parte giusta.

## Alternative considerate

- **Lo stesso modulo con lo stile nuovo**: meno lavoro, ma per leggere una soglia servivano ancora due tocchi.
- **Cambiare l'obiettivo da soli quando si aggiunge una gara A**: cambia il piano senza che il coach l'abbia deciso.
- **Una colonna per la metodologia**: più chiara nel database, ma con una migrazione per cinque valori che stanno accanto alle altre regole del carico.
- **Salvare da solo ogni campo**, come nelle sedute: una soglia o un giorno cambiati a metà farebbero ricalcolare zone e sedute mentre si scrive.
- **Correggere la rilevazione di oggi invece di aggiungerne una**: cambierebbe i watt delle sedute già fatte.
