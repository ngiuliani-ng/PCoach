# 0102 — Le pagine dell'atleta: che cosa vede, e da dove arriva

**Quando leggerlo**: prima di mostrare un dato nuovo a un atleta, di toccare `athlete-app`, o di cambiare che cosa succede a una seduta già inviata.

**Stato**: attiva. Completa [0101](0101-accesso-degli-atleti.md), che dava all'atleta solo i suoi dati.

## Contesto

L'atleta entra in PCoach, ma le sedute le trova solo su Intervals.icu e il messaggio della settimana gli arriva copiato in chat. In PCoach però c'è anche ciò che non deve vedere: bozze, modifiche non ancora inviate, motivi, note del coach, messaggi non approvati.

## Decisione

1. **Vale ciò che ha sul calendario.** Una seduta si vede solo dopo l'invio, nella versione e nel giorno in cui gli è arrivata: è la regola di [0090](0090-vale-cio-che-era-sul-calendario.md), vista dalla sua parte. Una modifica non inviata non si vede, e una seduta tolta in PCoach si vede finché il calendario non lo sa. Una svolta si vede sempre. Vale anche per le assenze: le date sono quelle dell'ultimo invio.
2. **Una funzione a parte, `athlete-app`, con i campi scritti uno per uno.** L'atleta continua a non avere regole su nessuna tabella. Chi è lo dice il suo accesso, mai la richiesta. Se una lettura non riesce la risposta è un errore, non una pagina a metà: senza la cronologia si vedrebbero le modifiche non inviate.
3. **Watt e passi li calcola l'app con lo stesso codice del coach.** Il server manda le soglie e i modelli di zone. Un secondo calcolo prima o poi direbbe numeri diversi.
4. **Aprendo PCoach l'atleta fa rileggere le sue attività**, al massimo una volta ogni cinque minuti: «fatta» compare anche se il coach non ha ancora aperto niente. La regola è la stessa di «Sincronizza settimana» (`_shared/feedback/record.ts`).
5. **Tre settimane**: la scorsa, questa e la prossima. Più avanti le sedute cambiano ancora.
6. **Parole al posto delle sigle**: le zone hanno un nome («facile», «molto forte») accanto ai watt; le fasi dicono che cosa si fa («Si costruisce», «Si recupera»).
7. **Un'assenza si legge solo con le date.** «Poco tempo» e i giorni con meno minuti non si dicono.
8. **L'obiettivo di una seduta resta al coach.** Su Intervals.icu non è mai andato, e chi l'ha scritto finora non sapeva che l'atleta l'avrebbe letto. Ciò che l'atleta deve sapere sta in «Note per l'atleta».
9. **Il messaggio approvato si legge in PCoach.** Con un atleta che entra «Approva» basta, e «Copia» resta a parte. Di una settimana l'atleta legge l'ultimo testo approvato, anche mentre il coach ne prepara un altro.
10. **I dati stanno solo in memoria.** Sul dispositivo resta la data dell'ultimo messaggio aperto, per il numero accanto a «Messaggi», e uscendo sparisce.

## Conseguenze

- Serve la migrazione `0031` (`athlete_access.activities_read_at`) e una settima funzione.
- La migrazione dà anche alle funzioni il permesso che mancava per segnare una seduta svolta senza il coach: i trigger di `workouts` girano con il ruolo di chi scrive.
- Per ora l'atleta legge e basta: dire come sta, che non riesce o com'è andata arriva dopo.
- Senza rete e senza dati già letti non si vede niente: le sedute restano su Intervals.icu e sull'orologio.
- Un campo nuovo di una seduta non arriva all'atleta finché non si aggiunge in `ownView.ts`.

## Alternative considerate

- **Regole del database per atleta**: valgono per righe intere, e una riga di `workouts` contiene anche la bozza nuova e il motivo di «da verificare».
- **Leggere il calendario di Intervals.icu**: direbbe che cosa ha l'atleta, ma servirebbe la sua chiave a ogni apertura, e i passi tornerebbero in un altro formato.
- **Mostrare anche le modifiche non inviate, segnate come provvisorie**: il coach prova e cambia idea, e l'atleta seguirebbe una seduta che non c'è.
