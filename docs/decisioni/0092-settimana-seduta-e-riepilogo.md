# 0092 — Settimana, seduta e un riepilogo prima di ogni invio

**Quando leggerlo**: prima di toccare la Settimana della nuova interfaccia, il riquadro o la modifica di una seduta, il pulsante «Approva e invia», l'elenco che si conferma prima di un invio o il salvataggio automatico di una seduta.

**Stato**: attiva. Vale con «Nuova interfaccia» accesa ([0091](0091-nuova-interfaccia-squadra.md)); con l'interruttore spento restano il pannello di [0047](0047-seduta-in-visualizzazione-e-target-assoluti.md) e [0049](0049-vista-della-seduta-cifre-esecuzione-e-rpe.md) e «Sincronizza settimana».

## Contesto

Per mandare una settimana servivano tre passaggi in tre posti: approvare le bozze, aprire «Sincronizza settimana», scegliere le righe. Una modifica semplice, come accorciare di 10 minuti o spostare di un giorno, voleva l'editor completo. E prima di inviare non si leggeva che cosa sarebbe cambiato per l'atleta: solo «da aggiornare».

## Decisione

1. **Salvare subito, inviare dopo.** Giorno, durata e ogni modifica si salvano da soli in PCoach. All'atleta non arriva nulla finché il coach non conferma il riepilogo. Una modifica con un errore non si salva: la pagina dice quale, e uscendo lo chiede.
2. **Un pulsante e un riepilogo soli per bozze, modifiche e sedute tolte.** Il numero sul pulsante è il numero di righe del riepilogo, perché lo calcola la stessa funzione. La conferma approva le bozze in elenco e invia: «approva» e «invia» non sono più due momenti. Chi vuole solo approvare ha «Approva senza inviare» nella seduta e, per tutte, nel menu «Piano».
3. **Il riepilogo dice prima e dopo**, seduta per seduta, con le parole di chi si allena: giorno, durata, lavoro principale. Il «prima» è la versione inviata, presa dalla cronologia; se non si trova si legge «modificata», senza inventare.
4. **Alla conferma PCoach rilegge tutto.** Se una riga è cambiata, o se l'atleta ha cambiato ancora la stessa seduta, non parte nulla: «È cambiato qualcosa: ricontrolla». Vale anche per «Riprova».
5. **Ciò che l'atleta ha cambiato o tolto è da decidere, senza una risposta già scelta.** Le altre sedute partono lo stesso. Se ha spostato solo il giorno si può tenere il suo: lo si riconosce dall'impronta dell'evento.
6. **Ordine d'invio**: prima le tolte, dal giorno più vicino; poi nuove e cambiate; per ultime le sostituite, quando la nuova è arrivata. Così l'atleta non resta mai con due sedute dure o con nessuna. Se la nuova non parte ancora, la vecchia resta, salvo che il coach scelga di toglierla. Una seduta porta con sé quella che sostituisce, anche se è in un'altra settimana. Dopo tre errori di fila l'invio si ferma; «Riprova» manda solo ciò che manca.
7. **La durata cambia con − e +, 5 minuti alla volta**: prima le parti facili, come in «Ripianifica», poi una ripetuta alla volta, mai sotto due. Tornando al punto di partenza la seduta è identica.
8. **Nella modifica si tocca un blocco del disegno e si cambia quello**, invece di un elenco di campi per ogni step. Il nome che cita la serie («5 × 4'») la segue. «Annulla» torna indietro di una modifica alla volta, «Annulla tutto» a com'era aprendo la pagina.
9. **Un limite del giorno superato a mano si dice e non ferma l'invio**: decide il coach. Resta da verificare una seduta che lo era già: se il motivo è il tempo del giorno, una zona che l'atleta non ha o la struttura incompleta, finché c'è; se è un altro, finché il coach preme «Va bene così».
10. **Cambiata e riportata com'era, una seduta non è più da inviare.** Lo dice l'impronta di ciò che è stato inviato: se è uguale, l'app segna la revisione come già inviata.
11. **I salvataggi di una seduta vanno in fila, e partono dalla versione che il coach aveva davanti.** Se intanto è cambiata altrove vale l'altra, e PCoach lo dice: non si sovrascrive e non si prosegue verso l'invio.
12. **Niente domanda prima di togliere una seduta o di superare un limite**: si torna indietro con «Rimetti la seduta», e il limite è scritto accanto. Il riepilogo è l'unica conferma.

## Conseguenze

- Ogni pausa di circa un secondo durante una modifica può creare una versione nella cronologia.
- Con «Lascia la sua» la seduta resta com'è e il prossimo riepilogo la chiede di nuovo: PCoach non tiene ancora la versione dell'atleta.
- Le differenze di zone e soglie fermano ancora tutte le sedute dell'atleta, non solo quelle che le usano.
- `workout_sync.synced_revision` lo scrive anche l'app, solo quando l'impronta coincide; prima lo scriveva solo il server.
- Finché le due interfacce convivono ci sono due elenchi prima dell'invio, `SyncWeekDialog.vue` e `SendReviewDialog.vue`; le regole di ciò che può partire sono le stesse (`_shared/workouts/sync.ts`).

## Alternative considerate

- **Un pulsante «Salva» nella modifica**: due conferme per ogni cambio, e il lavoro si perde fra telefono e computer.
- **Inviare subito ogni modifica**: l'atleta riceverebbe ogni ripensamento.
- **Una risposta già scelta per ciò che l'atleta ha cambiato**: con una conferma distratta si cancellerebbe una sua scelta.
- **Tenere fermo ciò che supera il tempo del giorno**: PCoach deciderebbe al posto del coach.
