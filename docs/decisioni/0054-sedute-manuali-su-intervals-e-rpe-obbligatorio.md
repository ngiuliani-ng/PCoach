# 0054 — Sedute segnate a mano: attività su Intervals.icu e RPE obbligatorio

**Quando leggerlo**: prima di cambiare «Segna come svolta», il dialogo dell'RPE, il carico delle sedute segnate a mano o le scritture di attività su Intervals.icu.

**Stato**: attiva. Supera il punto 6 di [0049](0049-vista-della-seduta-cifre-esecuzione-e-rpe.md) per l'RPE facoltativo («Senza RPE» preselezionato) e la griglia di pulsanti; il resto di 0049 resta valido.

## Contesto

Due problemi segnalati dal coach il 30 novembre 2026:

1. **Le sedute segnate a mano non entravano nel grafico Carico e forma.** CTL, ATL e TSB arrivano dal wellness di Intervals.icu e «Allenamenti al giorno» conta le sue attività. Una seduta segnata a mano esisteva solo in PCoach: Intervals.icu non ne conosceva il carico.
2. **Il dialogo dell'RPE**: dieci pulsanti in griglia più «Senza RPE». «Senza RPE» era già selezionato all'apertura, quindi cliccarlo non cambiava nulla e sembrava rotto. Il coach vuole un RPE sempre presente e un selettore orizzontale.

Alternative scartate per il carico: contare le sedute manuali solo nella barra degli allenamenti (CTL e ATL restano sbagliati); ricalcolare CTL e ATL in PCoach (il grafico diverge da Intervals.icu e si riallinea a ogni sincronizzazione).

## Decisione

1. **Attività manuale su Intervals.icu.** Dopo «Segna come svolta» PCoach crea un'attività sul conto Intervals.icu dell'atleta (`POST /activities/manual`, Edge Function `intervals-sync`, azione `manual_activity`). Intervals.icu ricalcola CTL e ATL e la sincronizzazione del carico porta il risultato nel grafico. L'attività ha:
   - la data della seduta (alle 12:00), il tipo e il nome;
   - la durata prevista, con gli step a distanza stimati dal passo di soglia come nel pannello;
   - l'RPE (`icu_rpe`);
   - il carico stimato (`icu_training_load`) = minuti × RPE ÷ 6, il session RPE in scala TSS: un'ora a RPE 10 vale circa 100, come un'ora alla soglia;
   - `external_id` `pcoach-manual:<id seduta>`, con cui una risposta persa si riconcilia senza duplicare;
   - `paired_event_id`, se la seduta è già sul calendario: si abbina all'evento come una seduta svolta. Se Intervals.icu rifiuta l'abbinamento, si crea senza.

   L'id dell'attività si salva in `workouts.completed_activity_id`; `completion_source` resta `manual`.
2. **«Segna come non svolta» rimuove l'attività** creata da PCoach (`DELETE /activity/{id}`; se non c'è più va bene lo stesso). Se la rimozione non riesce, la seduta resta svolta e compare il motivo. Le attività riconosciute da Intervals.icu non si toccano mai.
3. **La seduta resta svolta anche se Intervals.icu non risponde.** Il pannello dice «Non registrata su Intervals.icu: il grafico del carico non la conta.» e offre «Registra su Intervals.icu», che riapre il dialogo con l'RPE salvato. Lo stesso comando serve alle sedute segnate a mano prima di questa decisione. Senza chiave Intervals.icu la seduta si segna come prima, senza attività.
4. **RPE obbligatorio, con un cursore 1-10.** Il dialogo ha un cursore orizzontale (`input type="range"`) con il valore e la parola della scala CR10 («7 Duro») sopra e i numeri sotto. All'apertura non c'è un valore e «Segna come svolta» resta disattivato finché il coach non ne sceglie uno. «Senza RPE» non esiste più.

## Conseguenze

- PCoach scrive su Intervals.icu anche le attività, non solo gli eventi del calendario e le impostazioni. Scrive solo quelle delle sedute segnate a mano, e le riconosce dall'`external_id`.
- Il grafico conta le sedute manuali alla prima sincronizzazione del carico dopo la registrazione: subito dall'app, oppure al controllo del server ogni 30 minuti.
- Il feedback settimanale vede l'attività come le altre: abbinata alla seduta (R1 con l'evento, altrimenti R2), con durata, carico e RPE.
- Il carico è una stima basata sulla durata prevista, non su quella reale: in pratica è il carico della seduta prevista, pesato dalla fatica percepita.
