# 0049 — Vista della seduta: cifre, struttura collegata, esecuzione con l'RPE

**Quando leggerlo**: prima di cambiare l'ordine o il contenuto della seduta in visualizzazione, la barra della struttura nel pannello, il modo di segnare una seduta come svolta o la navigazione fra le sedute dal pannello.

**Stato**: superata da [0106](0106-una-sola-interfaccia.md) per la vista della seduta; restano lo svolto accanto al previsto e l'RPE. Completa [0047](0047-seduta-in-visualizzazione-e-target-assoluti.md), che resta valida per l'apertura in visualizzazione e i valori assoluti delle zone. Le cifre (distanza, dettagli) sono precisate da [0051](0051-cifre-della-seduta-spiegate.md), i domini d'intensità da [0050](0050-solo-5-e-7-zone-e-intensita-dai-modelli.md). Il punto 6 (RPE facoltativo, griglia di pulsanti) è superato da [0054](0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md): RPE obbligatorio con un cursore e attività registrata su Intervals.icu.

## Contesto

La seduta in visualizzazione (1.9.0) mostrava tutto, ma nell'ordine sbagliato e con alcune regole di [design-ui](../design-ui.md) violate:

- data e disciplina stavano sotto gli stati, con un punto mediano;
- durata e distanza erano un testo piccolo e grigio accanto a «Struttura»;
- ogni step era una card, dentro la card della ripetuta;
- «Nessuno step» compariva due volte; la barra di Z7 usciva dal riquadro (102%);
- la barra della struttura era un'immagine: nessun asse, nessun legame con l'elenco degli step;
- «Segna come svolta» era un link in fondo al corpo e non raccoglieva la fatica percepita;
- testo per Intervals.icu e cronologia allungavano ogni pannello;
- per passare alla seduta del giorno dopo bisognava chiudere e riaprire.

Analisi con le linee guida di dataviz e di frontend design; decisioni del coach del 29 novembre 2026.

## Decisione

1. **Prima il quando e il quanto.** Data per esteso e disciplina sotto il nome, nell'intestazione. Nel corpo, dopo stati e avvisi, l'obiettivo e una riga di cifre senza riquadri: «Durata», «Distanza» (se ci sono step a distanza), «Intensità alta». L'intensità alta usa la stessa regola del feedback (Impostazioni › Intensità per sistema di zone, `zoneBands`), con la zona più alta di ogni step. «Versione N» solo dalla seconda versione.
2. **Gli step in una sola unità**, righe separate da filetti: durata in una colonna fissa, tipo e indicazione, zona e valore assoluto a destra. La ripetuta è un gruppo rientrato con la durata totale («40 min in tutto»); gli step a distanza dicono anche il tempo stimato.
3. **Barra della struttura collegata all'elenco.** Asse con inizio, fine e tacche tonde; altezze fino al 100%; tooltip per segmento, e il segmento sotto il puntatore evidenzia la riga dello step (e viceversa). L'elenco resta l'equivalente testuale: il tooltip non è mai l'unico modo per leggere un valore.
4. **Tempo per zona**, con almeno due zone: un elenco a barre con nome, barra del colore della zona, minuti e percentuale. È un elenco, non un grafico a torta: le parti si confrontano su una base comune e la zona è scritta su ogni riga. La funzione è `timeByZone` (`_shared/workouts/structure.ts`).
5. **Esecuzione in una sezione propria**, prima delle note, per le sedute approvate con data passata o di oggi: svolto su previsto con la barra del feedback (nessun colore di giudizio), oppure «Segnata come svolta a mano» con l'RPE, oppure «Non risulta svolta su Intervals.icu.».
6. **«Segna come svolta» nel piede** e una **conferma che chiede l'RPE** (1-10, «Senza RPE» preselezionato). L'RPE si salva in `workouts.activity_rpe`, la stessa colonna dell'RPE di Intervals.icu: la generazione successiva lo passa già a Claude. Il ricalcolo dei dati delle attività (`snapshotRefreshes`) tocca solo le sedute registrate da Intervals.icu, quindi non lo sovrascrive. «Segna come non svolta» lo toglie.
7. **Frecce della settimana**: nell'intestazione, e con i tasti ← →, si passa alle altre sedute attive della stessa settimana senza chiudere il pannello. Il parametro `?seduta=` si sostituisce, quindi «indietro» chiude ancora il pannello.
8. **Il testo per Intervals.icu solo in modifica**, dove serve a vedere cosa cambia. La cronologia è una voce richiudibile chiusa, con il riepilogo «5 eventi, ultimo: Approvata il 28 nov».

## Conseguenze

- Il coach legge una seduta dall'alto senza scorrere fino alla struttura per sapere quanto dura e quanto è intensa.
- L'RPE delle sedute segnate a mano entra nella generazione come quello delle attività di Intervals.icu; il feedback settimanale continua a leggere l'RPE dalle attività.
- In visualizzazione la seduta non mostra più il testo esatto inviato a Intervals.icu: per vederlo si apre «Modifica».
