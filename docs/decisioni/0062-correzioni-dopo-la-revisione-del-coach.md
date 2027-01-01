# 0062 — Correzioni dopo la revisione del coach

**Quando leggerlo**: prima di cambiare una delle scelte di [0056](0056-tab-piano-ordinata.md)–[0059](0059-feedback-un-livello-di-card.md) che il coach ha corretto dopo averle provate: le cifre della Panoramica, la riga sotto il nome, i badge e il riepilogo della settimana nel Piano, il pannello della seduta, i dialoghi «Ripianifica» e «Sincronizza», le settimane del feedback.

**Stato**: superata da [0106](0106-una-sola-interfaccia.md). Modifica punti di [0056](0056-tab-piano-ordinata.md), [0057](0057-panoramica-con-le-cifre-dell-atleta.md), [0058](0058-pannello-della-seduta-e-dialoghi-asciutti.md) e [0059](0059-feedback-un-livello-di-card.md), indicati in ciascuna.

## Contesto

Il 1° dicembre 2026 il coach ha provato le modifiche dell'audit UI/UX (ADR 0055–0061, non ancora rilasciate) e ha segnato su una lista le scelte da correggere. Alcune toglievano informazioni che usava, altre non tenevano ferma l'interfaccia passando da un atleta o da una settimana all'altra.

## Decisione

Decisioni del coach del 1° dicembre 2026.

1. **Panoramica** (modifica i punti 1 e 2 di [0057](0057-panoramica-con-le-cifre-dell-atleta.md)).
   - Sotto il nome tornano le discipline, sole: la riga dice chi è l'atleta.
   - Le cifre sono quattro, ognuna un elemento: «Forma (TSB)», con «oggi» o «dati al …»; «Svolte questa settimana», «2 di 3»; «Tempo svolto», «1 h 06» con «su 2 h 15»; «Giorni alla gara», il numero con nome e data dell'evento. Il tempo svolto sul previsto era una didascalia, ma è un dato a sé, e i giorni alla gara si leggono meglio accanto alla forma.
   - «Svolte» si conta come nel Piano: sulle sedute che a oggi dovevano già esserci, senza le future e quelle di oggi non ancora svolte. Il tempo svolto è sul previsto delle stesse sedute. Prima la Panoramica contava su tutta la settimana: la stessa settimana diceva «2 di 3» nel Piano e «2 di 4» nella Panoramica, e a metà settimana sembrava un ritardo anche con l'atleta in pari.
   - Sul telefono le cifre stanno in una griglia 2 × 2 a colonne uguali: a capo libero finivano su righe di lunghezza diversa. Restano testo, senza riquadri: per poche cifre principali basta etichetta, valore e dettaglio, e un riquadro per cifra sarebbe un livello di card in più sopra il grafico.

2. **Righe delle sedute** (modifica i punti 5 e 6 di [0056](0056-tab-piano-ordinata.md)).
   - L'RPE è un chip con l'icona del manometro e il testo pieno («RPE 8»), non più testo grigio: è il dato che il coach cerca per primo in una seduta svolta.
   - Una seduta annullata o sostituita mostra di nuovo «Annullata» o «Sostituita», oltre ai badge che chiedono un'azione. Il titolo barrato non dice quale delle due, e «Sostituita» spiega perché c'è un'altra seduta lo stesso giorno.

3. **Riepilogo della settimana** (modifica il punto 8 di [0056](0056-tab-piano-ordinata.md)). Il piano su una riga, poi quattro cifre in colonne di larghezza fissa: «Sedute» (con quante sono da sincronizzare), «Tempo», «Svolte», «Intensità prevista» (barra e percentuali sotto). Le colonne ci sono sempre, con «—» per un dato che manca, e il riepilogo c'è anche in una settimana vuota. Le tre righe di testo non avevano gerarchia, cambiavano lunghezza da un atleta all'altro e, con un atleta con molti sport, il tempo per disciplina andava a capo e spostava tutto: il tempo per disciplina esce dal riepilogo. La riga del piano ha un'altezza fissa: il badge «Scarico» la alzava di un pixel e spostava le cifre sotto.

