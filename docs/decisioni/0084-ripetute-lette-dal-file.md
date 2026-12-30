# 0084 — Le ripetute si giudicano dal file dell'attività

**Quando leggerlo**: prima di cambiare come il feedback giudica una seduta con ripetute, o la lettura dei dati grezzi da Intervals.icu.

**Stato**: attiva. Cambia il punto 1 di [0083](0083-il-feedback-guida-la-settimana.md) per le sedute con ripetute.

## Contesto

Il giudizio della qualità confrontava i minuti in zona, contati secondo per secondo, con quelli previsti. Il coach ha chiesto conto di «26 minuti in zona su 40» per un 2x20' che risultava svolto per intero. Su 12 sedute di bici con ripetute in Z4 o Z5, di due atleti, 9 erano sotto l'80%, anche con la durata identica a quella prevista. In una simulazione, un 2x20' fatto al 95% della soglia con la potenza che oscilla del 15% dà 25 minuti su 40.

## Decisione

1. **Si guarda la media di ogni ripetuta**, come fa un allenatore. PCoach legge il file (`streams`: tempo, potenza, distanza) e cerca nella traccia le ripetute previste, in ordine e senza sovrapposizioni, dove le medie sono più alte (`reps.ts`).
2. **I giri non si usano**: il coach li sa inaffidabili, Intervals.icu li crea a modo suo.
3. **Vale per la bici con la potenza e per la corsa con il passo**, con almeno due ripetute di almeno un minuto. Le altre qualità restano ai minuti in zona.
4. **Riuscita con almeno l'80% delle ripetute in zona** (`completed_min_pct`), con il 2% di margine sotto il limite basso. Se più della metà supera quello alto di oltre il 3%, è «più forte del previsto».
5. **Se il file non si legge, nessun giudizio.** Lo stesso per pochi minuti in zona in bici senza ripetute, e per i feedback preparati prima.
6. **Il file si legge solo per le attività che servono** e non si salva: restano le medie, in `quality.reps`.

## Conseguenze

- Una ripetuta accorciata risulta sotto, perché la media comprende il recupero.
- In salita e in discesa il passo inganna: si usa quello vero, non quello corretto per la pendenza.
- Ripetute in più di quelle previste non si contano.
- Il metodo è provato su tracce simulate; i limiti del 2%, del 3% e del minuto sono da rivedere sui file veri.

## Alternative considerate

- **I giri o gli intervalli di Intervals.icu**: scartata, non corrispondono sempre alle ripetute previste.
- **Lisciare la potenza a 30 secondi e contare i minuti**: scartata, sbaglia ai bordi di ogni ripetuta e pesa sulle più corte.
- **Abbassare il limite dell'80%**: scartata, nasconderebbe le sedute davvero mancate.
