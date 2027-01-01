# 0106 — Una sola interfaccia

**Quando leggerlo**: prima di aggiungere una pagina, uno stile o un'icona, o per capire dove è finita una funzione dell'interfaccia di prima.

**Stato**: attiva. Chiude il punto 1 di [0091](0091-nuova-interfaccia-squadra.md) (l'interruttore) e supera [0016](0016-direzione-visiva-dati-al-centro.md) per colori, caratteri, riquadri e divisione in Panoramica e Profilo, e [0035](0035-pagina-da-fare-sezioni-e-guida.md) per «Da fare», sezioni comprimibili e guide laterali. Supera per intero, o per l'aspetto, anche le decisioni sulla barra laterale, le tab e le sezioni di prima, da 0009 a 0070: lo dice lo stato di ognuna. Restano di 0035 i nomi degli stati. La nuvola del salvataggio (punto 4) e la linea della fatica (punto 5) sono superate da [0108](0108-un-solo-disegno-dal-prototipo.md). Dove un'altra decisione parla di «nuova interfaccia» o di «interfaccia di prima», la prima è l'unica che c'è.

## Contesto

La nuova interfaccia è arrivata a passi, dietro un interruttore, dalla 1.36.0 alla 1.49.0. Con l'ultimo passo copre tutto, e tenere le due costava: due pagine iniziali con due insiemi di regole, ogni correzione da fare due volte, ogni prova da ripetere, 4.000 righe che il coach non vede più. Il coach ha deciso: «la vecchia interfaccia si può togliere».

Ha anche chiesto di guardare se la nuova aveva ereditato per sbaglio qualcosa che non doveva esserci. Le foto di tutte le pagine e il codice hanno trovato finestre ancora con la struttura di prima, icone messe per decorare, una linea lilla nel grafico del carico, un fondo rosa negli errori, e testi che chiamavano le pagine con nomi che non ci sono più.

## Decisione

1. **Si toglie tutta insieme**: interruttore, pagine, stili e regole di prima. Non resta un modo per riaccenderla: chi vuole confrontare ha la 1.49.0 su GitHub.
2. **Nessuna funzione persa.** Prima di togliere, un confronto sul codice, funzione per funzione. Ciò che c'era solo di là è passato di qua:
   - togliere una seduta già svolta, con conferma;
   - l'RPE sulla riga di una seduta svolta, «bloccata» e chi l'ha segnata nella seduta;
   - i giorni alla prossima gara anche per chi non ha una gara A;
   - «Come funziona» in fondo al Feedback;
   - come diventano le zone su Intervals.icu prima di scriverle;
   - il lungo in una sola settimana, quando il livello non ne ha uno;
   - perché una seduta in un giorno assente non conta, e come segnarla svolta lo stesso;
   - «Altri dati» di una settimana a cui poi sono state tolte tutte le sedute.
3. **Una sola forma di finestra**: titolo con la croce, corpo, e in fondo il pulsante pieno per primo, poi «Annulla». Vale anche per conferme, «Segna come svolta», «Scegli l'attività» e «Riduci la settimana».
4. **Un'icona accanto a un testo solo se dice qualcosa**: sport, stato, direzione o apertura, aggiungere e togliere, copiare e condividere, la (i). Mai per decorare. La testata, le barre in basso e la nuvola del salvataggio tengono le loro.
5. **Gli unici colori sono le zone e il rosso di ciò che non funziona.** Nel grafico del carico la fatica è una linea grigia sottile, il previsto e lo svolto sono grigio e inchiostro.
6. **Tre fogli di stile**: `tokens.css` per colori, caratteri e misure, `base.css` per le basi, `pages.css` per il resto. Una prova ferma un colore scritto fuori da `tokens.css`.
7. **I collegamenti di prima continuano a portare al posto giusto**: gli indirizzi delle pagine sono gli stessi (`/panoramica` è il Percorso, `/profilo` la Scheda, `?sezione=` apre la parte corrispondente).
8. **Le prove di prima si riscrivono sulle pagine di adesso prima di toglierle**, una per una: restano quelle su dati, invii e privacy; cadono quelle sulla disposizione che non c'è più.
9. **La versione è la 2.0.0**: i dati e il server sono gli stessi, ma cambiano i gesti di chi aveva l'interruttore spento.

## Conseguenze

- Chi aveva l'interruttore spento trova la nuova interfaccia al primo aggiornamento. Gli atleti non vedono differenze: le loro pagine erano già così.
- Una seduta tolta si toglie anche dal calendario dell'atleta al prossimo invio: la scelta di tenerla lì, che c'era in «Sincronizza settimana», non c'è più. Per mandare solo il resto c'è «Invia solo questa», o si rimette la seduta.
- Il codice del server non cambia, e una scheda aperta con la versione di prima continua a salvare.

## Alternative considerate

- **Tenere la vecchia nascosta per un po'**: nessuno la proverebbe più, e al primo difetto sarebbe già rotta.
- **Togliere solo le pagine e tenere i vecchi stili**: le finestre ereditate sarebbero rimaste così, e ogni pagina nuova avrebbe potuto riprendere per caso uno stile vecchio.
- **Chiamarla 1.50.0**: dal numero non si sarebbe capito che qualcosa a cui si era abituati è cambiato.
