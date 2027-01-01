# 0091 — Nuova interfaccia a passi, dietro un interruttore: la base e «Squadra»

**Quando leggerlo**: prima di toccare la cornice della nuova interfaccia, la pagina «Squadra», l'ordine delle cose da fare, il pulsante principale, i colori e i caratteri nuovi, o di togliere l'interfaccia di prima.

**Stato**: attiva, tranne il punto 1: l'interruttore e l'interfaccia di prima sono tolti da [0106](0106-una-sola-interfaccia.md), e il punto 5 per il posto del pulsante sulle pagine di un atleta, superato da [0109](0109-i-problemi-nella-pagina-dell-atleta.md). Prende il posto di [0016](0016-direzione-visiva-dati-al-centro.md) per colori, caratteri e navigazione, e di [0035](0035-pagina-da-fare-sezioni-e-guida.md) per la pagina iniziale.

## Contesto

L'analisi di dicembre 2026 ha trovato che per sapere «che cosa devo fare adesso» il coach leggeva una pagina di frasi, e per sapere «come sta un atleta» doveva aprirlo. Il coach ha chiesto di capirlo a colpo d'occhio, con poco testo, dal computer e dal telefono, senza perdere nessuna funzione. L'app è in uso ogni lunedì con atleti veri: non si può rifare tutta insieme né lasciarla a metà.

## Decisione

1. **Un interruttore, «Nuova interfaccia», nelle Impostazioni, spento all'inizio.** Vale per il dispositivo (memoria del browser) e subito, fuori da «Salva». L'interfaccia di prima resta intera finché la nuova non è completa; poi si toglie. Le pagine non ancora rifatte stanno dentro la cornice nuova con i colori e i caratteri nuovi.
2. **La pagina iniziale è una tabella, «Squadra»**: una riga per atleta con le sedute della settimana conclusa (svolte, in parte, senza attività), la forma, i giorni alla gara e una sola etichetta di due o tre parole. Le altre cose da fare stanno dietro «+2», con le frasi intere. Chi è a posto resta in elenco, in fondo, con le celle vuote.
3. **Un ordine solo**, per le righe, per le voci di un atleta e per il pulsante: prima ciò che è fermo, da inviare o da verificare e riguarda una seduta di oggi o domani; poi i feedback, tutti insieme, perché si leggono uno dopo l'altro; poi il resto, dalla data più vicina. A pari data prima ciò che non funziona, poi il nome. Le bozze sono sempre nel resto: approvarle in anticipo è lavoro normale, non un guasto.
4. **Una causa copre le sue conseguenze.** Con la chiave mancante o non valida, le zone o le soglie diverse, le sedute non partono: si vede la causa, che dice quante sedute ferma. Solo la chiave copre anche il feedback non preparato e ciò che va tolto dal calendario: zone e soglie non lo fermano, e resta una voce a parte («1 da togliere»).
5. **Un solo pulsante principale, a posto fisso** (in alto a destra; sul telefono in basso, sotto il pollice). In Squadra è pieno: «Leggi i 5 feedback», poi «Luca: riprova l'invio». Sulle pagine di un atleta è contornato, perché quello pieno è della pagina, e porta alla sua prossima cosa da fare, poi all'atleta dopo. **Non esegue mai niente**: apre la pagina o la finestra dove il coach decide. Con modifiche da salvare lascia il posto a «Salva».
6. **La chiave si propone per ultima**: dipende dall'atleta, e il coach intanto può fare altro.
7. **Inchiostro su due toni di fondo; il rosso solo per ciò che non funziona**, sempre con icona e testo. Le zone sono l'unico altro colore. Caratteri Sofia Sans e Sofia Sans Semi Condensed, serviti dall'app: nessuna richiesta ad altri siti.
8. **«Esci» toglie i dati dalla memoria** e ferma la rilettura periodica. Se la sessione scade da sola si ferma solo la rilettura: le modifiche in corso, nella scheda e nelle Impostazioni, restano.

## Conseguenze

- L'interruttore si accende su ogni dispositivo. In cambio non serve una colonna nel database, si spegne subito, e si può provare sul telefono senza toccare il computer.
- Fino all'ultimo passo ci sono due pagine iniziali con due insiemi di regole (`domain/todo.ts` e `domain/squad.ts`): una correzione sulle voci va fatta in entrambe.
- «Manca la chiave» è una cosa da fare solo nella nuova: in quella di prima un atleta senza chiave non compariva.
- Una bozza di un giorno passato non è più da approvare in nessuna delle due.
- Con la nuova interfaccia ogni lettura di «Da fare» prende anche le sedute della settimana conclusa e i loro invii.

## Alternative considerate

- **Interruttore nel database**: uguale su tutti i dispositivi, ma con una migrazione da togliere dopo, e un difetto sul telefono avrebbe tolto l'app anche dal computer.
- **Un indirizzo a parte per la nuova interfaccia**: due pubblicazioni da tenere uguali.
- **Pubblicare tutto alla fine**: il coach avrebbe provato tardi, e tutto insieme.
- **Tutte le etichette in vista nella riga**: scartata dal coach, confondeva.
