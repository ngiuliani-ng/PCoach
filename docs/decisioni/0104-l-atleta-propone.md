# 0104 — L'atleta tiene i suoi dati e propone; il coach conferma

**Quando leggerlo**: prima di toccare «I tuoi dati», le richieste dell'atleta nella Scheda, «Il tuo carico» o le notifiche all'atleta.

**Stato**: attiva. Completa [0102](0102-pagine-dell-atleta.md) e [0103](0103-l-atleta-risponde.md); estende agli atleti le notifiche di [0098](0098-notifiche-sul-dispositivo.md).

## Contesto

Peso, giorni liberi e gare li sa l'atleta, ma li scrive il coach, dopo un messaggio in chat. Se il messaggio non arriva, il piano usa dati vecchi. L'atleta poi apre PCoach solo quando se ne ricorda, e una seduta di domani cambiata stasera può non vederla.

## Decisione

1. **Ciò che è suo lo scrive da solo**: nome, cognome, email, anno di nascita, sesso, peso. Entra subito nella scheda, e non serve una conferma. L'email è anche quella con cui entra: cambiano insieme, o nessuna delle due. Sotto i 18 anni serve il sì di un genitore, che chiede il coach: da solo l'atleta non può scrivere un anno che lo rende minorenne.
2. **Ciò che cambia il piano lo propone**: giorni e tempo, gare, «Da sapere» (fattori di vita e nota). La scheda resta com'è finché il coach non decide, e l'atleta vede che cosa ha chiesto e può ritirarlo. Ne vale una per cosa: l'ultima.
3. **Il coach conferma dalla Scheda.** Squadra dice che c'è una richiesta, senza urgenza. In cima alla parte giusta ci sono prima e dopo, con «Metti nella scheda» e «Lascia com'è». «Metti nella scheda» scrive nei campi, che il coach può ritoccare: la risposta parte quando salva.
4. **Entra solo ciò che l'atleta ha cambiato** rispetto a ciò che aveva davanti: un giorno, un fattore o un campo di una gara che non ha toccato resta come l'ha messo il coach nel frattempo, anche se la richiesta è partita senza rete il giorno dopo.
5. **Una richiesta si chiude da sola** quando la scheda salvata la contiene, anche se il coach ha scritto a mano. Messa nella scheda e ritoccata vale come un sì, purché sia cambiato qualcosa di ciò che l'atleta chiedeva. Se intanto l'atleta l'ha ritirata o riscritta, il coach lo legge, e quella nuova resta da decidere.
6. **Ciò che scrive l'atleta non toglie niente al coach.** Se la scheda è aperta con modifiche da salvare, i campi dell'atleta ci entrano e le modifiche restano. Se hanno cambiato lo stesso campo, vale quello del coach, da salvare. Una modifica dell'atleta rimasta senza rete da un altro giorno non copre ciò che intanto è cambiato nella scheda. «Rimetti» di una scheda che nel frattempo è cambiata resta «modificata altrove».
7. **Dopo il consenso, «È tutto giusto?»**: l'atleta vede una volta ciò che il coach ha scritto di lui, prima di tutto il resto.
8. **«Il tuo carico» in una riga**: più del solito, come al solito, meno del solito, e perché, preso dal piano. Confronta l'atleta con se stesso (carico acuto su cronico, oltre 1,30 e sotto 0,70), dopo sei settimane di allenamenti e con dati di non più di tre giorni. Aperta, mostra le ultime otto settimane. Nessun numero di forma, nessun consiglio, nessun rischio.
9. **Le notifiche all'atleta sono poche**: una seduta di oggi o domani cambiata, un piano nuovo, un messaggio, una risposta. Al massimo una ogni mezz'ora, mai dalle 21 alle 7, mai il motivo. Ciò che cambia più in là si legge in PCoach. Il telefono lo chiede una volta sola, dopo che PCoach ha detto a che cosa servono.
10. **Un dispositivo è di una persona sola.** Se entra un altro, le notifiche di prima si spengono. Ciò che ognuno ha scritto senza rete aspetta il suo ritorno.

## Conseguenze

- Serve la migrazione `0033`: due tabelle, una colonna su `push_subscriptions` e la funzione che mette una richiesta al posto di quella di prima. `my_profile()` non c'è più: i dati dell'atleta arrivano da `athlete-app`, con le richieste.
- L'atleta legge la «Nota sui fattori di vita» e ciò che fa di solito in un giorno: prima erano solo del coach. «Note libere» resta sua.
- Se il coach mette nella scheda «Da sapere» o una gara, arrivano anche a Claude, come ciò che scrive lui: l'informativa lo dice (`2027-01.3`).
- Le richieste si vedono solo nella nuova interfaccia.

## Alternative considerate

- **Giorni e gare scritti direttamente nella scheda**: un giorno in meno cambia il piano già inviato, e il piano è del coach.
- **Una conferma anche per peso e nome**: una cosa in più da fare, senza niente da decidere.
- **Una pagina di richieste per il coach**: per decidere su un giorno serve vedere gli altri, e quelli stanno nella Scheda.
- **Il numero della forma all'atleta**: si guarda ogni giorno, e un numero basso spaventa anche quando è previsto.
- **Una notifica per ogni cambiamento**: un coach che sistema il piano ne manderebbe venti.
