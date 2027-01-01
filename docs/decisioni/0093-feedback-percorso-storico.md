# 0093 — Feedback, Percorso e Storico: un conto solo e un messaggio che si corregge

**Quando leggerlo**: prima di toccare le pagine Feedback, Percorso o Storico della nuova interfaccia, il conto delle sedute svolte di una settimana, l'approvazione di un messaggio per l'atleta o «Rigenera».

**Stato**: attiva, tranne il punto 11, superato da [0109](0109-i-problemi-nella-pagina-dell-atleta.md): le pagine sono tre, e sforzo e settimana ridotta si aprono nella pagina. Prende il posto della pagina del Feedback di [0083](0083-il-feedback-guida-la-settimana.md) e del messaggio approvato in sola lettura.

## Contesto

La stessa settimana aveva numeri diversi secondo la pagina: la pagina iniziale contava le sedute com'erano adesso, il feedback com'erano il lunedì mattina. Per capire una settimana andata male si leggeva una tabella con tutte le sedute, anche quelle andate bene. Un messaggio approvato non si poteva più correggere né copiare con un tocco: per cambiare una parola serviva «Rigenera», che riscriveva tutto. E da nessuna parte si vedeva il percorso fino alla gara: le settimane fatte, quelle da fare, dove finisce il piano.

## Decisione

1. **Un conto solo** (`domain/weekResult.ts`), usato da Squadra, Settimana, Feedback, Percorso, Storico e dalla riga «come sta»: parte dalle sedute come sono adesso e prende dal feedback solo ciò che le sedute non sanno, cioè il giudizio delle ripetute, i dati che non si leggono, le attività in più e quelle abbinate senza certezza, che sulla seduta non si scrivono ([0090](0090-vale-cio-che-era-sul-calendario.md)). «In parte» non conta come svolta; ciò che è senza dati o mai inviato resta fuori sia dalle sedute sia dalle ore. Una seduta tolta o spostata in un'altra settimana dopo il feedback non conta più in quella di prima; finché il messaggio è da mandare, o è l'ultimo, la pagina dice che è cambiata.
2. **Prima ciò che non è andato come previsto.** Il feedback elenca solo quelle sedute, con una parola e il numero che la spiega; le altre stanno in «5 come previsto». Lo Storico a parole dice solo quello.
3. **«Approva e copia» è un gesto solo**, perché il messaggio lo consegna il coach ([0052](0052-niente-email-del-feedback.md)). Se il browser non copia, il messaggio è approvato lo stesso e il testo resta selezionato.
4. **Un messaggio approvato si corregge.** La correzione si salva in `coach_text` e il messaggio è «da ricopiare» finché il coach non preme «Salva e copia»: fino ad allora vale quello che l'atleta ha già. Sul server `approve` accetta anche una valutazione `approved`, solo se l'ora di approvazione è quella del messaggio che il coach aveva davanti: un dispositivo rimasto indietro non sovrascrive un messaggio approvato altrove.
5. **«Rigenera» chiede che cosa correggere**, facoltativo. La frase va a Claude con i dati di quella richiesta e non si salva; se Claude non risponde resta scritta nella finestra. La finestra ricorda di non scriverci motivi di salute. Il testo di prima si riprende, e si torna a quello nuovo.
6. **Se una seduta cambia dopo il messaggio, la pagina lo dice e non riscrive nulla.** Decide il coach. Di una settimana vecchia già approvata non lo dice: non si rincorre.
7. **Una bozza mai approvata smette di essere una cosa da fare quando arriva il messaggio della settimana dopo.** Resta leggibile come «non mandato».
8. **«Nessuna seduta da valutare» si può ricontrollare**: le sedute possono tornare dopo.
9. **Il Percorso va da otto settimane fa, o dall'inizio del piano, alla prossima gara A**, o alla fine del piano se una gara A non c'è; al massimo quaranta settimane. Le settimane senza sedute si vedono: è lì che manca il piano.
10. **I filtri dello Storico stanno nell'indirizzo**, così «indietro» da una seduta riporta dove si era. Senza filtri lo Storico arriva a oggi; le settimane da fare stanno nel Percorso, e qui si trovano scegliendo un esito.
11. **Le pagine di un atleta sono quattro**: Settimana, Percorso, Profilo, Anomalie, nella testata e in basso sul telefono. Il feedback appartiene alla settimana e si apre da lì, dal pulsante principale o dai link. Gli indirizzi non cambiano.

## Conseguenze

- Dopo che un esito cambia, il messaggio può citare un numero diverso da quello della pagina: c'è l'avviso, e «Rigenera» lo allinea.
- `coach_text` può essere pieno anche su una valutazione `approved`. Nelle righe approvate prima di questa versione è rimasto il testo di allora: conta solo se `coach_text_at` è dopo `approved_at`.
- Con l'interfaccia di prima un messaggio corretto dopo l'approvazione mostra ancora quello approvato.
- Finché le due interfacce convivono ci sono due conti dell'aderenza: quello del feedback salvato, nella vecchia, e quello di adesso, nella nuova.

## Alternative considerate

- **Rigenerare da soli quando cambia un esito**: riscriverebbe un testo che il coach ha già letto o corretto.
- **Una nuova versione a ogni correzione di un messaggio approvato**: più righe e più numeri di versione per una virgola.
- **Salvare la frase di «Rigenera»**: potrebbe contenere dati personali, e serve una volta sola.
- **Lo Storico come quinta pagina nella testata**: si usa ogni tanto; sul telefono cinque voci non ci stanno.
