# 0105 — Battiti e misura per sport

**Quando leggerlo**: prima di toccare la FC di soglia, la misura in cui si scrivono le sedute di bici e di corsa, le zone di frequenza, o come il feedback giudica una seduta a battiti.

**Stato**: attiva. Cambia la scelta della metrica di [0017](0017-sedute-entita-proprie-sincronizzazione-intervals.md) (punto 6), il punto 4 di [0047](0047-seduta-in-visualizzazione-e-target-assoluti.md) e, per la corsa, il modello della FC di [0050](0050-solo-5-e-7-zone-e-intensita-dai-modelli.md). Completa [0096](0096-quale-valore-vale.md). La scelta della misura, «Quale vale?» sui battiti e i limiti della FC di corsa si usano nella nuova interfaccia ([0091](0091-nuova-interfaccia-squadra.md)); le regole valgono sempre.

## Contesto

Una seduta si poteva già scrivere a frequenza, ma solo come «Z2»: la scheda non aveva la FC di soglia della bici, e quella della corsa non serviva a niente. L'atleta non vedeva quanti battiti, e PCoach non si accorgeva se su Intervals.icu erano altri. Di corsa le zone di frequenza erano quelle del passo, che hanno limiti diversi.

La misura poi la decideva PCoach: bici in potenza se c'è l'FTP, corsa a passo. Chi corre piano guardando il cuore, o va in bici senza fidarsi del misuratore, andava sistemato seduta per seduta.

## Decisione

1. **La FC di soglia e la FC massima stanno nelle rilevazioni di corsa e di bici**, accanto a passo e FTP. Ognuna vale dall'ultima rilevazione che la contiene: una con i soli battiti non toglie il passo.
2. **La misura la sceglie il coach, per sport**: «Sedute di bici a» potenza o frequenza, «Corsa facile a» passo o frequenza. Vale per le sedute nuove; nella singola seduta si può sempre scegliere diversamente. Alla partenza resta tutto com'era. La bici senza FTP va a frequenza comunque.
3. **Di corsa vale solo per le sedute tutte in Z1 e Z2.** Nelle ripetute e negli allunghi il cuore arriva tardi, e chi lo insegue spinge troppo: restano a passo.
4. **Le sedute già in piano si passano con un tocco**, e con un altro tornano com'erano. Vanno inviate. Quelle bloccate non si toccano; quelle con lo Sweet Spot, che esiste solo in potenza, restano in potenza e sono da verificare, finché la bici non torna in potenza.
5. **La corsa ha le sue zone di frequenza** (`running_hr`, alla partenza Friel).
6. **Con Intervals.icu si confrontano FC di soglia e limiti in battiti**, entro 2 battiti, ma solo se servono: lo sport va a frequenza, o una seduta da oggi in poi lo è. La FC massima non si confronta: serve a scrivere le zone.
7. **Senza FC di soglia nella scheda una seduta a frequenza non parte**, come una a passo senza il passo di soglia.
8. **Accanto alla zona si leggono i battiti**, per il coach e per l'atleta. Un blocco di lavoro sotto i 3 minuti a frequenza porta una nota, e la seduta parte lo stesso.
9. **A frequenza il feedback guarda l'RPE**, mai i minuti in zona: il cuore sale tardi e a fine seduta deriva, e pochi minuti in zona non vogliono dire poco lavoro. I minuti si leggono accanto.
10. **L'intensità della settimana conta ogni seduta nella sua misura**, prevista e svolta, e poi somma. Prima valeva la misura più usata, e un trail a battiti finiva giudicato a passo.

## Conseguenze

- Nessuna migrazione: tutto sta in `physiological_thresholds` e in `app_settings.zone_models`.
- Scrivendo la FC di soglia su Intervals.icu si scrivono insieme FC massima e zone. Se Intervals.icu rifà le zone a modo suo PCoach le riscrive, e se non basta lo dice. La massima è la più alta fra quella della scheda e quella di Intervals.icu, e deve stare sopra l'ultimo limite.
- Una rilevazione con i soli battiti non fa sembrare nuovo l'FTP o il passo: a Claude vanno data, test e nota di quella da cui viene il valore.
- Nei controlli salvati una differenza che conta solo per le sedute a frequenza non comincia con il nome dello sport: un'app rimasta aperta nella versione di prima la ignora, invece di dire ferme le sedute a passo.
- Una seduta a frequenza scritta a mano prima partiva anche senza FC di soglia nella scheda. Ora serve: si scrive, o si prende da Intervals.icu con un tocco.
- A Claude arriva se la bici va a frequenza, con la regola di ripetute da almeno 3 minuti. La FC massima non gli arriva, e non la vede l'atleta.
- Il trail non ha una misura sua: il coach sceglie «Frequenza cardiaca» nella seduta e scrive i minuti.
- Come arrivano i battiti su un ciclocomputer non è verificato: la (i) consiglia di provare una seduta prima di passarle tutte ([limiti-roadmap.md](../limiti-roadmap.md)).
- `ANALYSIS_VERSION` passa a 1.13.0 e `PLAN_PROMPT_VERSION` a 3.2.0. I feedback già preparati restano com'erano.

## Alternative considerate

- **Percentuali della FC massima**: la massima si conosce male e non dice dove sta la soglia.
- **Tutta la corsa a frequenza**: le ripetute brevi finirebbero prima che il cuore arrivi in zona.
- **Riscrivere da sole le sedute in piano al cambio di misura**: cambierebbe ciò che l'atleta ha già sull'orologio senza che il coach l'abbia deciso.
- **Passare allo Sweet Spot in battiti**: è un intervallo stretto di watt, e il cuore non lo distingue dalla Z3.
