# 0086 — L'RPE che manca lo aggiunge il coach, su Intervals.icu

**Quando leggerlo**: prima di cambiare «Aggiungi RPE», o come PCoach legge e scrive la fatica percepita di un'attività.

**Stato**: attiva. Estende le scritture su Intervals.icu di [0054](0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md) a un campo delle attività riconosciute.

## Contesto

Dal 27 novembre 2026 manca l'RPE in 37 sedute svolte su 109, in 6 atleti su 7. Con [0083](0083-il-feedback-guida-la-settimana.md) una seduta facile si giudica solo dall'RPE, quindi senza resta senza giudizio. Il coach ha chiesto di poterlo aggiungere dall'app.

## Decisione

1. **«Aggiungi RPE»** nel pannello della seduta e nel feedback, accanto a «RPE mancante», con lo stesso cursore di «Segna come svolta».
2. **Il valore va sull'attività in Intervals.icu**, unica casa dell'RPE di una seduta riconosciuta; PCoach lo copia sulla seduta come fa con gli altri dati.
3. **L'RPE dell'atleta prevale**: PCoach rilegge l'attività prima di scrivere e, se il valore c'è, non lo tocca.
4. **Il giudizio si aggiorna con «Rigenera»**, scelto dal coach: riscrive anche il messaggio.
5. **Nessuna riga in «Da fare»**: con tante sedute senza RPE coprirebbe il resto. Se servirà, una sola riga per atleta con le facili degli ultimi 7 giorni.

## Conseguenze

- PCoach scrive un campo di attività che non ha creato. Solo `icu_rpe`, solo se vuoto, solo su richiesta del coach.
- Le attività di Strava restano senza: l'API non le modifica.
- Gli indirizzi di un'attività esistente non stanno sotto l'atleta. «Segna come non svolta» usava quello sbagliato e prendeva il 404 per «già rimossa»: ora passano tutti da `icuUrl`.

## Alternative considerate

- **Salvarlo solo in PCoach**: scartata, il feedback legge le attività da Intervals.icu e la rilettura dei dati cancellerebbe il valore.
- **Ricalcolare il giudizio nella pagina, senza «Rigenera»**: scartata, il messaggio di Claude direbbe altro.
- **Stimarlo da frequenza cardiaca o passo**: scartata, non sarebbe la fatica percepita.
