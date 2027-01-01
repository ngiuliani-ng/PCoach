# 0055 — Barra mini proporzionale e grafico del carico su 90 giorni

**Quando leggerlo**: prima di cambiare la lunghezza della barra mini della struttura nelle righe delle sedute, la scala, il periodo o le etichette del grafico Carico e forma.

**Stato**: attiva per i 90 giorni e le x prese dalle date; asse, etichette e gare future sono cambiati da [0108](0108-un-solo-disegno-dal-prototipo.md); la barra mini è superata da [0106](0106-una-sola-interfaccia.md).

## Contesto

Nell'audit UI/UX del 1° dicembre 2026 (versione 1.14.0, fatto con gli screenshot dell'app sul backend finto degli e2e), alcuni grafici mostravano i dati in modo fuorviante.

1. **Barra mini sempre uguale.** Nelle righe delle sedute la barra delle zone era sempre lunga 420px (o la colonna). Una seduta da 45 minuti e una da 1 h 05 sembravano lunghe uguali. Su telefono il pulsante «Approva» toglieva larghezza alla riga della bozza: la VO2max da 65 minuti appariva più corta delle corse da 45.
2. **Asse y del grafico del carico troppo largo.** Il passo dell'asse si calcolava su 4 intervalli e saltava da 20 a 50: con valori fra −20 e 61 l'asse andava da −50 a 100. Metà dell'altezza era vuota, e la banda della forma (TSB) restava schiacciata.
3. **Storico senza limite.** Il grafico mostrava tutto il log del carico, che a ogni sincronizzazione cresce di un giorno: dopo un anno le linee sarebbero diventate illeggibili.
4. **Date sopra la striscia.** Le date di inizio e fine stavano dentro il viewBox, in uno spazio di 16 unità. Su un telefono quello spazio scendeva sotto i 10px, meno dell'altezza del testo, e le date coprivano le barre degli allenamenti.
5. **Nessun riferimento nel tempo.** Il grafico non diceva dov'è oggi né quando c'è stata una gara. Le x venivano dall'ordine delle voci, non dalle date: un log fermo da giorni finiva comunque al bordo destro, come se fosse aggiornato.

## Decisione

Decisione del coach del 1° dicembre 2026.

1. **Barra mini proporzionale alla durata.**
   - Dentro una lista di sedute (la settimana del Piano, un gruppo dello storico, «Oggi» della Panoramica), la seduta più lunga occupa la barra intera e le altre sono in proporzione.
   - Il riferimento ha un minimo di 60 minuti, così una lista di sole sedute brevi non riempie la barra.
   - Le sedute senza struttura (palestra) non hanno la barra e non contano.
   - «Approva» sta in alto a destra della riga, fuori dal flusso: tutte le righe hanno la stessa larghezza di riferimento.
2. **Grafico del carico sugli ultimi 90 giorni fino a oggi** (o fino all'ultima voce, se il log arriva più avanti). Il log resta intero: cambia solo ciò che il grafico mostra.
3. **Asse y stretto sui valori.** Lo zero resta sempre incluso, perché la banda della forma parte da lì. Al massimo 6 tacche, con il passo «tondo» più piccolo che ci sta (1, 2, 5 × 10ⁿ, e 25 × 10ⁿ dalle decine), sempre intero.
4. **Date fuori dal grafico**, in una riga HTML sotto l'SVG.
5. **Oggi e gare sul grafico.**
   - Le x vengono dalle date e il periodo finisce oggi.
   - Se il log è fermo da giorni, una linea tratteggiata segna oggi e la parte recente resta vuota.
   - Le gare del periodo hanno una linea sottile piena, con il nome nel tooltip e nell'`aria-label`.
   - Linee recessive (grigie, 1px), in legenda solo quando ci sono.

## Alternative considerate

- **Barra mini in scala fissa (la barra intera = 3 ore) per tutti gli atleti e tutte le settimane**: scartata. Le settimane sarebbero confrontabili fra loro, ma le sedute brevi diventerebbero tacche e un lungo in bici da 4-5 ore andrebbe tagliato.
- **La forma (TSB) in un pannello proprio sotto CTL e ATL**: scartata per ora. Darebbe a CTL e ATL tutta l'altezza e alla forma uno zero al centro, ma l'asse stretto basta a rendere leggibile la banda, e un solo grafico resta più semplice.
- **Correggere solo l'asse, senza finestra**: scartata, perché il problema sarebbe tornato con la crescita del log.
- **Un selettore del periodo (6 settimane, 3 mesi, 1 anno)**: rimandato. Un comando in più per un bisogno non ancora emerso.
- **Estendere il grafico fino alla prossima gara**, con la parte futura vuota: scartata. Il conto alla rovescia sta meglio come cifra nella Panoramica, e un grafico per metà vuoto schiaccerebbe i 90 giorni di dati.

## Conseguenze

- La stessa seduta può avere una barra più o meno lunga in settimane diverse, perché il riferimento è la lista mostrata.
- Un test e2e controlla, su desktop e su telefono, che la barra di una seduta da 45 minuti sia circa il 69% di quella da 65 minuti accanto.
- Il grafico del carico non mostra i dati più vecchi di 90 giorni; restano nel log e nei calcoli che li usano.
- Le gare future non compaiono sul grafico; la prossima è nella riga sotto il nome dell'atleta.
- Test Vitest per periodo e asse (`domain/loadChart.test.ts`). Un e2e controlla periodo, tacche e posizione delle date su desktop e telefono; altri due la linea di oggi e la posizione di una gara.
