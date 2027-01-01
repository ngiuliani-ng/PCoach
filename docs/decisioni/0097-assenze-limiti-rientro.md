# 0097 — Assenze, limiti e rientro

**Quando leggerlo**: prima di cambiare che cosa succede quando un atleta non si allena o deve evitare qualcosa: le sedute di quei giorni, l'evento su Intervals.icu, i minuti del piano, il rientro, i conti e il feedback.

**Stato**: attiva. Integra [0067](0067-fasi-visibili-e-ciclo-che-riparte.md) con la fase «pausa», [0077](0077-minuti-decisi-dal-coach.md) con i minuti persi e con il rientro sport per sport, [0083](0083-il-feedback-guida-la-settimana.md) con «Torna com'era». Le finestre valgono con «Nuova interfaccia» accesa ([0091](0091-nuova-interfaccia-squadra.md)); le regole valgono sempre.

## Contesto

Un atleta in ferie, malato o infortunato restava con le sedute sul calendario. Il coach le toglieva una per una, e niente ricordava perché. La settimana risultava non svolta, il feedback ne chiedeva conto, il piano dopo ripartiva come se niente fosse. Claude veniva avvisato solo scrivendolo a mano nelle note.

## Decisione

Scelte del coach:
1. **Un'assenza ha due date, un tipo e quanto si allena.** I tipi sono «Ferie o impegno», «Malattia», «Infortunio». Non c'è un campo per il motivo.
2. **Il tipo serve solo al rientro e resta in PCoach.** A Claude arriva «assente», su Intervals.icu solo «Assente». Si cancella 90 giorni dopo la fine.
3. **PCoach propone, il coach decide seduta per seduta.** Niente si toglie, si accorcia o si rimette senza conferma.
4. **Il rientro si chiede una volta sola**, intorno al giorno in cui si torna: sempre dopo malattia e infortunio, dopo le ferie solo da 7 giorni in su. Due assenze attaccate contano come una. Non si chiede niente sulle sedute dopo una malattia mentre si scrive l'assenza.
5. **Il rientro prudente si accende da solo dopo 7 giorni di fila senza allenarsi, 4 con malattia o infortunio.** Il ciclo riparte da carico 1 solo con almeno 4 giorni di assenza e più di metà dei minuti persi. Si spengono sempre con un tocco.
6. **Un limite ha sempre una scadenza.** Vale per tutto uno sport o per una sua parte, e dice che cosa evitare.

Scelte dell'assistente:
7. **Due tabelle e non la scheda.** Il server le legge, e salvarne una non si scontra con una scheda aperta altrove. `save_absence` salva assenza e sedute insieme, o niente.
8. **Una funzione sola dice quanto tempo c'è in un giorno**, per Claude, controlli, minuti e feedback (`_shared/workouts/absences.ts`). Vale il più stretto fra settimana tipo e assenze; un giorno chiuso lo apre solo una gara.
9. **Una seduta in un giorno assente e senza attività non conta**, né fra le svolte né fra quelle mancate. Conta se c'è un'attività, o se il coach l'ha tenuta o accorciata (`absence_id`).
10. **I minuti persi sono la quota che quei giorni hanno nell'ultima settimana di carico intera**, sport per sport. Non si recuperano e non passano a un altro sport. Se una gara prende il posto del lungo, quel giorno non si perde due volte. Oltre il 20% la settimana di carico dopo ripete lo stesso gradino e il feedback non confronta le due settimane.
11. **Il rientro vale sport per sport**, dal giorno in cui si torna e qualunque sia la fase. Riparte dal primo carico del ciclo interrotto, ricomincia dopo ogni pausa e finisce con una gara A o B. La qualità si ferma solo negli sport che rientrano. La palestra non cambia. Ogni settimana di rientro ricorda il carico a cui sta tornando (`level`): ripianificare non riduce una seconda volta. Dopo ferie cadute tutte in settimane già leggere resta proposto ma spento. Dopo 28 giorni il livello lo sceglie il coach.
12. **Una pausa resta aperta finché il ciclo non riparte.** Ripianificando da dopo la pausa si propone ancora carico 1, anche se le settimane erano già scritte, a meno che ci siano già stati un carico 1 o uno scarico, o che il coach abbia scelto «Prosegue» (`went_on`). «Prosegue» vale per quella pausa e non per le successive.
13. **Sul calendario va un evento solo, da due giorni in su**, sempre di categoria ferie. Dopo la scrittura si controllano i giorni salvati.
14. **Un'assenza scritta dall'atleta non si importa da sola.** Il coach l'aggiunge o la ignora. Aggiunta, resta l'evento dell'atleta: PCoach ne aggiorna le date e non la toglie, e se l'atleta le cambia lo dice.
15. **Una settimana senza sedute che contano, perché l'atleta era assente, non ha feedback** e non si chiama Claude.
16. **«Torna com'era»** rimette le sedute di una settimana ridotta com'erano, leggendole dalla cronologia. Quelle svolte, cambiate dopo o in un giorno assente restano. Una seduta tolta da un'assenza e rimessa in una settimana ridotta dopo si propone corta (scelta del coach).

## Conseguenze

- Serve la migrazione `0028`, da eseguire prima delle funzioni del server e dell'app.
- `ANALYSIS_VERSION` passa a 1.11.0. I feedback già preparati restano com'erano.
- Chi guarda il calendario dell'atleta vede che è assente, non perché.
- Cancellato il tipo, di un'assenza vecchia non si sa più se fosse una malattia: il rientro da confermare è passato da tempo.
- Le assenze passate si possono scrivere anche dopo: cambiano solo i conti, nessuna seduta.

## Alternative considerate

- **Togliere da solo le sedute dei giorni assenti**: più veloce, ma un atleta in ferie può voler correre lo stesso. Decide il coach.
- **Spostare le sedute perse nei giorni liberi**: carica di più proprio la settimana in cui c'è meno tempo.
- **Un evento per tipo su Intervals.icu** (malattia, infortunio): un dato di salute su un conto che possono leggere altre app.
- **Un campo libero per il motivo**: il coach lo sa già, e PCoach non ne farebbe niente.
- **Rientro uguale per tutti gli sport**: chi si è fermato solo con la corsa perderebbe anche la bici.
