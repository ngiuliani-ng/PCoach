# 0074 — Lo storico di allenamento al posto di volume, picco e calo

**Quando leggerlo**: prima di cambiare lo storico inviato a Claude (`domain/trainingHistory.ts`) o di rimettere nella scheda un volume scritto a mano.

**Stato**: attiva. Completa [0072](0072-dati-puliti-a-claude.md) (prompt 2.10.0).

## Contesto

Volume settimanale, picco degli ultimi 12 mesi e calo degli allenamenti si scrivevano a mano e restavano indietro. Un atleta aveva 4 ore di bici a settimana nella scheda e nelle ultime quattro ne aveva fatte 7,7, nessuna registrata, 4,5 e 2,6.

## Decisione

1. **PCoach calcola lo storico** delle ultime 8 settimane concluse, più quella in corso: per disciplina minuti, km, seduta più lunga e sedute svolte su quelle previste.
2. **La fonte è Intervals.icu**, letta quando si genera; se non risponde, le attività salvate con i feedback settimanali. Il messaggio dice quale delle due.
3. **Una settimana senza attività è «mancante», mai zero**: l'atleta può essersi allenato senza registrare.
4. **Sotto i 15 minuti di pausa** due attività della stessa disciplina sono una seduta sola, come nello studio sulla corsa più lunga che servirà ai minuti.
5. **Un'attività manuale si scarta** solo se lo stesso giorno ce n'è una da dispositivo, della stessa disciplina e di durata simile (entro il 35%).
6. **Volume, picco e calo escono dalla scheda e dal messaggio.** I valori salvati restano nei dati. La sezione «Stato di allenamento» diventa «Fattori di vita».

## Alternative considerate

- **Compilare da soli i campi della scheda**: scartata. Un numero nella scheda sembra una scelta del coach, e invecchia dal giorno dopo.
- **Inviare solo la media**: scartata. Con settimane da 0 a 463 minuti la media non descrive nessuna settimana.

## Conseguenze

- Senza storico il messaggio lo dice: Claude parte prudente e contano le indicazioni del coach.
- Le attività importate da Strava arrivano senza dati e non contano.
