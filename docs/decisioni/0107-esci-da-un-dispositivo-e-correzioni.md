# 0107 — «Esci» da un dispositivo solo, e correzioni dopo la riprogettazione

**Quando leggerlo**: prima di toccare l'uscita, il salvataggio della scheda, «Riprova» di un invio o ciò che succede quando si toglie una seduta segnata a mano.

**Stato**: attiva. Completa [0054](0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md) (attività registrate a mano), [0088](0088-stati-veri-e-niente-lavoro-perso.md) (niente lavoro perso) e [0090](0090-vale-cio-che-era-sul-calendario.md) (un invio alla volta).

## Contesto

Finita la riprogettazione, i 66 difetti dell'analisi da cui era partita sono stati ricontrollati uno per uno nel codice: 45 chiusi, 20 chiusi solo in parte, 1 aperto. Il controllo ne ha trovati altri. Quasi tutti hanno la stessa origine: una risposta che non arriva, o una pagina rimasta aperta mentre il resto cambiava.

Il più grave: «Esci» chiudeva l'accesso su **tutti** i dispositivi. Uscendo dal telefono, sul computer il database rispondeva «nessuna riga» senza un errore, e l'app lo leggeva come «non ci sono più atleti»: la scheda aperta si chiudeva con le modifiche non salvate.

## Decisione

1. **«Esci» vale solo per il dispositivo dove si preme**, per il coach e per gli atleti. Per uscire dagli altri, per esempio da un telefono perso, si cambia la password: gli altri dispositivi devono rientrare con quella nuova.
2. **Senza una sessione l'app non interroga il database** (`needsSession` in `services/supabase.ts`): la richiesta conta come non riuscita, in lettura e in scrittura. «Nessuna riga» sembrerebbe un elenco vuoto, o un salvataggio andato a buon fine. Vale per atleti, sedute, feedback e Impostazioni, e ciò che è aperto resta.
3. **Un «Salva» senza risposta si riconosce dalla sua versione.** Si rilegge la versione della riga: se è quella appena mandata, il salvataggio è riuscito. Se non si riesce a leggere, lo si controlla al «Salva» dopo. Finché non si sa, la scheda resta da salvare anche se si rimette tutto com'era. Così non nasce un conflitto con sé stessi e un atleta nuovo non si crea due volte.
4. **Dopo una risposta persa durante un invio si aspetta.** Il server può essere ancora al lavoro: il blocco dell'atleta resta per 45 secondi, abbastanza per una lettura ripetuta tre volte e una scrittura, e «Riprova» aspetta che siano passati prima di rileggere il calendario. Poi il blocco si libera comunque, anche se non c'è più niente da mandare. È persa anche una risposta che non viene dalla funzione ma da chi sta in mezzo.
5. **Registrare o togliere l'attività di una seduta segnata a mano usa lo stesso blocco degli invii**, da sola.
6. **Togliere una seduta segnata a mano toglie anche l'attività che PCoach aveva registrato.** Se Intervals.icu non risponde, la seduta resta com'è. Un'attività registrata dall'orologio non si tocca mai.
7. **Il pulsante della Settimana conta solo ciò che può partire**: le sedute a cui manca una soglia nella scheda si sanno già, senza leggere Intervals.icu. Se sono tutte ferme il pulsante lo dice, e il riepilogo spiega perché.
8. **Ciò che manca all'appello si dice**: feedback non aggiornati, Impostazioni non lette, una proposta di prima rimasta aperta, una seduta già svolta che l'atleta ha ancora in un giorno che deve venire. Quest'ultima solo dopo averlo letto da Intervals.icu: se l'evento è già abbinato all'attività non c'è niente da togliere.

## Conseguenze

- Chi esce dal telefono resta dentro sul computer. Su un dispositivo non suo deve premere «Esci» lì, o cambiare la password.
- Dopo la caduta della rete durante un invio, «Riprova» può far aspettare fino a 45 secondi; da un'altra finestra, nello stesso tempo, si legge che un invio è in corso.
- Il database non cambia.

## Alternative considerate

- **Liberare subito l'atleta e riprovare con un identificativo nuovo**: il primo tentativo può essere ancora in corso, e l'atleta si trova due sedute uguali.
- **Tenere il blocco fino alla sua scadenza, tre minuti**: sicuro, ma dopo ogni caduta di rete il coach aspetterebbe senza motivo.
- **Un comando «Esci da tutti i dispositivi»**: un pulsante in più per un caso raro, che la password copre già.
- **Lasciare l'attività su Intervals.icu quando si toglie la seduta**: il carico conterebbe per sempre un allenamento che in PCoach non c'è.
