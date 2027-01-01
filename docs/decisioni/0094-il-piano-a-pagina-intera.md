# 0094 — Il piano a pagina intera: una proposta che non si perde e si ritocca

**Quando leggerlo**: prima di toccare «Genera», «Prosegui» o «Ripianifica» nella nuova interfaccia, il modo in cui la risposta di Claude arriva all'app, i ritocchi a una proposta o il motivo dello scarto.

**Stato**: attiva. Vale con «Nuova interfaccia» accesa ([0091](0091-nuova-interfaccia-squadra.md)); con l'interruttore spento resta il dialogo di [0077](0077-minuti-decisi-dal-coach.md), [0081](0081-ripianifica-mirata.md) e [0082](0082-applica-e-invia.md). La risposta scritta dal server (punto 2) vale con entrambe.

## Contesto

Chiedere un piano a Claude dura fino a due minuti, in un dialogo che andava tenuto aperto: con il telefono bloccato o la pagina chiusa la risposta si perdeva, e si pagava un'altra richiesta. La proposta era un elenco lungo in cui la qualità, che è ciò che il coach controlla, stava in mezzo alle sedute facili. Se una sola seduta non andava bene si poteva solo scartare tutto, oppure applicare e poi correggere. Scartando non si diceva perché, e la richiesta dopo ripeteva lo stesso errore. «Applica e invia» mandava subito tutto all'atleta.

## Decisione

1. **Una pagina, non un dialogo**, con gli stessi indirizzi (`?dialogo=genera|prosegui|ripianifica`) e la seduta o la settimana aperta in `voce`. La logica è una sola, `composables/usePlanMaker.ts`, per la pagina e per il dialogo di prima.
2. **La risposta la scrive il server.** `claude-proxy` riceve l'id della riga di `plan_generations` e ci scrive la risposta, o l'errore, solo se la richiesta è ancora aperta. L'app rilegge quella riga se la sua risposta non torna. Quindi si può chiudere la pagina: la proposta si ritrova in Squadra e nel piano. Le sedute bloccate, aggiunte o spostate intanto restano, e la pagina lo dice.
3. **Squadra dice a che punto è**: «Proposta in arrivo», che non è una cosa da fare e non diventa mai il pulsante principale; «Proposta da leggere»; «Proposta non riuscita», per un giorno. Prendono il posto di «Piano da fare».
4. **Una richiesta nuova non cancella quella di prima.** La proposta già arrivata resta finché non arriva l'altra: se Claude non risponde si torna a quella. Così non serve chiedere una conferma. Una proposta che arriva chiude solo le richieste più vecchie: una più recente, fatta da un altro dispositivo, resta.
5. **Prima la qualità.** Le frecce passano prima dalle sedute di qualità cambiate, poi dalle altre; «2 da guardare» porta, uno alla volta, a ogni avviso, scritto accanto a ciò di cui parla.
6. **La proposta si ritocca prima di applicarla**: giorno, durata e nota di una seduta, «Tieni quella di ora», «Escludi», e i minuti di uno sport in una settimana. I ritocchi si salvano con la proposta, in `targets.edits`, e si rifanno ogni volta dalla risposta di Claude dopo il conto dei minuti: le altre sedute non cambiano, e «Rimetti quella di Claude» riporta davvero a com'era. Una seduta si riconosce dal suo posto nella risposta. Dove il coach ha cambiato una seduta, gli avvisi sui minuti di quella settimana non si mostrano: li ha decisi lui.
7. **Scartando si può dire perché** (troppo carico, giorni sbagliati, sedute sbagliate, era una prova). È facoltativo. Il motivo si salva in `error` della generazione scartata e, tranne «era una prova», compare in testa alla nota della richiesta dopo, dove il coach lo legge e lo cambia: a Claude va solo ciò che c'è scritto lì. Applicando si toglie dalla nota, che lo Storico mostra come motivo della fine del piano di prima.
8. **Un riepilogo prima di «Applica e invia»**, come per ogni invio ([0092](0092-settimana-seduta-e-riepilogo.md)): quante sedute nuove, tolte e da verificare, e quelle di prima che partono anche loro o restano bozze. Chiave, zone e soglie si controllano prima di applicare: se fermano l'invio si vede lì, e il piano si può applicare lo stesso.
9. **«Resta la vecchia» si può togliere subito.** Se la seduta nuova è da verificare non parte, e l'atleta vede ancora quella di prima ([0082](0082-applica-e-invia.md)): il riepilogo lo dice per ogni seduta, con «Toglila». Con «Solo i minuti» e «Solo la qualità» lo dice e basta: la seduta è la stessa, e toglierla vorrebbe dire annullarla.
10. **I motivi di salute non vanno nella nota**, che arriva a Claude: il campo lo ricorda.

## Conseguenze

- Nessuna migrazione: `targets`, `error` e `raw_response` c'erano già.
- `claude-proxy` va pubblicata prima dell'app. L'app di prima, che non manda l'id, funziona come prima.
- La risposta scritta dal server è il testo di Claude: la proposta si ricava e si controlla nell'app, la prima volta che si apre.
- Una richiesta aperta senza risposta dopo 170 secondi (`PLAN_ANSWER_MS`) è non riuscita: la funzione si ferma a 150.
- Annullare un'attesa chiude la richiesta ma non ferma Claude: quella chiamata si paga lo stesso.
- Fra due dispositivi vale l'ultimo salvataggio dei ritocchi.
- Le ore delle settimane passate, nelle scelte, contano anche ciò che l'atleta ha fatto fuori dal piano, perché è da lì che si riparte: possono essere più di quelle di Settimana e Percorso, che contano solo le sedute ([0093](0093-feedback-percorso-storico.md)).

## Alternative considerate

- **Una conferma prima di sostituire una proposta non letta**: una domanda in più per proteggere qualcosa che si può semplicemente tenere.
- **Una colonna per i ritocchi e una per il motivo dello scarto**: più chiaro nel database, ma con una migrazione per dati che vivono pochi minuti.
- **Riscrivere solo una seduta con Claude**: altre richieste e altre attese; «Solo la qualità» c'è già, e una seduta si corregge a mano dopo aver applicato.
- **Un avviso sul telefono quando la proposta è pronta**: rimandato al rilascio delle notifiche.