4. **Pannello della seduta** (modifica i punti 2 e 4 di [0058](0058-pannello-della-seduta-e-dialoghi-asciutti.md)).
   - «Tempo per zona» c'è sempre, anche con una o due zone: il coach la usa per leggere i minuti, che la barra non scrive.
   - Sul telefono «Annulla seduta» o «Elimina bozza» escono dal piede e vanno in fondo al contenuto, a tutta larghezza con il nome intero centrato; il piede tiene «Modifica» e l'azione principale. La sola icona nel piede non si capiva.

5. **Dialoghi** (modifica i punti 6 e 7 di [0058](0058-pannello-della-seduta-e-dialoghi-asciutti.md)).
   - In «Ripianifica» «Settimane da generare» non ha più l'icona Info: l'etichetta più alta disallineava la riga, e aprire l'aiuto spostava tutto. Il selettore 1-4 dice già da sé il massimo; il selettore ha l'altezza del campo data. La spiegazione delle sedute da mantenere sta a tutta larghezza, una frase per riga: con la larghezza massima dei testi d'aiuto andava a capo a metà.
   - «Sincronizza settimana» torna com'era: tutti i gruppi visibili, anche «Non verranno inviate» e «Già allineate». Il coach li legge per controllare la settimana prima di inviarla.

6. **Feedback** (modifica i punti di [0059](0059-feedback-un-livello-di-card.md) sull'intestazione delle settimane).
   - Le attività fuori dal piano sono righe della tabella «Sedute della settimana», al loro giorno, con «Extra» come esito e i minuti svolti. Prima se ne leggeva solo il numero («1 extra») e i minuti nel volume: il coach vuole vedere quali sono.
   - L'intestazione di ogni settimana è una riga a colonne di larghezza fissa: settimana, aderenza, svolte, poi stato e versione. L'esito c'è in ogni settimana con dati, non solo nelle approvate. Prima il testo seguiva badge e versione, quindi cambiava posizione da una riga all'altra e con molti feedback non si confrontava.

7. **Barra del Piano** (modifica i punti 1 e 2 di [0056](0056-tab-piano-ordinata.md)). Settimana / Storico per primo, poi la settimana, a destra il menu «Piano» (anche su PC) e «Sincronizza», sempre presente e disattivato quando non c'è nulla da inviare. Su PC la barra sta su una riga; quando la tab è più stretta di 660px passa a tre righe (Settimana / Storico con il menu, la settimana, «Sincronizza settimana» a tutta riga). Su PC la barra si spostava ancora passando a una settimana senza sedute, dove «Sincronizza settimana» spariva, e andava a capo con le azioni allineate a destra sotto la navigazione allineata a sinistra. In riga il pulsante dice «Sincronizza» (la settimana è accanto): con il nome intero la riga non stava nei 680px della colonna.

## Alternative considerate

- **Lasciare il prossimo evento sotto il nome, insieme alle discipline**: scartata. Il coach vuole lì solo gli sport; il conto alla rovescia sta meglio fra le cifre.

- **Tempo per disciplina su una riga fissa, troncata**: scartata. Il dato si legge già dalle righe delle sedute, e una riga troncata nasconde proprio gli sport in fondo.

- **Un menu «Altro» nel piede del pannello** con l'azione distruttiva: scartata. Nasconde l'azione dietro un tocco in più senza dire cosa c'è dentro; in fondo al contenuto il nome si legge e il piede resta su una riga.

- **L'aiuto di «Settimane da generare» in un fumetto sopra il dialogo**, che non sposta nulla: scartata. Un componente in più per una frase che il selettore rende superflua.

- **Due righe, azioni allineate a sinistra sotto la navigazione**: scartata dal coach. Una riga sola con Settimana / Storico fermo per primo è più stabile e più bassa.

## Conseguenze

- `countdownText` non serve più e si toglie.
- `timeByDiscipline` non serve più e si toglie.
- La voce `workout.weeks` della guida dei campi si toglie: non ha più un'icona che la mostri.
- `DisclosureMenu` perde l'opzione `narrow-only`, che nessuno usa più.
