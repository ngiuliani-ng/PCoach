# 0081 — «Ripianifica» solo i minuti o solo la qualità

**Quando leggerlo**: prima di cambiare «Che cosa rifare» in «Ripianifica», la funzione `update_workouts` o il modo in cui la qualità nuova entra in una seduta esistente.

**Stato**: attiva. Completa [0073](0073-ripianifica-solo-il-periodo.md) e [0077](0077-minuti-decisi-dal-coach.md).

## Contesto

«Ripianifica» rifaceva tutto il periodo anche quando al coach serviva cambiare una cosa sola. Le sedute sostituite perdevano correzioni e cronologia, e quelle già su Intervals.icu andavano rimosse e ricreate.

## Decisione

1. **Tre scelte**: «Tutto», «Solo i minuti», «Solo la qualità».
2. **Solo i minuti, senza Claude**: le sedute in piano vanno ai minuti della tabella con lo stesso riallineamento delle proposte. Giorni, ripetute, titoli e note restano. In una settimana senza qualità le ripetute diventano continue in Z2. Se una seduta cade nel giorno di una gara va rifatto tutto.
3. **Solo la qualità**: Claude riscrive le sedute oltre la Z2, allunghi esclusi. Riceve giorno, disciplina e minuti, che non cambiano; il riscaldamento pareggia i minuti.
4. **Si cambiano le stesse sedute**: cronologia, stato e collegamento a Intervals.icu restano; quelle già inviate risultano da aggiornare. Svolte e bloccate non si toccano.
5. **Tutto o niente** (`update_workouts`, migrazione `0024`): sedute con controllo della revisione e settimane del piano nella stessa transazione.
6. Una seduta che Claude non restituisce, o cambiata dopo la richiesta, resta com'è e si segnala.
7. **Il coach sceglie quali sedute applicare** nella sola qualità, con una casella ciascuna. Applicare tutto o niente costringeva a scartare un buon lavoro per una sola settimana troppo carica.

## Alternative considerate

- **Sostituire le sedute anche qui**: scartata, perde la cronologia e raddoppia il lavoro su Intervals.icu.
- **Riportare in bozza le sedute approvate**: scartata, il coach le ha appena viste nell'anteprima.
- **Registrare una generazione anche per i soli minuti**: scartata, non c'è una richiesta a Claude; la nota resta nella cronologia di ogni seduta.
