# 0099 — Gare sul calendario, orologio, vasca

**Quando leggerlo**: prima di cambiare come le gare arrivano su Intervals.icu o da lì in PCoach, che cosa si dice dell'orologio, o il controllo delle distanze nel nuoto.

**Stato**: attiva. Usa il riepilogo di [0092](0092-settimana-seduta-e-riepilogo.md), la creazione unica di [0089](0089-una-sola-creazione-e-messaggio-che-resta.md) e l'aggiunta o il rifiuto di [0097](0097-assenze-limiti-rientro.md). Le finestre valgono con «Nuova interfaccia» accesa ([0091](0091-nuova-interfaccia-squadra.md)).

## Contesto

La gara stava in due posti scritti a mano: nella Scheda e sul calendario dell'atleta. Se cambiava la data in uno, l'altro restava indietro, e il tapering cadeva nella settimana sbagliata. Una seduta inviata poteva non arrivare all'orologio senza che nessuno lo sapesse. Nel nuoto una ripetuta da 75 m in una vasca da 50 finisce a metà.

## Decisione

Scelte del coach:
1. **La gara della Scheda va sul calendario dell'atleta**, con nome, giorno, priorità e distanza. L'obiettivo no: resta fra il coach e PCoach.
2. **Parte quando il coach conferma.** Dopo «Salva» con una gara nuova, cambiata o tolta si apre una finestra che dice che cosa succede sul calendario. Se dice «Non ora», la gara resta fra le cose da inviare.
3. **Le gare scritte dall'atleta non si copiano da sole.** Nella Scheda ci sono «Solo sul suo calendario», con «Aggiungi», «Sì, è la stessa» e «Ignora».
4. **PCoach dice se l'invio all'orologio è spento**, e non lo accende: lo fa l'atleta su Intervals.icu. «Va bene così» toglie l'avviso.
5. **La vasca è da 25 o da 50 m.** PCoach dice quale distanza non ci sta e non arrotonda.

Scelte dell'assistente:
6. **Le gare restano nella Scheda**; `race_events` dice solo che cosa c'è sul calendario. Ciò che manca si ricava confrontando le due cose (`raceTasks`), quindi non c'è uno stato da tenere in pari.
7. **Ogni gara ha un identificativo.** Alle gare già scritte si dà ricavandolo da giorno e nome: è sempre lo stesso, e resta quello quando poi cambiano.
8. **Se sul calendario c'è già una gara dello stesso sport entro due giorni non si crea niente**: può essere la stessa, e lo dice il coach. Un evento è di PCoach solo se ne porta l'identificativo: lo stesso nome non basta, né per cambiarlo né per toglierlo.
9. **Se una creazione resta senza risposta si ricordano tutti i giorni provati**, e lì si cerca prima di creare o togliere. Che l'esito non si sa si segna solo un attimo prima di creare: se Intervals.icu non si legge, non è partito niente.
10. **Se l'atleta sposta o toglie una gara PCoach lo dice** e non fa niente da solo: «Usa dom 6 dic» o «Rimetti dom 29 nov», «Togli la gara» o «Rimettila».
11. **Di un evento scritto dall'atleta PCoach cambia solo giorno e priorità**, tiene l'ora e non lo toglie. Aggiunta così com'è, non si scrive niente sul suo conto.
12. **Le gare passate restano com'erano.** Una gara spostata nel passato, o senza più un giorno, si toglie dal calendario.
13. **Dell'orologio si dice «spento» solo quando è certo**: nessun servizio riceve e non ce n'è uno di cui Intervals.icu non dice nulla (Polar, Hammerhead, Sigma, iGPSPORT). Una seduta che l'orologio non ha ricevuto lo dice, con il motivo di Intervals.icu. «Va bene così» vale finché resta spento.
14. **Senza una vasca scelta valgono i multipli di 50 m**, che vanno bene in tutte e due. A Claude arriva la vasca, con la regola sulle distanze, solo dalla nuova interfaccia.
15. **In Squadra c'è solo una gara già partita e ora diversa, da una parte o dall'altra, o non riuscita**, e una scritta dall'atleta se cade nel piano in corso. Le gare mai inviate non si segnalano: all'inizio sarebbero tutte.

## Conseguenze

- Serve la migrazione `0029`, da eseguire prima delle funzioni e dell'app.
- `PLAN_PROMPT_VERSION` passa a 3.1.0.
- Le gare già scritte non partono da sole: si mandano da «Gare» nella Scheda, o quando si inviano le sedute di quei giorni.
- Il controllo periodico fa quattro letture in più per atleta, e una per ogni gara che non trova nell'elenco.
- Le distanze già scritte che non stanno nella vasca diventano da verificare quando si sceglie la vasca.

## Alternative considerate

- **Inviare la gara insieme al salvataggio**: più veloce, ma scriverebbe sul conto dell'atleta senza dirlo.
- **Importare da sole le gare dell'atleta**: una gara A sposta tapering e minuti di tutto il piano.
- **Una tabella per le gare**: avrebbe cambiato Scheda, piano e feedback per un dato che oggi sta bene dov'è.
- **Riscrivere da soli il giorno della Scheda** quando l'atleta sposta la gara: una gara rinviata dall'atleta di solito è rinviata davvero, e il piano va rifatto; lo decide il coach.
- **Arrotondare le distanze alla vasca**: cambia il lavoro scritto dal coach.
- **Accendere l'invio all'orologio da PCoach**: è un'impostazione dell'atleta.
