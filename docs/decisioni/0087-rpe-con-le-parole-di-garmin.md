# 0087 — L'RPE con le parole di Garmin

**Quando leggerlo**: prima di cambiare le parole della scala dell'RPE, il messaggio che la spiega all'atleta o come PCoach legge un RPE pari a 0.

**Stato**: attiva. Cambia le parole della scala di [0054](0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md); il cursore da 1 a 10 e l'RPE obbligatorio restano.

## Contesto

Il 30 dicembre 2026 il coach ha segnalato che gli atleti non capiscono l'RPE. Dal 20 novembre 18 sedute di qualità su 28, contate dai titoli senza gare e lunghi, avevano RPE 4 o meno. Gli atleti votano su Garmin, che dà a ogni numero una parola ma non dice che cosa si sente, e chiede prima «Come ti sei sentito?», dove «Forte» vuol dire stare bene. PCoach mostrava al coach parole diverse: 7 era «Duro», per Garmin è «Molto difficile». Il cursore di Garmin parte da 0, che non è un voto.

## Decisione

1. **Una sola scala, con le parole di Garmin**, più una frase su quanto si riusciva a parlare o quanto restava (`RPE_SCALE` in `domain/rpe.ts`). Il cursore del coach e il messaggio per l'atleta la usano entrambi.
2. **«Copia la spiegazione per l'atleta»** nel dialogo dell'RPE copia un messaggio pronto: le due domande di Garmin, la scala, il cursore che parte da 0. Lo manda il coach.
3. **Uno 0 letto da Intervals.icu è un RPE mancante** (`readRpe`), nel Piano e nel feedback. Prima dava «Facile come previsto, RPE 0» ed entrava nella media.

## Conseguenze

- Con la scala spiegata i voti delle sedute dure possono salire senza che gli atleti siano più stanchi: il confronto con i voti di prima vale poco.
- Il limite di una seduta facile resta RPE 4, che per Garmin è «Abbastanza duro»: si rivede con i voti nuovi.
- Se Garmin cambia le sue parole, vanno cambiate qui.

## Alternative considerate

- **Scrivere l'RPE atteso nella seduta**: scartata, l'atleta tenderebbe a copiarlo e non si vedrebbe più una facile andata troppo dura.
- **I colori di Garmin sul cursore**: scartata, rosso e verde sembrerebbero un giudizio, e un 8 in una qualità può andare bene.
