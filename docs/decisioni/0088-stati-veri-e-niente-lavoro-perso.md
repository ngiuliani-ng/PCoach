# 0088 — L'app dice com'è davvero e non perde il lavoro del coach

**Quando leggerlo**: prima di cambiare come si contano le sedute svolte, che cosa succede chiudendo «Ripianifica» o premendo «Rigenera», da quando parte «Ripianifica», o come si mostra una lettura non riuscita.

**Stato**: attiva. Cambia il conteggio di «Svolte» di [0056](0056-tab-piano-ordinata.md), [0057](0057-panoramica-con-le-cifre-dell-atleta.md) e [0062](0062-correzioni-dopo-la-revisione-del-coach.md); aggiunge un'eccezione al primo giorno di [0073](0073-ripianifica-solo-il-periodo.md) e di [0076](0076-avvisi-sul-piano.md).

## Contesto

L'analisi dell'interfaccia del 30 dicembre 2026, fatta per preparare la riprogettazione, ha trovato 14 difetti che non dipendono dal disegno. Alcuni facevano perdere lavoro: un clic fuori da «Ripianifica», «Rigenera» su un messaggio approvato. Altri dicevano una cosa non vera: «allineata con Intervals.icu» con sole bozze, «Nessun feedback ancora» dopo una lettura fallita, la stessa settimana «9 di 10» nel Piano e «7 su 10» nel Feedback. Il coach ha chiesto di correggerli prima dei feedback del 4 gennaio 2027.

## Decisione

1. **«Svolte» ha una regola sola**: le sedute svolte per intero, su quelle già dovute. «In parte» e «senza attività» si dicono a parte: «7 di 10», «2 in parte, 1 senza attività». La seduta di oggi ancora da svolgere non è nel totale: «oggi: 1 in programma». Una bozza passata non conta: l'atleta non l'ha mai avuta. Vale per Panoramica, Piano, Storico, Feedback e «Ripianifica» (`executionTally`). È la scelta del coach; quella di prima contava oggi come dovuta.
2. **Una bozza non è «allineata»**: sotto «Sedute» si leggono le sedute da sincronizzare e quelle in bozza; «allineata con Intervals.icu» solo quando non manca nulla.
3. **Il lavoro si perde solo con una conferma.** «Ripianifica» chiede prima di chiudersi se il coach ha scelto minuti, nota o sedute da mantenere, comunque si chiuda, anche dall'anteprima di «Solo i minuti», che non è salvata; le scelte si confrontano con quelle dell'apertura. «Rigenera» chiede anche su un messaggio approvato. Mentre Claude riscrive, e se la rilettura dopo non riesce, il campo non si modifica: quella bozza può essere già sostituita. Cambiando la data, le sedute da mantenere restano spuntate.
4. **«Rigenera» e «Approva» lasciano la pagina dov'è**, con la rotella sul pulsante premuto: l'elenco si rilegge senza svuotarlo.
5. **Il feedback dice se è invecchiato**: una seduta «Nessuna attività registrata» che ora ha un'attività diventa «Svolta, da valutare», con l'invito a rigenerare, nella settimana più recente e nelle bozze. Solo se rigenerare serve: un'attività di un'altra settimana il server non la legge. Il ricalcolo resta una scelta del coach ([0086](0086-rpe-aggiunto-dal-coach.md)).
6. **«Ripianifica» parte da dove serve**: da oggi, se si apre da «La settimana che inizia»; dalla prima settimana che cambia, se si apre da «Gare cambiate», e il dialogo ripete il motivo. Dal menu resta il lunedì prossimo.
7. **Una lettura fallita non è un elenco vuoto**: lo dice e offre «Riprova» (`ui/LoadError.vue`).
8. **Gli errori di Claude noti sono in italiano**, con che cosa fare (`domain/claudeErrors.ts`). La traduzione è nell'app: vale anche per gli errori già salvati.
9. **«Da fare» si rilegge tornando sulla finestra**, al massimo ogni 30 secondi.

## Conseguenze

- Le percentuali dell'aderenza e i dati inviati a Claude non cambiano: cambia solo come si contano le sedute a schermo.
- Una proposta ancora in arrivo si perde ricaricando la pagina: la salva l'app, non il server. Ora il testo lo dice e il browser chiede conferma. Farla salvare al server resta da decidere con la riprogettazione.

## Alternative considerate

- **Contare «in parte» come svolta ovunque**: scartata dal coach, nasconde una seduta fatta a metà.
- **Salvare in bozza i parametri di «Ripianifica»**: rimandata alla riprogettazione, dove diventa una pagina.
- **Rigenerare da solo un feedback invecchiato**: scartata, sostituirebbe il messaggio senza chiederlo.
