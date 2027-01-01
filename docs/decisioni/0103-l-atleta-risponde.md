# 0103 — L'atleta risponde: come sta, che non riesce, com'è andata

**Quando leggerlo**: prima di toccare le segnalazioni, «L'ho fatta», o di dare a Claude qualcosa che l'atleta ha scritto.

**Stato**: attiva. Completa [0102](0102-pagine-dell-atleta.md), dove l'atleta legge e basta.

## Contesto

Che un atleta ha la febbre, o giovedì lavora fino a tardi, il coach lo sa da un messaggio in chat, se arriva. La seduta intanto resta sul calendario, e il lunedì risulta «senza attività». Lo stesso per chi si allena senza orologio. Ciò che l'atleta scrive è però il dato più delicato di PCoach: può essere una malattia.

## Decisione

1. **Tre cose, e nessuna è obbligatoria.** «Come stai?» ogni giorno, con un tocco; «Non riesco» su una seduta o su più giorni; «L'ho fatta», o «Racconta com'è andata». Chi non risponde non vede avvisi, e un giorno senza risposta non vuol dire niente.
2. **«Bene» e «Così così» non chiedono altro.** «Male» chiede che cosa (poche energie, una malattia, un dolore) e se riesce ad allenarsi. Il giorno dopo la domanda diventa «Va meglio?», e «Bene» chiude.
3. **Le sedute le cambia solo il coach.** Una segnalazione non sposta e non toglie niente: dice al coach che c'è da decidere.
4. **La risposta è ciò che il coach fa, e vale quando è partita.** Sposta, accorcia, toglie, segna assente o lascia la seduta com'è: PCoach ne ricava la risposta confrontando le sedute con com'erano quando l'atleta ha scritto (`before`). Finché la modifica non è sul calendario l'atleta legge «Decide il tuo coach». Con più sedute la segnalazione si chiude quando ognuna ha la sua. Vale solo ciò che il coach ha fatto **dopo**: prima di chiudere, PCoach rilegge le sedute che aveva in memoria da prima della segnalazione, e una seduta che non trova non è una seduta tolta. Una modifica mai inviata non diventa una risposta nemmeno quando il giorno è passato, e un'assenza risponde solo se i suoi giorni sono stati decisi dopo la segnalazione.
5. **Una segnalazione di oggi o domani passa davanti a tutto**, anche ai feedback, e manda subito una notifica. Le altre aspettano in Squadra. Passato il giorno, «non riesco» si chiude da sola; una malattia o un dolore restano finché l'atleta dice «Bene» o il coach risponde.
6. **Il motivo e le parole li legge solo il coach.** Claude sa solo che per una seduta senza attività l'atleta aveva avvisato, con la regola di non chiedere e non supporre il perché. La notifica dice «Giulia: segnalazione per oggi», mai che cosa.
7. **Dopo 90 giorni si cancellano** «Come stai?», il motivo e le parole, come il tipo delle assenze ([0097](0097-assenze-limiti-rientro.md)). Restano giorni, risposta e sforzo.
8. **«L'ho fatta» senza orologio vale come svolta**, con la durata e lo sforzo dell'atleta: è una seduta segnata a mano ([0054](0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md)), e la registra su Intervals.icu il coach. Resta nel giorno che l'atleta aveva sul calendario, e il feedback la conta come fatta anche prima che il coach la registri. Se poi arriva l'attività vale quella. Con l'attività già arrivata si dice solo lo sforzo, che conta se Intervals.icu non ne ha uno. Uno sforzo scritto dal coach non lo cambia mai.
9. **Senza rete si scrive lo stesso.** Ciò che non è partito resta sul telefono, si vede che aspetta, e parte da solo con il giorno in cui è stato scritto. Con «Esci» si perde, e prima lo si chiede; se la sessione finisce da sola resta, e parte rientrando. Una cosa scritta non sparisce mai in silenzio: esce dall'attesa solo se è partita, o se il server la rifiuta, e allora PCoach dice perché.
10. **La password del coach dimenticata si rimette dal computer**, con `npm run password`: PCoach non manda email, e chi ha il progetto Supabase può già fare tutto. L'utente del coach lo dice il database, quindi il comando non può cambiare la password di un atleta.

## Conseguenze

- Serve la migrazione `0032`: tre tabelle, due colonne su `workouts` e una su `athlete_absences`. L'atleta non ha regole nemmeno su queste: scrive solo da `athlete-app`.
- Il testo del consenso cambia (`2027-01.2`): chi aveva già accettato lo rilegge prima di continuare.
- Le segnalazioni si vedono solo nella nuova interfaccia.
- Il coach risponde con i comandi di sempre: non c'è una casella per scrivere all'atleta.

## Alternative considerate

- **L'atleta sposta la seduta da solo**: il giorno dopo un lavoro forte o due giorni prima della gara non è un dettaglio, e il piano è del coach.
- **Una proposta automatica a ogni segnalazione**: con una malattia sarebbe un consiglio medico.
- **Dire a Claude il motivo, per un messaggio più attento**: è il coach che conosce la persona, e può scriverlo lui.
- **Un voto da 1 a 10 ogni mattina**: un numero si guarda ogni giorno e non dice che cosa fare; tre parole bastano a vedere quando qualcosa dura.
- **Recupero della password con un'email**: serve un servizio che le mandi, che PCoach non ha.
