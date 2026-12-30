# 0082 — «Applica e invia»: il piano arriva all'atleta con un solo pulsante

**Quando leggerlo**: prima di cambiare che cosa parte verso Intervals.icu dopo una generazione, quando si toglie una seduta sostituita, o la voce «Sedute approvate non inviate».

**Stato**: attiva. Completa [0017](0017-sedute-entita-proprie-sincronizzazione-intervals.md): l'invio di più settimane insieme è ammesso da qui.

## Contesto

Dopo aver controllato una proposta, il coach doveva applicarla, approvare le sedute e aprire «Sincronizza settimana» per ognuna delle settimane. Una settimana dimenticata non si notava, e l'atleta restava con le sedute vecchie o senza sedute. La regola «una settimana alla volta» serviva a non scrivere mai sul calendario senza un'anteprima: ma l'anteprima della proposta è già quel controllo.

## Decisione

1. **Due pulsanti nell'anteprima, in tutti i modi**: «Applica e invia» e «Applica senza inviare». Senza chiave Intervals.icu c'è solo il secondo.
2. **«Applica e invia»** applica, approva le sedute nuove (o le bozze appena cambiate) senza nulla da verificare, legge tutte le settimane del periodo e poi invia, una settimana alla volta. Le «Da verificare» e le bozze mantenute restano in bozza.
3. **Zone o soglie diverse da Intervals.icu**: non parte nulla, nemmeno le rimozioni. Il piano resta applicato e approvato, e il motivo compare subito.
4. **Una sostituita si toglie solo quando la sua sostituta è sul calendario.** Con più ripianificazioni conta l'ultima della catena. Tolta senza sostituta, o con la sostituta annullata, si rimuove subito.
5. **Un evento cambiato a mano su Intervals.icu** non si sovrascrive e non si cancella; uno sparito non si ricrea. Decide il coach in «Sincronizza settimana». «Cambiato a mano» vuol dire che sono cambiati nome, testo, giorno o sport (`workout_sync.remote_hash`, migrazione `0025`).
6. **«Sincronizza settimana» segue le stesse regole**: le rimozioni partono per ultime, e quelle dei punti 4 e 5 non sono preselezionate. Il coach può sceglierle lo stesso.
7. **«Riprova» riparte dalla lettura** e manda solo ciò che manca. Dopo tre errori di fila l'invio si ferma.
8. **«Da fare» › «Sedute approvate non inviate»**: mai inviate, da aggiornare e da rimuovere, da oggi a 14 giorni, con un link per settimana. Copre un invio interrotto, bloccato o dimenticato.

Le operazioni sono quelle di `intervals-sync`, che in più restituisce e salva l'impronta degli eventi.

Il confronto sul contenuto nasce dai dati: fino al 30/12/2026, 60 invii su 779 avevano trovato un evento «modificato», a gruppi anche di 13 e 18 nella stessa ora e negli stessi giorni in cui era cambiata una soglia dell'atleta (18/10 e 28/12). Erano ricalcoli di Intervals.icu, e con la sola data di modifica «Applica e invia» si fermerebbe dopo ogni test.

## Alternative considerate

- **Riconoscere le modifiche a mano solo da `updated`**: scartata per i falsi allarmi qui sopra.
- **Un'operazione unica sul server per tutto il periodo**: scartata, quattro settimane possono superare il tempo massimo di una Edge Function, e l'avanzamento non si vedrebbe.
- **Togliere subito le sostituite**: scartata, se la nuova si blocca l'atleta resta senza seduta.
- **Inviare comunque le sedute non toccate da un blocco su zone o soglie**: scartata, il blocco vale per tutta la scheda.
- **Approvare anche le bozze mantenute**: scartata, il coach le ha tenute in bozza e l'anteprima non ne mostra il contenuto.
