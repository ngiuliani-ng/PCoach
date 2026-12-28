# 0066 — Attività della seduta scelte dal coach

**Quando leggerlo**: prima di cambiare l'abbinamento fra sedute e attività, «Cambia attività» o la colonna `workouts.activity_choice`.

**Stato**: attiva. Aggiunge una regola prima di R1-R7 di [0019](0019-feedback-analisi-deterministica-approvazione.md).

## Contesto

Due casi reali:

1. **Avvio per sbaglio.** Il 28 dicembre 2026 un'attività in bici di 4 minuti è stata abbinata a un'uscita prevista di 175 minuti, «Svolta in parte» al 2%. L'attività vera è arrivata dopo, ma una seduta già svolta non si riabbina e «Segna come non svolta» vale solo per quelle segnate a mano: è servita una correzione nel database.
2. **Seduta registrata in più attività.** Riscaldamento, serie e defaticamento salvati come tre corse: PCoach abbina solo quella legata all'evento e le altre risultano «extra».

## Decisione

Decisione del coach del 28 dicembre 2026: l'abbinamento automatico non cambia, e il coach può correggerlo.

1. **«Cambia attività»** nel pannello della seduta mostra le attività del giorno nella stessa disciplina. Il coach ne spunta una o più: minuti, distanza e carico si sommano, l'esito si calcola sul totale, l'RPE è quello della più lunga.
2. **Le attività incluse dal coach contano tutte**: se il totale supera il previsto, l'esito è «oltre il previsto».
3. **Nessuna attività**: la seduta torna non svolta. PCoach ricorda quelle escluse e non le riabbina, ma può abbinarne una arrivata dopo.
4. **La scelta prevale** su ogni regola automatica, anche nel feedback, finché il coach non usa «Torna all'automatico». Se le attività scelte vengono eliminate, il feedback torna alle regole automatiche.
5. **Nulla cambia su Intervals.icu.**

## Alternative considerate

- **Regole automatiche** (ignorare le attività brevissime, unire quelle a meno di 30 minuti, riabbinare le sedute svolte in parte): scartate. Le soglie valgono per i casi già visti e possono sbagliare sul prossimo atleta: la prima versione avrebbe scartato un defaticamento vero di 5 minuti.
- **«Segna come non svolta» anche per le sedute riconosciute**: scartata. All'apertura successiva PCoach riabbinerebbe la stessa attività.
- **Tabella degli abbinamenti**: scartata. La scelta riguarda una sola seduta: una colonna basta.

## Conseguenze

- Il coach deve accorgersi dell'errore: lo segnalano «Svolta in parte» e «Non risulta svolta», non una seduta completa a cui mancano riscaldamento e defaticamento.
- Un feedback già preparato non cambia: va rigenerato.
- La colonna va creata prima di pubblicare le Edge Function e l'app, che la leggono.
