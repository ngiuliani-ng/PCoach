# 0096 — Quale valore vale: soglie, limiti delle zone e FTP sui rulli

**Quando leggerlo**: prima di cambiare come si confrontano soglie e zone con Intervals.icu, che cosa ferma l'invio di una seduta o il giudizio del feedback, la scrittura delle impostazioni sull'account dell'atleta, o l'FTP sui rulli.

**Stato**: attiva. Supera di [0029](0029-zone-allineate-con-intervals.md) i punti 6 (le azioni sul server) e 7, e il confronto del solo numero di zone; di [0030](0030-soglie-allineate-e-stima-della-durata.md) i punti 4 e 5 per il feedback, il verso unico del punto 2 e il punto 7; di [0033](0033-zone-e-soglie-bloccano-l-invio.md) il punto 2; di [0063](0063-sweet-spot-come-target-della-bici.md) l'azione propria per la SS. «Quale vale?», l'effetto prima di salvare e le conferme dell'invio valgono con «Nuova interfaccia» accesa ([0091](0091-nuova-interfaccia-squadra.md)); le regole valgono sempre.

## Contesto

Uno step parte come «Z4» e Intervals.icu lo traduce in watt o in passo con la sua soglia e i suoi limiti. Se sono diversi da quelli di PCoach, l'atleta riceve un altro lavoro. PCoach confrontava la soglia e quante zone ci sono, non i loro limiti. Una sola differenza fermava tutto: con il passo della corsa da sistemare non partiva nemmeno una seduta di bici, e il feedback non usciva.

Una rilevazione nuova con la sola FC di soglia cancellava di fatto il passo di quella prima, perché contava solo l'ultima voce. Sui rulli molti atleti reggono meno watt che su strada, e PCoach non aveva un posto per dirlo.

## Decisione

Scelte del coach:
1. **Si ferma solo ciò che usa il valore diverso.** Una seduta non parte se ha una zona in quello sport e in quella misura. Forza, sedute libere, altri sport e rimozioni partono.
2. **Il feedback esce sempre.** Dice quali sedute di qualità non può giudicare e perché. Le facili si giudicano dall'RPE, come prima.
3. **L'FTP sui rulli è una percentuale in meno di quello di strada**: una per tutti nelle Impostazioni (5% alla partenza, da 0 a 30), con l'eccezione nella scheda. Se su Intervals.icu manca non è un'anomalia.
4. **Davanti a una differenza PCoach chiede «Quale vale?»**, con tutte quelle dello sport insieme e il valore di PCoach già scelto. Non corregge da solo.

Scelte dell'assistente:
5. **Ogni valore ha la sua storia.** Vale quello dell'ultima rilevazione che lo contiene; per una seduta già fatta, dell'ultima fino a quel giorno. Nota, fonte e tipo di test restano della rilevazione in cui sono scritti.
6. **Si confrontano anche i limiti delle zone**, con 1 punto percentuale o 2 battiti di tolleranza, e l'FTP sui rulli. L'elenco è uno solo (`_shared/workouts/icuDiff.ts`) per Scheda, Anomalie, invio, controllo periodico e scrittura.
7. **Se le impostazioni di Intervals.icu non si leggono, le sedute con una zona non partono.** Prima partivano, senza sapere con quali watt sarebbero arrivate.
8. **Si scrive solo ciò che il coach ha letto.** L'azione `sport_apply` riceve i valori visti: se intanto uno è cambiato non scrive niente. I valori di uno sport vanno in una scrittura sola, poi si controlla ciò che Intervals.icu ha salvato.
9. **Un'attività si giudica con il suo metro**: la soglia e le zone registrate quel giorno, che sono quelle che l'atleta aveva. Valgono se coincidono con quelle di PCoach di quel giorno, con quelle di prima (la soglia nuova può arrivare a seduta fatta) o, in bici, con l'FTP sui rulli. Altrimenti il tempo nelle zone di quell'attività non si usa, né per il giudizio né per l'intensità della settimana.
10. **Prima di salvare si vede l'effetto**: quante sedute cambiano watt o passo e come. Cambiando i limiti nelle Impostazioni, quanti atleti e quante sedute.
11. **Dopo un passaggio fra 5 e 7 zone** la Scheda non propone di aggiornare Intervals.icu finché non parte la prima seduta verificata: le altre sono ancora scritte con le zone di prima.

## Conseguenze

- Nessuna migrazione: la percentuale per tutti sta in `app_settings.zone_models.indoor_pct`, l'eccezione in `physiological_thresholds.cycling.indoor_pct`.
- L'FTP sui rulli si confronta e si scrive, ma nessuna seduta parte ancora «sui rulli»: un valore diverso non ne ferma.
- Un atleta con limiti propri su Intervals.icu ora risulta diverso, anche con lo stesso numero di zone. Limiti e Sweet Spot sono uguali per tutti in PCoach: dalla scheda si può solo aggiornare Intervals.icu, oppure cambiarli nelle Impostazioni.
- PCoach non conserva i limiti e il numero di zone di prima: cambiandoli, le sedute di qualità già fatte e non ancora giudicate restano senza giudizio. Conviene farlo dopo aver ricevuto i feedback, e la (i) delle Impostazioni lo dice.
- Dopo un passaggio fra 5 e 7 zone, con l'interfaccia di prima la differenza resta fra le anomalie con «Aggiorna Intervals.icu», perché lì l'invio non può farlo.
- Le funzioni del server e l'app vanno pubblicate insieme, e una pagina rimasta aperta con la versione di prima va ricaricata: le azioni che usava non ci sono più.
- `ANALYSIS_VERSION` passa a 1.10.0. I feedback già preparati restano com'erano.

## Alternative considerate

- **Inviare i watt invece delle zone**: la seduta arriverebbe giusta anche con impostazioni diverse, ma i valori già inviati resterebbero vecchi a ogni soglia nuova, e il tempo nelle zone non corrisponderebbe comunque.
- **Aggiornare Intervals.icu da solo a ogni salvataggio**: cambia i valori sull'account dell'atleta senza che il coach l'abbia deciso. C'è la casella «Aggiorna anche Intervals.icu».
- **Un secondo FTP da scrivere a mano per i rulli**: due numeri da aggiornare a ogni test, e uno resta indietro.
- **Giudicare tutto con le soglie di oggi**: una seduta di tre settimane fa risulterebbe troppo facile solo perché l'atleta è migliorato.
