# 0072 — A Claude solo dati veri e utili

**Quando leggerlo**: prima di cambiare il contesto dell'atleta inviato a Claude (`buildAthleteContextForPrompt`) o di togliere un campo dalla scheda.

**Stato**: attiva. Aggiorna [0020](0020-generazione-istruzioni-separate-tracciabilita.md) e [0025](0025-sistema-di-zone-e-dati-personali-a-claude.md) per il contenuto del contesto (prompt 2.9.0). Il punto 1 è superato da [0074](0074-storico-al-posto-di-volume-e-picco.md): il calo non si invia più, lo dice lo storico.

## Contesto

Rileggendo i piani generati finora, 15 su 20 erano stati chiesti con un calo per lavoro mai avvenuto: con la casella spenta la scheda conserva causa e severità predefinite, e PCoach le inviava. Altri dati erano superflui (altezza, VO2max stimato, periodizzazione, già detta da obiettivo e fasi) o confondevano: percentuali vuote, trenta righe di CTL/ATL/TSB, un carico vicino a zero per chi registra da poco. Le sedute recenti erano contate dall'inizio del periodo: proseguendo un piano con settimane ancora da svolgere, a Claude arrivavano quasi solo sedute future.

## Decisione

1. **Il calo degli allenamenti si invia solo con la casella accesa.**
2. **Non si inviano** VO2max stimato, altezza, modello di periodizzazione e percentuali vuote.
3. **CTL, ATL e TSB**: un valore a settimana, l'ultimo, degli ultimi 30 giorni. Con l'ultimo CTL sotto 5, o senza dati, solo «storico di carico insufficiente».
4. **Sedute recenti**: gli ultimi 28 giorni da oggi, svolte o senza un'attività registrata. Quelle ancora in programma prima dell'inizio stanno a parte (`sedute_in_programma`).
5. **«Piramidale» è spiegato**: minuti in intensità bassa > media > alta nella settimana.
6. **Altezza e VO2max escono dalla scheda.** I valori salvati restano nei dati, facoltativi nello schema: un salvataggio non li cancella.
7. **«Origine della soglia»** al posto di «Tipo test», anche per la bici, con «Stima dell'orologio» e «Stima del coach»: un valore stimato pesa meno di un test.
8. **«Attività prevista»** al posto di «Attività abituale» (nel calendario `attivita_prevista`). Resta una preferenza, non un vincolo.

## Alternative considerate

- **Cancellare i valori di altezza e VO2max dalle schede**: scartata. Non danno fastidio dove sono, e una cancellazione non si annulla.
- **Inviare il carico con un avvertimento quando è troppo basso**: scartata. Un numero resta un numero: Claude lo userebbe.
