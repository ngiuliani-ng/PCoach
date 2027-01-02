# 0110 — Due settimane tipo, scelte settimana per settimana nel piano

**Quando leggerlo**: prima di toccare la Disponibilità nella Scheda, i minuti di una settimana, il calendario mandato a Claude o qualunque controllo che chiede «quel giorno l'atleta può?».

**Stato**: attiva. Completa [0077](0077-minuti-decisi-dal-coach.md), [0094](0094-il-piano-a-pagina-intera.md) e [0097](0097-assenze-limiti-rientro.md).

## Contesto

Un atleta alterna settimane in bici e settimane di corsa. Nella Scheda c'era posto per una settimana sola, e il coach ci scriveva «Bici Easy / Corsa Easy» giorno per giorno. Ne venivano tre problemi:

- i minuti di bici e di corsa andavano in tutte e due le settimane, con tutte le sedute: il doppio di ciò che l'atleta fa;
- «quale settimana è» stava solo nelle indicazioni a Claude, da riscrivere a ogni piano;
- la settimana di corsa faceva da base alla bici, e viceversa: il livello proposto scendeva o spariva.

Il coach ha proposto due settimane tipo da scegliere quando genera il piano. Vale anche per chi ha turni di lavoro diversi.

## Decisione

1. **Nella Scheda le settimane tipo sono una o due**, mai di più. Ognuna ha nome, giorni, minuti massimi e attività. Il numero di sedute a settimana resta uno.
2. **Aggiungendo la seconda, «Bici / Corsa» si divide**: la prima parte resta, la seconda passa nella settimana nuova. Il resto si copia. Toglierne una lascia l'altra.
3. **I nomi li scrive il coach.** Finché non lo fa sono «Settimana A» e «Settimana B», mai il nome di uno sport: due settimane possono avere gli stessi sport e orari diversi.
4. **Quale vale lo sceglie il coach, settimana per settimana**, nella pagina del piano. PCoach ne propone una: quella che la settimana ha già, altrimenti quella della stessa settimana del ciclo prima, altrimenti la prima. È un punto di partenza, non una decisione.
5. **La scelta resta scritta nel piano** (`weeks_meta[].usual_week`). Per i piani di prima si deduce dalle sedute: conta gli sport, poi i giorni. Se non si capisce resta ignota, e i controlli usano la più larga delle due: meglio un avviso in meno che uno falso.
6. **Gli sport di un giorno si leggono da «Di solito fa»**, senza un campo nuovo. Uno sport che in quella settimana ha meno giorni che nell'altra fa solo quelli: il lungo intero se il suo giorno c'è, le altre sedute in proporzione; zero giorni, zero minuti. Una cella fissata dal coach vale comunque.
7. **Una settimana con meno sedute di uno sport non fa da base per quello sport**: la crescita riparte dall'ultima piena, e il livello proposto si legge solo dalle settimane piene. Se uno sport torna solo nello scarico, il suo livello è quello scarico riportato a un carico pieno.
8. **Fra due settimane tipo diverse il volume non si confronta**: l'aumento sarebbe un effetto dell'alternanza.
9. **Claude riceve il calendario già giusto**, con giorni e attività della settimana scelta, e l'elenco di quale vale quando. Non riceve le due settimane da cui scegliere.
10. **L'atleta vede un elenco solo di giorni**: può se può in una delle due, con il tempo più lungo. Ciò che chiede di cambiare, e il coach accetta, vale in tutte e due.
11. **Con una settimana tipo sola non cambia niente**: né le pagine, né i minuti, né la richiesta a Claude.

## Alternative scartate

- **Leggere «Bici / Corsa» dal testo e scegliere lo sport della settimana nel piano**: non copre giorni e orari diversi, e una barra in un testo libero non è un dato.
- **Un numero libero di settimane tipo**: nessun caso vero, e ogni scelta nel piano diventerebbe un menu.
- **Un'alternanza automatica (una e una)**: chi alterna non lo fa sempre nello stesso ordine, e il piano lo decide il coach.

## Conseguenze

- Nessuna migrazione: la seconda settimana sta nel JSON della scheda, la scelta in `weeks_meta` e in `plan_generations.targets`.
- Ogni controllo sui giorni passa da `rulesFor` con la settimana tipo che vale (`usualFinder`), mai direttamente da `days_available`.
- La funzione `athlete-app` va pubblicata insieme all'app.
