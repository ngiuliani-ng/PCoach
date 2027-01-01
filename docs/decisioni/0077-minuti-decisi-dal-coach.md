# 0077 — I minuti li decide il coach, PCoach li fa rispettare

**Quando leggerlo**: prima di cambiare la tabella dei minuti (`domain/weekMinutes.ts`), il livello proposto (`domain/minutesPlan.ts`), il riallineamento delle sedute (`domain/alignMinutes.ts`) o le regole sul volume nel prompt.

**Stato**: attiva. Supera [0022](0022-gare-tapering-controlli-proposta.md), punto 3, dove i minuti sono decisi, e il punto 3 di [0070](0070-ultime-settimane-e-fasi-in-un-disegno.md): con i minuti il disegno mostra ore, non un ordine. I minuti dei giorni assenti e il rientro sport per sport sono in [0097](0097-assenze-limiti-rientro.md).

## Contesto

I minuti li decideva Claude e il coach li correggeva dopo, seduta per seduta: 90 sedute generate su 324 sono state ritoccate a mano. Anche scritti nelle indicazioni non erano rispettati (143' di corsa invece di 165'), e il lungo poteva essere più corto dell'ultimo svolto (60' dopo 80').

## Decisione

1. **Il coach decide una riga**, i minuti di una settimana di carico piena per disciplina, con il lungo per corsa e bici, le sedute a settimana e il giorno del lungo. PCoach calcola le altre settimane dalle fasi. Ogni cella si può cambiare e resta fissa; vuota vuol dire nessun vincolo.
2. **PCoach propone il livello**: ripianificando, quello già in piano; altrimenti la tabella che continua, se l'atleta ha svolto almeno l'80% dei minuti decisi, oppure la media delle ultime settimane seguite almeno al 60%. Con meno di due settimane valide non propone nulla e mostra i numeri. Una settimana senza dati conta zero in quell'80%: per crescere serve sapere che l'atleta si è allenato.
3. **Regole della tabella**: crescita e scarico dell'atleta; ciclo nuovo un gradino sopra il primo carico del precedente; tapering, settimana di gara e settimana ridotta dalle Impostazioni ([0078](0078-minuti-e-carico-nelle-impostazioni.md)); una gara B o C prende il posto del lungo nella sua disciplina. Nuoto e palestra non crescono. Se valgono più regole vince la più leggera.
4. **Nessuna corsa oltre il 110% della più lunga dei 30 giorni prima.** I lunghi calcolati si abbassano; su quelli scelti dal coach si avvisa soltanto.
5. **Rientro prudente**: una casella. Prima settimana ridotta e senza qualità, poi per gradi fino al livello.
6. **Claude riceve i minuti come vincoli** e progetta le sedute. Escono dal messaggio percentuali di carico e sedute a settimana della scheda. Con la tabella vuota tutto resta come prima.
7. **PCoach porta le sedute ai minuti decisi**, a passi di 5', toccando solo le parti in Z1-Z2 fuori dalle ripetute: prima il lungo, poi le facili, infine il riscaldamento della qualità. **La qualità non cambia mai.** Dove non ci riesce lo dice, con il motivo.
8. **Si ricalcola sempre dalla risposta originale di Claude**: i minuti si possono cambiare anche nell'anteprima, senza un'altra generazione. Le scelte si salvano con la proposta (`plan_generations.targets`) e i minuti di ogni settimana nel piano (`weeks_meta.minutes`).
9. **Il feedback confronta due settimane con i minuti decisi**, quando ci sono in entrambe: un tapering non risulta più «sotto».
10. **Avviso per troppe settimane leggere** attorno a una gara A, finché lo scarico si può ancora cambiare.

## Alternative considerate

- **Una seconda chiamata a Claude per correggere i minuti**: scartata. Raddoppia attesa e costo, e può sbagliare di nuovo.
- **Calcolare i minuti seduta per seduta e far scrivere a Claude solo la qualità**: scartata. Le sedute facili e i giorni seguono le abitudini dell'atleta, che Claude legge nella scheda.
- **Allungare anche il defaticamento o le ripetute**: scartata. Il lavoro intenso è la parte progettata.

## Conseguenze

- Se Claude scrive un numero di sedute sbagliato i minuti possono non tornare: l'avviso lo dice, e una seduta si aggiunge dal piano.
- I piani generati prima non hanno i minuti: il primo livello viene dallo storico, o dalle sedute già in piano se si ripianifica.
- Senza uno schema di carico riconosciuto la tabella non si può calcolare.
