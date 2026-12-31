# 0089 — Un invio non crea doppioni e non cancella ciò che c'era

**Quando leggerlo**: prima di cambiare come si scrive sul calendario di Intervals.icu, che cosa succede quando una risposta non arriva, o che cosa fa «Rigenera» quando Claude non risponde.

**Stato**: attiva. Completa la riconciliazione di [0054](0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md) e [0082](0082-applica-e-invia.md), e il punto 3 di [0088](0088-stati-veri-e-niente-lavoro-perso.md).

## Contesto

Il censimento delle funzioni del 31 dicembre 2026, fatto per la riprogettazione, ha trovato sei difetti gravi nell'app in uso:

- dopo ogni «Salva» compariva «Questa scheda è stata modificata altrove»: la stessa ora è scritta in due forme, `…Z` dall'app e `…+00:00` dal database;
- un «Rigenera» non riuscito toglieva di mezzo il messaggio approvato o corretto dal coach;
- svuotando la durata di uno step cambiava l'unità: 45 secondi diventavano 45 minuti;
- una seduta annullata, tolta da Intervals.icu, ripristinata e riapprovata risultava a posto, ma non partiva;
- una creazione senza risposta si ripeteva da sola, fino a tre volte: Intervals.icu poteva averla già eseguita, e l'atleta vedeva la seduta doppia;
- ogni aggiornamento riportava la seduta a mezzanotte, cancellando l'ora scelta dall'atleta.

## Decisione

1. **Una creazione non si ripete alla cieca.** Un `POST` senza risposta, o con un errore del server, si ferma. Dopo 2 secondi si rilegge il calendario: se l'evento c'è, è quello; altrimenti l'esito resta sconosciuto e lo si dice. Il tentativo dopo cerca prima di creare, nei 14 giorni intorno, perché la seduta può essere stata spostata. Se il calendario non si legge, non si crea nulla. Vale anche per l'attività di una seduta segnata a mano. Un 429 si ripete: la richiesta è stata rifiutata.
2. **Un evento si riconosce dall'identificativo di PCoach.** Per nome, testo, sport e giorno solo se l'esito è incerto, l'evento non ha un identificativo e non c'era già prima di creare: un allenamento scritto dall'atleta con lo stesso nome non si tocca. Una creazione rimasta incerta si riconosce anche leggendo la settimana: se nel frattempo la seduta è stata sostituita, l'evento risulta da rimuovere.
3. **PCoach decide il giorno, l'atleta l'ora.** Prima di aggiornare si rilegge l'evento: se il giorno è lo stesso, l'ora resta. L'impronta del contenuto inviato non comprende l'ora, altrimenti la seduta sembrerebbe sempre da aggiornare.
4. **Se l'atleta cambia la seduta fra l'anteprima e l'invio, ci si ferma** e il coach rilegge la settimana e sceglie quale tenere. Se ha già scelto di sovrascrivere, si scrive.
5. **Un «Rigenera» senza un messaggio nuovo rimette quello di prima**, approvato o in bozza, con le correzioni del coach e il motivo. Lo fa il database in una sola operazione (`restore_weekly_review`): subito dopo «Rigenera» o «Riprova», e al primo giro automatico non riuscito se la pagina era stata chiusa. Vale per qualunque causa, anche una lettura che si interrompe. Le attese di Claude stanno in 140 secondi in tutto, perché la funzione viene chiusa dopo 150.
6. **Due date sono uguali se indicano lo stesso istante**, comunque siano scritte.
7. **Una seduta tolta da Intervals.icu e poi riapprovata è da inviare.**

## Conseguenze

- Ogni aggiornamento fa una lettura in più.
- Un errore del server durante una creazione non si riprova più da solo: il coach vede l'errore e preme «Riprova».
- La prova non riuscita di «Rigenera» si cancella: resta il motivo sulla versione tornata, finché non si approva o si rigenera.
- Due invii della stessa seduta partiti nello stesso momento da due finestre possono ancora creare due eventi: vedi [limiti-roadmap.md](../limiti-roadmap.md#sincronizzazione-delle-sedute-con-intervalsicu).

## Alternative considerate

- **Upsert di Intervals.icu per `external_id`**: non disponibile con le chiavi personali ([integrazioni.md](../integrazioni.md#intervalsicu-sincronizzazione-delle-sedute)). Quello per `uid` non dichiara questo limite e coprirebbe anche due invii nello stesso momento: da provare con un account di prova.
- **Preparare la nuova versione del feedback senza toccare la precedente**: più pulito, ma cambia la regola «una sola versione valida per settimana» su cui poggiano elenco, coda e indici. Rimandata.
- **Far scegliere l'ora al coach**: non serve, l'ora la mette l'atleta sul suo calendario.
