# 0076 — Avvisi sul piano: da fare, gare cambiate, giorni cambiati, soglie vecchie

**Quando leggerlo**: prima di aggiungere un avviso a «Da fare» o al dialogo di generazione, o di cambiare che cosa si salva di una settimana (`weeks_meta`).

**Stato**: attiva.

## Contesto

Accorgersi che un piano stava finendo, o che una gara spostata aveva cambiato il tapering, dipendeva dalla memoria del coach. Il coach vuole meno passaggi a mano, ma decide lui quando fare un piano.

## Decisione

1. **«Piano da fare»** quando il piano attivo finisce entro 7 giorni, è finito o non c'è. Sparisce con un piano più lungo.
2. **«Gare cambiate»** quando tapering, settimane di gara o giorni di gara delle settimane future non sono quelli salvati nel piano. Sparisce ripianificando o rimettendo la gara com'era.
3. **Gli avvisi aprono il dialogo giusto e non generano nulla.**
4. **Ogni settimana salva la sua fase** (`phase`) e, se c'è, la data della gara (`race_date`). Le settimane salvate prima non le hanno e non si confrontano. Le fasi del ciclo non si confrontano mai: dipendono da dove era arrivato.
5. **Giorni o durate cambiati**: al salvataggio della scheda le sedute da svolgere che non ci stanno più diventano «Da verificare», con il motivo. Quelle che non ci stavano già prima le ha accettate il coach.
6. **Soglia di oltre 120 giorni** in una disciplina con ripetute recenti o in programma: un solo avviso nel dialogo, «Valuta un test».

## Alternative considerate

- **Preparare da soli il piano successivo**: scartata dal coach.
- **Un avviso per la settimana saltata**: scartata. Per chi salta spesso comparirebbe quasi sempre; si vede nel feedback.
- **Una conferma prima di segnare le sedute**, come per le zone: scartata. Il cambio di zone tocca tutte le sedute di una disciplina, qui solo quelle che non ci stanno davvero.
