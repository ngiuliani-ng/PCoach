# 0080 — La qualità segue la metodologia e l'obiettivo dell'atleta

**Quando leggerlo**: prima di cambiare le regole con cui Claude sceglie la qualità, la descrizione delle metodologie o l'avviso sull'intensità nell'anteprima.

**Stato**: attiva. Completa [0020](0020-generazione-istruzioni-separate-tracciabilita.md) e [0050](0050-solo-5-e-7-zone-e-intensita-dai-modelli.md).

## Contesto

Con il ragionamento acceso ([0079](0079-ragionamento-nella-generazione-del-piano.md)) le proposte rispettano i minuti ma non la qualità: quasi solo soglia, 0,5% di intensità alta, e le stesse ripetute già svolte il mese prima. Il piano corretto dal coach per lo stesso atleta aveva il 3,8% di alta. Nel messaggio c'erano l'obiettivo e la metodologia, ma nessuna regola diceva di usare il primo, e della seconda era spiegato solo «piramidale» come «bassa > media > alta», che è vero anche con zero minuti di alta.

Criterio del coach (30 dicembre 2026): la migliore pianificazione possibile nel rispetto dei vincoli, per migliorare l'atleta il più possibile; ogni allenamento va nella direzione della metodologia e dell'obiettivo. Il risultato obiettivo di una gara non dice quanto sia alla portata dell'atleta.

## Decisione

1. **Metodologia spiegata a Claude** (`distribuzione_intensita`), solo quella dell'atleta, con le descrizioni confermate dal coach. Valgono nelle settimane di carico.

   | Metodologia | Descrizione |
   |---|---|
   | Piramidale | Bassa > media > alta, con l'alta mai assente: indicativamente 3-7% |
   | Polarizzato 80/20 | 75-80% bassa, 5% media, 15-20% alta |
   | Soglia prevalente | 40-50% bassa, 45-50% media, 5-10% alta |
   | Misto | Piramidale fino a 8 settimane da una gara A, poi polarizzato |

2. **Obiettivo**: ogni seduta di qualità serve all'obiettivo della scheda e alla gara, e lo dice.
3. **Progressione dal livello di oggi**: Claude riceve le ultime 6 sedute di qualità per disciplina (`ultime_qualita`), come le ha lasciate il coach, con struttura, esito e RPE. Ogni carico chiede qualcosa in più dell'ultima riuscita; se è stata svolta in parte o con RPE da 9 in su non si sale.
4. **Gara** (`stagione`): settimane che mancano, passo dell'obiettivo rispetto alla soglia di oggi, fasi dopo il periodo, lungo massimo previsto. Il passo dell'obiettivo dà la direzione, non il ritmo di partenza. PCoach dice anche in quale zona cade: Claude scrive zone, e in una proposta aveva chiamato «ritmo gara» ripetute in Z4 per un passo di Z5.
5. **Corsi e lezioni** scritti in «Attività prevista» restano quella attività.
6. **La disciplina della gara prima delle altre**: il lavoro sopra soglia e a ritmo gara sta lì. In una prova, per una gara di corsa, Claude lo aveva messo quasi tutto in bici (alta nella corsa allo 0,7%).
7. **Avviso nell'anteprima** (`methodIssue`) se nelle settimane di carico la proposta si allontana dalla metodologia, in tutto o nella sola disciplina della gara. Decide il coach.
8. **Preferenze predefinite**: niente palestra gambe il giorno prima di qualità o lungo; una qualità specifica in ogni carico nelle ultime 8 settimane prima di una gara A.
9. **Riscaldamento minimo** nella qualità, prima di allunghi e ripetute: 15' di corsa, 30' di bici, in Impostazioni › «Minuti e carico» (`warmup_min_running`, `warmup_min_cycling`). Claude lo riceve; se ne scrive meno PCoach lo allunga e i minuti li cedono le sedute facili. Nelle sedute già in piano resta quello del coach. 15' è il valore più frequente nelle 60 sedute di qualità di corsa approvate fino a oggi; una proposta ne aveva 8. I 30' in bici li ha scelti il coach: prima erano di solito 15.
10. **Una cosa sola per disciplina nella prima settimana di carico dopo settimane leggere o saltate** (`cautiousWeeks`, `settimane_prudenti`): se cresce la qualità il lungo resta facile, e viceversa. Saltata vuol dire meno del 60% delle sedute svolte, o nessuna attività. È una scelta di prudenza del coach: non ci sono studi che la dimostrino.
11. **Minuti da Z4 in su per settimana**, prima e dopo, nell'anteprima: tutte le discipline insieme, senza soglie.

## Fonti

- Treff e altri, 2019, Frontiers in Physiology: definizioni ed esempi (piramidale 70/20/10, polarizzato 80/5/15, soglia 40/50/10).
- Stöggl e Sperlich, 2015, Frontiers in Physiology: valori degli atleti d'élite, 84-95 / 2-11 / 2-9.
- Filipas e altri, 2022: 60 corridori, piramidale circa 77/17/6; da piramidale a polarizzato il miglioramento maggiore sui 5 km, di circa 0,5%.
- Casado e altri, 2022, e Rosenblat e altri, 2025 (solo riassunti): piramidale in preparazione e polarizzato nel periodo di gara; nessuna differenza media fra i due.
- Sulla progressione: Ramskov e altri, 2018 (Run Clever, 447 corridori) e Nuuttila e altri, 2021 (30 amatori): far crescere il volume o l'intensità dà infortuni e miglioramenti simili. Le revisioni del 2018 e del 2022 su carico e infortuni trovano risultati scarsi e contrastanti. Solo riassunti.

Il 3-7% è una sintesi di questi numeri, non il valore di uno studio. «Misto» non ha una definizione riconosciuta: quella scelta è l'unica con uno studio dietro. Le 8 settimane vengono da Filipas e dalla preferenza del coach. Il limite di RPE 9 e la soglia del 35% per l'avviso di «Soglia prevalente» sono scelte di PCoach.

## Alternative considerate

- **Vietare che la qualità cresca nelle discipline diverse dalla gara**: scartata. Una revisione del 2026 su 7 studi non trova differenze chiare fra corsa e bici, e aggiungere un'altra disciplina può migliorare la corsa, anche se meno di altra corsa (Foster e altri, 1995; Tanaka, 1994). Solo riassunti.
- **Una cosa sola in tutte le settimane**: scartata, non ha prove e frenerebbe chi può salire.
- **Usare il risultato obiettivo come ritmo di allenamento**: scartata, presume che sia alla portata.
- **Fermarsi al livello attuale**: scartata, non cerca il miglioramento.
- **Correggere la proposta con una seconda chiamata**: scartata, raddoppia tempi e costi e toglie la decisione al coach.
